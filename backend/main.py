import json
import os
from datetime import date, timedelta
from typing import List, Optional

from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.orm import Session, selectinload
from sqlalchemy.orm.attributes import flag_modified

import backend.models as models
import backend.schemas as schemas
import backend.services as services
from backend.database import get_db
from backend.encounter_router import router as encounter_router
from backend.map_router import MAPS_DIR, UPLOADS_ROOT, router as map_router

SORTABLE_ITEM_COLUMNS = {
    "id": models.Item.id,
    "name": models.Item.name,
    "category": models.Item.category,
    "sub_category": models.Item.sub_category,
    "rarity": models.Item.rarity,
    "base_price": models.Item.base_price,
}

MAX_IMPORT_BYTES = 5 * 1024 * 1024
MAX_IMPORT_ERRORS = 20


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


@app.get("/items/", tags=["Items"])
def get_items(
    page: int = 1,
    limit: int = 25,
    search: Optional[str] = None,
    category: Optional[str] = None,
    rarity: Optional[str] = None,
    sort_by: str = "name",
    sort_asc: bool = True,
    blacklisted_in_shop: Optional[int] = None,
    db: Session = Depends(get_db),
):
    safe_page = max(1, page)
    safe_limit = max(1, min(limit, 1000))

    query = db.query(models.Item)
    if search:
        query = query.filter(models.Item.name.ilike(f"%{search.strip()}%"))
    if category and category != "Все":
        query = query.filter(models.Item.category == category)
    if rarity and rarity != "Все":
        query = query.filter(models.Item.rarity == rarity)

    if blacklisted_in_shop is not None:
        # Только предметы из чёрного списка указанной лавки
        shop = db.query(models.Shop).filter(models.Shop.id == blacklisted_in_shop).first()
        if not shop:
            raise HTTPException(status_code=404, detail="Магазин не найден")
        query = query.filter(models.Item.id.in_(shop.blacklisted_items or []))

    total = query.count()

    sort_column = SORTABLE_ITEM_COLUMNS.get(sort_by, models.Item.name)
    # id вторым ключом: без него страницы с одинаковыми значениями могут пересекаться
    query = query.order_by(
        sort_column.asc() if sort_asc else sort_column.desc(), models.Item.id.asc()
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


@app.delete("/items/{item_id}", tags=["Items"])
def delete_catalog_item(item_id: int, db: Session = Depends(get_db)):
    item = db.query(models.Item).filter(models.Item.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Предмет не найден")

    # Блокируем все лавки в порядке id, чтобы не пересечься с их операциями
    shops = db.query(models.Shop).order_by(models.Shop.id).with_for_update().all()

    db.query(models.ShopInventory).filter(models.ShopInventory.item_id == item_id).delete()

    for shop in shops:
        blacklist = list(shop.blacklisted_items or [])
        if item_id in blacklist:
            blacklist.remove(item_id)
            shop.blacklisted_items = blacklist
            flag_modified(shop, "blacklisted_items")

    db.delete(item)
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

    existing_names = {name for (name,) in db.query(models.Item.name).all()}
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

        if item_data.name in existing_names:
            skipped_count += 1
            if len(errors) < MAX_IMPORT_ERRORS:
                errors.append(f"#{index}: дубликат по названию")
            continue

        db.add(models.Item(**item_data.model_dump()))
        existing_names.add(item_data.name)
        created_count += 1

    db.commit()
    return {"created": created_count, "skipped": skipped_count, "errors": errors}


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
def advance_shop_day(shop_id: int, db: Session = Depends(get_db)):
    shop = services.lock_shop(db, shop_id)

    services.save_shop_snapshot(shop_id=shop.id, db=db, max_depth=5)

    curr = services.normalize_date(shop.current_date) + timedelta(days=1)
    shop.current_date = curr

    services.simulate_npc_purchases(shop, db)

    if curr >= services.normalize_date(shop.next_supply_date):
        services.trigger_caravan_arrival(shop, db)

    services.process_pending_orders(shop, db)

    db.commit()
    db.refresh(shop)
    return services.get_shop_data(shop_id=shop.id, db=db)


@app.post("/shops/{shop_id}/prev-day", tags=["Shops"])
def prev_day(shop_id: int, db: Session = Depends(get_db)):
    shop = services.lock_shop(db, shop_id)

    return services.restore_shop_snapshot(shop, db)


@app.patch("/shops/{shop_id}/price-multiplier", tags=["Shops"])
def update_price_multiplier(
    shop_id: int,
    payload: schemas.ShopUpdatePrice,
    db: Session = Depends(get_db),
):
    shop = services.lock_shop(db, shop_id)

    old_multiplier = (
        float(shop.price_multiplier)
        if (shop.price_multiplier and shop.price_multiplier > 0)
        else 1.0
    )
    new_multiplier = max(0.1, float(payload.price_multiplier))
    shop.price_multiplier = new_multiplier

    current_items = (
        db.query(models.ShopInventory)
        .filter(models.ShopInventory.shop_id == shop_id)
        .all()
    )
    for inv in current_items:
        if inv.custom_name and inv.custom_name.startswith("[Заказ:"):
            continue
        if inv.base_price is None:
            inv.base_price = services.base_from_price(inv.price, old_multiplier)
        inv.price = services.price_from_base(inv.base_price, new_multiplier)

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

    existing = (
        db.query(models.ShopInventory)
        .filter(
            models.ShopInventory.shop_id == shop.id,
            models.ShopInventory.item_id == item.id,
            models.ShopInventory.custom_name.is_(None),
        )
        .first()
    )

    if existing and not payload.custom_name and not payload.custom_sub_category:
        existing.quantity += payload.quantity
        existing.price = final_price
        existing.base_price = base_price
    else:
        db.add(
            models.ShopInventory(
                shop_id=shop.id,
                item_id=item.id,
                target_date=shop.current_date,
                quantity=payload.quantity,
                price=final_price,
                base_price=base_price,
                custom_name=payload.custom_name,
                custom_sub_category=payload.custom_sub_category,
            )
        )

    name_display = payload.custom_name or item.name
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
        db.delete(inv)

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
    if payload.quantity is not None:
        if payload.quantity <= 0:
            db.delete(inv_item)
            db.commit()
            return {"detail": "Товар удален из витрины (количество 0)"}
        inv_item.quantity = payload.quantity

    db.commit()
    db.refresh(inv_item)
    return inv_item


@app.delete("/inventory/{inventory_id}", tags=["Inventory"])
def delete_inventory_item(inventory_id: int, db: Session = Depends(get_db)):
    shop, inv_item = lock_inventory(db, inventory_id)

    db.delete(inv_item)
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
    delivery = curr + timedelta(days=payload.days_to_deliver)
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

    order.status = "cancelled"
    db.commit()
    return {"status": "ok"}
