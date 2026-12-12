"""Экспорт и импорт разделов в JSON.

Связи между записями хранятся по названиям, а не по id: файл можно загрузить в другую базу.
Импорт только добавляет недостающее и ничего существующего не меняет.
"""

import base64
import binascii
import uuid
from datetime import date
from typing import Any, List, Literal, Optional

from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import backend.encounter_schemas as encounter_schemas
import backend.map_schemas as map_schemas
import backend.models as models
import backend.schemas as schemas
import backend.services as services
from backend.database import get_db
from backend.encounter_router import invalidate_monster_filters
from backend.map_router import MAPS_DIR, MAPS_URL_PREFIX, detect_image

router = APIRouter(prefix="/transfer", tags=["Transfer"])

Kind = Literal["monsters", "tables", "maps", "shops"]
MAX_RECORDS = 20_000


def columns(row, *skip: str) -> dict:
    return {
        c.name: getattr(row, c.name)
        for c in row.__table__.columns
        if c.name not in ("id", *skip)
    }


# -------------------------------------------------------------------------
# Бестиарий
# -------------------------------------------------------------------------


class MonsterRecord(BaseModel):
    name: str = Field(min_length=1)
    source: str = Field(min_length=1)
    page: Optional[int] = None
    cr: str
    cr_numeric: float
    xp: int
    xp_lair: Optional[int] = None
    creature_type: str
    creature_tags: list = []
    size: str = ""
    alignment: list = []
    ac: Optional[int] = None
    hp_avg: Optional[int] = None
    environment: list = []
    treasure: list = []
    group_name: Optional[str] = None
    is_legendary: bool = False
    has_lair: bool = False
    has_spellcasting: bool = False
    can_fly: bool = False
    can_swim: bool = False
    can_burrow: bool = False
    combat_tags: dict = {}
    statblock: dict = {}


def export_monsters(db: Session) -> list:
    return [columns(m) for m in db.query(models.Monster).order_by(models.Monster.id)]


def import_monsters(db: Session, records: list, warnings: List[str]) -> int:
    existing = set(db.query(models.Monster.name, models.Monster.source).all())
    created = 0
    for raw in records:
        record = MonsterRecord.model_validate(raw)
        key = (record.name, record.source)
        if key in existing:
            continue
        db.add(models.Monster(**record.model_dump()))
        existing.add(key)
        created += 1
    return created


# -------------------------------------------------------------------------
# Таблицы энкаунтеров
# -------------------------------------------------------------------------


def export_tables(db: Session) -> list:
    return [
        {
            **columns(table, "created_at"),
            "entries": [
                {
                    **columns(entry, "table_id"),
                    "monsters": [
                        {
                            "name": link.monster.name,
                            "source": link.monster.source,
                            "count_formula": link.count_formula,
                            "in_lair": link.in_lair,
                        }
                        for link in entry.monsters
                    ],
                }
                for entry in table.entries
            ],
        }
        for table in db.query(models.EncounterTable).order_by(models.EncounterTable.id)
    ]


def import_tables(db: Session, records: list, warnings: List[str]) -> int:
    existing = {name for (name,) in db.query(models.EncounterTable.name)}
    monsters = {
        (name, source): monster_id
        for monster_id, name, source in db.query(
            models.Monster.id, models.Monster.name, models.Monster.source
        )
    }
    created = 0
    for raw in records:
        head = encounter_schemas.TableCreate.model_validate(raw)
        if head.name in existing:
            continue
        table = models.EncounterTable(**head.model_dump())
        for raw_entry in raw.get("entries") or []:
            links = []
            for link in raw_entry.get("monsters") or []:
                monster_id = monsters.get((link.get("name"), link.get("source")))
                if monster_id is None:
                    warnings.append(f"{head.name}: нет монстра «{link.get('name')}»")
                    continue
                links.append({**link, "monster_id": monster_id})
            entry = encounter_schemas.EntryCreate.model_validate({**raw_entry, "monsters": links})
            table.entries.append(
                models.EncounterEntry(
                    **entry.model_dump(exclude={"monsters"}),
                    monsters=[
                        models.EncounterEntryMonster(**m.model_dump()) for m in entry.monsters
                    ],
                )
            )
        db.add(table)
        existing.add(head.name)
        created += 1
    return created


# -------------------------------------------------------------------------
# Карты
# -------------------------------------------------------------------------


class CellRecord(map_schemas.HexCellUpsert):
    scale: map_schemas.CellScale
    q: int
    r: int


class MapRecord(map_schemas.MapCreate):
    party_q6: Optional[int] = None
    party_r6: Optional[int] = None
    travel_day: int = 1
    ruleset_config: Optional[map_schemas.RulesetConfig] = None
    watch_state: Optional[map_schemas.WatchState] = None


def read_image(url: Optional[str]) -> Optional[str]:
    if not url or not url.startswith(MAPS_URL_PREFIX):
        return None
    path = MAPS_DIR / url[len(MAPS_URL_PREFIX):].rsplit("/", 1)[-1]
    return base64.b64encode(path.read_bytes()).decode() if path.is_file() else None


def export_maps(db: Session) -> list:
    table_names = dict(db.query(models.EncounterTable.id, models.EncounterTable.name))
    return [
        {
            **columns(hex_map, "created_at", "image_url"),
            "image": read_image(hex_map.image_url),
            "cells": [
                {
                    **columns(cell, "map_id", "encounter_table_id"),
                    "encounter_table": table_names.get(cell.encounter_table_id),
                }
                for cell in hex_map.cells
            ],
        }
        for hex_map in db.query(models.HexMap).order_by(models.HexMap.id)
    ]


def import_maps(db: Session, records: list, warnings: List[str]) -> int:
    existing = {name for (name,) in db.query(models.HexMap.name)}
    tables = dict(db.query(models.EncounterTable.name, models.EncounterTable.id))
    images = []  # пишем на диск только после проверки всего файла
    created = 0
    for raw in records:
        record = MapRecord.model_validate(raw)
        if record.name in existing:
            continue
        hex_map = models.HexMap(**record.model_dump())
        for raw_cell in raw.get("cells") or []:
            cell = CellRecord.model_validate({**raw_cell, "encounter_table_id": None})
            table_name = raw_cell.get("encounter_table")
            if table_name and table_name not in tables:
                warnings.append(f"{record.name}: нет таблицы «{table_name}»")
            hex_map.cells.append(
                models.HexCell(
                    **cell.model_dump(exclude={"encounter_table_id"}),
                    encounter_table_id=tables.get(table_name),
                )
            )
        if raw.get("image"):
            data = base64.b64decode(raw["image"], validate=True)
            detected = detect_image(data)
            if not detected:
                raise ValueError(f"{record.name}: изображение не PNG, JPG или WebP")
            filename = f"import_{uuid.uuid4().hex}{detected[0]}"
            hex_map.image_url = f"{MAPS_URL_PREFIX}{filename}"
            images.append((filename, data))
        db.add(hex_map)
        existing.add(record.name)
        created += 1
    db.flush()
    if images:
        MAPS_DIR.mkdir(parents=True, exist_ok=True)
        for filename, data in images:
            (MAPS_DIR / filename).write_bytes(data)
    return created


# -------------------------------------------------------------------------
# Лавки
# -------------------------------------------------------------------------


class InventoryRecord(BaseModel):
    target_date: date
    quantity: int = Field(ge=0, le=schemas.MAX_QUANTITY)
    price: int = Field(ge=0)
    base_price: Optional[float] = None
    custom_name: Optional[str] = None
    custom_sub_category: Optional[str] = None
    caravans_survived: int = 0
    is_base_shelf: bool = False
    is_pinned: bool = False


class OrderRecord(BaseModel):
    customer_name: str = "Партия"
    order_date: date
    delivery_date: date
    price: int = Field(ge=0)
    status: Literal["pending", "ready", "completed", "cancelled"] = "pending"


class LogRecord(BaseModel):
    date: date
    message: str


class ShopDates(BaseModel):
    start_date: date
    current_date: date
    next_supply_date: date


def export_shops(db: Session) -> list:
    refs = {
        item.id: {"name": item.name, "category": item.category, "rarity": item.rarity}
        for item in db.query(models.Item)
    }

    def listed(ids) -> list:
        return [refs[i] for i in ids or [] if i in refs]

    def inventory(shop) -> list:
        # Связь с заказом — номером в списке orders: id в другой базе будут иными
        order_refs = {
            o.id: n for n, o in enumerate(o for o in shop.special_orders if o.item_id in refs)
        }
        return [
            {
                **columns(row, "shop_id", "item_id", "order_id"),
                "item": refs[row.item_id],
                "order_ref": order_refs.get(row.order_id),
            }
            for row in shop.inventory
            if row.item_id in refs
        ]

    return [
        {
            **columns(shop, "base_shelf", "whitelist", "blacklisted_items"),
            "base_shelf": [
                {**e, "item": refs[e["item_id"]]}
                for e in shop.base_shelf or []
                if e["item_id"] in refs
            ],
            "whitelist": listed(shop.whitelist),
            "blacklisted_items": listed(shop.blacklisted_items),
            "inventory": inventory(shop),
            "orders": [
                {**columns(o, "shop_id", "item_id"), "item": refs[o.item_id]}
                for o in shop.special_orders
                if o.item_id in refs
            ],
            "logs": [columns(log, "shop_id") for log in sorted(shop.logs, key=lambda x: x.id)],
        }
        for shop in db.query(models.Shop).order_by(models.Shop.id)
    ]


def import_shops(db: Session, records: list, warnings: List[str]) -> int:
    exact, by_name = {}, {}
    for item in db.query(models.Item).order_by(models.Item.id):
        exact.setdefault((item.name, item.category, item.rarity), item.id)
        by_name.setdefault(item.name, item.id)

    def find(ref: dict, shop_name: str) -> Optional[int]:
        key = (ref.get("name"), ref.get("category"), ref.get("rarity"))
        item_id = exact.get(key) or by_name.get(ref.get("name"))
        if item_id is None:
            warnings.append(f"{shop_name}: нет предмета «{ref.get('name')}»")
        return item_id

    def with_ids(rows: list, shop_name: str):
        for row in rows or []:
            item_id = find(row["item"], shop_name)
            if item_id is not None:
                yield item_id, row

    existing = set(db.query(models.Shop.name, models.Shop.city).all())
    created = 0
    for raw in records:
        name = raw.get("name")
        if (name, raw.get("city")) in existing:
            continue
        shelf = {i: {**row, "item_id": i} for i, row in with_ids(raw.get("base_shelf"), name)}
        settings = schemas.ShopSettings.model_validate(
            {
                **raw,
                "base_shelf": list(shelf.values()),
                "whitelist": [i for r in raw.get("whitelist") or [] if (i := find(r, name))],
                "blacklisted_items": [
                    i for r in raw.get("blacklisted_items") or [] if (i := find(r, name))
                ],
            }
        )
        # Пустой белый список снял бы все ограничения лавки
        if raw.get("whitelist") and not settings.whitelist:
            raise ValueError(f"{name}: нет ни одного предмета из белого списка")
        shop = models.Shop(
            **settings.model_dump(), **ShopDates.model_validate(raw).model_dump()
        )
        # Ключ — позиция заказа в файле: на неё ссылается order_ref товара
        orders = {}
        for position, row in enumerate(raw.get("orders") or []):
            item_id = find(row["item"], name)
            if item_id is not None:
                orders[position] = models.SpecialOrder(
                    item_id=item_id, **OrderRecord.model_validate(row).model_dump()
                )
        shop.special_orders = list(orders.values())
        shop.inventory = [
            models.ShopInventory(
                item_id=i,
                order=orders.get(row.get("order_ref")),
                **InventoryRecord.model_validate(row).model_dump(),
            )
            for i, row in with_ids(raw.get("inventory"), name)
        ]
        shop.logs = [
            models.ShopLog(**LogRecord.model_validate(row).model_dump())
            for row in raw.get("logs") or []
        ]
        db.add(shop)
        db.flush()
        services.link_legacy_order_rows(shop.id, db)
        existing.add((shop.name, shop.city))
        created += 1
    return created


# -------------------------------------------------------------------------
# Маршруты
# -------------------------------------------------------------------------

HANDLERS = {
    "monsters": (export_monsters, import_monsters),
    "tables": (export_tables, import_tables),
    "maps": (export_maps, import_maps),
    "shops": (export_shops, import_shops),
}


@router.get("/{kind}")
def export_section(kind: Kind, db: Session = Depends(get_db)):
    return {"format": f"wheels.{kind}", "version": 1, "data": HANDLERS[kind][0](db)}


@router.post("/{kind}")
def import_section(kind: Kind, payload: Any = Body(...), db: Session = Depends(get_db)):
    if not isinstance(payload, dict) or payload.get("format") != f"wheels.{kind}":
        raise HTTPException(status_code=400, detail="Это не файл экспорта этого раздела")
    records = payload.get("data")
    if not isinstance(records, list) or len(records) > MAX_RECORDS:
        raise HTTPException(status_code=400, detail="Повреждённый или слишком большой файл")

    warnings: List[str] = []
    try:
        created = HANDLERS[kind][1](db, records, warnings)
        db.commit()
    except ValidationError as exc:
        db.rollback()
        first = exc.errors()[0]
        field = ".".join(str(part) for part in first["loc"])
        raise HTTPException(status_code=422, detail=f"{field}: {first['msg']}")
    except (AttributeError, KeyError, TypeError, ValueError, binascii.Error, IntegrityError) as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=f"Ошибка в файле: {exc}")
    if kind == "monsters":
        invalidate_monster_filters()
    return {
        "created": created,
        "skipped": len(records) - created,
        "warnings": list(dict.fromkeys(warnings))[:20],
    }
