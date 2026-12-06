"""Генератор сокровищ по DMG 2024 (генерация на лету, без хранения)."""

import random
from collections import Counter
from typing import Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

import backend.models as models

MAGIC_THEMES = {"arcana", "armaments", "implements", "relics", "any"}
RARITIES = ["Обычный", "Необычный", "Редкий", "Очень редкий", "Легендарный"]


def tier_of(cr: float) -> int:
    if cr <= 4:
        return 1
    if cr <= 10:
        return 2
    if cr <= 16:
        return 3
    return 4


def _dice(rng: random.Random, n: int, sides: int) -> int:
    return sum(rng.randint(1, sides) for _ in range(n))


# (кубики, множитель, валюта)
INDIVIDUAL = {
    1: (3, 6, 1, "gp"),
    2: (2, 8, 10, "gp"),
    3: (2, 10, 10, "pp"),
    4: (2, 8, 100, "pp"),
}
# монеты: (n, sides, mult); предметы: (n, sides, add)
HOARD = {
    1: ((2, 4, 100), (1, 4, -1)),
    2: ((8, 10, 100), (1, 3, 0)),
    3: ((8, 8, 1000), (1, 4, 0)),
    4: ((6, 10, 10000), (1, 6, 0)),
}
HOARD_LABEL = {1: "2d4×100 зм", 2: "8d10×100 зм", 3: "8d8×1000 зм", 4: "6d10×10000 зм"}
INDIVIDUAL_LABEL = {1: "3d6 зм", 2: "2d8×10 зм", 3: "2d10×10 пм", 4: "2d8×100 пм"}

# Пороги 1d100 (верхняя граница включительно)
RARITY_TABLE: Dict[int, List[Tuple[int, str]]] = {
    1: [(54, "Обычный"), (91, "Необычный"), (100, "Редкий")],
    2: [(30, "Обычный"), (81, "Необычный"), (98, "Редкий"), (100, "Очень редкий")],
    3: [(11, "Обычный"), (34, "Необычный"), (70, "Редкий"), (93, "Очень редкий"), (100, "Легендарный")],
    4: [(20, "Редкий"), (64, "Очень редкий"), (100, "Легендарный")],
}

THEME_CATEGORIES = {
    "arcana": ["Свитки", "Зелья", "Посохи", "Волшебные палочки", "Кольца"],
    "armaments": ["Оружие", "Броня", "Щит"],
    "implements": ["Чудесные предметы", "Посохи", "Волшебные палочки"],
    "relics": ["Чудесные предметы", "Кольца"],
}

GEMS = {
    10: ["Азурит", "Агат", "Тигровый глаз", "Гематит"],
    50: ["Лунный камень", "Оникс", "Сердолик", "Горный хрусталь"],
    100: ["Аметист", "Гранат", "Жемчужина", "Турмалин"],
    500: ["Аквамарин", "Чёрная жемчужина", "Топаз", "Перидот"],
    1000: ["Чёрный опал", "Изумруд", "Огненный опал", "Сапфир"],
    5000: ["Чёрный сапфир", "Алмаз", "Рубин", "Звёздный сапфир"],
}
ART = {
    10: ["Серебряный кубок", "Резная костяная статуэтка"],
    250: ["Золотое кольцо с гравировкой", "Расшитая шёлковая накидка"],
    750: ["Серебряная диадема", "Позолоченная шкатулка"],
    2500: ["Золотая корона с самоцветами", "Старинная гобеленовая карта"],
    7500: ["Усыпанный камнями скипетр", "Золотой кубок с рубинами"],
}
BULLION = {
    10: ["Медный слиток"],
    25: ["Серебряный слиток"],
    250: ["Золотой слиток"],
}
GOODS = {
    1: ["Мешок соли"],
    5: ["Тюк хлопка"],
    15: ["Бочонок пряностей"],
    50: ["Рулон шёлка"],
    100: ["Мешок шафрана"],
    500: ["Бочка редких специй"],
}
VALUABLE_TABLES = {"gem": GEMS, "art": ART, "bullion": BULLION, "goods": GOODS}
THEME_WEIGHTS = {
    "arcana": {"gem": 6, "art": 1, "bullion": 1, "goods": 1},
    "armaments": {"gem": 1, "art": 1, "bullion": 6, "goods": 1},
    "implements": {"gem": 1, "art": 1, "bullion": 4, "goods": 4},
    "relics": {"gem": 1, "art": 6, "bullion": 1, "goods": 1},
    "any": {"gem": 1, "art": 1, "bullion": 1, "goods": 1},
}

CREATOR = [
    "Эльфийские мастера", "Дварфийские кузнецы", "Гномьи изобретатели", "Гоблиноидный шаман",
    "Великан-ремесленник", "Дракон-хранитель", "Забытый бог ремёсел", "Культ тёмного бога",
    "Мастера феерии", "Инфернальный контракт", "Небесный артефактор", "Древний империй людей",
    "Безумный волшебник", "Орден паладинов", "Гильдия странствующих магов", "Друидический круг",
    "Подземные мастера дроу", "Лич-коллекционер", "Неизвестный автор", "Создан самим героем былых времён",
]
HISTORY = [
    "Принадлежал легендарному герою, павшему в бою.",
    "Был украден из королевской сокровищницы.",
    "Веками пролежал в затопленном склепе.",
    "Передавался в роду, пока род не угас.",
    "Служил призом на давно забытом турнире.",
    "Был выкуплен у пленителей за целое состояние.",
    "Участвовал в известной битве и пережил её.",
    "О нём слагают песни, но истину знают немногие.",
]
MINOR_PROPERTY = [
    "Слабо светится в темноте.", "Тихо напевает рядом с нежитью.", "Всегда тёплый на ощупь.",
    "Не покрывается грязью и пылью.", "Меняет оттенок в зависимости от погоды.",
    "Пахнет цветами или дымом.", "Отбрасывает цветную тень.", "Звенит при приближении опасности.",
    "Никогда не ржавеет и не тускнеет.", "Шепчет на неизвестном языке.", "Притягивает мелких птиц.",
    "Покрыт рунами, которые никто не может прочесть.", "Легко прячется в кармане и всегда находится.",
    "Слегка вибрирует рядом с магией.", "Чуть легче, чем должен быть.", "Украшен чьим-то гербом.",
    "Тихо тикает, как часы.", "Охлаждает напитки рядом с собой.", "Оставляет на коже след инея.",
    "Меняет форму рукояти под руку владельца.",
]
QUIRK = [
    "Требует, чтобы к нему обращались по имени.", "Ревнует: недолюбливает другие магические вещи.",
    "Любит громкие песни и заглушает тишину.", "Иногда бормочет подсказки невпопад.",
    "Отказывается работать под дождём.", "Притягивает неудачу в мелочах.",
    "Жаждет славы и требует, чтобы им хвастались.", "Время от времени пропадает и возвращается.",
]


def resolve_mode(mode: str, themes: set) -> str:
    if mode != "auto":
        return mode
    return "hoard" if themes & MAGIC_THEMES else "individual"


def _theme_of(themes: set, rng: random.Random) -> str:
    named = [t for t in ("arcana", "armaments", "implements", "relics") if t in themes]
    return rng.choice(named) if named else "any"


def roll_individual(groups: List[Tuple[float, int]], rng: random.Random):
    coins = {"gp": 0, "pp": 0}
    parts = []
    for cr, count in groups:
        n, sides, mult, cur = INDIVIDUAL[tier_of(cr)]
        amount = _dice(rng, n, sides) * mult * count
        coins[cur] += amount
        parts.append(f"{INDIVIDUAL_LABEL[tier_of(cr)]} × {count}")
    return coins, "; ".join(parts)


def split_pool(pool_gp: int, theme: str, rng: random.Random) -> List[dict]:
    """Превращает 30–65% пула в ценности; сумма ценностей ≤ доли пула."""
    budget = int(pool_gp * rng.uniform(0.30, 0.65))
    weights = THEME_WEIGHTS.get(theme, THEME_WEIGHTS["any"])
    kinds = list(weights)
    picked: Counter = Counter()
    for _ in range(30):
        options = [
            (kind, value)
            for kind in kinds
            for value in VALUABLE_TABLES[kind]
            if value <= budget
        ]
        if not options:
            break
        # Ценность подбирается под остаток; крупные значения чуть предпочтительнее
        w = [weights[k] * (v ** 0.5) for k, v in options]
        kind, value = rng.choices(options, weights=w)[0]
        name = rng.choice(VALUABLE_TABLES[kind][value])
        picked[(kind, value, name)] += 1
        budget -= value
    return [
        {"kind": k, "name": n, "value_gp": v, "count": c}
        for (k, v, n), c in sorted(picked.items(), key=lambda x: (x[0][0], x[0][1]))
    ]


def roll_rarity(tier: int, rng: random.Random) -> Tuple[int, str]:
    roll = rng.randint(1, 100)
    for top, name in RARITY_TABLE[tier]:
        if roll <= top:
            return roll, name
    return roll, RARITY_TABLE[tier][-1][1]


def _pick_item(db: Session, rarity: str, theme: str, rng: random.Random) -> Optional[models.Item]:
    base = db.query(models.Item).filter(models.Item.is_template.is_(False))
    # Нет предметов нужной редкости — пробуем ближайшие снизу, затем сверху
    idx = RARITIES.index(rarity)
    order = [rarity] + RARITIES[:idx][::-1] + RARITIES[idx + 1:]
    for r in order:
        items = base.filter(models.Item.rarity == r).all()
        if not items:
            continue
        preferred_cats = THEME_CATEGORIES.get(theme)
        if preferred_cats and rng.random() < 0.7:
            preferred = [i for i in items if i.category in preferred_cats]
            if preferred:
                return rng.choice(preferred)
        return rng.choice(items)
    return None


def roll_flavor(rng: random.Random) -> dict:
    return {
        "creator": CREATOR[rng.randint(1, 20) - 1],
        "history": HISTORY[rng.randint(1, 8) - 1],
        "minor_property": MINOR_PROPERTY[rng.randint(1, 20) - 1],
        "quirk": QUIRK[rng.randint(1, 8) - 1],
    }


def generate_loot(db: Session, payload, rng: Optional[random.Random] = None) -> dict:
    rng = rng or random.Random()
    if payload.monsters:
        groups = [(m.cr, m.count) for m in payload.monsters]
        themes = {t.lower() for m in payload.monsters for t in m.treasure}
    else:
        groups = [(payload.cr, 1)]
        themes = {payload.theme.lower()} if payload.theme else set()
    max_cr = max(cr for cr, _ in groups)
    tier = tier_of(max_cr)
    mode = resolve_mode(payload.mode, themes)
    theme = _theme_of(themes, rng)

    valuables: List[dict] = []
    magic: List[dict] = []
    if mode == "individual":
        coins, rolled = roll_individual(groups, rng)
        total = coins["gp"] + coins["pp"] * 10
    else:
        (n, sides, mult), (kn, ks, kadd) = HOARD[tier]
        mult_x = payload.hoard_multiplier
        total = _dice(rng, n, sides) * mult * mult_x
        rolled = HOARD_LABEL[tier] + (f" ×{mult_x}" if mult_x > 1 else "")
        if payload.split_valuables:
            valuables = split_pool(total, theme, rng)
        coin_gp = total - sum(v["value_gp"] * v["count"] for v in valuables)
        coins = {"gp": coin_gp, "pp": 0}
        count = max(0, _dice(rng, kn, ks) + kadd) * mult_x
        for _ in range(count):
            roll, rarity = roll_rarity(tier, rng)
            item = _pick_item(db, rarity, theme, rng)
            entry = {
                "rarity": item.rarity if item else rarity,
                "roll": roll,
                "item_id": item.id if item else None,
                "name": item.name if item else f"Магический предмет ({rarity})",
                "category": item.category if item else None,
                "sub_category": item.sub_category if item else None,
                "base_price": item.base_price if item else None,
                "source_url": item.source_url if item else None,
                "flavor": roll_flavor(rng) if payload.include_flavor else None,
            }
            magic.append(entry)
    return {
        "mode": mode,
        "tier": tier,
        "max_cr": max_cr,
        "rolled": rolled,
        "coins": coins,
        "valuables": valuables,
        "magic_items": magic,
        "total_gp": total,
    }
