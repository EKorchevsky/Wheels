import random
import datetime
from sqlalchemy.orm import Session
from backend.models import Shop, Item, ShopInventory, ShopLog
from backend.schemas import ITEM_TAXONOMY

RARITY_ORDER = ["Легендарный", "Очень редкий", "Редкий", "Необычный", "Обычный"]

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

def get_item_with_fallback(db: Session, allowed_categories: list, is_consumable: bool, target_rarity: str):
    idx = RARITY_ORDER.index(target_rarity)
    for rarity in RARITY_ORDER[idx:]:
        query = db.query(Item).filter(
            Item.is_consumable == is_consumable,
            Item.rarity == rarity
        )
        if allowed_categories:
            query = query.filter(Item.category.in_(allowed_categories))
        items = query.all()
        if items:
            return random.choice(items)
    
    # Резервный поиск без учета редкости
    query = db.query(Item).filter(Item.is_consumable == is_consumable)
    if allowed_categories:
        query = query.filter(Item.category.in_(allowed_categories))
    items = query.all()
    return random.choice(items) if items else None

def calculate_quotas(shop: Shop):
    total = shop.total_slots
    r_sum = shop.ratio_consumables_x + shop.ratio_consumables_y
    if r_sum > 0:
        consumables_quota = int(total * (shop.ratio_consumables_x / r_sum))
    else:
        consumables_quota = total // 4
    permanents_quota = max(0, total - consumables_quota)
    return consumables_quota, permanents_quota

def generate_initial_inventory(db: Session, shop: Shop):
    consumables_quota, permanents_quota = calculate_quotas(shop)
    
    records = []
    # 1. Расходники (зелья, свитки)
    for _ in range(consumables_quota):
        rarity = roll_rarity_d2445()
        item = get_item_with_fallback(db, shop.allowed_categories, is_consumable=True, target_rarity=rarity)
        if item:
            final_name, final_sub = resolve_item_details(item)
            price = max(1, int(item.base_price * shop.price_multiplier * random.uniform(0.9, 1.2)))
            records.append(ShopInventory(
                shop_id=shop.id,
                item_id=item.id,
                target_date=shop.current_date,
                quantity=random.randint(2, 5),
                price=price,
                custom_name=final_name,
                custom_sub_category=final_sub
            ))
            
    # 2. Нерасходники (оружие, броня, чудесные предметы)
    for _ in range(permanents_quota):
        rarity = roll_rarity_d2445()
        item = get_item_with_fallback(db, shop.allowed_categories, is_consumable=False, target_rarity=rarity)
        if item:
            final_name, final_sub = resolve_item_details(item)
            price = max(1, int(item.base_price * shop.price_multiplier * random.uniform(0.9, 1.2)))
            records.append(ShopInventory(
                shop_id=shop.id,
                item_id=item.id,
                target_date=shop.current_date,
                quantity=1,
                price=price,
                custom_name=final_name,
                custom_sub_category=final_sub
            ))
            
    db.add_all(records)
    db.commit()
 
def resolve_item_details(item: Item):
    if not getattr(item, "is_template", False):
        return item.name, item.sub_category

    name = item.name
    sub_cat = item.sub_category

    if item.category == "Оружие":
        sub_cat = random.choice(ITEM_TAXONOMY["Оружие"])
        if "оружие" in name.lower():
            import re
            name = re.sub(r'(?i)оружие', sub_cat, name)
        else:
            name = f"{sub_cat} ({item.name})"

    elif item.category == "Броня":
        sub_cat = random.choice(ITEM_TAXONOMY["Броня"])
        if "доспех" in name.lower():
            import re
            name = re.sub(r'(?i)доспех', sub_cat, name)
        else:
            name = f"{sub_cat} ({item.name})"

    return name, sub_cat

def simulate_npc_purchases(db: Session, shop: Shop, target_date: datetime.date, current_items: list):
    purchases_count = max(0, random.randint(1, 4) - 2)
    if purchases_count == 0 or not current_items:
        return

    for _ in range(purchases_count):
        if not current_items:
            break
            
        r_roll = random.randint(1, 100)
        if r_roll <= 80:
            target_rarity = "Обычный"
        elif r_roll <= 95:
            target_rarity = "Необычный"
        elif r_roll <= 99:
            target_rarity = "Редкий"
        else:
            target_rarity = "Очень редкий"

        matching = [inv for inv in current_items if inv.item.rarity == target_rarity]
        chosen = None

        if matching:
            chosen = random.choice(matching)
        else:
            if random.random() < 0.5:
                fallback_pool = [inv for inv in current_items if inv.item.rarity in ["Обычный", "Необычный", "Редкий"]]
                if fallback_pool:
                    chosen = random.choice(fallback_pool)

        if chosen:
            # Выводим конкретизированное имя (например, "Глефа +1"), если оно есть
            item_display_name = chosen.custom_name or chosen.item.name
            msg = f"NPC купил {item_display_name} ({chosen.item.rarity}) за {chosen.price} зм."
            db.add(ShopLog(shop_id=shop.id, date=target_date, message=msg))
            
            if chosen.item.is_consumable:
                chosen.quantity -= 1
                if chosen.quantity <= 0:
                    current_items.remove(chosen)
            else:
                current_items.remove(chosen)

def simulate_day_forward(db: Session, shop: Shop, from_date: datetime.date, to_date: datetime.date):
    prev_inventory = db.query(ShopInventory).filter(
        ShopInventory.shop_id == shop.id,
        ShopInventory.target_date == from_date
    ).all()

    # Вспомогательный класс для симуляции в памяти
    class TempItem:
        def __init__(self, item_id, item, quantity, price, custom_name, custom_sub_category):
            self.item_id = item_id
            self.item = item
            self.quantity = quantity
            self.price = price
            self.custom_name = custom_name
            self.custom_sub_category = custom_sub_category

    temp_list = [
        TempItem(
            item_id=entry.item_id,
            item=entry.item,
            quantity=entry.quantity,
            price=entry.price,
            custom_name=entry.custom_name,
            custom_sub_category=entry.custom_sub_category
        )
        for entry in prev_inventory
    ]

    # Симуляция покупок NPC
    simulate_npc_purchases(db, shop, to_date, temp_list)

    # Проверка прибытия каравана поставки
    if to_date >= shop.next_supply_date:
        db.add(ShopLog(shop_id=shop.id, date=to_date, message="Прибыл караван с новой поставкой! Обычные товары обновлены."))
        
        # Списываем все обычные вещи
        temp_list = [inv for inv in temp_list if inv.item.rarity != "Обычный"]
        
        consumables_quota, permanents_quota = calculate_quotas(shop)
        current_consumables = sum(1 for inv in temp_list if inv.item.is_consumable)
        current_permanents = sum(1 for inv in temp_list if not inv.item.is_consumable)
        
        # Добираем расходники
        for _ in range(max(0, consumables_quota - current_consumables)):
            rarity = roll_rarity_d2445()
            item = get_item_with_fallback(db, shop.allowed_categories, is_consumable=True, target_rarity=rarity)
            if item:
                final_name, final_sub = resolve_item_details(item)
                price = max(1, int(item.base_price * shop.price_multiplier * random.uniform(0.9, 1.2)))
                temp_list.append(TempItem(
                    item_id=item.id,
                    item=item,
                    quantity=random.randint(2, 5),
                    price=price,
                    custom_name=final_name,
                    custom_sub_category=final_sub
                ))
                
        # Добираем постоянные предметы
        for _ in range(max(0, permanents_quota - current_permanents)):
            rarity = roll_rarity_d2445()
            item = get_item_with_fallback(db, shop.allowed_categories, is_consumable=False, target_rarity=rarity)
            if item:
                final_name, final_sub = resolve_item_details(item)
                price = max(1, int(item.base_price * shop.price_multiplier * random.uniform(0.9, 1.2)))
                temp_list.append(TempItem(
                    item_id=item.id,
                    item=item,
                    quantity=1,
                    price=price,
                    custom_name=final_name,
                    custom_sub_category=final_sub
                ))

        # Назначаем следующую поставку
        interval = random.randint(shop.supply_days_min, shop.supply_days_max)
        shop.next_supply_date = to_date + datetime.timedelta(days=interval)

    # Сохраняем слепок нового дня в БД
    new_records = [
        ShopInventory(
            shop_id=shop.id,
            item_id=inv.item_id,
            target_date=to_date,
            quantity=inv.quantity,
            price=inv.price,
            custom_name=inv.custom_name,
            custom_sub_category=inv.custom_sub_category
        )
        for inv in temp_list
    ]
    db.add_all(new_records)
    db.commit()