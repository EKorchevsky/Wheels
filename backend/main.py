import json
import random
from datetime import date, datetime, timedelta
from typing import List, Optional

from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from backend.database import Base, engine, get_db
import backend.models as models
import backend.schemas as schemas

Base.metadata.create_all(bind=engine)

app = FastAPI(title="DnD Shop Generator API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://192.168.1.68:3000",
        "https://wheel.net.in.eu.org",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# -------------------------------------------------------------------------
# Pydantic-схемы для запросов
# -------------------------------------------------------------------------

class ItemUpdatePayload(BaseModel):
    name: Optional[str] = None
    source_url: Optional[str] = None
    category: Optional[str] = None
    sub_category: Optional[str] = None
    rarity: Optional[str] = None
    base_price: Optional[int] = None
    is_consumable: Optional[bool] = None
    is_template: Optional[bool] = None

class CreateOrderPayload(BaseModel):
    item_id: int
    customer_name: str = "Партия"
    days_to_deliver: int = 7
    custom_price: Optional[int] = None

class AddShopItemPayload(BaseModel):
    item_id: int
    quantity: int = 1
    custom_price: Optional[int] = None
    custom_name: Optional[str] = None
    custom_sub_category: Optional[str] = None
class ToggleBlacklistPayload(BaseModel):
    item_id: int
# -------------------------------------------------------------------------
# Вспомогательные функции (Бизнес-логика)
# -------------------------------------------------------------------------

def normalize_date(val) -> date:
    if isinstance(val, str):
        return datetime.strptime(val, "%Y-%m-%d").date()
    return val

def get_shop_data(shop_id: int, db: Session):
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        raise HTTPException(status_code=404, detail="Магазин не найден")

    inv_records = (
        db.query(models.ShopInventory)
        .filter(models.ShopInventory.shop_id == shop.id)
        .all()
    )

    items_data = []
    for inv in inv_records:
        item = inv.item
        if not item:
            continue
        items_data.append({
            "inventory_id": inv.id,
            "item_id": item.id,
            "name": inv.custom_name or item.name,
            "category": item.category,                              # <-- Категория ВСЕГДА из Item
            "sub_category": inv.custom_sub_category or item.sub_category,  # <-- Подтип берем из inv или item
            "rarity": item.rarity,
            "price": inv.price,
            "quantity": inv.quantity,
            "is_consumable": item.is_consumable,
            "is_template": item.is_template,
            "source_url": item.source_url,
        })
    
    logs_data = [
        {"id": log.id, "date": str(log.date), "message": log.message}
        for log in sorted(shop.logs, key=lambda l: l.id, reverse=True)
    ]

    return {
        "id": shop.id,
        "name": shop.name,
        "city": shop.city,
        "price_multiplier": float(shop.price_multiplier or 1.0),
        "start_date": str(shop.start_date),
        "current_date": str(shop.current_date),
        "next_supply_date": str(shop.next_supply_date),
        "blacklisted_items": shop.blacklisted_items or [],
        "items": items_data,
        "logs": logs_data,
    }

def roll_rarity() -> str:
    r = random.randint(1, 2445)
    if r <= 2000:
        return "Обычный"
    elif r <= 2400:
        return "Необычный"
    elif r <= 2440:
        return "Редкий"
    elif r <= 2444:
        return "Очень редкий"
    else:
        return "Легендарный"

def save_shop_snapshot(shop_id: int, db: Session, max_depth: int = 5):
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        return

    # Собираем текущие полки магазина
    inv_items = db.query(models.ShopInventory).filter(models.ShopInventory.shop_id == shop_id).all()
    inventory_dump = []
    for inv in inv_items:
        inventory_dump.append({
            "item_id": inv.item_id,
            "quantity": inv.quantity,
            "price": inv.price,
            "target_date": inv.target_date.isoformat() if inv.target_date else None,
            "custom_name": inv.custom_name,
            "custom_sub_category": getattr(inv, "custom_sub_category", None)
        })

    snapshot_payload = {
        "current_date": shop.current_date.isoformat(),
        "next_supply_date": shop.next_supply_date.isoformat(),
        "inventory": inventory_dump
    }

    # Сохраняем снимок
    db.add(models.ShopSnapshot(
        shop_id=shop.id,
        created_at_sim_date=shop.current_date,
        state_data=snapshot_payload
    ))
    db.flush()

def trigger_caravan_arrival(shop: models.Shop, db: Session, supply_interval_days: int = 7, target_slots: int = None):
    curr = normalize_date(shop.current_date)
    mult = float(shop.price_multiplier or 1.0)
    slots_limit = target_slots or shop.total_slots or 12

    # 1. Ротация старых предметов (спецзаказы не трогаем)
    current_inv = db.query(models.ShopInventory).filter(models.ShopInventory.shop_id == shop.id).all()
    for inv in current_inv:
        if inv.custom_name and inv.custom_name.startswith("[Заказ:"):
            continue
        rarity = inv.item.rarity if inv.item else "Обычный"
        if rarity == "Обычный":
            db.delete(inv)
        elif rarity == "Необычный" and random.random() < 0.5:
            db.delete(inv)
    db.flush()

    # 2. Подсчет свободных слотов без спецзаказов
    from sqlalchemy import or_
    occupied_count = db.query(models.ShopInventory).filter(
        models.ShopInventory.shop_id == shop.id,
        or_(
            models.ShopInventory.custom_name.is_(None),
            ~models.ShopInventory.custom_name.ilike("[Заказ:%")
        )
    ).count()

    slots_needed = max(0, slots_limit - occupied_count)

    # 3. Фильтрация каталога по категориям лавки
    allowed_cats = getattr(shop, "allowed_categories", None)
    blacklisted = getattr(shop, "blacklisted_items", []) or [] # Достаем черный список

    item_query = db.query(models.Item)

    if allowed_cats and isinstance(allowed_cats, list) and len(allowed_cats) > 0:
        item_query = item_query.filter(models.Item.category.in_(allowed_cats))
        
    # ИСКЛЮЧАЕМ ПРЕДМЕТЫ ИЗ ЧЕРНОГО СПИСКА
    if blacklisted:
        item_query = item_query.filter(models.Item.id.notin_(blacklisted))

    all_items = item_query.all()

    # Защита: если в базе нет предметов выбранной категории, берем все
    if not all_items:
        all_items = db.query(models.Item).all()

    # 4. Генерация предметов на свободные полки
    if all_items and slots_needed > 0:
        consumables = [it for it in all_items if it.is_consumable]
        permanents = [it for it in all_items if not it.is_consumable]

        by_rarity_c = {}
        for it in consumables:
            by_rarity_c.setdefault(it.rarity, []).append(it)

        by_rarity_p = {}
        for it in permanents:
            by_rarity_p.setdefault(it.rarity, []).append(it)

        ratio = getattr(shop, "consumable_ratio", None)
        if ratio is None:
            ratio = 30

        target_consumables_total = int(round(slots_limit * (ratio / 100.0)))

        current_c_count = db.query(models.ShopInventory).join(models.Item).filter(
            models.ShopInventory.shop_id == shop.id,
            models.Item.is_consumable == True,
            or_(
                models.ShopInventory.custom_name.is_(None),
                ~models.ShopInventory.custom_name.ilike("[Заказ:%")
            )
        ).count()

        consumables_to_add = max(0, target_consumables_total - current_c_count)

        remaining_inv = db.query(models.ShopInventory).filter(models.ShopInventory.shop_id == shop.id).all()
        used_item_ids = {inv.item_id for inv in remaining_inv if inv.item_id}

        for i in range(slots_needed):
            want_consumable = (i < consumables_to_add)

            target_dict = by_rarity_c if want_consumable else by_rarity_p
            fallback_list = consumables if want_consumable else permanents

            if not fallback_list:
                target_dict = by_rarity_p if want_consumable else by_rarity_c
                fallback_list = all_items

            target_rarity = roll_rarity()
            pool = target_dict.get(target_rarity)
            if not pool:
                pool = target_dict.get("Обычный") or target_dict.get("Необычный") or fallback_list

            # Исключаем повторы для экипировки, если в пуле есть свежие вещи
            if not want_consumable:
                unique_pool = [it for it in pool if it.id not in used_item_ids]
                if unique_pool:
                    pool = unique_pool

            chosen = random.choice(pool)
            used_item_ids.add(chosen.id)
            qty = random.randint(1, 3) if chosen.is_consumable else 1

            # Случайная караванная наценка от 0.9x до 1.2x
            price_variance = random.uniform(0.9, 1.2)
            item_price = max(1, int(round(chosen.base_price * mult * price_variance)))

            custom_name = None
            custom_sub_category = None

            # РЕЗОЛВ DMG-ШАБЛОНОВ: превращаем абстрактный шаблон в реальный предмет
            if getattr(chosen, "is_template", False):
                # 1. Если в шаблоне указаны конкретные типы через запятую — берем их
                if chosen.sub_category:
                    subs = [s.strip() for s in chosen.sub_category.split(",") if s.strip()]
                # 2. Иначе берем все варианты из категории (старое поведение)
                else:
                    subs = schemas.ITEM_TAXONOMY.get(chosen.category, [])
                
                if subs:
                    custom_sub_category = random.choice(subs)
                    
                    # Интеллектуальная подстановка имени
                    if "Доспех" in chosen.name:
                        custom_name = chosen.name.replace("Доспех", custom_sub_category)
                    elif "Оружие" in chosen.name:
                        custom_name = chosen.name.replace("Оружие", custom_sub_category)
                    else:
                        custom_name = f"{custom_sub_category} ({chosen.name})"

            inv = models.ShopInventory(
                shop_id=shop.id,
                item_id=chosen.id,
                target_date=curr,
                quantity=qty,
                price=item_price,
                custom_name=custom_name,
                custom_sub_category=custom_sub_category
            )
            db.add(inv)

    # 5. Сдвиг даты каравана и запись в журнал
    shop.next_supply_date = curr + timedelta(days=supply_interval_days)
    db.add(models.ShopLog(
        shop_id=shop.id,
        date=curr,
        message=f"🐫 Прибыл караван! Витрина укомплектована до {slots_limit} слотов."
    ))


def process_pending_orders(shop: models.Shop, db: Session):
    shop_curr = normalize_date(shop.current_date)
    orders = db.query(models.SpecialOrder).filter(
        models.SpecialOrder.shop_id == shop.id,
        models.SpecialOrder.status == "pending"
    ).all()

    for order in orders:
        if normalize_date(order.delivery_date) <= shop_curr:
            order.status = "ready"
            item = db.query(models.Item).filter(models.Item.id == order.item_id).first()
            item_name = item.name if item else "Заказной предмет"

            inv = models.ShopInventory(
                shop_id=shop.id,
                item_id=order.item_id,
                target_date=shop_curr,
                quantity=1,
                price=order.price,
                custom_name=f"[Заказ: {order.customer_name}] {item_name}"
            )
            db.add(inv)
            db.add(models.ShopLog(
                shop_id=shop.id,
                date=shop_curr,
                message=f"📦 Прибыл спецзаказ для {order.customer_name}: {item_name} ({order.price} зм)"
            ))

@app.get("/items/meta/taxonomy", tags=["Items"])
def get_taxonomy():
    return {
        "categories": list(schemas.ITEM_TAXONOMY.keys()),
        "sub_categories": schemas.ITEM_TAXONOMY,
        "rarities": schemas.ALLOWED_RARITIES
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
    db: Session = Depends(get_db)
):
    query = db.query(models.Item)

    if search:
        query = query.filter(models.Item.name.ilike(f"%{search.strip()}%"))
    if category and category != "Все":
        query = query.filter(models.Item.category == category)
    if rarity and rarity != "Все":
        query = query.filter(models.Item.rarity == rarity)

    total = query.count()

    # Сортировка
    sort_column = getattr(models.Item, sort_by, models.Item.name)
    query = query.order_by(sort_column.asc() if sort_asc else sort_column.desc())

    # Пагинация
    offset = (max(1, page) - 1) * limit
    items = query.offset(offset).limit(limit).all()

    return {
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
        "total_pages": (total + limit - 1) // limit
    }


@app.post("/items/", tags=["Items"])
def create_item(item_data: schemas.ItemCreate, db: Session = Depends(get_db)):
    data = item_data.model_dump()
    if data.get("is_consumable") is None:
        data["is_consumable"] = data.get("category") in ["Зелья", "Свитки"]

    item = models.Item(**data)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item

@app.patch("/items/{item_id}", tags=["Items"])
def update_catalog_item(item_id: int, payload: ItemUpdatePayload, db: Session = Depends(get_db)):
    item = db.query(models.Item).filter(models.Item.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Предмет не найден")

    update_data = payload.model_dump(exclude_unset=True)
    for field, val in update_data.items():
        setattr(item, field, val)

    db.commit()
    db.refresh(item)
    return item

@app.delete("/items/{item_id}", tags=["Items"])
def delete_catalog_item(item_id: int, db: Session = Depends(get_db)):
    item = db.query(models.Item).filter(models.Item.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Предмет не найден")

    # 1. Очистка витрин
    db.query(models.ShopInventory).filter(models.ShopInventory.item_id == item_id).delete()
    
    # 2. Очистка черных списков во всех магазинах
    shops = db.query(models.Shop).all()
    for s in shops:
        blacklist = s.blacklisted_items or []
        if item_id in blacklist:
            blacklist.remove(item_id)
            s.blacklisted_items = blacklist
            flag_modified(s, "blacklisted_items") # Принудительно говорим алхимии обновить JSON
    
    db.delete(item)
    db.commit()
    return {"status": "ok", "deleted_id": item_id}

@app.get("/items/export/json", tags=["Items"])
def export_items_json(db: Session = Depends(get_db)):
    items = db.query(models.Item).all()
    return [
        {
            "name": item.name,
            "category": item.category,
            "sub_category": item.sub_category,
            "rarity": item.rarity,
            "is_consumable": item.is_consumable,
            "base_price": item.base_price,
            "is_template": item.is_template,
            "source_url": item.source_url
        }
        for item in items
    ]

@app.post("/items/import/json", tags=["Items"])
async def import_items_json(file: UploadFile = File(...), db: Session = Depends(get_db)):
    content = await file.read()
    try:
        data = json.loads(content)
        if not isinstance(data, list):
            raise HTTPException(status_code=400, detail="JSON должен содержать список предметов")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Ошибка чтения JSON: {str(e)}")

    created_count = 0
    skipped_count = 0

    for raw in data:
        exists = db.query(models.Item).filter(models.Item.name == raw.get("name")).first()
        if exists:
            skipped_count += 1
            continue

        item = models.Item(
            name=raw.get("name"),
            category=raw.get("category"),
            sub_category=raw.get("sub_category"),
            rarity=raw.get("rarity", "Обычный"),
            is_consumable=raw.get("is_consumable", False),
            base_price=raw.get("base_price", 50),
            is_template=raw.get("is_template", False),
            source_url=raw.get("source_url")
        )
        db.add(item)
        created_count += 1

    db.commit()
    return {"created": created_count, "skipped": skipped_count}

# -------------------------------------------------------------------------
# Маршруты: Магазины (Shops)
# -------------------------------------------------------------------------

@app.get("/shops/", response_model=List[schemas.ShopListOut], tags=["Shops"])
def list_shops(db: Session = Depends(get_db)):
    return db.query(models.Shop).order_by(models.Shop.id.desc()).all()

@app.post("/shops/", tags=["Shops"])
def create_shop(payload: schemas.ShopCreate, db: Session = Depends(get_db)):
    start = normalize_date(payload.start_date) if getattr(payload, "start_date", None) else date.today()
    slots = getattr(payload, "total_slots", 12) or 12
    interval = getattr(payload, "supply_interval_days", 7) or 7

    c_ratio = getattr(payload, "consumable_ratio", 30)
    if c_ratio is None:
        c_ratio = 30

    new_shop = models.Shop(
        name=payload.name,
        city=payload.city,
        total_slots=slots,
        supply_interval_days=interval,
        consumable_ratio=c_ratio,
        allowed_categories=payload.allowed_categories,  # <-- ДОБАВЬ ЭТУ СТРОКУ
        price_multiplier=float(payload.price_multiplier or 1.0),
        start_date=start,
        current_date=start,
        next_supply_date=start + timedelta(days=interval)
    )
    db.add(new_shop)
    db.flush()

    db.add(models.ShopLog(
        shop_id=new_shop.id,
        date=start,
        message=f"Лавка '{new_shop.name}' открылась в городе {new_shop.city}."
    ))

    trigger_caravan_arrival(new_shop, db, supply_interval_days=interval, target_slots=slots)

    db.commit()
    db.refresh(new_shop)
    return get_shop_data(shop_id=new_shop.id, db=db)

@app.get("/shops/{shop_id}", tags=["Shops"])
def get_shop(shop_id: int, db: Session = Depends(get_db)):
    return get_shop_data(shop_id, db)

@app.delete("/shops/{shop_id}", tags=["Shops"])
def delete_shop(shop_id: int, db: Session = Depends(get_db)):
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        raise HTTPException(status_code=404, detail="Магазин не найден")

    db.query(models.ShopLog).filter(models.ShopLog.shop_id == shop_id).delete()
    db.query(models.ShopInventory).filter(models.ShopInventory.shop_id == shop_id).delete()
    db.query(models.SpecialOrder).filter(models.SpecialOrder.shop_id == shop_id).delete()
    db.delete(shop)
    db.commit()
    return {"detail": f"Магазин '{shop.name}' успешно удален"}

def simulate_npc_purchases(shop: models.Shop, db: Session):
    """Случайные горожане выкупают 0-2 расходника или обычных предмета в течение дня"""
    # 1. Достаем инвентарь и отсекаем спецзаказы
    all_inv = db.query(models.ShopInventory).filter(
        models.ShopInventory.shop_id == shop.id
    ).all()

    inv_items = [
        inv for inv in all_inv 
        if not (inv.custom_name and inv.custom_name.startswith("[Заказ:"))
    ]

    if not inv_items:
        return

    # 2. Шанс покупки горожанином в этот день (70%)
    if random.random() < 0.7:
        # Приоритет отдаем расходникам и обычным вещам
        cheap_items = [i for i in inv_items if i.item and (i.item.is_consumable or i.item.rarity == "Обычный")]
        target = random.choice(cheap_items if cheap_items else inv_items)
        
        item_name = target.custom_name or (target.item.name if target.item else "Товар")
        
        target.quantity -= 1
        db.add(models.ShopLog(
            shop_id=shop.id,
            date=normalize_date(shop.current_date),
            message=f"🛒 Местный житель купил: {item_name} (1 шт.) за {target.price} зм"
        ))
        
        if target.quantity <= 0:
            db.delete(target)
            
        db.flush()

class ToggleBlacklistPayload(BaseModel):
    item_id: int

@app.post("/shops/{shop_id}/blacklist", tags=["Shops"])
def toggle_shop_blacklist_endpoint(shop_id: int, payload: ToggleBlacklistPayload, db: Session = Depends(get_db)):
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        raise HTTPException(status_code=404, detail="Магазин не найден")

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
    """Перемотка на 1 день вперед с симуляцией жизни лавки и сохранением снимка"""
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        raise HTTPException(status_code=404, detail="Магазин не найден")

    # 1. ДЕЛАЕМ СНИМОК СОСТОЯНИЯ ДО ЛЮБЫХ ИЗМЕНЕНИЙ
    save_shop_snapshot(shop_id=shop.id, db=db, max_depth=5)

    # 2. Переводим дату на +1 день (БЕЗ лимита в 10 дней)
    curr = normalize_date(shop.current_date) + timedelta(days=1)
    shop.current_date = curr

    # 3. Симуляция покупок NPC (горожане скупают мелочь)
    simulate_npc_purchases(shop, db)

    # 4. Проверяем прибытие каравана
    if curr >= normalize_date(shop.next_supply_date):
        slots = shop.total_slots or 12
        interval = shop.supply_interval_days or 7
        trigger_caravan_arrival(shop, db, supply_interval_days=interval, target_slots=slots)

    # 5. Проверяем спецзаказы
    process_pending_orders(shop, db)

    db.commit()
    db.refresh(shop)
    return get_shop_data(shop_id=shop.id, db=db)


@app.post("/shops/{shop_id}/prev-day", tags=["Shops"])
def prev_day(shop_id: int, db: Session = Depends(get_db)):
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        raise HTTPException(status_code=404, detail="Магазин не найден")

    last_snapshot = (
        db.query(models.ShopSnapshot)
        .filter(models.ShopSnapshot.shop_id == shop.id)
        .order_by(models.ShopSnapshot.id.desc())
        .first()
    )

    if not last_snapshot:
        raise HTTPException(status_code=400, detail="История снимков пуста, дальше назад нельзя")

    state = last_snapshot.state_data

    # 1. Восстанавливаем даты магазина
    shop.current_date = date.fromisoformat(state["current_date"])
    shop.next_supply_date = date.fromisoformat(state["next_supply_date"])

    # 2. Восстанавливаем полки
    db.query(models.ShopInventory).filter(models.ShopInventory.shop_id == shop.id).delete()
    db.flush()

    for it in state["inventory"]:
        db.add(models.ShopInventory(
            shop_id=shop.id,
            item_id=it["item_id"],
            quantity=it["quantity"],
            price=it["price"],
            target_date=date.fromisoformat(it["target_date"]) if it["target_date"] else shop.current_date,
            custom_name=it.get("custom_name"),
            custom_sub_category=it.get("custom_sub_category")
        ))

    # 3. Восстанавливаем спецзаказы (удаляем заказы, оформленные в "будущем")
    if "orders" in state:
        saved_order_ids = {o["id"] for o in state["orders"]}
        # Удаляем заказы, которых еще не существовало на момент снимка
        for o in db.query(models.SpecialOrder).filter(models.SpecialOrder.shop_id == shop.id).all():
            if o.id not in saved_order_ids:
                db.delete(o)
        
        # Обновляем статусы существовавших заказов
        for saved_o in state["orders"]:
            existing_o = db.query(models.SpecialOrder).filter(models.SpecialOrder.id == saved_o["id"]).first()
            if existing_o:
                existing_o.status = saved_o["status"]
            else:
                db.add(models.SpecialOrder(
                    id=saved_o["id"],
                    shop_id=shop.id,
                    item_id=saved_o["item_id"],
                    customer_name=saved_o["customer_name"],
                    order_date=date.fromisoformat(saved_o["order_date"]),
                    delivery_date=date.fromisoformat(saved_o["delivery_date"]),
                    price=saved_o["price"],
                    status=saved_o["status"]
                ))

    # 4. Логируем откат и удаляем использованный снимок
    db.add(models.ShopLog(
        shop_id=shop.id,
        date=shop.current_date,
        message=f"⏪ Время отмотано назад на {shop.current_date.isoformat()} (из снимка истории)."
    ))
    db.delete(last_snapshot)

    db.commit()
    db.refresh(shop)
    return get_shop_data(shop_id=shop.id, db=db)


@app.patch("/shops/{shop_id}/price-multiplier", tags=["Shops"])
def update_price_multiplier(shop_id: int, payload: schemas.ShopUpdatePrice, db: Session = Depends(get_db)):
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        raise HTTPException(status_code=404, detail="Магазин не найден")

    old_multiplier = float(shop.price_multiplier) if (shop.price_multiplier and shop.price_multiplier > 0) else 1.0
    new_multiplier = max(0.1, float(payload.price_multiplier))
    ratio = new_multiplier / old_multiplier
    shop.price_multiplier = new_multiplier

    current_items = db.query(models.ShopInventory).filter(models.ShopInventory.shop_id == shop_id).all()
    for inv in current_items:
        if inv.custom_name and inv.custom_name.startswith("[Заказ:"):
            continue
        # Масштабируем текущую цену с сохранением индивидуального разброса
        inv.price = max(1, int(round(inv.price * ratio)))

    db.commit()
    db.refresh(shop)
    return get_shop_data(shop_id=shop.id, db=db)





# -------------------------------------------------------------------------
# Маршруты: Инвентарь витрины (ShopInventory)
# -------------------------------------------------------------------------

@app.post("/shops/{shop_id}/inventory/add", tags=["Shops"])
def add_item_to_shop(shop_id: int, payload: AddShopItemPayload, db: Session = Depends(get_db)):
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        raise HTTPException(status_code=404, detail="Магазин не найден")

    item = db.query(models.Item).filter(models.Item.id == payload.item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Предмет не найден в каталоге")

    final_price = payload.custom_price
    if final_price is None:
        mult = shop.price_multiplier or 1.0
        final_price = max(1, int(round(item.base_price * mult)))

    existing = db.query(models.ShopInventory).filter(
        models.ShopInventory.shop_id == shop.id,
        models.ShopInventory.item_id == item.id
    ).first()

    if existing and not payload.custom_name and not payload.custom_sub_category:
        existing.quantity += payload.quantity
        existing.price = final_price
    else:
        new_inv = models.ShopInventory(
            shop_id=shop.id,
            item_id=item.id,
            target_date=shop.current_date,
            quantity=payload.quantity,
            price=final_price,
            custom_name=payload.custom_name,
            custom_sub_category=payload.custom_sub_category
        )
        db.add(new_inv)

    name_display = payload.custom_name or item.name
    db.add(models.ShopLog(
        shop_id=shop.id,
        date=shop.current_date,
        message=f"Полка пополнена: {name_display} (+{payload.quantity} шт.)"
    ))

    db.commit()
    return get_shop_data(shop_id=shop.id, db=db)

@app.post("/shops/{shop_id}/inventory/{inventory_id}/sell", tags=["Shops"])
def sell_shop_item(shop_id: int, inventory_id: int, db: Session = Depends(get_db)):
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        raise HTTPException(status_code=404, detail="Магазин не найден")

    inv = db.query(models.ShopInventory).filter(
        models.ShopInventory.id == inventory_id,
        models.ShopInventory.shop_id == shop.id
    ).first()

    if not inv:
        raise HTTPException(status_code=404, detail="Товар не найден на витрине")

    item_name = inv.custom_name or (inv.item.name if inv.item else "Предмет")
    sold_price = inv.price
    inv.quantity -= 1

    log_msg = f"Продано игрокам: {item_name} (1 шт.) за {sold_price} зм"
    if inv.quantity <= 0:
        log_msg += " [Товар закончился]"
        db.delete(inv)

    db.add(models.ShopLog(
        shop_id=shop.id,
        date=shop.current_date,
        message=log_msg
    ))

    db.commit()
    return get_shop_data(shop_id=shop.id, db=db)

@app.patch("/inventory/{inventory_id}", tags=["Inventory"])
def update_inventory_item(inventory_id: int, payload: schemas.InventoryUpdate, db: Session = Depends(get_db)):
    inv_item = db.query(models.ShopInventory).filter(models.ShopInventory.id == inventory_id).first()
    if not inv_item:
        raise HTTPException(status_code=404, detail="Товар не найден на витрине")

    if payload.price is not None:
        inv_item.price = payload.price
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
    inv_item = db.query(models.ShopInventory).filter(models.ShopInventory.id == inventory_id).first()
    if not inv_item:
        raise HTTPException(status_code=404, detail="Товар не найден на витрине")

    db.delete(inv_item)
    db.commit()
    return {"detail": "Товар убран с витрины"}

# -------------------------------------------------------------------------
# Маршруты: Спецзаказы (Special Orders)
# -------------------------------------------------------------------------

@app.get("/shops/{shop_id}/orders", tags=["Orders"])
def get_shop_orders(shop_id: int, db: Session = Depends(get_db)):
    orders = db.query(models.SpecialOrder).filter(
        models.SpecialOrder.shop_id == shop_id
    ).order_by(models.SpecialOrder.delivery_date.asc()).all()

    return [
        {
            "id": o.id,
            "item_name": o.item.name if o.item else "Неизвестно",
            "customer_name": o.customer_name,
            "order_date": str(o.order_date),
            "delivery_date": str(o.delivery_date),
            "price": o.price,
            "status": o.status
        }
        for o in orders
    ]

@app.post("/shops/{shop_id}/orders", tags=["Orders"])
def create_special_order(shop_id: int, payload: CreateOrderPayload, db: Session = Depends(get_db)):
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        raise HTTPException(status_code=404, detail="Магазин не найден")

    item = db.query(models.Item).filter(models.Item.id == payload.item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Предмет не найден")

    delivery = normalize_date(shop.current_date) + timedelta(days=payload.days_to_deliver)
    price = payload.custom_price if payload.custom_price is not None else max(
        1, int(round(item.base_price * (shop.price_multiplier or 1.0)))
    )

    order = models.SpecialOrder(
        shop_id=shop.id,
        item_id=item.id,
        customer_name=payload.customer_name,
        order_date=normalize_date(shop.current_date),
        delivery_date=delivery,
        price=price,
        status="pending"
    )
    db.add(order)
    db.add(models.ShopLog(
        shop_id=shop.id,
        date=normalize_date(shop.current_date),
        message=f"📝 Оформлен спецзаказ: {item.name} для {payload.customer_name} (доставка: {delivery})"
    ))
    db.commit()
    return {"status": "ok", "order_id": order.id}

@app.delete("/shops/{shop_id}/orders/{order_id}", tags=["Orders"])
def cancel_special_order(shop_id: int, order_id: int, db: Session = Depends(get_db)):
    order = db.query(models.SpecialOrder).filter(
        models.SpecialOrder.id == order_id,
        models.SpecialOrder.shop_id == shop_id
    ).first()
    if not order:
        raise HTTPException(status_code=404, detail="Заказ не найден")
    db.delete(order)
    db.commit()
    return {"status": "ok"}