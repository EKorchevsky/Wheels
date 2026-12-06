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
    10: ["Азурит", "Полосчатый агат", "Голубой кварц", "Глазковый агат", "Гематит", "Лазурит",
         "Малахит", "Моховой агат", "Обсидиан", "Родохрозит", "Тигровый глаз", "Бирюза"],
    50: ["Гелиотроп", "Сердолик", "Халцедон", "Хризопраз", "Цитрин", "Яшма", "Лунный камень",
         "Оникс", "Кварц", "Сардоникс", "Звёздчатый розовый кварц", "Циркон"],
    100: ["Янтарь", "Аметист", "Хризоберилл", "Коралл", "Гранат", "Нефрит", "Гагат", "Жемчуг",
          "Шпинель", "Турмалин"],
    500: ["Александрит", "Аквамарин", "Чёрный жемчуг", "Синяя шпинель", "Хризолит", "Топаз"],
    1000: ["Чёрный опал", "Синий сапфир", "Изумруд", "Огненный опал", "Опал", "Звёздчатый рубин",
           "Звёздчатый сапфир", "Жёлтый сапфир"],
    5000: ["Чёрный сапфир", "Бриллиант", "Гиацинт", "Рубин"],
}
ART = {
    10: ["Серебряный кувшин", "Резная статуэтка из кости", "Золотой браслет",
         "Одежды из золотой парчи", "Чёрная бархатная маска, прошитая серебряной нитью",
         "Медная чаша с серебряной филигранью", "Пара костяных игральных костей с гравировкой",
         "Ручное зеркало в раме из окрашенного дерева", "Вышитый шёлковый платок",
         "Золотой медальон с портретом внутри"],
    250: ["Золотое кольцо с гематитами", "Резная статуэтка из слоновой кости",
          "Золотой браслет с драгоценными камнями",
          "Серебряное ожерелье с подвеской из драгоценного камня", "Бронзовая корона",
          "Шёлковые облачения с золотым шитьём", "Качественный гобелен 10×10 футов",
          "Латунная кружка с инкрустацией из нефрита", "Коробка с фигурками животных из бирюзы",
          "Золотая птичья клетка с электрумовой филигранью"],
    750: ["Серебряный кубок с лунными камнями",
          "Комплект нот с утраченными панихидами известного композитора",
          "Резная деревянная арфа с инкрустацией из слоновой кости и цирконами", "Золотой идол",
          "Золотой гребень в форме дракона с красными гранатами вместо глаз",
          "Пробка для бутылки с сусальным золотом и аметистами",
          "Череп драконорождённого в натуральную величину, отлитый из электрума",
          "Серебряная и золотая брошь",
          "Статуэтка из обсидиана с золотой отделкой и инкрустацией",
          "Раскрашенная золотая военная маска"],
    2500: ["Тонкая золотая цепочка с огненным опалом", "Старый шедевр живописи",
           "Вышитый шёлковый и бархатный плащ с лунными камнями",
           "Платиновый браслет с изумрудом", "Комплект перчаток с вышивкой и драгоценными камнями",
           "Браслет на ногу с драгоценными камнями", "Золотая музыкальная шкатулка",
           "Золотой обруч с 4 аквамаринами", "Повязка на глаз с синими сапфирами и лунными камнями",
           "Ожерелье с маленькими розовыми жемчужинами"],
    7500: ["Золотая корона с драгоценными камнями", "Кольцо из платины с драгоценными камнями",
           "Золотая статуэтка с рубинами", "Золотой кубок с изумрудами",
           "Золотая шкатулка для украшений с платиновой филигранью", "Набор золотых матрёшек",
           "Игровая доска из нефрита с золотыми фишками",
           "Рог для питья из слоновой кости с драгоценными камнями и золотой филигранью",
           "Позолоченная королевская карета или траурная баржа",
           "Церемониальные золотые доспехи с чёрным жемчугом"],
}
BULLION = {
    10: ["Серебряный слиток (2 фунта)"],
    25: ["Серебряный слиток (5 фунтов)"],
    250: ["Золотой слиток (5 фунтов)"],
}
GOODS = {
    1: ["1 фунт имбиря", "Коза"],
    2: ["1 фунт корицы", "1 фунт перца", "Овца"],
    3: ["1 фунт гвоздики", "Свинья"],
    5: ["1 фунт серебра", "1 кв. ярд льна"],
    10: ["1 фунт шёлка", "Корова"],
    15: ["1 фунт шафрана", "Бык"],
    50: ["1 фунт золота"],
    500: ["1 фунт платины"],
}
VALUABLE_TABLES = {"gem": GEMS, "art": ART, "bullion": BULLION, "goods": GOODS}
THEME_WEIGHTS = {
    "arcana": {"gem": 6, "art": 1, "bullion": 1, "goods": 1},
    "armaments": {"gem": 1, "art": 1, "bullion": 6, "goods": 1},
    "implements": {"gem": 1, "art": 1, "bullion": 4, "goods": 4},
    "relics": {"gem": 1, "art": 6, "bullion": 1, "goods": 1},
    "any": {"gem": 1, "art": 1, "bullion": 1, "goods": 1},
}

# Таблицы деталей: (от, до, текст) по d20 / d8
CREATOR = [
    (1, 1, "Аберрация (древний, на первый взгляд покрыт слизью)"),
    (2, 2, "Небожитель (вес вдвое меньше, украшен крыльями, солнцами и звёздами; исчадия считают его отвратительным)"),
    (3, 3, "Последователи Лолс (вес вдвое меньше, украшен пауками и паутиной)"),
    (4, 4, "Дракон (металлы и камни из драконьего сокровища; становится тёплым в пределах 120 фт. от дракона)"),
    (5, 6, "Дварф (прочный, украшен дварфийскими рунами; может быть связан с кланом)"),
    (7, 7, "Элементаль воздуха (вес вдвое меньше, кажется полым; ткань прозрачная)"),
    (8, 8, "Элементаль земли (может быть из камня; в ткань или кожу инкрустированы отполированные камни)"),
    (9, 9, "Элементаль огня (тёплый на ощупь, металл — чёрное железо, покрыт изображениями пламени)"),
    (10, 10, "Элементаль воды (покрыт блестящей рыбьей чешуёй, металл заменён ракушками и кораллом)"),
    (11, 12, "Эльф (вес вдвое меньше, изящные узоры из листьев и лоз)"),
    (13, 13, "Фея (изысканная работа, серебро или мифрил, тусклый свет 5 фт. при лунном свете)"),
    (14, 14, "Исчадие (железо, рог или шкура исчадий, злобные лица и руны; небожители считают его отвратительным)"),
    (15, 15, "Великан (больше обычного, создан великанами для меньших союзников)"),
    (16, 16, "Гном (выглядит обычным и изношенным, может содержать шестерёнки и механизмы)"),
    (17, 19, "Человек (создан людьми для практического применения, без лишних изысков)"),
    (20, 20, "Нежить (украшен костями и черепами, может быть сделан из частей тел, холодный на ощупь)"),
]
HISTORY = [
    (1, 1, "Магия — создан для древнего ордена заклинателей и несёт его символ."),
    (2, 2, "Гибель — создан для борьбы с существами определённого типа (например, аберрациями или драконами)."),
    (3, 3, "Героизм — когда-то принадлежал великому герою; от нового владельца ждут великих дел."),
    (4, 4, "Украшение — посвящён особому событию; украшен камнями и филигранью."),
    (5, 5, "Пророчество — упоминается в пророчестве; его носителю суждено сыграть ключевую роль."),
    (6, 6, "Религия — использовался в религиозных церемониях, несёт символы божества."),
    (7, 7, "Зло — связан с великим злодеянием или известным злодеем."),
    (8, 8, "Символ власти — когда-то был частью королевских регалий или знаком высокой должности."),
]
MINOR_PROPERTY = [
    (1, 2, "Маяк (бонусным действием яркий свет 10 фт. и тусклый ещё 10 фт., или погасить)"),
    (3, 3, "Компас (действием «Магия» определяет магнитный север)"),
    (4, 4, "Искатель (под землёй всегда известна глубина и направление к ближайшему выходу наверх)"),
    (5, 6, "Страж (+2 к инициативе, если владелец не недееспособен)"),
    (7, 8, "Гармоничный (настройка занимает всего 1 минуту)"),
    (9, 9, "Ключ (отпирает конкретный контейнер, дверь или хранилище)"),
    (10, 10, "Тайное послание (скрытая надпись, видимая при особом условии или фазе луны)"),
    (11, 12, "Часовой (слабо светится, если существа выбранного Мастером типа в пределах 120 фт.)"),
    (13, 13, "Песнь (при ударе звучит отрывок древней песни)"),
    (14, 15, "Странный материал (необычный материал без потери прочности)"),
    (16, 16, "Выдержка (защита от температур ниже -18 °C и выше 38 °C)"),
    (17, 17, "Нерушимый (нельзя сломать обычными способами)"),
    (18, 18, "Полководец (действием «Магия» голос слышен на 600 фт. до конца следующего хода)"),
    (19, 19, "Непотопляемый (плавает на воде; преимущество на Силу (Атлетика) при плавании)"),
]
QUIRK = [
    (1, 1, "Блаженный (чувство удачи и оптимизма; рядом могут порхать бабочки)"),
    (2, 2, "Уверенный (придаёт уверенности в себе)"),
    (3, 3, "Алчный (вызывает одержимость материальным богатством)"),
    (4, 4, "Хрупкий (крошится или трескается при использовании, без влияния на свойства)"),
    (5, 5, "Громкий (издаёт звон, крик или гул при использовании)"),
    (6, 6, "Метаморфный (периодически слегка меняет внешний вид)"),
    (7, 7, "Болезненный (безвредная вспышка боли при использовании)"),
    (8, 8, "Отталкивающий (неприятно прикасаться и держать при себе)"),
]


def _lookup(table: List[Tuple[int, int, str]], roll: int) -> str:
    for lo, hi, text in table:
        if lo <= roll <= hi:
            return text
    raise ValueError(f"Нет записи для броска {roll}")


def resolve_mode(mode: str, themes: set) -> str:
    if mode != "auto":
        return mode
    return "hoard" if themes & MAGIC_THEMES else "individual"


def _theme_of(themes: set, rng: random.Random) -> str:
    named = [t for t in ("arcana", "armaments", "implements", "relics") if t in themes]
    return rng.choice(named) if named else "any"


BULLION_WEIGHT_LB = {10: 2, 25: 5, 250: 5}


def loot_weight_lb(coins: dict, valuables: List[dict]) -> float:
    """Вес монет (50 шт. = 1 фнт) и слитков в фунтах."""
    weight = (coins["gp"] + coins["pp"]) / 50
    for v in valuables:
        if v["kind"] == "bullion":
            weight += BULLION_WEIGHT_LB.get(v["value_gp"], 5) * v["count"]
    return round(weight, 1)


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
    """Превращает 30–65% пула в ценности (пачками одинаковых предметов).

    Сумма value_gp*count всех ценностей ≤ budget ≤ pool_gp, поэтому
    монеты (pool - ценности) остаются неотрицательными.
    """
    budget = int(pool_gp * rng.uniform(0.30, 0.65))
    weights = THEME_WEIGHTS.get(theme, THEME_WEIGHTS["any"])
    kinds = list(weights)
    picked: Counter = Counter()
    for _ in range(300):
        options = [
            (kind, value)
            for kind in kinds
            for value in VALUABLE_TABLES[kind]
            if value <= budget
        ]
        if not options:
            break
        # Крупные значения чуть предпочтительнее
        w = [weights[k] * (v ** 0.5) for k, v in options]
        kind, value = rng.choices(options, weights=w)[0]
        name = rng.choice(VALUABLE_TABLES[kind][value])
        max_batch = max(1, min(budget // value, 60))
        batch = rng.randint(max(1, max_batch // 2), max_batch)
        picked[(kind, value, name)] += batch
        budget -= value * batch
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


def _clean_url(url: Optional[str]) -> Optional[str]:
    """Возвращает ссылку, только если это реальный http(s) URL (не пусто/заглушка)."""
    url = (url or "").strip()
    if not url.lower().startswith(("http://", "https://")):
        return None
    return url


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


def _minor_property(rng: random.Random) -> str:
    roll = rng.randint(1, 20)
    if roll < 20:
        return _lookup(MINOR_PROPERTY, roll)
    # 20 — два разных свойства из 1..19
    first, second = rng.sample(range(1, 20), 2)
    texts = [_lookup(MINOR_PROPERTY, first), _lookup(MINOR_PROPERTY, second)]
    if texts[0] == texts[1]:  # оба броска попали в один диапазон
        others = [t for _, _, t in MINOR_PROPERTY if t != texts[0]]
        texts[1] = rng.choice(others)
    return "; ".join(texts)


def roll_flavor(rng: random.Random) -> dict:
    return {
        "creator": _lookup(CREATOR, rng.randint(1, 20)),
        "history": _lookup(HISTORY, rng.randint(1, 8)),
        "minor_property": _minor_property(rng),
        "quirk": _lookup(QUIRK, rng.randint(1, 8)),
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

    cm = float(payload.coin_multiplier)
    valuables: List[dict] = []
    magic: List[dict] = []
    if mode == "individual":
        coins, rolled = roll_individual(groups, rng)
        if cm != 1:
            coins = {cur: round(amount * cm) for cur, amount in coins.items()}
            rolled += f" ×{cm:g}"
        total = coins["gp"] + coins["pp"] * 10
    else:
        (n, sides, mult), (kn, ks, kadd) = HOARD[tier]
        total = round(_dice(rng, n, sides) * mult * cm)
        rolled = HOARD_LABEL[tier] + (f" ×{cm:g}" if cm != 1 else "")
        if payload.split_valuables:
            valuables = split_pool(total, theme, rng)
        coin_gp = total - sum(v["value_gp"] * v["count"] for v in valuables)
        coins = {"gp": coin_gp, "pp": 0}
        count = max(0, _dice(rng, kn, ks) + kadd) * (2 if payload.dragon_lair_magic else 1)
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
                "source_url": _clean_url(item.source_url) if item else None,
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
        "weight_lb": loot_weight_lb(coins, valuables),
    }
