import os
import struct
import uuid
from pathlib import Path
from typing import Optional, Tuple

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.map_models import HexCell, HexMap
from backend.map_schemas import (
    MAX_DIM,
    CellScale,
    HexCellOut,
    HexCellUpsert,
    MapCreate,
    MapDetail,
    MapOut,
    MapUpdate,
    PartyMove,
    PartyMoveOut,
)
from backend.models import EncounterTable

router = APIRouter(prefix="/maps", tags=["Maps"])

# Папка раздаётся в main.py через StaticFiles по URL /uploads
UPLOADS_ROOT = Path(os.getenv("UPLOADS_DIR", str(Path(__file__).resolve().parent / "uploads")))
MAPS_DIR = UPLOADS_ROOT / "maps"
MAPS_URL_PREFIX = "/uploads/maps/"
MAX_IMAGE_BYTES = 20 * 1024 * 1024


def detect_image(data: bytes) -> Optional[Tuple[str, int, int]]:
    """Определяет формат по сигнатуре и читает размеры: (расширение, ширина, высота)."""
    if data[:8] == b"\x89PNG\r\n\x1a\n" and len(data) >= 24:
        w, h = struct.unpack(">II", data[16:24])
        return ".png", w, h
    if data[:3] == b"\xff\xd8\xff":
        i = 2
        while i + 9 < len(data):
            if data[i] != 0xFF:
                i += 1
                continue
            marker = data[i + 1]
            if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7 or marker == 0xFF:
                i += 1 if marker == 0xFF else 2
                continue
            seg_len = struct.unpack(">H", data[i + 2 : i + 4])[0]
            if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                h, w = struct.unpack(">HH", data[i + 5 : i + 9])
                return ".jpg", w, h
            i += 2 + seg_len
        return ".jpg", 0, 0
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP" and len(data) >= 30:
        kind = data[12:16]
        if kind == b"VP8X":
            w = int.from_bytes(data[24:27], "little") + 1
            h = int.from_bytes(data[27:30], "little") + 1
            return ".webp", w, h
        if kind == b"VP8 ":
            w, h = struct.unpack("<HH", data[26:30])
            return ".webp", w & 0x3FFF, h & 0x3FFF
        if kind == b"VP8L":
            bits = int.from_bytes(data[21:25], "little")
            return ".webp", (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
        return ".webp", 0, 0
    return None


def remove_image_file(image_url: Optional[str]) -> None:
    if not image_url or not image_url.startswith(MAPS_URL_PREFIX):
        return
    name = Path(image_url[len(MAPS_URL_PREFIX):]).name  # без обхода каталогов
    path = MAPS_DIR / name
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass


def get_map_or_404(db: Session, map_id: int) -> HexMap:
    hex_map = db.query(HexMap).filter(HexMap.id == map_id).first()
    if not hex_map:
        raise HTTPException(status_code=404, detail="Карта не найдена")
    return hex_map


@router.get("/", response_model=list[MapOut])
def list_maps(db: Session = Depends(get_db)):
    return db.query(HexMap).order_by(HexMap.id.desc()).all()


@router.post("/", response_model=MapOut)
def create_map(payload: MapCreate, db: Session = Depends(get_db)):
    hex_map = HexMap(**payload.model_dump())
    db.add(hex_map)
    db.commit()
    db.refresh(hex_map)
    return hex_map


@router.get("/{map_id}", response_model=MapDetail)
def get_map(map_id: int, db: Session = Depends(get_db)):
    return get_map_or_404(db, map_id)


@router.patch("/{map_id}", response_model=MapOut)
def update_map(map_id: int, payload: MapUpdate, db: Session = Depends(get_db)):
    hex_map = get_map_or_404(db, map_id)
    for field in payload.model_fields_set:
        value = getattr(payload, field)
        if value is None:
            continue  # все поля NOT NULL
        if field in ("ruleset_config", "watch_state"):
            value = value.model_dump()  # JSON-колонки хранят нормализованный словарь
        setattr(hex_map, field, value)
    db.commit()
    db.refresh(hex_map)
    return hex_map


@router.delete("/{map_id}")
def delete_map(map_id: int, db: Session = Depends(get_db)):
    hex_map = get_map_or_404(db, map_id)
    image_url = hex_map.image_url
    db.delete(hex_map)
    db.commit()
    remove_image_file(image_url)
    return {"status": "ok", "deleted_id": map_id}


EDITABLE_FIELDS = (
    "region_name",
    "tier",
    "biome",
    "danger_level",
    "encounter_table_id",
    "notes_public",
    "notes_dm",
)


def _find_cell(db: Session, map_id: int, scale: str, q: int, r: int) -> Optional[HexCell]:
    return (
        db.query(HexCell)
        .filter(HexCell.map_id == map_id, HexCell.scale == scale, HexCell.q == q, HexCell.r == r)
        .first()
    )


def _default_cell(map_id: int, scale: str, q: int, r: int) -> HexCellOut:
    return HexCellOut(id=0, map_id=map_id, scale=scale, q=q, r=r)


@router.put("/{map_id}/cells/{scale}/{q}/{r}", response_model=HexCellOut)
def upsert_cell(
    map_id: int,
    scale: CellScale,
    q: int,
    r: int,
    payload: HexCellUpsert,
    db: Session = Depends(get_db),
):
    get_map_or_404(db, map_id)
    data = payload.model_dump()
    for key in ("region_name", "biome", "notes_public", "notes_dm"):
        value = data[key]
        data[key] = value.strip() or None if isinstance(value, str) else None
    if data["encounter_table_id"] is not None:
        exists = db.query(EncounterTable.id).filter(EncounterTable.id == data["encounter_table_id"]).first()
        if not exists:
            raise HTTPException(status_code=404, detail="Таблица энкаунтеров не найдена")

    cell = _find_cell(db, map_id, scale, q, r)
    is_empty = (
        data["discovery_status"] == "unknown"
        and not data["has_road"]
        and all(data[f] is None for f in EDITABLE_FIELDS)
    )
    if is_empty:
        if cell:
            db.delete(cell)
            db.commit()
        return _default_cell(map_id, scale, q, r)

    if cell is None:
        cell = HexCell(map_id=map_id, scale=scale, q=q, r=r)
        db.add(cell)
    for key, value in data.items():
        setattr(cell, key, value)
    db.commit()
    db.refresh(cell)
    return cell


@router.post("/{map_id}/party/move", response_model=PartyMoveOut)
def move_party(map_id: int, payload: PartyMove, db: Session = Depends(get_db)):
    hex_map = get_map_or_404(db, map_id)
    hex_map.party_q6 = payload.party_q6
    hex_map.party_r6 = payload.party_r6
    if payload.travel_day is not None:
        hex_map.travel_day = payload.travel_day

    changed: Optional[HexCell] = None
    if payload.auto_explore:
        cell = _find_cell(db, map_id, "6m", payload.party_q6, payload.party_r6)
        if cell is None:
            cell = HexCell(
                map_id=map_id, scale="6m", q=payload.party_q6, r=payload.party_r6, discovery_status="explored"
            )
            db.add(cell)
            changed = cell
        elif cell.discovery_status in ("unknown", "rumored"):
            cell.discovery_status = "explored"
            changed = cell
    db.commit()
    db.refresh(hex_map)
    result = PartyMoveOut.model_validate(hex_map)
    if changed is not None:
        db.refresh(changed)
        result.cell = HexCellOut.model_validate(changed)
    return result


@router.delete("/{map_id}/cells/{scale}/{q}/{r}", response_model=HexCellOut)
def reset_cell(map_id: int, scale: CellScale, q: int, r: int, db: Session = Depends(get_db)):
    get_map_or_404(db, map_id)
    cell = _find_cell(db, map_id, scale, q, r)
    if cell:
        db.delete(cell)
        db.commit()
    return _default_cell(map_id, scale, q, r)


@router.post("/{map_id}/image", response_model=MapOut)
def upload_map_image(
    map_id: int,
    file: UploadFile = File(...),
    image_width: Optional[int] = Form(None),
    image_height: Optional[int] = Form(None),
    db: Session = Depends(get_db),
):
    hex_map = get_map_or_404(db, map_id)

    data = file.file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail=f"Файл больше {MAX_IMAGE_BYTES // (1024 * 1024)} МБ")
    detected = detect_image(data)
    if not detected:
        raise HTTPException(status_code=415, detail="Допустимы только PNG, JPG и WebP")
    ext, det_w, det_h = detected

    width = det_w or image_width
    height = det_h or image_height
    if not width or not height or not (1 <= width <= MAX_DIM and 1 <= height <= MAX_DIM):
        raise HTTPException(status_code=422, detail="Не удалось определить размеры изображения")

    MAPS_DIR.mkdir(parents=True, exist_ok=True)
    filename = f"{map_id}_{uuid.uuid4().hex}{ext}"
    (MAPS_DIR / filename).write_bytes(data)

    old_url = hex_map.image_url
    hex_map.image_url = f"{MAPS_URL_PREFIX}{filename}"
    hex_map.image_width = width
    hex_map.image_height = height
    db.commit()
    db.refresh(hex_map)
    remove_image_file(old_url)
    return hex_map
