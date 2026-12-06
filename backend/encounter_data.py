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
# Таблицы бросков (DMG 2024, русский текст)
# ---------------------------------------------------------------------------

# Начальное отношение: бросок 1d12; 1d6, 1d6+3 и 1d6+6 смещают результат
ATTITUDE_PRESETS = ("1d12", "1d6", "1d6+3", "1d6+6")
ATTITUDE_BANDS = [(4, "Враждебное"), (8, "Равнодушное"), (12, "Дружественное")]

MONSTER_PERSONALITIES = [  # 1d8
    "Трусливый; легко сдаётся.",
    "Жадный; жаждет сокровищ.",
    "Лицемерный; демонстрирует храбрость, но бежит от опасности.",
    "Вспыльчивый; плохо обучен и легко выходит из себя.",
    "Фанатичный; готов умереть в бою.",
    "Храбрый; стойко противостоит опасности.",
    "Язвительный; насмехается над врагами.",
    "Сдержанный; трудно вывести из себя.",
]

MONSTER_RELATIONSHIPS = [  # 1d6
    "Два монстра жестоко соперничают друг с другом; каждый хочет, чтобы другой страдал.",
    "Одного монстра запугивают другие; он отступает и убегает при первой возможности.",
    "Один монстр почитаем всеми; многие умрут за него.",
    "Одним монстром восхищаются; многие попытаются помочь ему или произвести на него впечатление.",
    "Один монстр заботится только о себе.",
    "Один монстр запугивает других; он заставляет их рисковать собой, но они хотят его поражения.",
]

# Биом -> (число костей, граней): результат умножается на 10 футов
# (кубики, грани) × 10 фт.; для остальных биомов — DEFAULT
ENCOUNTER_DISTANCE_DICE = {
    "underdark": (1, 6),
    "urban": (1, 6),
    "forest": (2, 8),
    "swamp": (2, 8),
    "coastal": (2, 8),
    "hill": (2, 10),
    "mountain": (2, 10),
    "grassland": (6, 6),
    "desert": (6, 6),
    "arctic": (6, 6),
}
DEFAULT_ENCOUNTER_DISTANCE_DICE = (2, 8)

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

# Шаблон «Хозяин и звери» доступен только партиям до этого уровня включительно
BEAST_MASTER_MAX_PARTY_LEVEL = 10

# Движения для фильтра movement_tags
MOVEMENT_TAGS = ("fly", "swim", "burrow", "climb", "hover", "stealth")
SIZE_CODES = ("T", "S", "M", "L", "H", "G")

# Категории, которые доступны в фильтре tag (плюс creature_tags)
FILTERABLE_TAG_KEYS = ("actionTags", "traitTags", "miscTags")

STATBLOCK_KEYS = (
    "hp", "speed", "initiative", "str", "dex", "con", "int", "wis", "cha", "save",
    "skill", "senses", "passive", "resist", "immune", "conditionImmune", "languages",
    "trait", "action", "bonus", "reaction", "legendary", "spellcasting",
    "legendaryActionsLair", "isNpc", "isNamedCreature",
)
