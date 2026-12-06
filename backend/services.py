import random
import re
from datetime import date, datetime, timedelta
from typing import Optional, Tuple

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session, selectinload

import backend.models as models
import backend.schemas as schemas


MAX_LOG_ENTRIES = 100


def normalize_date(val) -> date:
    if isinstance(val, str):
        return datetime.strptime(val, "%Y-%m-%d").date()
    return val


def lock_shop(db: Session, shop_id: int) -> models.Shop:
    """Берёт строку лавки с блокировкой FOR UPDATE до конца транзакции.

    Все изменения лавки и её сущностей должны начинаться с этого вызова.
    """
    shop = (
        db.query(models.Shop)
        .filter(models.Shop.id == shop_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not shop:
        raise HTTPException(status_code=404, detail="Магазин не найден")
    return shop


def price_from_base(base_price: float, multiplier: Optional[float]) -> int:
    if base_price <= 0:
        return 0
    return max(1, int(round(base_price * float(multiplier or 1.0))))


def base_from_price(price: int, multiplier: Optional[float]) -> float:
    return price / float(multiplier or 1.0)


def roll_rarity() -> str:
    r = random.randint(1, 2445)
    if r <= 2000:
        return "Обычный"
    if r <= 2400:
        return "Необычный"
    if r <= 2440:
        return "Редкий"
    if r <= 2444:
        return "Очень редкий"
    return "Легендарный"


def resolve_template_item(item: models.Item) -> Tuple[Optional[str], Optional[str]]:
    """Превращает DMG-шаблон в конкретный экземпляр с выбранным подтипом и названием."""
    if not item.is_template:
        return None, None

    if item.sub_category:
        subs = [s.strip() for s in item.sub_category.split(",") if s.strip()]
    else:
        subs = schemas.ITEM_TAXONOMY.get(item.category, [])

    if not subs:
        return None, None

    custom_sub_category = random.choice(subs)

    if re.search(r"доспех", item.name, flags=re.IGNORECASE):
        custom_name = re.sub(r"доспех", custom_sub_category, item.name, count=1, flags=re.IGNORECASE)
    elif re.search(r"оружие", item.name, flags=re.IGNORECASE):
        custom_name = re.sub(r"оружие", custom_sub_category, item.name, count=1, flags=re.IGNORECASE)
    else:
        custom_name = f"{custom_sub_category} ({item.name})"

    return custom_name, custom_sub_category


def get_shop_data(shop_id: int, db: Session) -> dict:
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        raise HTTPException(status_code=404, detail="Магазин не найден")

    inv_records = (
        db.query(models.ShopInventory)
        .options(selectinload(models.ShopInventory.item))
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
            "category": item.category,
            "sub_category": inv.custom_sub_category or item.sub_category,
            "rarity": item.rarity,
            "price": inv.price,
            "quantity": inv.quantity,
            "is_consumable": item.is_consumable,
            "is_template": item.is_template,
            "source_url": item.source_url,
        })

    recent_logs = (
        db.query(models.ShopLog)
        .filter(models.ShopLog.shop_id == shop.id)
        .order_by(models.ShopLog.id.desc())
        .limit(MAX_LOG_ENTRIES)
        .all()
    )
    logs_data = [
        {"id": log.id, "date": str(log.date), "message": log.message}
        for log in recent_logs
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


def save_shop_snapshot(shop_id: int, db: Session, max_depth: int = 5) -> None:
    shop = db.query(models.Shop).filter(models.Shop.id == shop_id).first()
    if not shop:
        return

    inv_items = (
        db.query(models.ShopInventory)
        .filter(models.ShopInventory.shop_id == shop_id)
        .all()
    )
    inventory_dump = [
        {
            "item_id": inv.item_id,
            "quantity": inv.quantity,
            "price": inv.price,
            "base_price": inv.base_price,
            "target_date": inv.target_date.isoformat() if inv.target_date else None,
            "custom_name": inv.custom_name,
            "custom_sub_category": inv.custom_sub_category,
        }
        for inv in inv_items
    ]

    orders = (
        db.query(models.SpecialOrder)
        .filter(models.SpecialOrder.shop_id == shop_id)
        .all()
    )
    orders_dump = [
        {
            "id": order.id,
            "item_id": order.item_id,
            "customer_name": order.customer_name,
            "order_date": order.order_date.isoformat(),
            "delivery_date": order.delivery_date.isoformat(),
            "price": order.price,
            "status": order.status,
        }
        for order in orders
    ]

    snapshot_payload = {
        "current_date": shop.current_date.isoformat(),
        "next_supply_date": shop.next_supply_date.isoformat(),
        "price_multiplier": shop.price_multiplier,
        "inventory": inventory_dump,
        "orders": orders_dump,
    }

    db.add(
        models.ShopSnapshot(
            shop_id=shop.id,
            created_at_sim_date=shop.current_date,
            state_data=snapshot_payload,
        )
    )
    db.flush()

    # Ограничиваем глубину истории снимков
    all_snapshots = (
        db.query(models.ShopSnapshot)
        .filter(models.ShopSnapshot.shop_id == shop.id)
        .order_by(models.ShopSnapshot.id.desc())
        .all()
    )
    for old_snapshot in all_snapshots[max_depth:]:
        db.delete(old_snapshot)
    db.flush()


def restore_shop_snapshot(shop: models.Shop, db: Session) -> dict:
    last_snapshot = (
        db.query(models.ShopSnapshot)
        .filter(models.ShopSnapshot.shop_id == shop.id)
        .order_by(models.ShopSnapshot.id.desc())
        .first()
    )
    if not last_snapshot:
        raise HTTPException(
            status_code=400,
            detail="История снимков пуста, дальше назад нельзя",
        )

    state = last_snapshot.state_data
    existing_item_ids = {item_id for (item_id,) in db.query(models.Item.id).all()}

    shop.current_date = date.fromisoformat(state["current_date"])
    shop.next_supply_date = date.fromisoformat(state["next_supply_date"])

    # У снимков, сделанных до появления поля, множитель не меняем
    if state.get("price_multiplier") is not None:
        shop.price_multiplier = state["price_multiplier"]

    db.query(models.ShopInventory).filter(models.ShopInventory.shop_id == shop.id).delete()
    db.flush()

    for entry in state.get("inventory", []):
        if entry["item_id"] not in existing_item_ids:
            continue
        db.add(
            models.ShopInventory(
                shop_id=shop.id,
                item_id=entry["item_id"],
                quantity=entry["quantity"],
                price=entry["price"],
                base_price=entry.get("base_price"),
                target_date=(
                    date.fromisoformat(entry["target_date"])
                    if entry.get("target_date")
                    else shop.current_date
                ),
                custom_name=entry.get("custom_name"),
                custom_sub_category=entry.get("custom_sub_category"),
            )
        )

    if "orders" in state:
        saved_order_ids = {o["id"] for o in state["orders"]}
        for order in db.query(models.SpecialOrder).filter(models.SpecialOrder.shop_id == shop.id).all():
            if order.id not in saved_order_ids:
                db.delete(order)

        # Заказы не воссоздаём: отменённые остаются в таблице со статусом cancelled,
        # а отсутствующие удалены окончательно (вместе с предметом каталога или
        # прежней версией отмены).
        saved_statuses = {o["id"]: o["status"] for o in state["orders"]}
        for order in db.query(models.SpecialOrder).filter(models.SpecialOrder.shop_id == shop.id).all():
            if order.id in saved_statuses and order.status != "cancelled":
                order.status = saved_statuses[order.id]

    db.add(
        models.ShopLog(
            shop_id=shop.id,
            date=shop.current_date,
            message=f"⏪ Время отмотано назад на {shop.current_date.isoformat()} (из снимка истории).",
        )
    )
    db.delete(last_snapshot)
    db.commit()
    db.refresh(shop)
    return get_shop_data(shop_id=shop.id, db=db)


def trigger_caravan_arrival(
    shop: models.Shop,
    db: Session,
    supply_interval_days: Optional[int] = None,
    target_slots: Optional[int] = None,
) -> None:
    curr = normalize_date(shop.current_date)
    mult = float(shop.price_multiplier or 1.0)
    slots_limit = target_slots or shop.total_slots or 12
    interval = supply_interval_days or shop.supply_interval_days or 7

    # 1. Ротация старых предметов (спецзаказы не трогаем)
    current_inv = (
        db.query(models.ShopInventory)
        .options(selectinload(models.ShopInventory.item))
        .filter(models.ShopInventory.shop_id == shop.id)
        .all()
    )
    for inv in current_inv:
        if inv.custom_name and inv.custom_name.startswith("[Заказ:"):
            continue
        rarity = inv.item.rarity if inv.item else "Обычный"
        if rarity == "Обычный":
            db.delete(inv)
        elif rarity == "Необычный" and random.random() < 0.5:
            db.delete(inv)
    db.flush()

    # 2. Подсчёт свободных слотов без учёта спецзаказов
    non_order_filter = or_(
        models.ShopInventory.custom_name.is_(None),
        ~models.ShopInventory.custom_name.ilike("[Заказ:%"),
    )
    occupied_count = (
        db.query(models.ShopInventory)
        .filter(models.ShopInventory.shop_id == shop.id, non_order_filter)
        .count()
    )
    slots_needed = max(0, slots_limit - occupied_count)

    # 3. Фильтрация каталога по категориям и чёрному списку
    allowed_cats = shop.allowed_categories
    blacklisted = shop.blacklisted_items or []

    item_query = db.query(models.Item)
    if allowed_cats and isinstance(allowed_cats, list):
        item_query = item_query.filter(models.Item.category.in_(allowed_cats))
    if blacklisted:
        item_query = item_query.filter(models.Item.id.notin_(blacklisted))

    all_items = item_query.all()
    if not all_items:
        fallback_query = db.query(models.Item)
        if blacklisted:
            fallback_query = fallback_query.filter(models.Item.id.notin_(blacklisted))
        all_items = fallback_query.all()

    # 4. Генерация предметов на свободные полки
    if all_items and slots_needed > 0:
        consumables = [it for it in all_items if it.is_consumable]
        permanents = [it for it in all_items if not it.is_consumable]

        by_rarity_c: dict = {}
        for it in consumables:
            by_rarity_c.setdefault(it.rarity, []).append(it)

        by_rarity_p: dict = {}
        for it in permanents:
            by_rarity_p.setdefault(it.rarity, []).append(it)

        ratio = shop.consumable_ratio if shop.consumable_ratio is not None else 30
        target_consumables_total = int(round(slots_limit * (ratio / 100.0)))

        current_c_count = (
            db.query(models.ShopInventory)
            .join(models.Item)
            .filter(
                models.ShopInventory.shop_id == shop.id,
                models.Item.is_consumable.is_(True),
                non_order_filter,
            )
            .count()
        )
        consumables_to_add = max(0, target_consumables_total - current_c_count)

        remaining_inv = (
            db.query(models.ShopInventory)
            .filter(models.ShopInventory.shop_id == shop.id)
            .all()
        )
        used_item_ids = {inv.item_id for inv in remaining_inv if inv.item_id}

        for i in range(slots_needed):
            want_consumable = i < consumables_to_add
            target_dict = by_rarity_c if want_consumable else by_rarity_p
            fallback_list = consumables if want_consumable else permanents

            if not fallback_list:
                target_dict = by_rarity_p if want_consumable else by_rarity_c
                fallback_list = all_items

            target_rarity = roll_rarity()
            pool = (
                target_dict.get(target_rarity)
                or target_dict.get("Обычный")
                or target_dict.get("Необычный")
                or fallback_list
            )

            if not want_consumable:
                unique_pool = [it for it in pool if it.id not in used_item_ids]
                if unique_pool:
                    pool = unique_pool

            chosen = random.choice(pool)
            used_item_ids.add(chosen.id)
            qty = random.randint(1, 3) if chosen.is_consumable else 1

            price_variance = random.uniform(0.9, 1.2)
            base_price = chosen.base_price * price_variance
            item_price = price_from_base(base_price, mult)
            custom_name, custom_sub_category = resolve_template_item(chosen)

            db.add(
                models.ShopInventory(
                    shop_id=shop.id,
                    item_id=chosen.id,
                    target_date=curr,
                    quantity=qty,
                    price=item_price,
                    base_price=base_price,
                    custom_name=custom_name,
                    custom_sub_category=custom_sub_category,
                )
            )

    # 5. Сдвиг даты каравана и запись в журнал
    shop.next_supply_date = curr + timedelta(days=interval)
    db.add(
        models.ShopLog(
            shop_id=shop.id,
            date=curr,
            message=f"🐫 Прибыл караван! Витрина укомплектована до {slots_limit} слотов.",
        )
    )


def simulate_npc_purchases(shop: models.Shop, db: Session) -> None:
    """С вероятностью 70% местный житель покупает 1 товар за день."""
    all_inv = (
        db.query(models.ShopInventory)
        .options(selectinload(models.ShopInventory.item))
        .filter(models.ShopInventory.shop_id == shop.id)
        .all()
    )
    inv_items = [
        inv
        for inv in all_inv
        if not (inv.custom_name and inv.custom_name.startswith("[Заказ:"))
    ]
    if not inv_items or random.random() >= 0.7:
        return

    cheap_items = [
        inv
        for inv in inv_items
        if inv.item and (inv.item.is_consumable or inv.item.rarity == "Обычный")
    ]
    target = random.choice(cheap_items or inv_items)
    item_name = target.custom_name or (target.item.name if target.item else "Товар")

    target.quantity -= 1
    db.add(
        models.ShopLog(
            shop_id=shop.id,
            date=normalize_date(shop.current_date),
            message=f"🛒 Местный житель купил: {item_name} (1 шт.) за {target.price} зм",
        )
    )

    if target.quantity <= 0:
        db.delete(target)
    db.flush()


def process_pending_orders(shop: models.Shop, db: Session) -> None:
    shop_curr = normalize_date(shop.current_date)
    orders = (
        db.query(models.SpecialOrder)
        .options(selectinload(models.SpecialOrder.item))
        .filter(
            models.SpecialOrder.shop_id == shop.id,
            models.SpecialOrder.status == "pending",
        )
        .all()
    )

    for order in orders:
        if normalize_date(order.delivery_date) <= shop_curr:
            order.status = "ready"
            item = order.item
            item_name = item.name if item else "Заказной предмет"

            db.add(
                models.ShopInventory(
                    shop_id=shop.id,
                    item_id=order.item_id,
                    target_date=shop_curr,
                    quantity=1,
                    price=order.price,
                    custom_name=f"[Заказ: {order.customer_name}] {item_name}",
                )
            )
            db.add(
                models.ShopLog(
                    shop_id=shop.id,
                    date=shop_curr,
                    message=f"📦 Прибыл спецзаказ для {order.customer_name}: {item_name} ({order.price} зм)",
                )
            )
