"""HTTP-маршруты конструктора энкаунтеров."""

from typing import Any, List, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import String, cast, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

import backend.encounter_data as data
import backend.encounter_schemas as schemas
import backend.encounter_services as services
import backend.models as models
from backend.database import get_db

router = APIRouter()

MONSTERS = ["Monsters"]
ENCOUNTERS = ["Encounters"]


# -------------------------------------------------------------------------
# Вспомогательные функции
# -------------------------------------------------------------------------


def _load_table(db: Session, table_id: int, lock: bool = False) -> models.EncounterTable:
    query = db.query(models.EncounterTable).filter(models.EncounterTable.id == table_id)
    if lock:
        # Изменения строк одной таблицы выполняются по очереди
        query = query.with_for_update()
    table = (
        query.options(
            selectinload(models.EncounterTable.entries)
            .selectinload(models.EncounterEntry.monsters)
            .selectinload(models.EncounterEntryMonster.monster)
        )
        .populate_existing()
        .first()
    )
    if not table:
        raise HTTPException(status_code=404, detail="Таблица не найдена")
    return table


def _load_entry(db: Session, entry_id: int) -> models.EncounterEntry:
    """Блокирует таблицу строки и только после этого читает строку."""
    not_found = HTTPException(status_code=404, detail="Строка не найдена")
    table_id = (
        db.query(models.EncounterEntry.table_id)
        .filter(models.EncounterEntry.id == entry_id)
        .scalar()
    )
    if table_id is None:
        raise not_found
    table = _load_table(db, table_id, lock=True)
    entry = next((e for e in table.entries if e.id == entry_id), None)
    if not entry:
        raise not_found
    return entry


def _load_entry_monster(db: Session, link_id: int) -> models.EncounterEntryMonster:
    not_found = HTTPException(status_code=404, detail="Монстр в строке не найден")
    entry_id = (
        db.query(models.EncounterEntryMonster.entry_id)
        .filter(models.EncounterEntryMonster.id == link_id)
        .scalar()
    )
    if entry_id is None:
        raise not_found
    link = next((m for m in _load_entry(db, entry_id).monsters if m.id == link_id), None)
    if not link:
        raise not_found
    return link


def _get_monster(db: Session, monster_id: int) -> models.Monster:
    monster = db.get(models.Monster, monster_id)
    if not monster:
        raise HTTPException(status_code=404, detail=f"Монстр {monster_id} не найден")
    return monster


def _entry_out(entry: models.EncounterEntry, table: models.EncounterTable) -> dict:
    result = services.evaluate(
        [(m.monster, m.count_formula, m.in_lair) for m in entry.monsters],
        table.party_size,
        table.party_level,
    )
    warnings = result["warnings"]
    if not entry.is_empty and not entry.monsters:
        warnings.append("В боевой строке нет монстров")
    if entry.is_empty and entry.monsters:
        warnings.append("Строка помечена пустой, но содержит монстров")
    target, average = entry.target_difficulty, result["difficulty"]["avg"]
    if target and entry.monsters and average != target:
        warnings.append(f"Средняя сложность ({average}) не совпадает с целевой ({target})")

    fields = (
        "id", "table_id", "roll_min", "roll_max", "title", "is_empty", "is_locked",
        "target_difficulty", "condition_tag", "notes",
    )
    return {
        **{name: getattr(entry, name) for name in fields},
        "situations": entry.situations or [],
        "monsters": [
            {
                "id": m.id,
                "monster_id": m.monster_id,
                "count_formula": m.count_formula,
                "in_lair": m.in_lair,
                "monster": m.monster,
            }
            for m in entry.monsters
        ],
        "xp": result["xp"],
        "difficulty": result["difficulty"],
        "warnings": warnings,
    }


def _table_summary(table: models.EncounterTable) -> dict:
    fields = (
        "id", "name", "table_type", "dice_formula", "environment", "party_size",
        "party_level", "notes", "created_at",
    )
    return {**{name: getattr(table, name) for name in fields}, "entry_count": len(table.entries)}


def _table_warnings(table: models.EncounterTable) -> List[str]:
    if table.dice_formula == "single" or not table.entries:
        return []
    dice = services.parse_dice(table.dice_formula)
    covered: dict = {}
    for entry in table.entries:
        for number in range(entry.roll_min, entry.roll_max + 1):
            covered[number] = covered.get(number, 0) + 1
    expected = set(range(dice.min, dice.max + 1))
    checks = (
        ("Нет строк для результатов", expected - set(covered)),
        ("Диапазоны пересекаются на", {n for n, count in covered.items() if count > 1}),
        (f"Вне кости {table.dice_formula}", set(covered) - expected),
    )
    return [f"{text}: {', '.join(map(str, sorted(nums)))}" for text, nums in checks if nums]


def _table_out(table: models.EncounterTable) -> dict:
    return {
        **_table_summary(table),
        "budget": services.party_budget(table.party_size, table.party_level),
        "entries": [_entry_out(entry, table) for entry in table.entries],
        "warnings": _table_warnings(table),
    }


def _entry_response(db: Session, entry_id: int) -> dict:
    entry = _load_entry(db, entry_id)
    return _entry_out(entry, entry.table)


# -------------------------------------------------------------------------
# Монстры
# -------------------------------------------------------------------------


@router.post("/monsters/import", response_model=schemas.ImportResult, tags=MONSTERS)
def import_monsters(payload: Any = Body(...), db: Session = Depends(get_db)):
    records = payload.get("monster") if isinstance(payload, dict) else payload
    if not isinstance(records, list):
        raise HTTPException(status_code=400, detail='Ожидается {"monster": [...]} или массив')
    result = services.import_monsters(db, records)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Параллельный импорт, повторите запрос")
    return result


def _json_contains(column, value: str):
    """Поиск строки в JSON-массиве; одинаково работает на PostgreSQL и SQLite."""
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return cast(column, String).like(f'%"{escaped}"%', escape="\\")


@router.get("/monsters/", response_model=schemas.MonsterPage, tags=MONSTERS)
def list_monsters(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    search: Optional[str] = None,
    cr_min: Optional[float] = None,
    cr_max: Optional[float] = None,
    creature_type: Optional[str] = None,
    environment: Optional[str] = None,
    source: Optional[str] = None,
    is_legendary: Optional[bool] = None,
    has_spellcasting: Optional[bool] = None,
    can_fly: Optional[bool] = None,
    alignment: Optional[str] = None,
    tag: Optional[str] = None,
    db: Session = Depends(get_db),
):
    Monster = models.Monster
    query = db.query(Monster)
    if search and search.strip():
        query = query.filter(Monster.name.icontains(search.strip(), autoescape=True))
    if cr_min is not None:
        query = query.filter(Monster.cr_numeric >= cr_min)
    if cr_max is not None:
        query = query.filter(Monster.cr_numeric <= cr_max)
    if creature_type:
        query = query.filter(Monster.creature_type == creature_type.lower())
    if environment:
        value = services.normalize_environment(environment)
        query = query.filter(_json_contains(Monster.environment, value))
    if source:
        query = query.filter(Monster.source == source)
    for column, flag in (
        (Monster.is_legendary, is_legendary),
        (Monster.has_spellcasting, has_spellcasting),
        (Monster.can_fly, can_fly),
    ):
        if flag is not None:
            query = query.filter(column.is_(flag))
    if alignment:
        # "CE" — оба кода сразу, "E" — один
        code = alignment.strip().upper()
        letters = code if len(code) <= 2 else [code]
        for letter in letters:
            query = query.filter(_json_contains(Monster.alignment, letter))
    if tag:
        query = query.filter(
            or_(
                _json_contains(Monster.creature_tags, tag),
                *[_json_contains(Monster.combat_tags[key], tag) for key in data.FILTERABLE_TAG_KEYS],
            )
        )

    total = query.count()
    items = query.order_by(Monster.name, Monster.id).offset(offset).limit(limit).all()
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@router.get("/monsters/filters", response_model=schemas.MonsterFilters, tags=MONSTERS)
def monster_filters(db: Session = Depends(get_db)):
    Monster = models.Monster
    rows = db.query(
        Monster.source, Monster.creature_type, Monster.environment,
        Monster.creature_tags, Monster.combat_tags,
    ).all()
    sources, types, environments, tags = set(), set(), set(), set()
    for source, creature_type, environment, creature_tags, combat_tags in rows:
        sources.add(source)
        types.add(creature_type)
        environments.update(environment or [])
        tags.update(creature_tags or [])
        for key in data.FILTERABLE_TAG_KEYS:
            tags.update(t for t in (combat_tags or {}).get(key, []) if isinstance(t, str))
    return {
        "sources": sorted(sources),
        "creature_types": sorted(types),
        "environments": sorted(environments),
        "tags": sorted(tags),
    }


@router.get("/monsters/{monster_id}", response_model=schemas.MonsterFull, tags=MONSTERS)
def get_monster(monster_id: int, db: Session = Depends(get_db)):
    return _get_monster(db, monster_id)


# -------------------------------------------------------------------------
# Таблицы
# -------------------------------------------------------------------------


@router.get("/encounters/tables", response_model=List[schemas.TableSummary], tags=ENCOUNTERS)
def list_tables(db: Session = Depends(get_db)):
    tables = (
        db.query(models.EncounterTable)
        .options(selectinload(models.EncounterTable.entries))
        .order_by(models.EncounterTable.id.desc())
        .all()
    )
    return [_table_summary(table) for table in tables]


@router.post(
    "/encounters/tables", response_model=schemas.TableOut, status_code=201, tags=ENCOUNTERS
)
def create_table(payload: schemas.TableCreate, db: Session = Depends(get_db)):
    table = models.EncounterTable(**payload.model_dump())
    db.add(table)
    db.commit()
    return _table_out(_load_table(db, table.id))


@router.get("/encounters/tables/{table_id}", response_model=schemas.TableOut, tags=ENCOUNTERS)
def get_table(table_id: int, db: Session = Depends(get_db)):
    return _table_out(_load_table(db, table_id))


@router.patch("/encounters/tables/{table_id}", response_model=schemas.TableOut, tags=ENCOUNTERS)
def update_table(table_id: int, payload: schemas.TableUpdate, db: Session = Depends(get_db)):
    table = _load_table(db, table_id, lock=True)
    changes = payload.model_dump(exclude_unset=True)
    for field, value in changes.items():
        setattr(table, field, value)
    if "table_type" in changes:
        table.dice_formula = data.TABLE_DICE[table.table_type]
    db.commit()
    return _table_out(_load_table(db, table_id))


@router.delete("/encounters/tables/{table_id}", tags=ENCOUNTERS)
def delete_table(table_id: int, db: Session = Depends(get_db)):
    db.delete(_load_table(db, table_id, lock=True))
    db.commit()
    return {"status": "ok", "deleted_id": table_id}


# -------------------------------------------------------------------------
# Строки и монстры в строках
# -------------------------------------------------------------------------


@router.post(
    "/encounters/tables/{table_id}/entries",
    response_model=schemas.EntryOut,
    status_code=201,
    tags=ENCOUNTERS,
)
def create_entry(table_id: int, payload: schemas.EntryCreate, db: Session = Depends(get_db)):
    table = _load_table(db, table_id, lock=True)
    entry = models.EncounterEntry(**payload.model_dump(exclude={"monsters"}))
    for item in payload.monsters:
        _get_monster(db, item.monster_id)
        entry.monsters.append(models.EncounterEntryMonster(**item.model_dump()))
    table.entries.append(entry)
    db.commit()
    return _entry_response(db, entry.id)


@router.patch("/encounters/entries/{entry_id}", response_model=schemas.EntryOut, tags=ENCOUNTERS)
def update_entry(entry_id: int, payload: schemas.EntryUpdate, db: Session = Depends(get_db)):
    entry = _load_entry(db, entry_id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(entry, field, value)
    if entry.roll_min > entry.roll_max:
        raise HTTPException(status_code=422, detail="roll_min не может быть больше roll_max")
    db.commit()
    return _entry_response(db, entry_id)


@router.delete("/encounters/entries/{entry_id}", tags=ENCOUNTERS)
def delete_entry(entry_id: int, db: Session = Depends(get_db)):
    db.delete(_load_entry(db, entry_id))
    db.commit()
    return {"status": "ok", "deleted_id": entry_id}


@router.post(
    "/encounters/entries/{entry_id}/monsters",
    response_model=schemas.EntryOut,
    status_code=201,
    tags=ENCOUNTERS,
)
def add_entry_monster(
    entry_id: int, payload: schemas.EntryMonsterCreate, db: Session = Depends(get_db)
):
    entry = _load_entry(db, entry_id)
    _get_monster(db, payload.monster_id)
    entry.monsters.append(models.EncounterEntryMonster(**payload.model_dump()))
    entry.is_empty = False
    db.commit()
    return _entry_response(db, entry_id)


@router.patch(
    "/encounters/entry-monsters/{link_id}", response_model=schemas.EntryOut, tags=ENCOUNTERS
)
def update_entry_monster(
    link_id: int, payload: schemas.EntryMonsterUpdate, db: Session = Depends(get_db)
):
    link = _load_entry_monster(db, link_id)
    changes = payload.model_dump(exclude_unset=True)
    if "monster_id" in changes:
        _get_monster(db, changes["monster_id"])
    for field, value in changes.items():
        setattr(link, field, value)
    entry_id = link.entry_id
    db.commit()
    return _entry_response(db, entry_id)


@router.delete(
    "/encounters/entry-monsters/{link_id}", response_model=schemas.EntryOut, tags=ENCOUNTERS
)
def delete_entry_monster(link_id: int, db: Session = Depends(get_db)):
    link = _load_entry_monster(db, link_id)
    entry_id = link.entry_id
    db.delete(link)
    db.commit()
    return _entry_response(db, entry_id)


# -------------------------------------------------------------------------
# Генерация, бросок, оценка
# -------------------------------------------------------------------------


@router.post(
    "/encounters/tables/{table_id}/autofill",
    response_model=schemas.AutofillResult,
    tags=ENCOUNTERS,
)
def autofill(
    table_id: int,
    params: Optional[schemas.GenerationParams] = None,
    db: Session = Depends(get_db),
):
    table = _load_table(db, table_id, lock=True)
    warnings = services.autofill_table(db, table, params or schemas.GenerationParams())
    db.commit()
    return {"table": _table_out(_load_table(db, table_id)), "warnings": warnings}


@router.post(
    "/encounters/entries/{entry_id}/reroll",
    response_model=schemas.RerollResult,
    tags=ENCOUNTERS,
)
def reroll(
    entry_id: int,
    params: Optional[schemas.GenerationParams] = None,
    db: Session = Depends(get_db),
):
    entry = _load_entry(db, entry_id)
    if entry.is_locked:
        raise HTTPException(status_code=409, detail="Строка заблокирована")
    try:
        warnings = services.reroll_entry(db, entry, params or schemas.GenerationParams())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    db.commit()
    return {"entry": _entry_response(db, entry_id), "warnings": warnings}


@router.post(
    "/encounters/tables/{table_id}/roll", response_model=schemas.RollResult, tags=ENCOUNTERS
)
def roll(
    table_id: int,
    params: Optional[schemas.RollParams] = None,
    db: Session = Depends(get_db),
):
    table = _load_table(db, table_id)
    try:
        return services.roll_table(table, (params or schemas.RollParams()).attitude_preset)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))


@router.post("/encounters/evaluate", response_model=schemas.EvaluateResult, tags=ENCOUNTERS)
def evaluate(payload: schemas.EvaluateRequest, db: Session = Depends(get_db)):
    items = [
        (_get_monster(db, item.monster_id), item.count_formula, item.in_lair)
        for item in payload.monsters
    ]
    return services.evaluate(items, payload.party_size, payload.party_level)
