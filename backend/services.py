import math
import random
import re
from datetime import date, datetime, timedelta
from typing import List, Optional, Tuple

from fastapi import HTTPException
from sqlalchemy.orm import Session, selectinload

import backend.models as models
import backend.schemas as schemas


MAX_LOG_ENTRIES = 100

# От низшей к высшей: по этому порядку понижается редкость в поставке
RARITY_ORDER = schemas.ALLOWED_RARITIES
# Держать в согласии с DEFAULT_RARITY_WEIGHTS в ShopSettingsModal.tsx
DEFAULT_RARITY_WEIGHTS = dict(zip(RARITY_ORDER, (2000, 400, 40, 4, 1)))
COLLECTOR_RARITIES = {"Редкий", "Очень редкий", "Легендарный"}


def apply_price_multiplier(shop: models.Shop, multiplier: float, db: Session) -> None:
    """Меняет наценку лавки и пересчитывает цены витрины (кроме спецзаказов)."""
    old = float(shop.price_multiplier) if (shop.price_multiplier or 0) > 0 else 1.0
    shop.price_multiplier = multiplier
    for inv in db.query(models.ShopInventory).filter(models.ShopInventory.shop_id == shop.id).all():
        if is_order_row(inv):
            continue
        if inv.base_price is None:
            inv.base_price = base_from_price(inv.price, old)
        inv.price = price_from_base(inv.base_price, multiplier)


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


def effective_rarity_weights(custom: Optional[dict]) -> dict:
    """Только положительные веса лавки; если таких нет — стандартные."""
    weights = {r: w for r, w in (custom or {}).items() if r in RARITY_ORDER and w > 0}
    return weights or DEFAULT_RARITY_WEIGHTS


def roll_rarity(weights: dict) -> str:
    return random.choices(list(weights), weights=list(weights.values()))[0]


# DMG 2024: круги заклинания в заговорённом предмете по редкости
ENSPELLED_LEVELS = {
    "Необычный": (0, 1),
    "Редкий": (2, 3),
    "Очень редкий": (4, 5),
    "Легендарный": (6, 7, 8),
}
# Род подтипов из ITEM_TAXONOMY для согласования прилагательного; остальные — мужской
FEMININE_SUBS = {
    "Булава", "Вязанка дротиков", "Глефа", "Пика", "Рапира", "Секира",
    "Проклепанная кожа", "Кольчужная рубаха", "Кираса",
    "Алебарда", "Боевая кирка", "Дубинка", "Палица", "Праща",
    "Стрела", "Пуля для пращи", "Игла для духовой трубки",
}
NEUTER_SUBS = {"Копье", "Метательное копьё"}
PLURAL_SUBS = {"Полулаты", "Латы"}
# Только для согласования названия; подстановка заклинания зависит от is_enspelled
ENSPELLED_BASE_RE = re.compile(
    r"(Заговор[её]нн\w+|Зачарованн\w+|Enspelled)\s+(?:оружие|броня|доспехи|доспех|weapon|armou?r)\b",
    flags=re.IGNORECASE,
)


# Слова, которые шаблон названия заменяет на подтип
TEMPLATE_WORD_RES = (
    re.compile(r"\bдоспехи?\b", flags=re.IGNORECASE),
    re.compile(r"\bоружие\b", flags=re.IGNORECASE),
)

# Круг в названии: «заговор», «1 уровень», «1-го уровня», «Level 1», «1st-level»
_LEVEL = (
    r"(?:заговор|cantrip"
    r"|[0-9](?:\s*-?\s*(?:й|го|ый|ой))?\s*(?:уровень|уровня|круг|круга)"
    r"|(?:level|уровень|круг)\s*[0-9]"
    r"|[0-9](?:st|nd|rd|th)[\s-]level)"
)
LEVEL_SUFFIX_RES = (
    # «(1 уровень)» целиком
    (re.compile(rf"\s*\(\s*{_LEVEL}\s*\)", flags=re.IGNORECASE), ""),
    # «, 1 уровень» в конце, перед «, +1» или перед закрывающей скобкой
    (re.compile(rf"\s*,\s*{_LEVEL}(?=\s*(?:[,)(]|$))", flags=re.IGNORECASE), ""),
    # «(1 уровень, длинный меч)»
    (re.compile(rf"\(\s*{_LEVEL}\s*,\s*", flags=re.IGNORECASE), "("),
)


def strip_level_suffix(name: str) -> str:
    for pattern, replacement in LEVEL_SUFFIX_RES:
        name = pattern.sub(replacement, name)
    return name.strip()


def enspelled_spell_names(item: models.Item, spells: list) -> list[str]:
    """Подходящие предмету заклинания: по кругу и, если получается, по школе."""
    levels = item.enspelled_levels or ENSPELLED_LEVELS.get(item.rarity, (0,))
    by_level = [s for s in spells if s.level in levels]
    schools = set(item.enspelled_schools or [])
    by_school = [s for s in by_level if schemas.normalize_school(s.school) in schools]
    return list(dict.fromkeys(s.name for s in by_school or by_level))


def agreed_base_name(item_name: str, sub: str) -> Optional[str]:
    """«Зачарованное оружие» + «Секира» → «Зачарованная секира»; None, если фразы нет."""
    match = ENSPELLED_BASE_RE.search(item_name)
    if not match:
        return None
    stem = "Зачарованн" if match[1].lower().startswith("зачар") else "Заговорённ"
    if sub in FEMININE_SUBS:
        ending = "ая"
    elif sub in NEUTER_SUBS:
        ending = "ое"
    elif sub in PLURAL_SUBS:
        ending = "ые"
    else:
        ending = "ый"
    return f"{item_name[:match.start()]}{stem}{ending} {sub.lower()}{item_name[match.end():]}"


def template_variants(
    item: models.Item, spells: list = ()
) -> list[Tuple[Optional[str], Optional[str]]]:
    """Все пары (название, подтип), под которыми предмет может лечь на витрину.

    spells — строки таблицы заклинаний для предметов с is_enspelled.
    """
    subs = []
    if item.is_template:
        if item.sub_category:
            subs = [x.strip() for x in item.sub_category.split(",") if x.strip()]
        else:
            subs = schemas.ITEM_TAXONOMY.get(item.category, [])

    variants = []
    for sub in subs:
        agreed = agreed_base_name(item.name, sub)
        if agreed:
            variants.append((agreed, sub))
            continue
        for pattern in TEMPLATE_WORD_RES:
            if pattern.search(item.name):
                name = pattern.sub(sub, item.name, count=1)
                break
        else:
            name = f"{sub} ({item.name})"
        variants.append((name, sub))
    variants = variants or [(None, None)]

    spell_names = enspelled_spell_names(item, spells) if item.is_enspelled else []
    if not spell_names:
        return variants
    return [
        (f"{strip_level_suffix(name or item.name)} ({spell})", sub)
        for name, sub in variants
        for spell in spell_names
    ]


def resolve_template_item(
    item: models.Item, spells: list = ()
) -> Tuple[Optional[str], Optional[str]]:
    """Превращает DMG-шаблон в конкретный экземпляр с выбранным подтипом и названием."""
    return random.choice(template_variants(item, spells))


def load_spells(db: Session) -> list:
    return (
        db.query(models.Spell.name, models.Spell.level, models.Spell.school)
        .order_by(models.Spell.id)
        .all()
    )


def resolve_manual_item(
    item: models.Item, sub_category: Optional[str], db: Session
) -> Tuple[Optional[str], Optional[str]]:
    """Резолвер для ручной выкладки; выбранный вручную подтип сохраняется."""
    variants = template_variants(item, load_spells(db) if item.is_enspelled else [])
    if sub_category:
        variants = [v for v in variants if v[1] == sub_category] or [(None, sub_category)]
    name, sub = random.choice(variants)
    return name, sub_category or sub


# -- Импорт заклинаний ---------------------------------------------------------

def _entries_text(node) -> str:
    if isinstance(node, str):
        return re.sub(r"\{@\w+ ([^|{}]*)[^{}]*\}", r"\1", node)
    if isinstance(node, list):
        return "\n".join(filter(None, map(_entries_text, node)))
    if isinstance(node, dict):
        body = _entries_text(node.get("entries") or node.get("items") or node.get("entry") or [])
        return "\n".join(filter(None, (node.get("name"), body)))
    return ""


def spell_from_import(raw):
    """Приводит запись 5e.tools к полям SpellCreate; простые записи не меняет."""
    if not isinstance(raw, dict):
        return raw
    data = dict(raw)
    if not data.get("description") and raw.get("entries"):
        data["description"] = _entries_text(
            [raw.get("entries"), raw.get("entriesHigherLevel") or []]
        )
    return data


def is_order_row(inv: models.ShopInventory) -> bool:
    return inv.order_id is not None


def remove_inventory_row(inv: models.ShopInventory, db: Session) -> None:
    """Убирает товар с витрины; выданный или снятый спецзаказ закрывается."""
    if inv.order_id is not None:
        order = db.get(models.SpecialOrder, inv.order_id)
        if order and order.status == "ready":
            order.status = "completed"
    db.delete(inv)


def link_legacy_order_rows(shop_id: int, db: Session) -> None:
    """Связывает строки «[Заказ: ...]» из старых снимков и файлов экспорта."""
    db.flush()
    rows = (
        db.query(models.ShopInventory)
        .filter(models.ShopInventory.shop_id == shop_id)
        .order_by(models.ShopInventory.id)
        .all()
    )
    used = {r.order_id for r in rows if r.order_id is not None}
    orders = (
        db.query(models.SpecialOrder)
        .filter(models.SpecialOrder.shop_id == shop_id, models.SpecialOrder.status == "ready")
        .order_by(models.SpecialOrder.id)
        .all()
    )
    for row in rows:
        name = row.custom_name or ""
        if row.order_id is not None or not name.startswith("[Заказ:"):
            continue
        order = next(
            (
                o
                for o in orders
                if o.id not in used
                and o.item_id == row.item_id
                and name.startswith(f"[Заказ: {o.customer_name}]")
            ),
            None,
        )
        if order:
            row.order_id = order.id
            used.add(order.id)
        else:
            row.is_pinned = True
    db.flush()


def departure_chance(rarity: str, caravans_survived: int) -> float:
    """Вероятность, что старый товар уйдёт с пришедшим караваном."""
    if rarity == "Обычный" or caravans_survived >= 2:
        return 1.0
    if rarity == "Необычный":
        return 0.5
    return 0.5 if caravans_survived == 1 else 0.0


def order_delivery_days(days: int, multiplier: Optional[float]) -> int:
    # Вычитание гасит погрешность float: 10 * 1.1 не должно стать 12 днями
    return max(1, math.ceil(days * float(multiplier or 1.0) - 1e-9))


def validate_item_ids(settings: schemas.ShopSettings, db: Session) -> None:
    wanted = {e.item_id for e in settings.base_shelf} | set(settings.whitelist)
    if not wanted:
        return
    found = {i for (i,) in db.query(models.Item.id).filter(models.Item.id.in_(wanted)).all()}
    missing = sorted(wanted - found)
    if missing:
        raise HTTPException(status_code=422, detail=f"Нет предметов в каталоге: {missing}")


def sync_base_shelf(shop: models.Shop, db: Session, reroll: bool = False) -> None:
    """Приводит витрину в соответствие с базовой полкой.

    Отсутствующие позиции выкладываются, лишние убираются. reroll перебрасывает
    количество у всех (приход каравана). Без него частично распроданные позиции
    не пополняются, а превышающие max_qty перебрасываются.
    """
    db.flush()
    config = {e["item_id"]: e for e in (shop.base_shelf or [])}
    rows = (
        db.query(models.ShopInventory)
        .filter(
            models.ShopInventory.shop_id == shop.id,
            models.ShopInventory.is_base_shelf.is_(True),
        )
        .all()
    )

    present = set()
    for inv in rows:
        entry = config.get(inv.item_id)
        if not entry or inv.item_id in present or inv.quantity <= 0:
            db.delete(inv)
            continue
        present.add(inv.item_id)
        if reroll or inv.quantity > entry["max_qty"]:
            inv.quantity = random.randint(entry["min_qty"], entry["max_qty"])

    missing = [item_id for item_id in config if item_id not in present]
    if missing:
        spells = load_spells(db)
        for item in db.query(models.Item).filter(models.Item.id.in_(missing)).all():
            entry = config[item.id]
            custom_name, custom_sub_category = resolve_template_item(item, spells)
            db.add(
                models.ShopInventory(
                    shop_id=shop.id,
                    item_id=item.id,
                    target_date=normalize_date(shop.current_date),
                    quantity=random.randint(entry["min_qty"], entry["max_qty"]),
                    price=price_from_base(item.base_price, shop.price_multiplier),
                    base_price=float(item.base_price),
                    custom_name=custom_name,
                    custom_sub_category=custom_sub_category,
                    is_base_shelf=True,
                )
            )
    db.flush()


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
            "is_base_shelf": inv.is_base_shelf,
            "caravans_survived": inv.caravans_survived,
            "is_pinned": inv.is_pinned,
            "order_id": inv.order_id,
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

    # Названия для редактора настроек
    referenced_ids = (
        {e["item_id"] for e in (shop.base_shelf or [])}
        | set(shop.whitelist or [])
        | set(shop.blacklisted_items or [])
    )
    referenced_items = []
    if referenced_ids:
        referenced_items = [
            {"id": item_id, "name": name}
            for item_id, name in db.query(models.Item.id, models.Item.name)
            .filter(models.Item.id.in_(referenced_ids))
            .all()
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
        "total_slots": shop.total_slots or 12,
        "consumable_ratio": 30 if shop.consumable_ratio is None else shop.consumable_ratio,
        "supply_interval_days": shop.supply_interval_days or 7,
        "allowed_categories": shop.allowed_categories,
        "base_shelf": shop.base_shelf or [],
        "whitelist": shop.whitelist or [],
        "price_limit": shop.price_limit,
        "order_speed_multiplier": shop.order_speed_multiplier,
        "rarity_weights": shop.rarity_weights,
        "referenced_items": referenced_items,
        "caravan_snapshots": [
            {"id": snap.id, "date": snap.created_at_sim_date.isoformat()}
            for snap in list_caravan_snapshots(shop.id, db)
        ],
        "items": items_data,
        "logs": logs_data,
    }


CARAVAN_SNAPSHOT_KIND = "caravan"
CARAVAN_SNAPSHOT_DEPTH = 3


def is_caravan_snapshot(snapshot: models.ShopSnapshot) -> bool:
    return (snapshot.state_data or {}).get("kind") == CARAVAN_SNAPSHOT_KIND


def list_caravan_snapshots(shop_id: int, db: Session) -> List[models.ShopSnapshot]:
    """Снимки на даты караванов, от свежего к старому."""
    snapshots = (
        db.query(models.ShopSnapshot)
        .filter(models.ShopSnapshot.shop_id == shop_id)
        .order_by(models.ShopSnapshot.id.desc())
        .all()
    )
    return [snap for snap in snapshots if is_caravan_snapshot(snap)]


def save_shop_snapshot(
    shop_id: int,
    db: Session,
    max_depth: int = 5,
    kind: Optional[str] = None,
) -> None:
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
            "caravans_survived": inv.caravans_survived,
            "is_base_shelf": inv.is_base_shelf,
            "is_pinned": inv.is_pinned,
            "order_id": inv.order_id,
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
    if kind:
        snapshot_payload["kind"] = kind

    db.add(
        models.ShopSnapshot(
            shop_id=shop.id,
            created_at_sim_date=shop.current_date,
            state_data=snapshot_payload,
        )
    )
    db.flush()

    # Глубина считается отдельно для дневных снимков и снимков караванов
    all_snapshots = (
        db.query(models.ShopSnapshot)
        .filter(models.ShopSnapshot.shop_id == shop.id)
        .order_by(models.ShopSnapshot.id.desc())
        .all()
    )
    same_kind = [snap for snap in all_snapshots if (snap.state_data or {}).get("kind") == kind]
    for old_snapshot in same_kind[max_depth:]:
        db.delete(old_snapshot)
    db.flush()


def restore_shop_snapshot(
    shop: models.Shop,
    db: Session,
    snapshot_id: Optional[int] = None,
) -> dict:
    """Откат к снимку. Без snapshot_id: к последнему дневному; иначе к снимку каравана."""
    query = db.query(models.ShopSnapshot).filter(models.ShopSnapshot.shop_id == shop.id)
    if snapshot_id is not None:
        last_snapshot = query.filter(models.ShopSnapshot.id == snapshot_id).first()
        if last_snapshot and not is_caravan_snapshot(last_snapshot):
            last_snapshot = None
    else:
        last_snapshot = next(
            (snap for snap in query.order_by(models.ShopSnapshot.id.desc()).all()
             if not is_caravan_snapshot(snap)),
            None,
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

    order_statuses = dict(
        db.query(models.SpecialOrder.id, models.SpecialOrder.status)
        .filter(models.SpecialOrder.shop_id == shop.id)
        .all()
    )
    for entry in state.get("inventory", []):
        if entry["item_id"] not in existing_item_ids:
            continue
        order_id = entry.get("order_id")
        # Отменённый заказ не откатывается, значит и его товар не возвращается
        if order_id is not None and order_statuses.get(order_id) in (None, "cancelled"):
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
                caravans_survived=entry.get("caravans_survived", 0),
                is_base_shelf=entry.get("is_base_shelf", False),
                is_pinned=entry.get("is_pinned", False),
                order_id=order_id,
            )
        )

    # Настройки лавки не откатываются: базовая полка берётся текущая
    sync_base_shelf(shop, db)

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

    link_legacy_order_rows(shop.id, db)

    db.add(
        models.ShopLog(
            shop_id=shop.id,
            date=shop.current_date,
            message=f"⏪ Время отмотано назад на {shop.current_date.isoformat()} (из снимка истории).",
        )
    )
    if snapshot_id is not None:
        # Откат на караван стирает всё, что было после него
        db.query(models.ShopSnapshot).filter(
            models.ShopSnapshot.shop_id == shop.id,
            models.ShopSnapshot.id >= last_snapshot.id,
        ).delete(synchronize_session=False)
    else:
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

    # 1. Ротация старых предметов (спецзаказы, закреплённое и базовую полку не трогаем)
    current_inv = (
        db.query(models.ShopInventory)
        .options(selectinload(models.ShopInventory.item))
        .filter(models.ShopInventory.shop_id == shop.id)
        .all()
    )
    for inv in current_inv:
        if inv.is_base_shelf or inv.is_pinned or is_order_row(inv):
            continue
        rarity = inv.item.rarity if inv.item else "Обычный"
        survived = inv.caravans_survived or 0
        if random.random() >= departure_chance(rarity, survived):
            inv.caravans_survived = survived + 1
            continue
        if rarity in COLLECTOR_RARITIES:
            item_name = inv.custom_name or inv.item.name
            db.add(
                models.ShopLog(
                    shop_id=shop.id,
                    date=curr,
                    message=f"{item_name} выкуплен частным коллекционером / ушёл с караваном",
                )
            )
        db.delete(inv)
    sync_base_shelf(shop, db, reroll=True)

    # 2. Подсчёт свободных слотов без учёта спецзаказов и базовой полки
    random_slot_filters = (
        models.ShopInventory.order_id.is_(None),
        models.ShopInventory.is_base_shelf.is_(False),
    )
    occupied_count = (
        db.query(models.ShopInventory)
        .filter(models.ShopInventory.shop_id == shop.id, *random_slot_filters)
        .count()
    )
    slots_needed = max(0, slots_limit - occupied_count)

    # 3. Разрешённый пул лавки: все ограничения применяются до ролла редкости
    allowed_cats = shop.allowed_categories
    # Предметы базовой полки и так в наличии, случайные слоты они не занимают
    excluded_ids = set(shop.blacklisted_items or []) | {
        e["item_id"] for e in (shop.base_shelf or [])
    }

    item_query = db.query(models.Item)
    if allowed_cats and isinstance(allowed_cats, list):
        item_query = item_query.filter(models.Item.category.in_(allowed_cats))
    if shop.whitelist:
        item_query = item_query.filter(models.Item.id.in_(shop.whitelist))
    if excluded_ids:
        item_query = item_query.filter(models.Item.id.notin_(excluded_ids))
    if shop.price_limit is not None:
        item_query = item_query.filter(models.Item.base_price <= shop.price_limit)

    # Дубль — это совпадение и предмета, и названия на витрине
    on_shelf = {
        (inv.item_id, inv.custom_name or inv.item.name)
        for inv in db.query(models.ShopInventory)
        .options(selectinload(models.ShopInventory.item))
        .filter(models.ShopInventory.shop_id == shop.id)
        if inv.item
    }
    # Ещё не выложенные варианты каждого предмета пула
    catalog = item_query.all()
    spells = load_spells(db)
    free_variants = {
        it.id: [v for v in template_variants(it, spells) if (it.id, v[0] or it.name) not in on_shelf]
        for it in catalog
    }
    all_items = [it for it in catalog if free_variants[it.id]]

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
                *random_slot_filters,
            )
            .count()
        )
        consumables_to_add = max(0, target_consumables_total - current_c_count)

        weights = effective_rarity_weights(shop.rarity_weights)

        for i in range(slots_needed):
            want_consumable = i < consumables_to_add
            preferred, other = (
                (by_rarity_c, by_rarity_p) if want_consumable else (by_rarity_p, by_rarity_c)
            )

            # Выпавшая редкость и всё ниже неё: сначала нужный тип, затем другой
            # Редкости с нулевым весом не подставляются и при понижении
            rolled = RARITY_ORDER.index(roll_rarity(weights))
            chain = [r for r in RARITY_ORDER[: rolled + 1][::-1] if r in weights]
            pool = next(
                (by[r] for by in (preferred, other) for r in chain if by.get(r)), None
            )
            if not pool and shop.whitelist:
                # Узкая лавка: берём самую низкую из более редких в белом списке
                pool = next(
                    (by[r] for r in RARITY_ORDER if r in weights for by in (preferred, other) if by.get(r)),
                    None,
                )
            if not pool:
                continue  # в пуле только более редкие товары — слот остаётся пустым

            chosen = random.choice(pool)
            qty = random.randint(1, 3) if chosen.is_consumable else 1

            price_variance = random.uniform(0.9, 1.2)
            base_price = chosen.base_price * price_variance
            item_price = price_from_base(base_price, mult)
            variants = free_variants[chosen.id]
            custom_name, custom_sub_category = variants.pop(random.randrange(len(variants)))
            if not variants:
                pool.remove(chosen)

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
    db.flush()
    filled = (
        db.query(models.ShopInventory)
        .filter(models.ShopInventory.shop_id == shop.id, *random_slot_filters)
        .count()
    )
    shop.next_supply_date = curr + timedelta(days=interval)
    db.add(
        models.ShopLog(
            shop_id=shop.id,
            date=curr,
            message=f"🐫 Прибыл караван! Занято случайных слотов: {filled} из {slots_limit}.",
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
    inv_items = [inv for inv in all_inv if not is_order_row(inv)]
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
        sync_base_shelf(shop, db)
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
                    order=order,
                )
            )
            db.add(
                models.ShopLog(
                    shop_id=shop.id,
                    date=shop_curr,
                    message=f"📦 Прибыл спецзаказ для {order.customer_name}: {item_name} ({order.price} зм)",
                )
            )
