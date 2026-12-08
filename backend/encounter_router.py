"""HTTP-маршруты конструктора энкаунтеров."""

import json
import threading
import time
from types import SimpleNamespace
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import String, cast, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

import backend.encounter_data as data
import backend.encounter_schemas as schemas
import backend.encounter_services as services
import backend.loot_service as loot_service
import backend.models as models
from backend.database import get_db

router = APIRouter()

# Кэш GET /monsters/filters: сборка читает все statblock, поэтому результат держим в памяти.
# Сбрасывается при импорте, создании и удалении монстров; отпечаток (число, max id) и TTL
# страхуют от изменений, сделанных другим процессом.
_FILTERS_TTL = 600.0
_filters_lock = threading.Lock()
_filters_cache: Optional[dict] = None
_filters_generation = 0


def invalidate_monster_filters() -> None:
    global _filters_cache, _filters_generation
    with _filters_lock:
        _filters_cache = None
        _filters_generation += 1


MONSTERS = ["Monsters"]
ENCOUNTERS = ["Encounters"]

_DIFFICULTY_RU = {
    "none": "Нулевая",
    "low": "Низкая",
    "moderate": "Средняя",
    "high": "Высокая",
    "beyond_high": "Выше высокой",
}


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
        services.table_level(table),
        entry.target_difficulty,
    )
    warnings = list(result["warnings"])
    if not entry.is_empty and not entry.monsters:
        warnings.append("В боевой строке нет монстров")
    if entry.is_empty and entry.monsters:
        warnings.append("Строка помечена пустой, но содержит монстров")
    target, average = entry.target_difficulty, result["difficulty"]["avg"]
    if target and entry.monsters and average != target:
        warnings.append(f"{_DIFFICULTY_RU.get(average, average)} сложность ({average}) "
            f"не совпадает с целевой ({target})")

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
        "warnings": list(dict.fromkeys(warnings)),
    }


def _table_summary(table: models.EncounterTable) -> dict:
    fields = (
        "id", "name", "table_type", "dice_formula", "environment", "party_size",
        "party_level", "tier", "notes", "created_at",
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
        "budget": services.party_budget(table.party_size, services.table_level(table)),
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
def import_monsters(files: List[UploadFile] = File(...), db: Session = Depends(get_db)):
    """Пакетный импорт: все файлы объединяются в один список, чтобы `_copy` работал между файлами."""
    records: list = []
    file_errors: List[str] = []
    processed = 0
    for upload in files:
        name = upload.filename or "(без имени)"
        try:
            payload = json.loads(upload.file.read().decode("utf-8-sig"))
        except (ValueError, UnicodeDecodeError) as exc:
            file_errors.append(f"{name}: невалидный JSON ({exc})")
            continue
        items = payload.get("monster") if isinstance(payload, dict) else payload
        if not isinstance(items, list):
            file_errors.append(f'{name}: ожидается {{"monster": [...]}} или массив')
            continue
        records.extend(items)
        processed += 1
    if processed == 0:
        raise HTTPException(status_code=400, detail="; ".join(file_errors) or "Файлы не переданы")
    result = services.import_monsters(db, records)
    result["files_processed"] = processed
    result["errors"] = file_errors + result["errors"]
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Параллельный импорт, повторите запрос")
    invalidate_monster_filters()
    return result


def _json_contains(column, value: str):
    """Поиск строки в JSON-массиве; одинаково работает на PostgreSQL и SQLite."""
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return func.coalesce(cast(column, String), "").like(f'%"{escaped}"%', escape="\\")


def _json_prefix(column, prefix: str):
    """Элемент JSON-массива, начинающийся с prefix."""
    escaped = prefix.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return func.coalesce(cast(column, String), "").like(f'%"{escaped}%', escape="\\")


def _environment_clauses(values: Optional[List[str]]) -> list:
    # Биомы вроде «planar, air» содержат запятую — по ней не режем, только повторяющиеся параметры
    envs = [n for e in (values or []) if (n := services.normalize_environment(e))]
    clauses = []
    for env in dict.fromkeys(envs):
        clauses.append(_json_contains(models.Monster.environment, env))
        if "," not in env:
            # «planar» отбирает все «planar, *»
            clauses.append(_json_prefix(models.Monster.environment, f"{env}, "))
    return clauses


def _tag_clauses(tags: List[str]) -> list:
    return [
        cond
        for t in tags
        for cond in (
            _json_contains(models.Monster.creature_tags, t),
            *[_json_contains(models.Monster.combat_tags[key], t) for key in data.FILTERABLE_TAG_KEYS],
        )
    ]


def _split(values: Optional[List[str]]) -> Optional[List[str]]:
    """Принимает и повторяющиеся параметры, и значения через запятую."""
    if not values:
        return None
    result = [part.strip() for value in values for part in value.split(",") if part.strip()]
    return result or None


@router.post(
    "/monsters/", response_model=schemas.MonsterFull, status_code=201, tags=MONSTERS
)
def create_monster(payload: schemas.MonsterCreate, db: Session = Depends(get_db)):
    try:
        monster = services.build_homebrew_monster(payload)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))
    db.add(monster)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Монстр «{monster.name}» ({monster.source}) уже существует",
        )
    invalidate_monster_filters()
    db.refresh(monster)
    return monster


@router.get("/monsters/", response_model=schemas.MonsterPage, tags=MONSTERS)
def list_monsters(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    search: Optional[str] = None,
    cr_min: Optional[float] = None,
    cr_max: Optional[float] = None,
    creature_type: Optional[List[str]] = Query(None),
    environment: Optional[List[str]] = Query(None),
    source: Optional[List[str]] = Query(None),
    is_legendary: Optional[bool] = None,
    has_spellcasting: Optional[bool] = None,
    can_fly: Optional[bool] = None,
    alignment: Optional[str] = None,
    tag: Optional[List[str]] = Query(None),
    sizes: Optional[List[str]] = Query(None),
    creature_tags: Optional[List[str]] = Query(None),
    conditions: Optional[List[str]] = Query(None),
    saves: Optional[List[str]] = Query(None),
    action_tags: Optional[List[str]] = Query(None),
    trait_tags: Optional[List[str]] = Query(None),
    misc_tags: Optional[List[str]] = Query(None),
    sense_tags: Optional[List[str]] = Query(None),
    movement_tags: Optional[List[str]] = Query(None),
    damage_immunities: Optional[List[str]] = Query(None),
    damage_resistances: Optional[List[str]] = Query(None),
    treasure: Optional[List[str]] = Query(None),
    has_lair: Optional[bool] = None,
    has_bonus_action: Optional[bool] = None,
    has_reaction: Optional[bool] = None,
    has_telepathy: Optional[bool] = None,
    exclude_types: Optional[List[str]] = Query(None),
    exclude_environments: Optional[List[str]] = Query(None),
    exclude_sources: Optional[List[str]] = Query(None),
    exclude_tags: Optional[List[str]] = Query(None),
    exclude_sizes: Optional[List[str]] = Query(None),
    exclude_creature_tags: Optional[List[str]] = Query(None),
    exclude_conditions: Optional[List[str]] = Query(None),
    exclude_saves: Optional[List[str]] = Query(None),
    exclude_action_tags: Optional[List[str]] = Query(None),
    exclude_trait_tags: Optional[List[str]] = Query(None),
    exclude_misc_tags: Optional[List[str]] = Query(None),
    exclude_sense_tags: Optional[List[str]] = Query(None),
    exclude_movement_tags: Optional[List[str]] = Query(None),
    exclude_damage_immunities: Optional[List[str]] = Query(None),
    exclude_damage_resistances: Optional[List[str]] = Query(None),
    exclude_treasure: Optional[List[str]] = Query(None),
    deduplicate: bool = True,
    is_named_npc: Optional[bool] = None,
    sort_by: Literal["name", "cr", "type", "size"] = "name",
    sort_dir: Literal["asc", "desc"] = "asc",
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
    # Внутри одного фильтра — ИЛИ, между фильтрами — И. Источник отбирается в SQL до дедупликации
    if types := _split(creature_type):
        query = query.filter(Monster.creature_type.in_([t.lower() for t in types]))
    if env_clauses := _environment_clauses(environment):
        query = query.filter(or_(*env_clauses))
    if excluded := _split(exclude_types):
        query = query.filter(Monster.creature_type.notin_([t.lower() for t in excluded]))
    if env_clauses := _environment_clauses(exclude_environments):
        query = query.filter(~or_(*env_clauses))
    if excluded := _split(exclude_sources):
        query = query.filter(Monster.source.notin_(excluded))
    if sources := _split(source):
        query = query.filter(Monster.source.in_(sources))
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
    if tags := _split(tag):
        query = query.filter(or_(*_tag_clauses(tags)))
    if excluded := _split(exclude_tags):
        query = query.filter(~or_(*_tag_clauses(excluded)))

    extended = SimpleNamespace(
        sizes=_split(sizes), creature_tags=_split(creature_tags), conditions=_split(conditions),
        saves=_split(saves), action_tags=_split(action_tags), trait_tags=_split(trait_tags),
        misc_tags=_split(misc_tags), sense_tags=_split(sense_tags),
        movement_tags=_split(movement_tags), damage_immunities=_split(damage_immunities),
        damage_resistances=_split(damage_resistances), treasure=_split(treasure),
        has_lair=has_lair, has_bonus_action=has_bonus_action,
        has_reaction=has_reaction, has_telepathy=has_telepathy,
        exclude_sizes=_split(exclude_sizes), exclude_creature_tags=_split(exclude_creature_tags),
        exclude_conditions=_split(exclude_conditions), exclude_saves=_split(exclude_saves),
        exclude_action_tags=_split(exclude_action_tags),
        exclude_trait_tags=_split(exclude_trait_tags), exclude_misc_tags=_split(exclude_misc_tags),
        exclude_sense_tags=_split(exclude_sense_tags),
        exclude_movement_tags=_split(exclude_movement_tags),
        exclude_damage_immunities=_split(exclude_damage_immunities),
        exclude_damage_resistances=_split(exclude_damage_resistances),
        exclude_treasure=_split(exclude_treasure),
    )
    ordered = query.order_by(Monster.name, Monster.id)
    use_extended = services.has_extended_filters(extended)
    if use_extended or is_named_npc is not None:
        # JSON внутри statblock проверяется в Python после SQL-отбора
        matcher = services.ExtendedMatcher(extended) if use_extended else None
        matched = [
            m for m in ordered.all()
            if (matcher is None or matcher(m))
            and (is_named_npc is None or m.is_named_npc == is_named_npc)
        ]
        if deduplicate:
            matched = services.deduplicate_monsters(matched)
        matched = services.sort_monsters(matched, sort_by, sort_dir)
        return {
            "items": matched[offset:offset + limit], "total": len(matched),
            "limit": limit, "offset": offset,
        }
    # Сортировка и дубли — по лёгким столбцам, полные записи грузятся только для страницы
    rows = ordered.with_entities(
        Monster.id, Monster.name, Monster.source, Monster.cr_numeric,
        Monster.creature_type, Monster.size,
    ).all()
    if deduplicate:
        rows = services.deduplicate_monsters(rows)
    rows = services.sort_monsters(rows, sort_by, sort_dir)
    page_ids = [r.id for r in rows[offset:offset + limit]]
    by_id = {m.id: m for m in db.query(Monster).filter(Monster.id.in_(page_ids)).all()}
    return {
        "items": [by_id[i] for i in page_ids], "total": len(rows),
        "limit": limit, "offset": offset,
    }


@router.get("/monsters/filters", response_model=schemas.MonsterFilters, tags=MONSTERS)
def monster_filters(db: Session = Depends(get_db)):
    global _filters_cache
    fingerprint = tuple(db.query(func.count(models.Monster.id), func.max(models.Monster.id)).one())
    now = time.monotonic()
    with _filters_lock:
        cached, generation = _filters_cache, _filters_generation
    if cached and cached["fingerprint"] == fingerprint and now - cached["at"] < _FILTERS_TTL:
        return cached["value"]
    value = _build_monster_filters(db)
    with _filters_lock:
        # Если за время сборки данные изменились, результат не кэшируем
        if generation == _filters_generation:
            _filters_cache = {"fingerprint": fingerprint, "at": now, "value": value}
    return value


def _build_monster_filters(db: Session) -> dict:
    Monster = models.Monster
    rows = db.query(Monster).all()
    sources, types, environments, tags = set(), set(), set(), set()
    sizes, creature_tags, treasure, movement = set(), set(), set(), set()
    damage_immunities, damage_resistances = set(), set()
    combat = {key: set() for key in (
        "conditions", "saves", "action_tags", "trait_tags", "misc_tags", "sense_tags",
    )}
    combat_keys = {
        "conditions": ("conditionInflict", "conditionInflictSpell"),
        "saves": ("savingThrowForced",),
        "action_tags": ("actionTags",),
        "trait_tags": ("traitTags",),
        "misc_tags": ("miscTags",),
        "sense_tags": ("senseTags",),
    }
    for m in rows:
        sources.add(m.source)
        types.add(m.creature_type)
        environments.update(m.environment or [])
        tags.update(m.creature_tags or [])
        for key in data.FILTERABLE_TAG_KEYS:
            tags.update(t for t in (m.combat_tags or {}).get(key, []) if isinstance(t, str))
        sizes.update(services.monster_sizes(m))
        creature_tags.update(services.monster_creature_tags(m))
        treasure.update(t for t in (m.treasure or []) if isinstance(t, str))
        movement.update(services.monster_movement(m))
        block = m.statblock or {}
        damage_immunities.update(services.extract_damage_types(block.get("immune")))
        damage_resistances.update(services.extract_damage_types(block.get("resist")))
        for name, keys in combat_keys.items():
            for key in keys:
                combat[name].update(
                    t for t in (m.combat_tags or {}).get(key, []) if isinstance(t, str)
                )
    order = {code: i for i, code in enumerate(data.SIZE_CODES)}
    return {
        "sources": sorted(sources),
        "creature_types": sorted(types),
        "environments": sorted(environments),
        "tags": sorted(tags),
        "sizes": sorted(sizes, key=lambda s: order.get(s, 99)),
        "creature_tags": sorted(creature_tags),
        "movement_tags": [t for t in data.MOVEMENT_TAGS if t in movement],
        "treasure": sorted(treasure),
        "damage_immunities": sorted(damage_immunities),
        "damage_resistances": sorted(damage_resistances),
        **{name: sorted(values) for name, values in combat.items() if name != "misc_tags"},
        # MLW/RNG — синонимы MW/RW: в опциях остаются только канонические коды
        "misc_tags": sorted({
            t.upper() for t in map(services.canonical_misc_tag, combat["misc_tags"]) if t
        }),
    }


@router.get("/monsters/{monster_id}", response_model=schemas.MonsterFull, tags=MONSTERS)
def get_monster(monster_id: int, db: Session = Depends(get_db)):
    return _get_monster(db, monster_id)


@router.delete("/monsters/{monster_id}", tags=MONSTERS)
def delete_monster(monster_id: int, force: bool = False, db: Session = Depends(get_db)):
    """Без force отказывает (409), если монстр стоит в таблицах; с force убирает его из строк."""
    monster = _get_monster(db, monster_id)
    links = db.query(models.EncounterEntryMonster).filter(
        models.EncounterEntryMonster.monster_id == monster_id
    )
    if not force:
        tables = (
            db.query(models.EncounterTable.id, models.EncounterTable.name)
            .join(models.EncounterEntry)
            .join(models.EncounterEntryMonster)
            .filter(models.EncounterEntryMonster.monster_id == monster_id)
            .distinct()
            .order_by(models.EncounterTable.name, models.EncounterTable.id)
            .all()
        )
        if tables:
            raise HTTPException(
                status_code=409,
                detail={
                    "message": "Монстр используется в таблицах энкаунтеров",
                    "tables": [t.name for t in tables],
                },
            )
    try:
        links.delete(synchronize_session=False)
        db.delete(monster)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Монстр используется и не может быть удалён")
    invalidate_monster_filters()
    return {"deleted": True}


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
    changes = payload.model_dump(exclude_unset=True)
    # Проверяем итоговый диапазон до применения изменений
    if changes.get("roll_min", entry.roll_min) > changes.get("roll_max", entry.roll_max):
        raise HTTPException(status_code=422, detail="roll_min не может быть больше roll_max")
    for field, value in changes.items():
        setattr(entry, field, value)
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
    "/encounters/tables/{table_id}/pool-preview",
    response_model=schemas.PoolPreview,
    tags=ENCOUNTERS,
)
def pool_preview(
    table_id: int,
    params: Optional[schemas.GenerationParams] = None,
    db: Session = Depends(get_db),
):
    table = _load_table(db, table_id)
    return services.pool_preview(db, table, params or schemas.GenerationParams())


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


@router.post("/encounters/loot/generate", response_model=schemas.LootResponse, tags=ENCOUNTERS)
def generate_loot(payload: schemas.LootRequest, db: Session = Depends(get_db)):
    return loot_service.generate_loot(db, payload)
