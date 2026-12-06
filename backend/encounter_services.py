"""Логика конструктора энкаунтеров: импорт 5e.tools, математика DMG 2024,
автозаполнение таблиц и бросок.

Функции принимают объект random.Random, чтобы результат можно было воспроизвести.
"""

import random
import re
from dataclasses import dataclass
from typing import Any, List, Optional

from sqlalchemy.orm import Session

import backend.encounter_data as data
import backend.models as models

# =========================================================================
# Формулы кубиков
# =========================================================================

_DICE_RE = re.compile(r"^(\d{1,3})d(\d{1,4})(?:([+-])(\d{1,4}))?$")
_INT_RE = re.compile(r"^\d{1,4}$")


@dataclass(frozen=True)
class Dice:
    text: str
    count: int
    sides: int
    modifier: int

    @property
    def min(self) -> int:
        return max(0, self.count + self.modifier)

    @property
    def max(self) -> int:
        return max(0, self.count * self.sides + self.modifier)

    @property
    def avg(self) -> float:
        return max(0.0, self.count * (self.sides + 1) / 2 + self.modifier)

    def roll(self, rng: random.Random) -> int:
        total = sum(rng.randint(1, self.sides) for _ in range(self.count))
        return max(0, total + self.modifier)


def parse_dice(formula: str) -> Dice:
    """Разбирает `XdY`, `XdY+Z`, `XdY-Z` или целое число."""
    text = re.sub(r"\s+", "", str(formula)).lower()
    if _INT_RE.match(text):
        return Dice(text, 0, 0, int(text))
    match = _DICE_RE.match(text)
    if not match:
        raise ValueError(f"неверная формула кубиков: {formula!r}")
    count, sides, sign, modifier = match.groups()
    if not 1 <= int(count) <= 100 or int(sides) < 1:
        raise ValueError(f"неверная формула кубиков: {formula!r}")
    bonus = int(modifier or 0)
    return Dice(text, int(count), int(sides), -bonus if sign == "-" else bonus)


def parse_count_formula(formula: str) -> Dice:
    dice = parse_dice(formula)
    if dice.max < 1:
        raise ValueError("формула количества должна давать хотя бы 1")
    return dice


# =========================================================================
# Очистка разметки 5e.tools
# =========================================================================

_TAG_RE = re.compile(r"\{@(\w+)(?:\s+([^{}]*))?\}")
_ABILITIES = {
    "str": "Strength", "dex": "Dexterity", "con": "Constitution",
    "int": "Intelligence", "wis": "Wisdom", "cha": "Charisma",
}
_ATTACK_KINDS = {"m": "Melee", "r": "Ranged"}
_FIXED_TAGS = {
    "h": "Hit: ",
    "hom": "Hit or Miss: ",
    "actSaveSuccess": "Success:",
    "actSaveSuccessOrFail": "Failure or Success:",
    "actTrigger": "Trigger:",
}
_ORDINALS = {"1": "First ", "2": "Second ", "3": "Third ", "4": "Fourth "}


def _render_tag(match: re.Match) -> str:
    tag, body = match.group(1), (match.group(2) or "").strip()
    parts = body.split("|")
    first = parts[0].strip()

    if tag in _FIXED_TAGS:
        return _FIXED_TAGS[tag]
    if tag == "hit":
        return first if first.startswith(("+", "-")) else f"+{first}"
    if tag == "dc":
        return f"DC {first}"
    if tag in ("damage", "dice"):
        return parts[1].strip() if len(parts) > 1 and parts[1].strip() else first
    if tag in ("scaledamage", "scaledice"):
        return parts[-1].strip()
    if tag in ("atkr", "atk"):
        kinds = []
        for code in first.split(","):
            kind = _ATTACK_KINDS.get(code.strip()[:1])
            if kind and kind not in kinds:
                kinds.append(kind)
        label = "Attack Roll" if tag == "atkr" else "Attack"
        return f"{' or '.join(kinds)} {label}:" if kinds else f"{label}:"
    if tag == "actSave":
        return f"{_ABILITIES.get(first.lower(), first)} Saving Throw:"
    if tag == "actSaveFail":
        return f"{_ORDINALS.get(first, '')}Failure:"
    if tag == "actSaveFailBy":
        return f"Failure by {first} or More:"
    if tag == "actResponse":
        return "Response—" if first == "d" else "Response:"
    if tag == "recharge":
        return f"(Recharge {first}–6)" if first and first != "6" else "(Recharge 6)"
    if tag == "chance":
        return f"{first} percent"
    # Ссылочные теги: {@tag имя|источник|отображаемый текст}
    if len(parts) > 2 and parts[2].strip():
        return parts[2].strip()
    return first


def clean_markup(value: Any) -> Any:
    """Рекурсивно очищает `{@...}` во всех строках; вложенные теги — изнутри наружу."""
    if isinstance(value, str):
        previous = None
        while previous != value:
            previous = value
            value = _TAG_RE.sub(_render_tag, value)
        return value
    if isinstance(value, list):
        return [clean_markup(item) for item in value]
    if isinstance(value, dict):
        return {key: clean_markup(item) for key, item in value.items()}
    return value


# =========================================================================
# Импорт 5e.tools
# =========================================================================

MAX_IMPORT_ERRORS = 50


def _first_int(value: Any) -> Optional[int]:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(value)
    if isinstance(value, str):
        match = re.search(r"\d+", value)
        return int(match.group()) if match else None
    return None


def _strings(value: Any) -> List[str]:
    if not isinstance(value, list):
        return []
    return [item for item in value if isinstance(item, str)]


def _parse_cr(raw: Any):
    xp = xp_lair = None
    if isinstance(raw, dict):
        xp, xp_lair = _first_int(raw.get("xp")), _first_int(raw.get("xpLair"))
        raw = raw.get("cr")
    if not isinstance(raw, str) or raw not in data.CR_TABLE:
        raise ValueError(f"нет корректного cr ({raw!r})")
    numeric, base_xp = data.CR_TABLE[raw]
    return raw, numeric, base_xp if xp is None else xp, xp_lair


def _parse_type(raw: Any):
    tags: List[str] = []
    if isinstance(raw, dict):
        swarm = raw.get("swarmSize")
        for tag in raw.get("tags") or []:
            if isinstance(tag, str):
                tags.append(tag)
            elif isinstance(tag, dict) and tag.get("tag"):
                tags.append(f"{tag.get('prefix', '')} {tag['tag']}".strip())
        if swarm and "swarm" not in tags:
            tags.append("swarm")
        raw = raw.get("type")
    if isinstance(raw, dict):
        choices = _strings(raw.get("choose"))
        tags.extend(choice for choice in choices[1:] if choice not in tags)
        raw = choices[0] if choices else None
    if not isinstance(raw, str) or not raw:
        raise ValueError("нет корректного type")
    return raw.lower(), tags


def _parse_alignment(raw: Any) -> List[str]:
    result: List[str] = []

    def walk(item: Any):
        if isinstance(item, str):
            if item not in result:
                result.append(item)
        elif isinstance(item, list):
            for child in item:
                walk(child)
        elif isinstance(item, dict):
            walk(item.get("alignment"))
            walk(clean_markup(item.get("special")))

    walk(raw)
    return result


def _parse_ac(raw: Any) -> Optional[int]:
    for item in raw if isinstance(raw, list) else [raw]:
        if isinstance(item, dict):
            value = _first_int(item.get("ac", item.get("special")))
        else:
            value = _first_int(item)
        if value is not None:
            return value
    return None


def _parse_hp(raw: Any) -> Optional[int]:
    if isinstance(raw, dict):
        return _first_int(raw.get("average", raw.get("special")))
    return _first_int(raw)


def _has_speed(speed: Any, mode: str) -> bool:
    if not isinstance(speed, dict):
        return False
    value = speed.get(mode)
    if isinstance(value, dict):
        value = value.get("number")
    return bool(value)


def convert_monster(raw: dict) -> dict:
    """Превращает запись 5e.tools в поля модели Monster. ValueError — пропустить."""
    name, source = raw.get("name"), raw.get("source")
    if not isinstance(name, str) or not isinstance(source, str) or not name or not source:
        raise ValueError("нет name или source")
    if "_copy" in raw and any(key not in raw for key in ("cr", "hp", "ac", "type")):
        raise ValueError("_copy без развёрнутых статов")

    cr, cr_numeric, xp, xp_lair = _parse_cr(raw.get("cr"))
    creature_type, creature_tags = _parse_type(raw.get("type"))
    speed = raw.get("speed")
    size = raw.get("size")
    environment = []
    for env in _strings(raw.get("environment")):
        env = env.lower()
        environment.append(data.ENVIRONMENT_ALIASES.get(env, env))
    groups = _strings(raw.get("group"))

    return {
        "name": name,
        "source": source,
        "page": _first_int(raw.get("page")),
        "cr": cr,
        "cr_numeric": cr_numeric,
        "xp": xp,
        "xp_lair": xp_lair,
        "creature_type": creature_type,
        "creature_tags": creature_tags,
        "size": "/".join(_strings(size)) if isinstance(size, list) else str(size or ""),
        "alignment": _parse_alignment(raw.get("alignment")),
        "ac": _parse_ac(raw.get("ac")),
        "hp_avg": _parse_hp(raw.get("hp")),
        "environment": environment,
        "treasure": _strings(raw.get("treasure")),
        "group_name": ", ".join(groups) or None,
        "is_legendary": bool(raw.get("legendary")),
        "has_lair": xp_lair is not None or bool(raw.get("legendaryActionsLair")),
        "has_spellcasting": bool(raw.get("spellcasting")),
        "can_fly": _has_speed(speed, "fly"),
        "can_swim": _has_speed(speed, "swim"),
        "can_burrow": _has_speed(speed, "burrow"),
        "combat_tags": {key: raw[key] for key in data.COMBAT_TAG_KEYS if key in raw},
        "statblock": clean_markup({key: raw[key] for key in data.STATBLOCK_KEYS if key in raw}),
    }


def import_monsters(db: Session, records: list) -> dict:
    """Upsert по (name, source). Коммит делает вызывающий код."""
    existing = {(m.name, m.source): m for m in db.query(models.Monster).all()}
    imported = updated = skipped = 0
    errors: List[str] = []
    seen = set()

    for index, raw in enumerate(records, start=1):
        label = f"#{index}"
        try:
            if not isinstance(raw, dict):
                raise ValueError("запись не является объектом")
            label = f"#{index} {raw.get('name', '')}".strip()
            fields = convert_monster(raw)
            key = (fields["name"], fields["source"])
            if key in seen:
                raise ValueError("дубликат (name, source) в файле")
        except (ValueError, TypeError, AttributeError) as exc:
            skipped += 1
            if len(errors) < MAX_IMPORT_ERRORS:
                errors.append(f"{label}: {exc}")
            continue

        seen.add(key)
        monster = existing.get(key)
        if monster is None:
            db.add(models.Monster(**fields))
            imported += 1
        else:
            for field, value in fields.items():
                setattr(monster, field, value)
            updated += 1

    db.flush()
    return {"imported": imported, "updated": updated, "skipped": skipped, "errors": errors}


# =========================================================================
# Сложность DMG 2024
# =========================================================================


def party_budget(party_size: int, party_level: int) -> dict:
    per_character = data.XP_BUDGET_PER_CHARACTER[party_level]
    return {name: party_size * xp for name, xp in zip(data.DIFFICULTIES, per_character)}


def classify_xp(xp: float, budget: dict) -> str:
    """none — врагов нет; beyond_high — выше бюджета High."""
    if xp <= 0:
        return "none"
    for name in data.DIFFICULTIES:
        if xp <= budget[name]:
            return name
    return "beyond_high"


def monster_xp(monster: models.Monster, in_lair: bool) -> int:
    return monster.xp_lair if in_lair and monster.xp_lair else monster.xp


def is_swarm(monster: models.Monster) -> bool:
    return "swarm" in (monster.creature_tags or []) or monster.name.lower().startswith("swarm")


def evaluate(items: list, party_size: int, party_level: int) -> dict:
    """items: список (Monster, count_formula, in_lair)."""
    budget = party_budget(party_size, party_level)
    xp_min = xp_avg = xp_max = 0
    count_max = 0
    warnings: List[str] = []

    for monster, formula, in_lair in items:
        dice = parse_count_formula(formula)
        each = monster_xp(monster, in_lair)
        xp_min += dice.min * each
        xp_avg += dice.avg * each
        xp_max += dice.max * each
        count_max += dice.max

        if monster.cr_numeric > party_level:
            warnings.append(
                f"{monster.name}: CR {monster.cr} выше уровня партии — "
                "может вывести персонажа из боя одним действием"
            )
        if monster.cr_numeric == 0 and not is_swarm(monster):
            warnings.append(f"{monster.name}: существа CR 0 следует использовать умеренно")
        if in_lair and not monster.xp_lair:
            warnings.append(f"{monster.name}: нет XP для логова, взят обычный XP")

    if count_max > data.MAX_CREATURES_PER_CHARACTER * party_size:
        warnings.append(
            f"Много существ (до {count_max}): больше "
            f"{data.MAX_CREATURES_PER_CHARACTER} на персонажа"
        )
    if len({monster.id for monster, _, _ in items}) > 3:
        warnings.append("Больше трёх разных статблоков: бой будет трудно вести")
    if xp_max > budget["high"]:
        warnings.append(
            f"Максимальный XP ({xp_max}) превышает бюджет High ({budget['high']}): "
            "возможна гибель персонажей"
        )

    xp = {"min": xp_min, "avg": round(xp_avg, 1), "max": xp_max}
    return {
        "budget": budget,
        "xp": xp,
        "difficulty": {key: classify_xp(value, budget) for key, value in xp.items()},
        "warnings": list(dict.fromkeys(warnings)),
    }


# =========================================================================
# Автозаполнение
# =========================================================================


@dataclass
class Slot:
    roll_min: int
    roll_max: int
    difficulty: Optional[str]  # None — пустой слот
    rare: bool = False  # в редких слотах допускаются смежные биомы


@dataclass
class Pick:
    monster: models.Monster
    formula: str


def build_slots(table_type: str, params, rng: random.Random) -> List[Slot]:
    if table_type == "hexcrawl_2d6":
        edge = [
            Slot(2, 2, "high", True), Slot(3, 3, "moderate", True), Slot(4, 4, "low"),
            Slot(11, 11, "moderate", True), Slot(12, 12, "high", True),
        ]
        if params.hexcrawl_danger == "dangerous":
            middle = [Slot(5, 5, "low"), Slot(6, 9, None), Slot(10, 10, "low")]
        else:
            middle = [Slot(5, 10, None)]
        return sorted(edge + middle, key=lambda slot: slot.roll_min)

    if table_type == "single":
        return [Slot(1, 1, params.difficulty or "moderate")]

    if table_type == "region_d100":
        # 1–50 low, 51–85 moderate, 86–100 high (узкие диапазоны)
        bands = [
            ("low", [6, 5, 5, 6, 4, 5, 5, 4, 5, 5]),
            ("moderate", [5, 4, 4, 3, 4, 4, 3, 4, 4]),
            ("high", [2, 2, 2, 2, 2, 2, 1, 1, 1]),
        ]
    else:  # region_d20
        bands = [("low", [3, 3, 2, 2]), ("moderate", [2, 2, 2, 1]), ("high", [1, 1, 1])]

    slots: List[Slot] = []
    start = 1
    for difficulty, widths in bands:
        widths = list(widths)
        if difficulty != "high":
            rng.shuffle(widths)
        for width in widths:
            slots.append(Slot(start, start + width - 1, difficulty, difficulty == "high"))
            start += width
    return slots


def subtract_locked(slots: List[Slot], locked: list) -> List[Slot]:
    """Убирает из слотов числа, занятые заблокированными строками."""
    taken = {n for entry in locked for n in range(entry.roll_min, entry.roll_max + 1)}
    result: List[Slot] = []
    for slot in slots:
        start = None
        for number in range(slot.roll_min, slot.roll_max + 2):
            free = number <= slot.roll_max and number not in taken
            if free and start is None:
                start = number
            elif not free and start is not None:
                result.append(Slot(start, number - 1, slot.difficulty, slot.rare))
                start = None
    return result


def _alignment_matches(monster: models.Monster, token: str) -> bool:
    codes = [code.upper() for code in monster.alignment or []]
    token = token.strip().upper()
    if token in codes:
        return True
    return 0 < len(token) <= 2 and all(letter in codes for letter in token)


def _passes_filters(monster: models.Monster, params) -> bool:
    tags = monster.combat_tags or {}
    if params.creature_types and monster.creature_type not in {
        t.lower() for t in params.creature_types
    }:
        return False
    if params.sources and monster.source not in params.sources:
        return False
    if params.alignments and not any(_alignment_matches(monster, a) for a in params.alignments):
        return False
    if params.exclude_alignments and any(
        _alignment_matches(monster, a) for a in params.exclude_alignments
    ):
        return False
    if params.damage_tags:
        own = set(tags.get("damageTags", [])) | set(tags.get("damageTagsSpell", []))
        if not own.intersection(params.damage_tags):
            return False
    if params.misc_tags and not set(tags.get("miscTags", [])).intersection(params.misc_tags):
        return False
    if not params.allow_fly and monster.can_fly:
        return False
    if not params.allow_spellcasters and monster.has_spellcasting:
        return False
    return True


def _environment_pool(monsters: list, environment: Optional[str], params, rare: bool) -> list:
    if not environment:
        return monsters
    allowed = {environment}
    if params.include_any:
        allowed.add("any")
    if rare and params.include_adjacent:
        allowed |= data.ADJACENT_ENVIRONMENTS.get(environment, set())
    return [m for m in monsters if allowed.intersection(m.environment or [])]


def normalize_environment(environment: Optional[str]) -> Optional[str]:
    if not environment:
        return None
    value = environment.strip().lower()
    return data.ENVIRONMENT_ALIASES.get(value, value) or None


# Формулы количества: (текст, среднее, максимум)
_COUNT_FORMULAS = [
    (d.text, d.avg, d.max)
    for d in map(
        parse_dice,
        [
            "1d3", "1d3+1", "1d4+1", "1d3+2", "1d4+2", "1d3+3", "1d4+3", "1d6+2",
            "2d4+1", "2d6", "2d6+1", "2d4+4", "3d6", "2d6+4", "3d6+2", "4d6",
            "5d6", "6d6", "8d6", "10d6", "12d6",
        ],
    )
]


def count_to_formula(count: int, max_count: int, use_dice: bool) -> str:
    """Формула со средним в пределах [count-1, count] и максимумом не выше max_count."""
    if use_dice and count > 1:
        fitting = [
            (count - avg, top, text)
            for text, avg, top in _COUNT_FORMULAS
            if count - 1 <= avg <= count and top <= max_count
        ]
        if fitting:
            return min(fitting)[2]
    return str(count)


class _Builder:
    """Собирает состав одного боевого слота."""

    def __init__(self, pool, budget, difficulty, party_size, params, rng, floor_share):
        self.pool = pool
        self.budget = budget[difficulty]
        index = data.DIFFICULTIES.index(difficulty)
        previous = budget[data.DIFFICULTIES[index - 1]] if index else 0
        # Строгий проход: результат должен попасть именно в целевую категорию
        self.floor = (
            max(self.budget * floor_share, previous + 1)
            if floor_share >= 0.75
            else self.budget * floor_share
        )
        self.difficulty = difficulty
        self.max_creatures = (
            data.MAX_HORDE_CREATURES
            if params.allow_horde
            else data.MAX_CREATURES_PER_CHARACTER * party_size
        )
        self.min_xp = 0 if params.allow_horde else self.budget * data.MIN_XP_SHARE_PER_MONSTER
        self.use_dice = params.use_dice_counts
        self.rng = rng

    def usable(self, monster) -> bool:
        return 0 < monster.xp <= self.budget and monster.xp >= self.min_xp

    def total(self, picks: List[Pick]) -> float:
        return sum(parse_dice(p.formula).avg * p.monster.xp for p in picks)

    def accept(self, picks: List[Pick]) -> bool:
        creatures = sum(parse_dice(p.formula).max for p in picks)
        return creatures <= self.max_creatures and self.floor <= self.total(picks) <= self.budget

    def fill(self, monster, xp_available: float, max_count: int) -> Optional[Pick]:
        count = min(int(xp_available // monster.xp), max_count)
        if count < 1:
            return None
        return Pick(monster, count_to_formula(count, max_count, self.use_dice))

    def solo(self, mains) -> Optional[List[Pick]]:
        options = [[Pick(m, "1")] for m in mains if self.usable(m)]
        options = [o for o in options if self.accept(o)]
        return self.rng.choice(options) if options else None

    def group(self, mains) -> Optional[List[Pick]]:
        options = []
        for monster in mains:
            if not self.usable(monster):
                continue
            pick = self.fill(monster, self.budget, self.max_creatures)
            if pick and parse_dice(pick.formula).max > 1 and self.accept([pick]):
                options.append([pick])
        return self.rng.choice(options) if options else None

    @staticmethod
    def _name_words(monster) -> set:
        words = re.findall(r"[a-z]+", monster.name.lower())
        return {w for w in words if len(w) > 2 and w not in data.NAME_STOPWORDS}

    def _affinity(self, leader, minion) -> Optional[int]:
        """Чем меньше, тем лучше сочетание; None — статблоки не связаны."""
        if leader.group_name and leader.group_name == minion.group_name:
            return 0
        if self._name_words(leader) & self._name_words(minion):
            return 0
        if leader.creature_type == minion.creature_type:
            own, other = set(leader.creature_tags or []), set(minion.creature_tags or [])
            if own & other or not (own or other):
                return 1
        first = set((leader.combat_tags or {}).get("miscTags", []))
        second = set((minion.combat_tags or {}).get("miscTags", []))
        if ("MA" in first and "RA" in second) or ("RA" in first and "MA" in second):
            return 2
        return None

    def leader_minions(self, mains) -> Optional[List[Pick]]:
        leaders = [m for m in mains if self.usable(m) and m.xp <= self.budget * 0.7]
        # Сначала более сильные лидеры (от 35% бюджета)
        self.rng.shuffle(leaders)
        leaders.sort(key=lambda m: m.xp < self.budget * 0.35)
        for leader in leaders:
            tiers: dict = {}
            for minion in self.pool:
                if minion.id == leader.id or not self.usable(minion):
                    continue
                if minion.xp >= leader.xp or minion.is_legendary:
                    continue
                tier = self._affinity(leader, minion)
                if tier is None:
                    continue
                pick = self.fill(minion, self.budget - leader.xp, self.max_creatures - 1)
                if pick and self.accept([Pick(leader, "1"), pick]):
                    tiers.setdefault(tier, []).append(pick)
            if tiers:
                return [Pick(leader, "1"), self.rng.choice(tiers[min(tiers)])]
        return None

    def mixed(self, mains) -> Optional[List[Pick]]:
        firsts = [m for m in mains if self.usable(m) and m.xp <= self.budget * 0.6]
        others = [m for m in self.pool if self.usable(m) and not m.is_legendary]
        if not firsts or len(others) < 2:
            return None
        for _ in range(200):
            first = self.rng.choice(firsts)
            second, third = self.rng.sample(others, 2)
            if first.id in (second.id, third.id):
                continue
            rest = self.budget - first.xp
            b = self.fill(second, max(second.xp, rest / 2), max(1, self.max_creatures // 2 - 1))
            if not b:
                continue
            used = parse_dice(b.formula)
            c = self.fill(third, rest - used.avg * second.xp, self.max_creatures - 1 - used.max)
            if c and self.accept([Pick(first, "1"), b, c]):
                return [Pick(first, "1"), b, c]
        return None


ARCHETYPE_TITLES = {
    "solo": "Соло-босс",
    "group": "Группа",
    "leader_minions": "Лидер и миньоны",
    "mixed": "Смешанный отряд",
    "single_foe": "Одиночный противник",
}


class Generator:
    def __init__(self, db: Session, table: models.EncounterTable, params, rng=None):
        self.params = params
        self.rng = rng or random.Random()
        self.party_size = table.party_size
        self.party_level = table.party_level
        self.environment = normalize_environment(params.environment or table.environment)
        self.budget = party_budget(table.party_size, table.party_level)
        self.monsters = [
            m
            for m in db.query(models.Monster).order_by(models.Monster.id).all()
            if _passes_filters(m, params)
        ]
        self.used_mains: set = set()
        order = ["solo", "group", "leader_minions", "mixed"]
        self.rng.shuffle(order)
        self.rotation = order
        self.turn = 0

    def _candidates(self, slot: Slot) -> list:
        cap = self.party_level + (2 if slot.difficulty == "high" else 0)
        legendary_ok = slot.difficulty == "high" and self.params.allow_legendary
        pool = _environment_pool(self.monsters, self.environment, self.params, slot.rare)
        return [
            m
            for m in pool
            if m.cr_numeric <= cap
            and (m.cr_numeric > 0 or is_swarm(m))
            and (legendary_ok or not m.is_legendary)
        ]

    def _archetype_order(self, difficulty: str) -> List[str]:
        allowed = {
            "high": ["solo", "group", "leader_minions", "mixed"],
            "moderate": ["group", "leader_minions"],
            "low": ["group", "leader_minions"],
        }[difficulty]
        order = [name for name in self.rotation if name in allowed]
        shift = self.turn % len(order)
        order = order[shift:] + order[:shift]
        # Одиночный враг для Low/Moderate — только если ничего другого не собралось
        return order if difficulty == "high" else order + ["single_foe"]

    def build(self, slot: Slot, anchored: bool):
        """Возвращает (архетип, состав, предупреждения) или (None, [], предупреждения)."""
        pool = self._candidates(slot)
        anchors = {t.lower() for t in self.params.anchor_types or []}
        fresh = [m for m in pool if m.id not in self.used_mains]

        attempts = []
        if anchored and anchors:
            attempts.append(([m for m in fresh if m.creature_type in anchors], None))
        attempts.append((fresh, "тему региона выдержать не удалось" if anchored else None))
        attempts.append((pool, "пришлось повторить главного монстра"))

        label = f"Слот {slot.roll_min}–{slot.roll_max}"
        for mains, note in attempts:
            for floor_share in (0.75, 0.5):
                builder = _Builder(
                    pool, self.budget, slot.difficulty, self.party_size,
                    self.params, self.rng, floor_share,
                )
                for archetype in self._archetype_order(slot.difficulty):
                    method = builder.solo if archetype == "single_foe" else getattr(builder, archetype)
                    picks = method(mains) if mains else None
                    if picks:
                        self.turn += 1
                        self.used_mains.add(picks[0].monster.id)
                        return archetype, picks, [f"{label}: {note}"] if note else []
        return None, [], [f"{label}: нет подходящих монстров под фильтры и бюджет"]


def _apply_picks(entry: models.EncounterEntry, archetype: str, picks: List[Pick]) -> None:
    entry.is_empty = False
    entry.title = f"{ARCHETYPE_TITLES[archetype]}: {picks[0].monster.name}"
    entry.monsters = [
        models.EncounterEntryMonster(
            monster=pick.monster, monster_id=pick.monster.id,
            count_formula=pick.formula, in_lair=False,
        )
        for pick in picks
    ]


def autofill_table(db: Session, table: models.EncounterTable, params, rng=None) -> List[str]:
    """Перегенерирует незаблокированные строки. Коммит делает вызывающий код."""
    generator = Generator(db, table, params, rng)
    locked = [e for e in table.entries if e.is_locked]
    generator.used_mains.update(e.monsters[0].monster_id for e in locked if e.monsters)

    if table.table_type == "single" and locked:
        return ["Строка заблокирована — таблица не изменена"]

    slots = subtract_locked(build_slots(table.table_type, params, generator.rng), locked)
    combat = [i for i, slot in enumerate(slots) if slot.difficulty]
    anchored: set = set()
    if params.anchor_types and combat:
        size = max(1, round(len(combat) * data.ANCHOR_SLOT_SHARE))
        anchored = set(generator.rng.sample(combat, size))

    table.entries = list(locked)
    warnings: List[str] = []
    # Сначала High: у него самый узкий выбор боссов
    order = sorted(
        range(len(slots)),
        key=lambda i: -data.DIFFICULTIES.index(slots[i].difficulty or "low"),
    )
    for i in order:
        slot = slots[i]
        entry = models.EncounterEntry(
            roll_min=slot.roll_min,
            roll_max=slot.roll_max,
            target_difficulty=slot.difficulty,
            is_empty=slot.difficulty is None,
            is_locked=False,
            situations=[],
        )
        if slot.difficulty:
            archetype, picks, notes = generator.build(slot, i in anchored)
            warnings.extend(notes)
            if picks:
                _apply_picks(entry, archetype, picks)
            else:
                # Боевой слот остаётся незаполненным, но не считается «пустым»
                entry.title = "Не заполнено"
        table.entries.append(entry)

    db.flush()
    db.expire(table, ["entries"])
    return warnings


def reroll_entry(db: Session, entry: models.EncounterEntry, params, rng=None) -> List[str]:
    """Заменяет состав строки. ValueError — подходящего состава нет."""
    table = entry.table
    generator = Generator(db, table, params, rng)
    generator.used_mains.update(e.monsters[0].monster_id for e in table.entries if e.monsters)
    difficulty = params.difficulty or entry.target_difficulty or "moderate"
    rare = difficulty == "high" or (
        table.table_type == "hexcrawl_2d6" and entry.roll_min in (2, 3, 11, 12)
    )
    generator.turn = generator.rng.randrange(4)
    anchored = bool(params.anchor_types) and generator.rng.random() < data.ANCHOR_SLOT_SHARE

    previous = entry.monsters[0].monster_id if entry.monsters else None
    slot = Slot(entry.roll_min, entry.roll_max, difficulty, rare)
    archetype, picks, warnings = generator.build(slot, anchored)
    if not picks:
        raise ValueError(warnings[0])
    if picks[0].monster.id == previous:
        warnings = warnings or ["Другого подходящего главного монстра нет"]

    entry.target_difficulty = difficulty
    _apply_picks(entry, archetype, picks)
    db.flush()
    return warnings


# =========================================================================
# Бросок по таблице
# =========================================================================


def roll_attitude(preset: str, rng: random.Random):
    value = parse_dice(preset if "d" in preset else f"1d{preset}").roll(rng)
    label = next(label for limit, label in data.ATTITUDE_BANDS if value <= limit)
    return value, label


def roll_distance(environment: Optional[str], rng: random.Random) -> Optional[int]:
    dice = data.ENCOUNTER_DISTANCE_DICE.get(normalize_environment(environment))
    if not dice:
        return None
    return sum(rng.randint(1, dice[1]) for _ in range(dice[0])) * 10


def roll_table(table: models.EncounterTable, attitude_preset: str = "1d12", rng=None) -> dict:
    rng = rng or random.Random()
    if not table.entries:
        raise ValueError("В таблице нет строк")

    if table.dice_formula == "single":
        entry = rng.choice(table.entries)
        roll = entry.roll_min
    else:
        roll = parse_dice(table.dice_formula).roll(rng)
        matching = [e for e in table.entries if e.roll_min <= roll <= e.roll_max]
        entry = rng.choice(matching) if matching else None

    result = {
        "table_id": table.id,
        "dice_formula": table.dice_formula,
        "roll": roll,
        "entry_id": entry.id if entry else None,
        "title": entry.title if entry else None,
        "is_empty": entry is None or entry.is_empty,
        "warnings": [],
    }
    if entry is None:
        result["warnings"].append(f"Для результата {roll} нет строки")
        return result
    if entry.situations:
        result["situation"] = rng.choice(entry.situations)
    if entry.is_empty:
        return result
    if not entry.monsters:
        result["warnings"].append("В боевой строке нет монстров")
        return result

    rolled = []
    for link in entry.monsters:
        count = parse_count_formula(link.count_formula).roll(rng)
        each = monster_xp(link.monster, link.in_lair)
        rolled.append((link, count, each))

    result["monsters"] = [
        {
            "monster_id": link.monster_id,
            "name": link.monster.name,
            "count_formula": link.count_formula,
            "count": count,
            "in_lair": link.in_lair,
            "xp_each": each,
            "xp_total": each * count,
        }
        for link, count, each in rolled
    ]
    result["total_xp"] = sum(each * count for _, count, each in rolled)
    result["difficulty"] = classify_xp(
        result["total_xp"], party_budget(table.party_size, table.party_level)
    )
    # Предупреждения — по фактически выпавшему количеству
    result["warnings"] = evaluate(
        [(link.monster, str(count), link.in_lair) for link, count, _ in rolled if count],
        table.party_size,
        table.party_level,
    )["warnings"]
    result["attitude_roll"], result["attitude"] = roll_attitude(attitude_preset, rng)
    result["personality"] = rng.choice(data.MONSTER_PERSONALITY)
    result["relationship"] = rng.choice(data.MONSTER_RELATIONSHIPS)
    result["distance_ft"] = roll_distance(table.environment, rng)
    return result
