"""Константы и справочники для конструктора энкаунтеров (DMG 2024, Занатар).

Здесь только данные, без логики и зависимостей.
"""

# CR -> (числовое значение, XP)
CR_TABLE = {
    "0": (0.0, 10),
    "1/8": (0.125, 25),
    "1/4": (0.25, 50),
    "1/2": (0.5, 100),
    **{
        str(cr): (float(cr), xp)
        for cr, xp in enumerate(
            [
                200, 450, 700, 1100, 1800, 2300, 2900, 3900, 5000, 5900,
                7200, 8400, 10000, 11500, 13000, 15000, 18000, 20000, 22000, 25000,
                33000, 41000, 50000, 62000, 75000, 90000, 105000, 120000, 135000, 155000,
            ],
            start=1,
        )
    },
}

DIFFICULTIES = ("low", "moderate", "high")

# Уровень персонажа -> XP-бюджет на одного персонажа (low, moderate, high)
XP_BUDGET_PER_CHARACTER = {
    1: (50, 75, 100),
    2: (100, 150, 200),
    3: (150, 225, 400),
    4: (250, 375, 500),
    5: (500, 750, 1100),
    6: (600, 1000, 1400),
    7: (750, 1300, 1700),
    8: (1000, 1700, 2100),
    9: (1300, 2000, 2600),
    10: (1600, 2300, 3100),
    11: (1900, 2900, 4100),
    12: (2200, 3700, 4700),
    13: (2600, 4200, 5400),
    14: (2900, 4900, 6200),
    15: (3300, 5400, 7800),
    16: (3800, 6100, 9800),
    17: (4500, 7200, 11700),
    18: (5000, 8700, 14200),
    19: (5500, 10700, 17200),
    20: (6400, 13200, 22000),
}

TABLE_DICE = {
    "hexcrawl_2d6": "2d6",
    "region_d100": "1d100",
    "region_d20": "1d20",
    "single": "single",
}

# Предохранители автозаполнения
MAX_CREATURES_PER_CHARACTER = 2
MIN_XP_SHARE_PER_MONSTER = 0.12
MAX_HORDE_CREATURES = 60
ANCHOR_SLOT_SHARE = 0.4

# ---------------------------------------------------------------------------
# Таблицы бросков. Формулировки личности и взаимоотношений — краткие
# русские варианты, а не дословный текст книг: сверьте их со своим изданием.
# ---------------------------------------------------------------------------

# Начальное отношение: бросок 1d12; 1d6, 1d6+3 и 1d6+6 смещают результат
ATTITUDE_PRESETS = ("1d12", "1d6", "1d6+3", "1d6+6")
ATTITUDE_BANDS = [(4, "Враждебное"), (8, "Равнодушное"), (12, "Дружественное")]

MONSTER_PERSONALITY = [  # 1d8
    "Трусливое: отступает при первой серьёзной угрозе",
    "Жадное: интересуется добычей и готово торговаться",
    "Любопытное: изучает пришельцев, прежде чем действовать",
    "Агрессивное: ищет повод для драки",
    "Осторожное: держит дистанцию и использует укрытия",
    "Высокомерное: требует уважения и подношений",
    "Голодное: думает прежде всего о еде",
    "Усталое: хочет, чтобы его оставили в покое",
]

MONSTER_RELATIONSHIPS = [  # 1d6
    "Соперничают: каждый старается опередить других",
    "Один командует, остальные подчиняются из страха",
    "Сплочены и защищают друг друга",
    "Недоверие: кто-то готов предать остальных",
    "Только что поссорились и спорят",
    "Действуют по расчёту, пока это выгодно",
]

# Биом -> (число костей, граней): результат умножается на 10 футов
ENCOUNTER_DISTANCE_DICE = {
    "arctic": (6, 6),
    "desert": (6, 6),
    "grassland": (6, 6),
    "water": (6, 6),
    "underwater": (6, 6),
    "coastal": (2, 10),
    "hill": (2, 10),
    "forest": (2, 8),
    "swamp": (2, 8),
    "mountain": (4, 10),
    "underdark": (2, 6),
    "urban": (2, 6),
}

ENVIRONMENT_ALIASES = {"hills": "hill"}

_ADJACENCY = {
    "arctic": ["mountain"],
    "forest": ["hill", "grassland"],
    "swamp": ["coastal", "forest"],
    "desert": ["mountain", "hill"],
    "coastal": ["underwater", "grassland"],
    "underdark": ["mountain", "swamp"],
}

# Смежность симметрична
ADJACENT_ENVIRONMENTS: dict[str, set[str]] = {}
for _env, _neighbours in _ADJACENCY.items():
    for _other in _neighbours:
        ADJACENT_ENVIRONMENTS.setdefault(_env, set()).add(_other)
        ADJACENT_ENVIRONMENTS.setdefault(_other, set()).add(_env)

# Слова, по которым нельзя судить о родстве статблоков
NAME_STOPWORDS = {
    "swarm", "giant", "young", "adult", "ancient", "greater", "lesser", "elder",
    "dire", "wyrmling", "of", "the",
}

COMBAT_TAG_KEYS = (
    "actionTags", "traitTags", "miscTags", "damageTags", "damageTagsSpell",
    "conditionInflict", "conditionInflictSpell", "senseTags", "languageTags",
    "savingThrowForced",
)

# Категории, которые доступны в фильтре tag (плюс creature_tags)
FILTERABLE_TAG_KEYS = ("actionTags", "traitTags", "miscTags")

STATBLOCK_KEYS = (
    "hp", "speed", "initiative", "str", "dex", "con", "int", "wis", "cha", "save",
    "skill", "senses", "passive", "resist", "immune", "conditionImmune", "languages",
    "trait", "action", "bonus", "reaction", "legendary", "spellcasting",
    "legendaryActionsLair",
)
