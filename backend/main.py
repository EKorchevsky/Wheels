import json
import os
from datetime import date, timedelta
from typing import Any, List, Optional

from fastapi import Body, Depends, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from sqlalchemy import case, or_, text
from sqlalchemy.orm import Session, selectinload
from sqlalchemy.orm.attributes import flag_modified

import backend.models as models
import backend.schemas as schemas
import backend.services as services
from backend.database import get_db
from backend.encounter_router import router as encounter_router
from backend.map_router import MAPS_DIR, UPLOADS_ROOT, router as map_router
from backend.transfer_router import router as transfer_router

SORTABLE_ITEM_COLUMNS = {
    "id": models.Item.id,
    "name": models.Item.name,
    "category": models.Item.category,
    "sub_category": models.Item.sub_category,
    # Редкость сортируем по порядку от Обычного к Легендарному, а не по алфавиту
    "rarity": case(
        {name: rank for rank, name in enumerate(schemas.ALLOWED_RARITIES)},
        value=models.Item.rarity,
        else_=len(schemas.ALLOWED_RARITIES),
    ),
    "base_price": models.Item.base_price,
}

MAX_IMPORT_BYTES = 5 * 1024 * 1024
MAX_IMPORT_ERRORS = 20
MAX_IMPORT_SPELLS = 10_000


# Схемой БД управляет Alembic: перед запуском выполните `alembic upgrade head`
app = FastAPI(title="DnD Shop Generator API")

cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(encounter_router)
app.include_router(map_router)
app.include_router(transfer_router)

MAPS_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(UPLOADS_ROOT)), name="uploads")


def validation_details(errors) -> list:
    # Без "input" и "ctx": значения вроде Infinity/NaN не сериализуются в JSON
    return [{key: err[key] for key in ("type", "loc", "msg")} for err in errors]


@app.exception_handler(RequestValidationError)
async def request_validation_handler(_request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": validation_details(exc.errors())})


# -------------------------------------------------------------------------
# Служебные маршруты (Health)
# -------------------------------------------------------------------------


@app.get("/health", tags=["System"])
def health_check(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {exc}")
    return {"status": "ok", "database": "ok"}


# -------------------------------------------------------------------------
# Маршруты: Каталог предметов (Items)
# -------------------------------------------------------------------------


@app.get("/items/meta/taxonomy", tags=["Items"])
def get_taxonomy():
    return {
        "categories": list(schemas.ITEM_TAXONOMY.keys()),
        "sub_categories": schemas.ITEM_TAXONOMY,
        "rarities": schemas.ALLOWED_RARITIES,
    }


def filtered_items(
    search: Optional[str] = None,
    category: Optional[str] = None,
    rarity: Optional[str] = None,
    categories: Optional[str] = None,
    rarities: Optional[str] = None,
    sub_categories: Optional[str] = None,
    is_template: Optional[bool] = None,
    is_consumable: Optional[bool] = None,
    is_enspelled: Optional[bool] = None,
    min_price: Optional[int] = None,
    max_price: Optional[int] = None,
    blacklisted_in_shop: Optional[int] = None,
    db: Session = Depends(get_db),
):
    """Общие фильтры списка каталога и массового удаления."""
    query = db.query(models.Item)
    if search:
        query = query.filter(models.Item.name.ilike(f"%{search.strip()}%"))
    if category and category != "Все":
        query = query.filter(models.Item.category == category)
    if rarity and rarity != "Все":
        query = query.filter(models.Item.rarity == rarity)

    # Мультивыбор: значения через запятую («Оружие,Броня»)
    def split_values(raw: Optional[str]) -> List[str]:
        return [part.strip() for part in (raw or "").split(",") if part.strip()]

    if values := split_values(categories):
        query = query.filter(models.Item.category.in_(values))
    if values := split_values(rarities):
        query = query.filter(models.Item.rarity.in_(values))
    if values := split_values(sub_categories):
        # У шаблонов подтипы хранятся списком через запятую — ищем вхождение любого
        query = query.filter(
            or_(
                models.Item.sub_category.in_(values),
                *(models.Item.sub_category.ilike(f"%{value}%") for value in values),
            )
        )
    if is_template is not None:
        query = query.filter(models.Item.is_template == is_template)
    if is_consumable is not None:
        query = query.filter(models.Item.is_consumable == is_consumable)
    if is_enspelled is not None:
        query = query.filter(models.Item.is_enspelled == is_enspelled)
    if min_price is not None:
        query = query.filter(models.Item.base_price >= min_price)
    if max_price is not None:
        query = query.filter(models.Item.base_price <= max_price)

    if blacklisted_in_shop is not None:
        # Только предметы из чёрного списка указанной лавки
        shop = db.query(models.Shop).filter(models.Shop.id == blacklisted_in_shop).first()
        if not shop:
            raise HTTPException(status_code=404, detail="Магазин не найден")
        query = query.filter(models.Item.id.in_(shop.blacklisted_items or []))
    return query


@app.get("/items/", tags=["Items"])
def get_items(
    page: int = 1,
    limit: int = 25,
    sort_by: str = "name",
    sort_asc: bool = True,
    query=Depends(filtered_items),
):
    safe_page = max(1, page)
    safe_limit = max(1, min(limit, 5000))

    total = query.count()

    sort_column = SORTABLE_ITEM_COLUMNS.get(sort_by, models.Item.name)
    # Название вторым ключом (внутри одной редкости/категории — по алфавиту), id третьим:
    # без него страницы с одинаковыми значениями могут пересекаться
    query = query.order_by(
        sort_column.asc() if sort_asc else sort_column.desc(),
        models.Item.name.asc(),
        models.Item.id.asc(),
    )

    offset = (safe_page - 1) * safe_limit
    items = query.offset(offset).limit(safe_limit).all()

    return {
        "items": items,
        "total": total,
        "page": safe_page,
        "limit": safe_limit,
        "total_pages": max(1, (total + safe_limit - 1) // safe_limit),
    }


@app.post("/items/refs", tags=["Items"])
def items_to_refs(ids: List[int] = Body(..., embed=True), db: Session = Depends(get_db)):
    """id предметов -> переносимые ссылки (имя, категория, редкость) для экспорта списков."""
    rows = db.query(models.Item).filter(models.Item.id.in_(ids)).all()
    by_id = {r.id: r for r in rows}
    return [
        {"name": by_id[i].name, "category": by_id[i].category, "rarity": by_id[i].rarity}
        for i in ids
        if i in by_id
    ]


@app.post("/items/resolve", tags=["Items"])
def resolve_item_refs(refs: List[dict] = Body(..., embed=True), db: Session = Depends(get_db)):
    """Ссылки (имя, категория, редкость) -> предметы каталога; точное совпадение важнее имени."""
    exact, by_name = {}, {}
    for item in db.query(models.Item).order_by(models.Item.id):
        exact.setdefault((item.name, item.category, item.rarity), item)
        by_name.setdefault(item.name, item)
    found, missing = [], []
    for ref in refs:
        name = ref.get("name") if isinstance(ref, dict) else None
        item = exact.get((name, ref.get("category"), ref.get("rarity"))) or by_name.get(name)
        if item is None:
            missing.append(str(name))
        else:
            found.append({"id": item.id, "name": item.name})
    return {"found": found, "missing": missing}


@app.post("/items/", tags=["Items"])
def create_item(item_data: schemas.ItemCreate, db: Session = Depends(get_db)):
    data = item_data.model_dump()
    item = models.Item(**data)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@app.patch("/items/{item_id}", tags=["Items"])
def update_catalog_item(
    item_id: int,
    payload: schemas.ItemUpdatePayload,
    db: Session = Depends(get_db),
):
    item = db.query(models.Item).filter(models.Item.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Предмет не найден")

    try:
        merged = schemas.merge_item_update(item, payload)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=validation_details(exc.errors()))

    # Пишем только присланные поля, в нормализованном виде
    for field in payload.model_fields_set:
        setattr(item, field, getattr(merged, field))
    # Валидатор мог обнулить или переформатировать подтип
    item.sub_category = merged.sub_category

    db.commit()
    db.refresh(item)
    return item


def purge_items(ids: List[int], db: Session) -> None:
    """Удаляет предметы вместе с товарами на полках и ссылками из настроек лавок.

    Спецзаказы на них каскадно удаляет сама база.
    """
    # Блокируем все лавки в порядке id, чтобы не пересечься с их операциями
    shops = db.query(models.Shop).order_by(models.Shop.id).with_for_update().all()
    gone = set(ids)

    db.query(models.ShopInventory).filter(models.ShopInventory.item_id.in_(ids)).delete(
        synchronize_session=False
    )

    for shop in shops:
        blacklist = list(shop.blacklisted_items or [])
        if gone & set(blacklist):
            shop.blacklisted_items = [i for i in blacklist if i not in gone]
        if gone & set(shop.whitelist or []):
            shop.whitelist = [i for i in shop.whitelist if i not in gone]
        if any(e["item_id"] in gone for e in (shop.base_shelf or [])):
            shop.base_shelf = [e for e in shop.base_shelf if e["item_id"] not in gone]

    db.query(models.Item).filter(models.Item.id.in_(ids)).delete(synchronize_session=False)


@app.delete("/items/", tags=["Items"])
def delete_catalog_items(query=Depends(filtered_items), db: Session = Depends(get_db)):
    """Массовое удаление по тем же фильтрам, что и список; без фильтров — всё."""
    ids = [i for (i,) in query.with_entities(models.Item.id).all()]
    purge_items(ids, db)
    db.commit()
    return {"deleted": len(ids)}


@app.delete("/items/{item_id}", tags=["Items"])
def delete_catalog_item(item_id: int, db: Session = Depends(get_db)):
    item = db.query(models.Item).filter(models.Item.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Предмет не найден")

    purge_items([item_id], db)
    db.commit()
    return {"status": "ok", "deleted_id": item_id}


@app.get("/items/export/json", tags=["Items"])
def export_items_json(db: Session = Depends(get_db)):
    items = db.query(models.Item).order_by(models.Item.id.asc()).all()
    return [
        {
            "name": item.name,
            "category": item.category,
            "sub_category": item.sub_category,
            "rarity": item.rarity,
            "is_consumable": item.is_consumable,
            "base_price": item.base_price,
            "is_template": item.is_template,
            "is_enspelled": item.is_enspelled,
            "enspelled_schools": item.enspelled_schools,
            "enspelled_levels": item.enspelled_levels,
            "source_url": item.source_url,
        }
        for item in items
    ]


@app.post("/items/import/json", tags=["Items"])
def import_items_json(file: UploadFile = File(...), db: Session = Depends(get_db)):
    content = file.file.read(MAX_IMPORT_BYTES + 1)
    if len(content) > MAX_IMPORT_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Файл больше {MAX_IMPORT_BYTES // (1024 * 1024)} МБ",
        )
    try:
        data = json.loads(content)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Ошибка чтения JSON: {exc}")

    if not isinstance(data, list):
        raise HTTPException(status_code=400, detail="JSON должен содержать список предметов")

    # Одноимённые предметы разной редкости или категории — не дубликаты
    existing_keys = set(
        db.query(models.Item.name, models.Item.category, models.Item.rarity).all()
    )
    created_count = 0
    skipped_count = 0
    errors: List[str] = []

    for index, raw in enumerate(data, start=1):
        try:
            item_data = schemas.ItemCreate.model_validate(raw)
        except ValidationError as exc:
            skipped_count += 1
            if len(errors) < MAX_IMPORT_ERRORS:
                first = exc.errors()[0]
                field = ".".join(str(part) for part in first["loc"]) or "запись"
                errors.append(f"#{index}: {field}: {first['msg']}")
            continue

        key = (item_data.name, item_data.category, item_data.rarity)
        if key in existing_keys:
            skipped_count += 1
            if len(errors) < MAX_IMPORT_ERRORS:
                errors.append(f"#{index}: дубликат (название, категория, редкость)")
            continue

        db.add(models.Item(**item_data.model_dump()))
        existing_keys.add(key)
        created_count += 1

    db.commit()
    return {"created": created_count, "skipped": skipped_count, "errors": errors}


# -------------------------------------------------------------------------
# Маршруты: Заклинания (Spells)
# -------------------------------------------------------------------------


def filtered_spells(
    db: Session, search: Optional[str], level: Optional[int], school: Optional[str]
):
    query = db.query(models.Spell)
    if search and search.strip():
        query = query.filter(models.Spell.name.ilike(f"%{search.strip()}%"))
    if level is not None:
        query = query.filter(models.Spell.level == level)
    if school and school != "Все":
        query = query.filter(models.Spell.school == schemas.normalize_school(school))
    return query


def get_spell_or_404(db: Session, spell_id: int) -> models.Spell:
    spell = db.query(models.Spell).filter(models.Spell.id == spell_id).first()
    if not spell:
        raise HTTPException(status_code=404, detail="Заклинание не найдено")
    return spell


@app.get("/spells/", response_model=List[schemas.SpellOut], tags=["Spells"])
def list_spells(
    search: Optional[str] = None,
    level: Optional[int] = Query(default=None, ge=0, le=9),
    school: Optional[str] = None,
    db: Session = Depends(get_db),
):
    query = filtered_spells(db, search, level, school)
    return query.order_by(models.Spell.level, models.Spell.name, models.Spell.id).all()


@app.post("/spells/", response_model=schemas.SpellOut, tags=["Spells"])
def create_spell(payload: schemas.SpellCreate, db: Session = Depends(get_db)):
    spell = models.Spell(**payload.model_dump())
    db.add(spell)
    db.commit()
    db.refresh(spell)
    return spell


@app.post("/spells/import", tags=["Spells"])
def import_spells(payload: Any = Body(...), db: Session = Depends(get_db)):
    data = payload.get("spell") if isinstance(payload, dict) else payload
    if not isinstance(data, list):
        raise HTTPException(
            status_code=400,
            detail='Ожидается список заклинаний или объект вида {"spell": [...]}',
        )
    if len(data) > MAX_IMPORT_SPELLS:
        raise HTTPException(status_code=413, detail=f"Больше {MAX_IMPORT_SPELLS} записей")

    # casefold в Python: lower() в SQLite не понимает кириллицу
    existing = {spell.name.casefold(): spell for spell in db.query(models.Spell).all()}
    created = updated = skipped = 0
    errors: List[str] = []

    for index, raw in enumerate(data, start=1):
        try:
            spell_data = schemas.SpellCreate.model_validate(services.spell_from_import(raw))
        except ValidationError as exc:
            skipped += 1
            if len(errors) < MAX_IMPORT_ERRORS:
                first = exc.errors()[0]
                field = ".".join(str(part) for part in first["loc"]) or "запись"
                errors.append(f"#{index}: {field}: {first['msg']}")
            continue

        spell = existing.get(spell_data.name.casefold())
        if spell is None:
            spell = models.Spell(**spell_data.model_dump())
            db.add(spell)
            existing[spell_data.name.casefold()] = spell
            created += 1
            continue

        # Пустые поля импорта не затирают заполненные
        changes = {
            key: value
            for key, value in spell_data.model_dump(exclude={"name"}).items()
            if value is not None and getattr(spell, key) != value
        }
        for key, value in changes.items():
            setattr(spell, key, value)
        if changes:
            updated += 1
        else:
            skipped += 1

    db.commit()
    return {"created": created, "updated": updated, "skipped": skipped, "errors": errors}


@app.put("/spells/{spell_id}", response_model=schemas.SpellOut, tags=["Spells"])
def update_spell(spell_id: int, payload: schemas.SpellCreate, db: Session = Depends(get_db)):
    spell = get_spell_or_404(db, spell_id)
    for key, value in payload.model_dump().items():
        setattr(spell, key, value)
    db.commit()
    db.refresh(spell)
    return spell


@app.delete("/spells/", tags=["Spells"])
def delete_spells(
    search: Optional[str] = None,
    level: Optional[int] = Query(default=None, ge=0, le=9),
    school: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """Массовое удаление по тем же фильтрам, что и список; без фильтров — всё."""
    deleted = filtered_spells(db, search, level, school).delete(synchronize_session=False)
    db.commit()
    return {"deleted": deleted}


@app.delete("/spells/{spell_id}", tags=["Spells"])
def delete_spell(spell_id: int, db: Session = Depends(get_db)):
    db.delete(get_spell_or_404(db, spell_id))
    db.commit()
    return {"status": "ok", "deleted_id": spell_id}


# -------------------------------------------------------------------------
# Маршруты: Магазины (Shops)
# -------------------------------------------------------------------------


@app.get("/shops/", response_model=List[schemas.ShopListOut], tags=["Shops"])
def list_shops(db: Session = Depends(get_db)):
    return db.query(models.Shop).order_by(models.Shop.id.desc()).all()


@app.post("/shops/", tags=["Shops"])
def create_shop(payload: schemas.ShopCreate, db: Session = Depends(get_db)):
    start = services.normalize_date(payload.start_date) if payload.start_date else date.today()
    slots = payload.total_slots
    interval = payload.supply_interval_days
    services.validate_item_ids(payload, db)

    new_shop = models.Shop(
        name=payload.name,
        city=payload.city,
        total_slots=slots,
        supply_interval_days=interval,
        consumable_ratio=payload.consumable_ratio,
        allowed_categories=payload.allowed_categories,
        price_multiplier=float(payload.price_multiplier),
        start_date=start,
        current_date=start,
        next_supply_date=start + timedelta(days=interval),
        blacklisted_items=list(payload.blacklisted_items),
        base_shelf=[entry.model_dump() for entry in payload.base_shelf],
        whitelist=list(payload.whitelist),
        price_limit=payload.price_limit,
        order_speed_multiplier=payload.order_speed_multiplier,
        rarity_weights=payload.rarity_weights,
    )
    db.add(new_shop)
    db.flush()

    db.add(
        models.ShopLog(
            shop_id=new_shop.id,
            date=start,
            message=f"Лавка '{new_shop.name}' открылась в городе {new_shop.city}.",
        )
    )

    services.trigger_caravan_arrival(
        new_shop, db, supply_interval_days=interval, target_slots=slots
    )

    db.commit()
    db.refresh(new_shop)
    return services.get_shop_data(shop_id=new_shop.id, db=db)


@app.get("/shops/{shop_id}", tags=["Shops"])
def get_shop(shop_id: int, db: Session = Depends(get_db)):
    return services.get_shop_data(shop_id, db)


@app.delete("/shops/{shop_id}", tags=["Shops"])
def delete_shop(shop_id: int, db: Session = Depends(get_db)):
    shop = services.lock_shop(db, shop_id)

    shop_name = shop.name
    db.delete(shop)
    db.commit()
    return {"detail": f"Магазин '{shop_name}' успешно удален"}


@app.put("/shops/{shop_id}/settings", tags=["Shops"])
def update_shop_settings(
    shop_id: int,
    payload: schemas.ShopSettings,
    db: Session = Depends(get_db),
):
    shop = services.lock_shop(db, shop_id)
    services.validate_item_ids(payload, db)

    shop.name = payload.name
    shop.city = payload.city
    shop.total_slots = payload.total_slots
    shop.consumable_ratio = payload.consumable_ratio
    shop.allowed_categories = payload.allowed_categories
    shop.blacklisted_items = list(payload.blacklisted_items)
    if payload.supply_interval_days != shop.supply_interval_days:
        shop.supply_interval_days = payload.supply_interval_days
        # Сокращённый интервал приближает уже назначенный караван
        shop.next_supply_date = min(
            services.normalize_date(shop.next_supply_date),
            services.normalize_date(shop.current_date)
            + timedelta(days=payload.supply_interval_days),
        )
    if payload.price_multiplier != shop.price_multiplier:
        services.apply_price_multiplier(shop, payload.price_multiplier, db)

    shop.base_shelf = [entry.model_dump() for entry in payload.base_shelf]
    shop.whitelist = list(payload.whitelist)
    shop.price_limit = payload.price_limit
    shop.order_speed_multiplier = payload.order_speed_multiplier
    shop.rarity_weights = payload.rarity_weights
    services.sync_base_shelf(shop, db)

    db.commit()
    return services.get_shop_data(shop_id=shop.id, db=db)


@app.post("/shops/{shop_id}/blacklist", tags=["Shops"])
def toggle_shop_blacklist(
    shop_id: int,
    payload: schemas.ToggleBlacklistPayload,
    db: Session = Depends(get_db),
):
    shop = services.lock_shop(db, shop_id)

    current_list = list(shop.blacklisted_items or [])
    if payload.item_id in current_list:
        current_list.remove(payload.item_id)
    else:
        current_list.append(payload.item_id)

    shop.blacklisted_items = current_list
    flag_modified(shop, "blacklisted_items")
    db.commit()
    return {"blacklisted_items": shop.blacklisted_items}


@app.post("/shops/{shop_id}/next-day", tags=["Shops"])
def advance_shop_day(
    shop_id: int,
    days: int = Query(1, ge=1, le=365),
    db: Session = Depends(get_db),
):
    shop = services.lock_shop(db, shop_id)

    # Один снимок на весь прыжок: «предыдущий день» откатывает его целиком
    services.save_shop_snapshot(shop_id=shop.id, db=db, max_depth=5)

    for _ in range(days):
        curr = services.normalize_date(shop.current_date) + timedelta(days=1)
        shop.current_date = curr

        services.simulate_npc_purchases(shop, db)

        caravan_arrived = curr >= services.normalize_date(shop.next_supply_date)
        if caravan_arrived:
            services.trigger_caravan_arrival(shop, db)

        services.process_pending_orders(shop, db)
        db.flush()

        if caravan_arrived:
            services.save_shop_snapshot(
                shop_id=shop.id,
                db=db,
                max_depth=services.CARAVAN_SNAPSHOT_DEPTH,
                kind=services.CARAVAN_SNAPSHOT_KIND,
            )

    db.commit()
    db.refresh(shop)
    return services.get_shop_data(shop_id=shop.id, db=db)


@app.post("/shops/{shop_id}/prev-day", tags=["Shops"])
def prev_day(shop_id: int, db: Session = Depends(get_db)):
    shop = services.lock_shop(db, shop_id)

    return services.restore_shop_snapshot(shop, db)


@app.post("/shops/{shop_id}/restore-caravan/{snapshot_id}", tags=["Shops"])
def restore_caravan(shop_id: int, snapshot_id: int, db: Session = Depends(get_db)):
    shop = services.lock_shop(db, shop_id)

    return services.restore_shop_snapshot(shop, db, snapshot_id=snapshot_id)


@app.patch("/shops/{shop_id}/price-multiplier", tags=["Shops"])
def update_price_multiplier(
    shop_id: int,
    payload: schemas.ShopUpdatePrice,
    db: Session = Depends(get_db),
):
    shop = services.lock_shop(db, shop_id)

    services.apply_price_multiplier(shop, max(0.1, float(payload.price_multiplier)), db)

    db.commit()
    db.refresh(shop)
    return services.get_shop_data(shop_id=shop.id, db=db)


# -------------------------------------------------------------------------
# Маршруты: Инвентарь витрины (ShopInventory)
# -------------------------------------------------------------------------


@app.post("/shops/{shop_id}/inventory/add", tags=["Inventory"])
def add_item_to_shop(
    shop_id: int,
    payload: schemas.AddShopItemPayload,
    db: Session = Depends(get_db),
):
    shop = services.lock_shop(db, shop_id)

    item = db.query(models.Item).filter(models.Item.id == payload.item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Предмет не найден в каталоге")

    if payload.custom_price is None:
        base_price = float(item.base_price)
        final_price = services.price_from_base(base_price, shop.price_multiplier)
    else:
        final_price = payload.custom_price
        base_price = services.base_from_price(final_price, shop.price_multiplier)

    custom_name, custom_sub_category = payload.custom_name, payload.custom_sub_category
    if not custom_name:
        custom_name, custom_sub_category = services.resolve_manual_item(
            item, custom_sub_category, db
        )

    existing = (
        db.query(models.ShopInventory)
        .filter(
            models.ShopInventory.shop_id == shop.id,
            models.ShopInventory.item_id == item.id,
            models.ShopInventory.custom_name == custom_name,
            models.ShopInventory.is_base_shelf.is_(False),
            models.ShopInventory.order_id.is_(None),
        )
        .first()
    )

    if (
        existing
        and not payload.custom_name
        and payload.custom_sub_category in (None, existing.custom_sub_category)
    ):
        existing.quantity += payload.quantity
        existing.price = final_price
        existing.base_price = base_price
        existing.is_pinned = True
    else:
        db.add(
            models.ShopInventory(
                shop_id=shop.id,
                item_id=item.id,
                target_date=shop.current_date,
                quantity=payload.quantity,
                price=final_price,
                base_price=base_price,
                custom_name=custom_name,
                custom_sub_category=custom_sub_category,
                is_pinned=True,
            )
        )

    name_display = custom_name or item.name
    db.add(
        models.ShopLog(
            shop_id=shop.id,
            date=shop.current_date,
            message=f"Полка пополнена: {name_display} (+{payload.quantity} шт.)",
        )
    )

    db.commit()
    return services.get_shop_data(shop_id=shop.id, db=db)


@app.post("/shops/{shop_id}/inventory/{inventory_id}/sell", tags=["Inventory"])
def sell_shop_item(shop_id: int, inventory_id: int, db: Session = Depends(get_db)):
    shop = services.lock_shop(db, shop_id)

    inv = (
        db.query(models.ShopInventory)
        .filter(
            models.ShopInventory.id == inventory_id,
            models.ShopInventory.shop_id == shop.id,
        )
        .first()
    )
    if not inv:
        raise HTTPException(status_code=404, detail="Товар не найден на витрине")

    item_name = inv.custom_name or (inv.item.name if inv.item else "Предмет")
    sold_price = inv.price
    inv.quantity -= 1

    log_msg = f"Продано игрокам: {item_name} (1 шт.) за {sold_price} зм"
    if inv.quantity <= 0:
        log_msg += " [Товар закончился]"
        services.remove_inventory_row(inv, db)
        services.sync_base_shelf(shop, db)

    db.add(
        models.ShopLog(
            shop_id=shop.id,
            date=shop.current_date,
            message=log_msg,
        )
    )

    db.commit()
    return services.get_shop_data(shop_id=shop.id, db=db)


def lock_inventory(db: Session, inventory_id: int):
    """Блокирует лавку товара и только после этого читает сам товар."""
    not_found = HTTPException(status_code=404, detail="Товар не найден на витрине")
    shop_id = (
        db.query(models.ShopInventory.shop_id)
        .filter(models.ShopInventory.id == inventory_id)
        .scalar()
    )
    if shop_id is None:
        raise not_found
    shop = services.lock_shop(db, shop_id)
    inv_item = (
        db.query(models.ShopInventory)
        .filter(models.ShopInventory.id == inventory_id)
        .first()
    )
    if not inv_item:
        raise not_found
    return shop, inv_item


@app.patch("/inventory/{inventory_id}", tags=["Inventory"])
def update_inventory_item(
    inventory_id: int,
    payload: schemas.InventoryUpdate,
    db: Session = Depends(get_db),
):
    shop, inv_item = lock_inventory(db, inventory_id)

    if payload.price is not None:
        inv_item.price = payload.price
        inv_item.base_price = services.base_from_price(payload.price, shop.price_multiplier)
    if payload.is_pinned is not None:
        inv_item.is_pinned = payload.is_pinned
    if payload.quantity is not None:
        if payload.quantity <= 0:
            services.remove_inventory_row(inv_item, db)
            services.sync_base_shelf(shop, db)
            db.commit()
            return {"detail": "Товар удален из витрины (количество 0)"}
        inv_item.quantity = payload.quantity

    db.commit()
    db.refresh(inv_item)
    return inv_item


@app.delete("/inventory/{inventory_id}", tags=["Inventory"])
def delete_inventory_item(inventory_id: int, db: Session = Depends(get_db)):
    shop, inv_item = lock_inventory(db, inventory_id)
    if inv_item.is_base_shelf:
        raise HTTPException(
            status_code=400,
            detail="Это товар базовой полки: уберите его в настройках лавки",
        )

    services.remove_inventory_row(inv_item, db)
    db.commit()
    return {"detail": "Товар убран с витрины"}


# -------------------------------------------------------------------------
# Маршруты: Спецзаказы (Special Orders)
# -------------------------------------------------------------------------


@app.get("/shops/{shop_id}/orders", tags=["Orders"])
def get_shop_orders(shop_id: int, db: Session = Depends(get_db)):
    orders = (
        db.query(models.SpecialOrder)
        .options(selectinload(models.SpecialOrder.item))
        .filter(
            models.SpecialOrder.shop_id == shop_id,
            models.SpecialOrder.status != "cancelled",
        )
        .order_by(models.SpecialOrder.delivery_date.asc())
        .all()
    )

    return [
        {
            "id": o.id,
            "item_name": o.item.name if o.item else "Неизвестно",
            "customer_name": o.customer_name,
            "order_date": str(o.order_date),
            "delivery_date": str(o.delivery_date),
            "price": o.price,
            "status": o.status,
        }
        for o in orders
    ]


@app.post("/shops/{shop_id}/orders", tags=["Orders"])
def create_special_order(
    shop_id: int,
    payload: schemas.CreateOrderPayload,
    db: Session = Depends(get_db),
):
    shop = services.lock_shop(db, shop_id)

    item = db.query(models.Item).filter(models.Item.id == payload.item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Предмет не найден")

    curr = services.normalize_date(shop.current_date)
    delivery = curr + timedelta(
        days=services.order_delivery_days(payload.days_to_deliver, shop.order_speed_multiplier)
    )
    price = (
        payload.custom_price
        if payload.custom_price is not None
        else max(1, int(round(item.base_price * (shop.price_multiplier or 1.0))))
    )

    order = models.SpecialOrder(
        shop_id=shop.id,
        item_id=item.id,
        customer_name=payload.customer_name,
        order_date=curr,
        delivery_date=delivery,
        price=price,
        status="pending",
    )
    db.add(order)
    db.add(
        models.ShopLog(
            shop_id=shop.id,
            date=curr,
            message=f"📝 Оформлен спецзаказ: {item.name} для {payload.customer_name} (доставка: {delivery})",
        )
    )
    db.commit()
    return {"status": "ok", "order_id": order.id}


@app.delete("/shops/{shop_id}/orders/{order_id}", tags=["Orders"])
def cancel_special_order(shop_id: int, order_id: int, db: Session = Depends(get_db)):
    services.lock_shop(db, shop_id)
    order = (
        db.query(models.SpecialOrder)
        .filter(
            models.SpecialOrder.id == order_id,
            models.SpecialOrder.shop_id == shop_id,
        )
        .first()
    )
    if not order or order.status == "cancelled":
        raise HTTPException(status_code=404, detail="Заказ не найден")

    if order.status == "ready":
        db.query(models.ShopInventory).filter(models.ShopInventory.order_id == order.id).delete()
    order.status = "cancelled"
    db.commit()
    return {"status": "ok"}
