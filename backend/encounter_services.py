"""Логика конструктора энкаунтеров: импорт 5e.tools, математика DMG 2024,
автозаполнение таблиц и бросок.

Функции принимают объект random.Random, чтобы результат можно было воспроизвести.
"""

import copy
import functools
import itertools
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


@functools.lru_cache(maxsize=1024)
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
_ATTACK_MODS = {"w": "Weapon", "s": "Spell"}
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
        # 2014: mw, rw, ms, rs, "mw,rw"; 2024: m, r, "m,r"
        parsed = []
        for code in first.split(","):
            code = code.strip().lower()
            kind = _ATTACK_KINDS.get(code[:1])
            if kind:
                parsed.append((kind, _ATTACK_MODS.get(code[1:2], "")))
        label = "Attack Roll" if tag == "atkr" else "Attack"
        if not parsed:
            return f"{label}:"
        mods = {mod for _, mod in parsed}
        if len(mods) == 1:
            kinds = list(dict.fromkeys(kind for kind, _ in parsed))
            mod = f" {parsed[0][1]}" if parsed[0][1] else ""
            return f"{' or '.join(kinds)}{mod} {label}:"
        names = list(dict.fromkeys(f"{kind} {mod}".strip() for kind, mod in parsed))
        return f"{' or '.join(names)} {label}:"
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
    lair_cr = None
    if isinstance(raw, dict):
        xp, xp_lair = _first_int(raw.get("xp")), _first_int(raw.get("xpLair"))
        lair_cr = raw.get("lair")  # 2014: {"cr": "14", "lair": "15"}
        raw = raw.get("cr")
    if not isinstance(raw, str) or raw not in data.CR_TABLE:
        raise ValueError(f"нет корректного cr ({raw!r})")
    if xp_lair is None and isinstance(lair_cr, str) and lair_cr in data.CR_TABLE:
        xp_lair = data.CR_TABLE[lair_cr][1]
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


def extract_damage_types(value: Any) -> List[str]:
    """Плоский список типов урона из `statblock.resist` / `immune`.

    Понимает строки ("fire"), объекты 2014/2024
    ({"resist": [...], "note": "...", "cond": true}, {"immune": [...]}) и
    вложенные {"choose": {"from": [...]}}. Примечания и special игнорируются.
    """
    result: List[str] = []

    def walk(item: Any) -> None:
        if isinstance(item, str):
            text = item.strip().lower()
            if text and text not in result:
                result.append(text)
        elif isinstance(item, list):
            for child in item:
                walk(child)
        elif isinstance(item, dict):
            for key in ("resist", "immune"):
                if key in item:
                    walk(item[key])
            choose = item.get("choose")
            if isinstance(choose, dict):
                walk(choose.get("from"))

    walk(value)
    return result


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
        env = normalize_environment(env)
        if env and env not in environment:
            environment.append(env)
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


_SIZE_CODES = {
    "tiny": "T", "small": "S", "medium": "M", "large": "L", "huge": "H", "gargantuan": "G",
}


def _cr_key(value: float) -> str:
    for key, (numeric, _xp) in data.CR_TABLE.items():
        if abs(numeric - value) < 1e-9:
            return key
    raise ValueError("CR должен быть 0, 0.125, 0.25, 0.5 или целым от 1 до 30")


def build_homebrew_monster(payload) -> models.Monster:
    """Создаёт Monster из ручной формы; xp считается по CR, если не передан."""
    cr = _cr_key(payload.cr)
    numeric, base_xp = data.CR_TABLE[cr]
    environment = []
    for env in payload.environments or ["any"]:
        env = normalize_environment(env)
        if env and env not in environment:
            environment.append(env)
    statblock = {"sourceUrl": payload.source_url.strip()} if payload.source_url else {}
    if payload.is_named_npc:
        statblock.update({"isNpc": True, "isNamedCreature": True})
    return models.Monster(
        name=payload.name,
        source=payload.source,
        cr=cr,
        cr_numeric=numeric,
        xp=base_xp if payload.xp is None else payload.xp,
        creature_type=payload.monster_type.lower(),
        creature_tags=[],
        size=_SIZE_CODES.get(payload.size.strip().lower(), payload.size.strip().upper()),
        alignment=[payload.alignment.strip()] if payload.alignment and payload.alignment.strip() else [],
        ac=payload.ac,
        hp_avg=payload.hp,
        environment=environment or ["any"],
        treasure=[t.strip() for t in payload.treasure if t.strip()],
        is_legendary=payload.is_legendary,
        has_lair=False,
        has_spellcasting=payload.is_spellcaster,
        can_fly=payload.can_fly,
        can_swim=False,
        can_burrow=False,
        combat_tags={},
        statblock=statblock,
    )


_MAX_COPY_DEPTH = 5


def _monster_to_raw(monster: models.Monster) -> dict:
    """Восстанавливает запись в формате 5e.tools из строки БД (для родителей вне файла)."""
    raw = copy.deepcopy(monster.statblock or {})
    raw.update(copy.deepcopy(monster.combat_tags or {}))
    raw.setdefault("name", monster.name)
    raw.setdefault("source", monster.source)
    raw.setdefault("cr", monster.cr)
    raw.setdefault("type", {"type": monster.creature_type, "tags": list(monster.creature_tags or [])})
    raw.setdefault("size", [p for p in (monster.size or "").split("/") if p])
    raw.setdefault("alignment", list(monster.alignment or []))
    if monster.ac is not None:
        raw.setdefault("ac", [monster.ac])
    if monster.hp_avg is not None:
        raw.setdefault("hp", {"average": monster.hp_avg})
    raw.setdefault("environment", list(monster.environment or []))
    raw.setdefault("treasure", list(monster.treasure or []))
    return raw


def _replace_text(value: Any, pattern, replacement: str, top: bool = False) -> Any:
    if isinstance(value, str):
        return pattern.sub(lambda _m: replacement, value)
    if isinstance(value, list):
        return [_replace_text(v, pattern, replacement) for v in value]
    if isinstance(value, dict):
        return {
            k: v if top and k in ("name", "source") else _replace_text(v, pattern, replacement)
            for k, v in value.items()
        }
    return value


def _as_list(value: Any) -> list:
    if value is None:
        return []
    return value if isinstance(value, list) else [value]


def _find_block(blocks: list, replace: Any) -> Optional[int]:
    if isinstance(replace, dict):
        idx = replace.get("index")
        return idx if isinstance(idx, int) and 0 <= idx < len(blocks) else None
    if isinstance(replace, str):
        for i, block in enumerate(blocks):
            if isinstance(block, dict) and (block.get("name") or "").lower() == replace.lower():
                return i
    return None


def _apply_mod(result: dict, mods: Any) -> dict:
    """Базовые операции _mod; неизвестные mode и странные структуры молча пропускаются."""
    if not isinstance(mods, dict):
        return result
    for field, ops in mods.items():
        for op in _as_list(ops):
            if isinstance(op, str):
                continue
            if not isinstance(op, dict):
                continue
            mode = op.get("mode")
            if field == "*":
                if mode == "replaceTxt" and isinstance(op.get("replace"), str):
                    flags = re.IGNORECASE if "i" in (op.get("flags") or "") else 0
                    try:
                        pattern = re.compile(op["replace"], flags)
                    except re.error:
                        continue
                    result = _replace_text(result, pattern, str(op.get("with", "")), top=True)
                continue
            blocks = result.get(field)
            if mode in ("replaceArr", "appendArr", "prependArr", "removeArr"):
                blocks = list(blocks) if isinstance(blocks, list) else []
                if mode == "replaceArr":
                    idx = _find_block(blocks, op.get("replace"))
                    if idx is not None:
                        blocks[idx:idx + 1] = copy.deepcopy(_as_list(op.get("items")))
                elif mode == "appendArr":
                    blocks.extend(copy.deepcopy(_as_list(op.get("items"))))
                elif mode == "prependArr":
                    blocks[0:0] = copy.deepcopy(_as_list(op.get("items")))
                else:
                    names = {n.lower() for n in _as_list(op.get("names")) if isinstance(n, str)}
                    blocks = [
                        b for b in blocks
                        if not (isinstance(b, dict) and (b.get("name") or "").lower() in names)
                    ]
                result[field] = blocks
    return result


def _resolve_copy(raw: dict, by_key: dict, existing: dict, depth: int = 0) -> dict:
    """Разворачивает `_copy` (наследование статов 5e.tools). ValueError — пропустить запись."""
    spec = raw.get("_copy")
    if spec is None:
        return raw
    if depth > _MAX_COPY_DEPTH:
        raise ValueError("_copy: слишком глубокая цепочка наследования (возможен цикл)")
    if not isinstance(spec, dict) or not isinstance(spec.get("name"), str):
        raise ValueError("_copy: некорректное описание родителя")
    name, source = spec["name"], spec.get("source") or raw.get("source") or ""
    key = (name.lower(), str(source).lower())

    parent = by_key.get(key)
    if parent is not None:
        parent = _resolve_copy(parent, by_key, existing, depth + 1)
    else:
        # existing — уже загруженные монстры БД по (name.lower(), source.lower()): без запроса на каждую запись
        row = existing.get(key)
        if row is not None and row.statblock:
            parent = _monster_to_raw(row)
    if parent is None:
        raise ValueError(f"_copy: базовый монстр {name} ({source}) не найден")

    result = copy.deepcopy(parent)
    result.pop("_copy", None)
    for field, value in raw.items():
        if field != "_copy":
            result[field] = copy.deepcopy(value)
    return _apply_mod(result, spec.get("_mod"))


def import_monsters(db: Session, records: list) -> dict:
    """Upsert по (name, source). Коммит делает вызывающий код."""
    existing = {(m.name, m.source): m for m in db.query(models.Monster).all()}
    existing_lower: dict = {}
    for m in existing.values():
        existing_lower.setdefault((m.name.lower(), m.source.lower()), m)
    imported = updated = skipped = 0
    errors: List[str] = []
    seen = set()
    by_key = {
        (r["name"].lower(), r["source"].lower()): r
        for r in records
        if isinstance(r, dict) and isinstance(r.get("name"), str) and isinstance(r.get("source"), str)
    }

    for index, raw in enumerate(records, start=1):
        label = f"#{index}"
        try:
            if not isinstance(raw, dict):
                raise ValueError("запись не является объектом")
            label = f"#{index} {raw.get('name', '')}".strip()
            fields = convert_monster(_resolve_copy(raw, by_key, existing_lower))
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


def cr_cap(level: int, difficulty: Optional[str]) -> int:
    """Потолок CR монстра: уровень партии, в High-строке — на единицу выше."""
    return level + (1 if difficulty == "high" else 0)


def evaluate(
    items: list, party_size: int, party_level: int, target: Optional[str] = None
) -> dict:
    """items: список (Monster, count_formula, in_lair); target — целевая сложность строки."""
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

        if monster.cr_numeric > cr_cap(party_level, target):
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


# Опорные уровни середины тиров D&D 5e: по ним строки и собираются, и оцениваются
TIER_MID_LEVEL = {1: 2, 2: 7, 3: 13, 4: 18}


def table_level(table) -> int:
    """Уровень для бюджета и оценки: середина тира или уровень партии."""
    return TIER_MID_LEVEL[table.tier] if table.tier else table.party_level


def effective_tier(table, params) -> Optional[int]:
    return params.tier or table.tier


@dataclass
class Slot:
    roll_min: int
    roll_max: int
    difficulty: Optional[str]  # None — пустой слот
    rare: bool = False  # в редких слотах допускаются смежные биомы
    level: Optional[int] = None  # целевой уровень (режим тира); None — уровень партии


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


def _alignment_codes(monster: models.Monster) -> set:
    return {code.upper() for code in monster.alignment or [] if isinstance(code, str)}


def alignments_compatible(first: models.Monster, second: models.Monster) -> bool:
    """Добрые (G) и злые (E) не смешиваются; N, U и прочие совместимы со всеми."""

    def side(monster) -> Optional[str]:
        codes = _alignment_codes(monster)
        if "G" in codes and "E" not in codes:
            return "G"
        if "E" in codes and "G" not in codes:
            return "E"
        return None

    one, two = side(first), side(second)
    return not (one and two and one != two)


# -------------------------------------------------------------------------
# Корзины и белый список совместимости
# -------------------------------------------------------------------------

# Народы: каждый живёт в своей закрытой корзине tribal:<народ>.
# Порядок важен: частное название (githyanki) раньше общего (gith).
_TRIBES = (
    "githyanki", "githzerai", "gith", "duergar", "drow", "shadar-kai", "goblinoid", "orc",
    "kobold", "gnoll", "lizardfolk", "sahuagin", "kuo-toa", "yuan-ti", "grung", "grippli",
    "bullywug", "merfolk", "locathah", "triton", "thri-kreen", "troglodyte", "quaggoth",
    "xvart", "derro", "grimlock", "aarakocra", "firenewt", "kenku", "kraul", "tabaxi",
    "leonin", "minotaur", "saurial", "tortle", "giff", "goliath",
)
_PEOPLE_SYNONYMS = {
    "goblin": "goblinoid", "goblins": "goblinoid", "hobgoblin": "goblinoid",
    "bugbear": "goblinoid", "koalinth": "goblinoid", "kobolds": "kobold",
}
# У этих типов народ в имени ничего не значит (Orc Zombie — просто нежить)
_NO_PEOPLE_TYPES = {"beast", "undead", "construct", "plant", "ooze"}
# Гуманоиды экзотических и кроссоверных рас — не «обычные люди»
_EXOTIC_WORDS = {
    "murloc", "furbolg", "firbolg", "quilboar", "hadozee", "harengon", "tasloi",
    "mongrelfolk", "hybrid", "warforged", "shapechanger", "lycanthrope",
    "surrakar", "blindheim", "jermlaine", "corby",
}
# Подроли обычных гуманоидов; побеждает первая совпавшая
_SUBROLE_WORDS = (
    ("pirate", {"pirate"}),
    ("druid", {"druid", "archdruid"}),
    ("cultist", {"cult", "cultist", "fanatic"}),
    ("mage", {
        "mage", "archmage", "wizard", "sorcerer", "warlock", "abjurer", "conjurer", "diviner",
        "enchanter", "evoker", "illusionist", "necromancer", "transmuter",
    }),
)
_DINO_RE = re.compile(
    r"saur(?:us)?\b|raptor\b|deinonychus|pteranodon|triceratops|dimetrodon|quetzalcoatlus|archelon"
)
_TYPE_BUCKETS = {"undead", "dragon", "fey", "giant", "plant", "construct", "monstrosity"}
_FIEND_FAMILIES = ("devil", "demon", "yugoloth")
_MAX_PET_SIZE = 3  # Large

# Классические кросс-связки: роль -> с какими ролями она может стоять в одной сцене
_CROSS_LINKS = {
    "civilized:mage": {"undead", "fiend_devil", "fiend_demon", "construct"},
    "civilized:cultist": {"undead", "fiend_devil", "fiend_demon", "construct", "dragon"},
    "civilized:druid": {"beast_domestic", "beast_wild_land", "plant"},
    "fey": {"beast_domestic", "beast_wild_land", "plant"},
    "dragon": {"tribal:kobold"},
    "giant": {"tribal:goblinoid", "tribal:orc", "beast_domestic"},
}
# Внутри этих корзин сочетаются любые статблоки (народы tribal:* — тоже)
_OPEN_BUCKETS = {"civilized", "undead", "fiend_devil", "fiend_demon", "fiend_yugoloth"}

# Ранг в конце имени отбрасывается: Grick Alpha — это грик
_RANK_WORDS = {"alpha", "boss", "captain", "chief", "elder", "king", "leader", "lord", "queen"}
# Слишком общее последнее слово: вид тогда задаёт всё имя целиком
_GENERIC_NOUNS = {
    "adult", "ancient", "beast", "champion", "dragon", "elemental", "giant", "guardian",
    "horror", "hunter", "keeper", "knight", "mage", "master", "priest", "scout", "shaman",
    "spawn", "spirit", "swarm", "warrior", "wyrmling", "young",
}
# Слова, называющие вид в любом месте имени
_KIN_NOUNS = ("murloc", "furbolg", "firbolg", "quilboar", "hadozee", "harengon", "tasloi")


def _words(monster: models.Monster) -> set:
    text = " ".join([monster.name or "", *(monster.creature_tags or [])]).lower()
    return set(re.findall(r"[a-z]+(?:-[a-z]+)*", text))


def _speed(monster: models.Monster, mode: str) -> int:
    speed = (monster.statblock or {}).get("speed")
    if not isinstance(speed, dict):
        return 0
    value = speed.get(mode)
    if isinstance(value, dict):
        value = value.get("number")
    return _first_int(value) or 0


def is_aquatic_only(monster: models.Monster) -> bool:
    """Плавает, а по суше практически не ходит (у акул и осьминогов XMM walk 5)."""
    return "swim" in monster_movement(monster) and _speed(monster, "walk") <= 5


def _size_index(monster: models.Monster) -> int:
    return max((SIZE_ORDER.get(s, 2) for s in monster_sizes(monster)), default=2)


def monster_tribe(monster: models.Monster) -> Optional[str]:
    if monster.creature_type in _NO_PEOPLE_TYPES:
        return None
    words = {_PEOPLE_SYNONYMS.get(w, w) for w in _words(monster)}
    return next((tribe for tribe in _TRIBES if tribe in words), None)


def _beast_bucket(monster: models.Monster) -> str:
    name = name_key(monster)
    if "dinosaur" in monster_creature_tags(monster) or _DINO_RE.search(name):
        return "beast_dino"
    if is_aquatic_only(monster):
        return "beast_aquatic"
    wild = (
        is_swarm(monster)
        or "two-headed" in name
        or "tentacle" in name
        or _size_index(monster) > _MAX_PET_SIZE
        or _alignment_codes(monster) - {"U"}
    )
    return "beast_wild_land" if wild else "beast_domestic"


def get_monster_bucket(monster: models.Monster) -> str:
    """Ровно одна основная корзина монстра."""
    kind = monster.creature_type
    if kind == "beast":
        return _beast_bucket(monster)
    words = _words(monster)
    if "murloc" in words:
        return "exotic_other"
    tribe = monster_tribe(monster)
    if tribe:
        return f"tribal:{tribe}"
    if kind == "humanoid":
        return "exotic_other" if words & _EXOTIC_WORDS else "civilized"
    if kind == "fiend":
        tags = monster_creature_tags(monster)
        return next((f"fiend_{f}" for f in _FIEND_FAMILIES if f in tags), "exotic_other")
    return kind if kind in _TYPE_BUCKETS else "exotic_other"


def civilized_subrole(monster: models.Monster) -> Optional[str]:
    """mage / cultist / druid / pirate — только для корзины civilized."""
    if get_monster_bucket(monster) != "civilized":
        return None
    words = _words(monster)
    return next((role for role, keys in _SUBROLE_WORDS if words & keys), None)


def _role(monster: models.Monster) -> str:
    subrole = civilized_subrole(monster)
    return f"civilized:{subrole}" if subrole else get_monster_bucket(monster)


def _species(monster: models.Monster) -> str:
    """Вид по имени: Giant Rat и Swarm of Rats — крысы, Reef Shark и Giant Shark — акулы."""
    name = re.sub(r"\([^)]*\)", " ", name_key(monster))
    words = re.findall(r"[a-z]+(?:-[a-z]+)*", name)
    for noun in _KIN_NOUNS:
        if noun in words:
            return noun
    while len(words) > 1 and words[-1] in _RANK_WORDS:
        words.pop()
    if not words:
        return name_key(monster)
    noun = words[-1]
    if len(noun) > 3 and noun.endswith("s") and not noun.endswith(("ss", "us", "is")):
        noun = noun[:-1]
    return " ".join(words) if noun in _GENERIC_NOUNS else noun


def _groups(monster: models.Monster) -> set:
    return {canonical_creature_tag(g) for g in (monster.group_name or "").split(",")} - {""}


def creatures_compatible(first: models.Monster, second: models.Monster) -> bool:
    """Белый список: можно ли поставить два статблока в одну сцену."""
    if first.id == second.id:
        return True
    if not alignments_compatible(first, second):
        return False
    bucket_a, bucket_b = get_monster_bucket(first), get_monster_bucket(second)
    if bucket_a == bucket_b:
        if bucket_a in _OPEN_BUCKETS or bucket_a.startswith("tribal:"):
            return True
        return _species(first) == _species(second) or bool(_groups(first) & _groups(second))
    role_a, role_b = _role(first), _role(second)
    return role_b in _CROSS_LINKS.get(role_a, ()) or role_a in _CROSS_LINKS.get(role_b, ())


# -------------------------------------------------------------------------
# Отряд «Лидер и миньоны»
# -------------------------------------------------------------------------

# Банды обычных NPC: слово из имени -> к каким отрядам относится статблок
_WARBAND_WORDS = {
    "criminals": "bandit thug tough goon ruffian thief assassin spy brigand marauder redbrand "
                 "swashbuckler pirate",
    "pirates": "pirate bandit",
    "military": "guard soldier knight veteran warrior sergeant commander hoplite champion "
                "warlord gladiator archer",
    "cult": "cult cultist fanatic acolyte priest hierophant initiate",
    "arcane": "mage wizard archmage apprentice abjurer conjurer diviner enchanter evoker "
              "illusionist necromancer transmuter",
    "tribe": "tribal berserker reghed uthgardt druid archdruid shaman",
}


def _warbands(monster: models.Monster) -> set:
    words = set(re.findall(r"[a-z]+", name_key(monster)))
    # «Tribal Warrior» — племя, а не регулярное войско
    if "tribal" in words:
        return {"tribe"}
    return {band for band, keys in _WARBAND_WORDS.items() if words & set(keys.split())}


def affinity(first: models.Monster, second: models.Monster) -> int:
    """Приоритет напарника (меньше — лучше): свои, та же корзина, кросс-связка."""
    bucket = get_monster_bucket(first)
    if bucket != get_monster_bucket(second):
        return 2
    if _species(first) == _species(second) or _groups(first) & _groups(second):
        return 0
    if bucket.startswith("tribal:"):
        return 0
    subrole = civilized_subrole(first)
    if (subrole and subrole == civilized_subrole(second)) or _warbands(first) & _warbands(second):
        return 0
    return 1


def is_warband(leader: models.Monster, minion: models.Monster) -> bool:
    """Может ли minion служить лидеру. Звери — никогда."""
    if leader.id == minion.id or minion.creature_type == "beast":
        return False
    return creatures_compatible(leader, minion)


# -------------------------------------------------------------------------
# «Хозяин и звери»
# -------------------------------------------------------------------------

_CIVILIAN_WORDS = {
    "commoner", "noble", "performer", "diva", "sage", "worker", "townsperson", "student",
    "farmer", "clown",
}
_AQUATIC_TRIBES = {
    "sahuagin", "locathah", "merfolk", "triton", "kuo-toa", "lizardfolk", "bullywug", "grung",
}


def can_master_beasts(monster: models.Monster) -> bool:
    bucket = get_monster_bucket(monster)
    if not (bucket in ("civilized", "giant", "fey") or bucket.startswith("tribal:")):
        return False
    # Blink Dog и Worg сами звери, а не дрессировщики; мирные жители не бойцы
    return not (is_swarm(monster) or _words(monster) & (_CIVILIAN_WORDS | {"dog", "worg"}))


def tames(master: models.Monster, beast: models.Monster) -> bool:
    bucket = get_monster_bucket(beast)
    if bucket not in ("beast_domestic", "beast_aquatic"):
        return False
    if _size_index(beast) > min(_MAX_PET_SIZE, _size_index(master) + 1):
        return False
    if not alignments_compatible(master, beast):
        return False
    envs_a, envs_b = set(master.environment or []), set(beast.environment or [])
    if not (envs_a & envs_b or "any" in envs_a | envs_b):
        return False
    tribe = monster_tribe(master)
    aquatic = civilized_subrole(master) == "pirate" or bool(
        tribe and (tribe in _AQUATIC_TRIBES or "swim" in monster_movement(master))
    )
    if bucket == "beast_aquatic":
        return aquatic
    # Водный хозяин без нормального шага (Merfolk) не водит сухопутных зверей
    return not (aquatic and "swim" in monster_movement(master) and _speed(master, "walk") <= 10)


# -------------------------------------------------------------------------
# Расширенные фильтры (общие для GET /monsters/, autofill, reroll, pool-preview)
# -------------------------------------------------------------------------

EXTENDED_LIST_FILTERS = (
    "sizes", "creature_tags", "conditions", "saves", "action_tags", "trait_tags",
    "misc_tags", "sense_tags", "movement_tags", "damage_immunities",
    "damage_resistances", "treasure",
)
EXTENDED_BOOL_FILTERS = ("has_lair", "has_bonus_action", "has_reaction", "has_telepathy")


def _lower_set(values: Any) -> set:
    return {v.strip().lower() for v in values or [] if isinstance(v, str) and v.strip()}


def monster_sizes(monster: models.Monster) -> set:
    return {part.strip().upper() for part in (monster.size or "").split("/") if part.strip()}


_TAG_SYNONYMS = {
    "goblin": "goblinoid",
    "genies": "genie",
    "homunculi": "homunculus",
    "shapeshifter": "shapechanger",
}
_DRAGON_FAMILIES = {"chromatic", "metallic", "gem"}


def canonical_creature_tag(value: Any) -> str:
    """Каноничный ключ подтипа: без регистра, множественного числа и слова «dragon(s)»."""
    if not isinstance(value, str):
        return ""
    key = " ".join(value.lower().replace("_", " ").split())
    if not key:
        return ""
    for suffix in (" dragons", " dragon"):
        if key.endswith(suffix) and key[: -len(suffix)] in _DRAGON_FAMILIES:
            key = key[: -len(suffix)]
            break
    if key in _TAG_SYNONYMS:
        return _TAG_SYNONYMS[key]
    if key.endswith("xes"):
        key = key[:-2]
    elif key.endswith("s") and not key.endswith(("ss", "us")) and len(key) > 3:
        key = key[:-1]
    return _TAG_SYNONYMS.get(key, key)


def monster_creature_tags(monster: models.Monster) -> set:
    """Каноничные подтипы из creature_tags плюс group_name (возможно, несколько через запятую)."""
    raw = list(monster.creature_tags or []) + (monster.group_name or "").split(",")
    return {key for key in map(canonical_creature_tag, raw) if key}


# Синонимы miscTags: MLW == MW (ближнее оружие), RNG == RW (дальнее оружие)
MISC_SYNONYMS = {"mlw": "mw", "rng": "rw"}


def canonical_misc_tag(value: Any) -> str:
    key = value.strip().lower() if isinstance(value, str) else ""
    return MISC_SYNONYMS.get(key, key)


def _combat_set(monster: models.Monster, *keys: str) -> set:
    tags = monster.combat_tags or {}
    result: set = set()
    for key in keys:
        result |= _lower_set(tags.get(key))
    return result


def monster_movement(monster: models.Monster) -> set:
    block = monster.statblock or {}
    speed = block.get("speed")
    flags = set()
    if monster.can_fly or _has_speed(speed, "fly"):
        flags.add("fly")
    if monster.can_swim or _has_speed(speed, "swim"):
        flags.add("swim")
    if monster.can_burrow or _has_speed(speed, "burrow"):
        flags.add("burrow")
    if _has_speed(speed, "climb"):
        flags.add("climb")
    if isinstance(speed, dict):
        fly = speed.get("fly")
        condition = fly.get("condition", "") if isinstance(fly, dict) else ""
        if speed.get("canHover") or "hover" in str(condition).lower():
            flags.add("hover")
    if has_stealth(monster):
        flags.add("stealth")
    return flags


def has_stealth(monster: models.Monster) -> bool:
    skill = (monster.statblock or {}).get("skill")
    return isinstance(skill, dict) and any(str(key).lower() == "stealth" for key in skill)


def _wanted(params, name: str, prefix: str = "") -> set:
    values = getattr(params, prefix + name, None)
    if name == "creature_tags":
        return {key for key in map(canonical_creature_tag, values or []) if key}
    if name == "misc_tags":
        return {key for key in map(canonical_misc_tag, values or []) if key}
    return _lower_set(values)


# Значения монстра по каждой списковой группе (в том же виде, что и _wanted)
_GROUP_VALUES = {
    "sizes": lambda m: {s.lower() for s in monster_sizes(m)},
    "creature_tags": monster_creature_tags,
    "conditions": lambda m: _combat_set(m, "conditionInflict", "conditionInflictSpell"),
    "saves": lambda m: _combat_set(m, "savingThrowForced"),
    "action_tags": lambda m: _combat_set(m, "actionTags"),
    "trait_tags": lambda m: _combat_set(m, "traitTags"),
    "misc_tags": lambda m: {canonical_misc_tag(t) for t in _combat_set(m, "miscTags")},
    "sense_tags": lambda m: _combat_set(m, "senseTags"),
    "movement_tags": monster_movement,
    "damage_immunities": lambda m: set(extract_damage_types((m.statblock or {}).get("immune"))),
    "damage_resistances": lambda m: set(extract_damage_types((m.statblock or {}).get("resist"))),
    "treasure": lambda m: _lower_set(m.treasure),
}


class ExtendedMatcher:
    """Расширенные фильтры, разобранные один раз на запрос.

    Внутри одной группы — ИЛИ, между группами — И; exclude_<группа> отсеивает монстра
    с любым из значений. params — любой объект с атрибутами.
    Экземпляр вызывается как функция: matcher(monster) -> bool.
    """

    def __init__(self, params):
        self.groups = []
        for name in EXTENDED_LIST_FILTERS:
            include, exclude = _wanted(params, name), _wanted(params, name, "exclude_")
            if include or exclude:
                self.groups.append((_GROUP_VALUES[name], include, exclude))
        self.flags = {
            name: bool(expected)
            for name in EXTENDED_BOOL_FILTERS
            if (expected := getattr(params, name, None)) is not None
        }

    def __call__(self, monster: models.Monster) -> bool:
        for values, include, exclude in self.groups:
            own = values(monster)
            if include and not include & own:
                return False
            if exclude & own:
                return False
        if self.flags:
            block = monster.statblock or {}
            actual = {
                "has_lair": monster.has_lair,
                "has_bonus_action": bool(block.get("bonus")),
                "has_reaction": bool(block.get("reaction")),
                "has_telepathy": "TP" in {
                    t.upper() for t in (monster.combat_tags or {}).get("languageTags", [])
                    if isinstance(t, str)
                },
            }
            for name, expected in self.flags.items():
                if bool(actual[name]) != expected:
                    return False
        return True


def has_extended_filters(params) -> bool:
    return any(
        getattr(params, prefix + n, None) for n in EXTENDED_LIST_FILTERS for prefix in ("", "exclude_")
    ) or any(getattr(params, n, None) is not None for n in EXTENDED_BOOL_FILTERS)


def build_monster_filter(params):
    """Предикат monster -> bool для autofill/reroll/pool-preview; параметры разбираются один раз."""
    creature_types = {t.lower() for t in params.creature_types or []}
    sources = set(params.sources or [])
    exclude_types = {t.lower() for t in getattr(params, "exclude_types", None) or []}
    exclude_sources = set(getattr(params, "exclude_sources", None) or [])
    exclude_damage_tags = set(getattr(params, "exclude_damage_tags", None) or [])
    exclude_named = getattr(params, "exclude_named_npc", True)
    alignments = list(params.alignments or [])
    exclude_alignments = list(params.exclude_alignments or [])
    damage_tags = set(params.damage_tags or [])
    extended = ExtendedMatcher(params)

    def passes(monster: models.Monster) -> bool:
        if creature_types and monster.creature_type not in creature_types:
            return False
        if sources and monster.source not in sources:
            return False
        if monster.creature_type in exclude_types or monster.source in exclude_sources:
            return False
        if exclude_named and monster.is_named_npc:
            return False
        if alignments and not any(_alignment_matches(monster, a) for a in alignments):
            return False
        if exclude_alignments and any(_alignment_matches(monster, a) for a in exclude_alignments):
            return False
        if damage_tags or exclude_damage_tags:
            tags = monster.combat_tags or {}
            own = set(tags.get("damageTags", [])) | set(tags.get("damageTagsSpell", []))
            if damage_tags and not own & damage_tags:
                return False
            if own & exclude_damage_tags:
                return False
        if not params.allow_fly and monster.can_fly:
            return False
        if not params.allow_spellcasters and monster.has_spellcasting:
            return False
        return extended(monster)

    return passes


# Биомы, в которых допустимы водные существа через смежность
_AQUATIC_BIOMES = {"underwater", "coastal"}


def environment_class(
    monster: models.Monster, environment: Optional[str], include_any: bool, adjacent_ok: bool
) -> Optional[str]:
    """native / any / adjacent / None — как монстр подходит биому."""
    if not environment:
        return "native"
    envs = set(monster.environment or [])
    if environment in envs:
        return "native"
    if include_any and "any" in envs:
        return "any"
    if adjacent_ok and envs & data.ADJACENT_ENVIRONMENTS.get(environment, set()):
        # Водные существа не заходят в сухопутные биомы через смежность
        if "underwater" in envs and environment not in _AQUATIC_BIOMES:
            return None
        return "adjacent"
    return None


def _environment_pool(monsters: list, environment: Optional[str], params, rare: bool) -> list:
    adjacent_ok = rare and params.include_adjacent
    return [
        m for m in monsters
        if environment_class(m, environment, params.include_any, adjacent_ok)
    ]


def name_key(monster: models.Monster) -> str:
    """Ключ дедупликации и учёта использованных имён: без регистра и крайних пробелов."""
    return (monster.name or "").strip().lower()


def normalize_environment(environment: Optional[str]) -> Optional[str]:
    if not environment:
        return None
    # «Planar,Air» / «planar,  air» -> «planar, air»: так значение хранится в 5e.tools
    value = ", ".join(part.strip() for part in environment.lower().split(",") if part.strip())
    return data.ENVIRONMENT_ALIASES.get(value, value) or None


# Формулы количества: (текст, среднее, максимум)
_COUNT_FORMULAS = [
    (d.text, d.avg, d.max)
    for d in map(
        parse_dice,
        [
            "1d2", "1d3", "1d3+1", "1d4+1", "1d3+2", "1d4+2", "1d3+3", "1d4+3", "1d6+2",
            "2d4+1", "2d6", "2d6+1", "2d4+4", "3d6", "2d6+4", "3d6+2", "4d6",
            "5d6", "6d6", "8d6", "10d6", "12d6",
        ],
    )
]

_SHRINK_LADDER = ("2d6", "1d6+1", "1d4+1", "1d3")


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


def shrink_formula(formula: str, allowance: int) -> str:
    """Понижает кость, пока максимум не уложится в allowance:
    2d6 -> 1d6+1 -> 1d4+1 -> 1d3 -> фиксированное целое."""
    dice = parse_dice(formula)
    if dice.max <= allowance:
        return formula
    for step in _SHRINK_LADDER:
        candidate = parse_dice(step)
        if candidate.max <= allowance and candidate.max < dice.max:
            return step
    return str(max(1, min(allowance, round(dice.avg))))


def enforce_creature_limit(picks: list, limit: int) -> bool:
    """sum(max) <= limit за счёт понижения костей. False — уложиться нельзя."""
    for _ in range(100):
        total = sum(parse_dice(p.formula).max for p in picks)
        if total <= limit:
            return True
        target = max(picks, key=lambda p: parse_dice(p.formula).max)
        current = parse_dice(target.formula).max
        if current <= 1:
            return False
        target.formula = shrink_formula(target.formula, max(1, current - (total - limit)))
    return False


class _Builder:
    """Собирает состав одного боевого слота."""

    def __init__(
        self, pool, budget, difficulty, party_size, party_level, params, rng, floor_share,
        native_ids=None, use_dice=None,
    ):
        self.pool = pool
        self.native_ids = native_ids if native_ids is not None else {m.id for m in pool}
        self.party_level = party_level
        self.floor_share = floor_share
        self.budget = budget[difficulty]
        index = data.DIFFICULTIES.index(difficulty)
        previous = budget[data.DIFFICULTIES[index - 1]] if index else 0
        # Средний XP всегда внутри целевой категории; floor_share = 0 — аварийный добор снизу
        self.floor = max(self.budget * floor_share, previous + 1) if floor_share else 0
        self.difficulty = difficulty
        self.max_creatures = (
            data.MAX_HORDE_CREATURES
            if params.allow_horde
            else data.MAX_CREATURES_PER_CHARACTER * party_size
        )
        self.min_xp = 0 if params.allow_horde else self.budget * data.MIN_XP_SHARE_PER_MONSTER
        self.use_dice = params.use_dice_counts if use_dice is None else use_dice
        self.rng = rng
        self.by_bucket: dict = {}
        for monster in pool:
            self.by_bucket.setdefault(get_monster_bucket(monster), []).append(monster)

    # --- общие проверки ---------------------------------------------------

    def usable(self, monster) -> bool:
        return 0 < monster.xp <= self.budget and monster.xp >= self.min_xp

    def total(self, picks: List[Pick]) -> float:
        return sum(parse_dice(p.formula).avg * p.monster.xp for p in picks)

    def peak(self, picks: List[Pick]) -> int:
        return sum(parse_dice(p.formula).max * p.monster.xp for p in picks)

    def accept(self, picks: List[Pick], themed: bool = False) -> bool:
        """themed — совместимость уже проверена правилами шаблона (is_warband, tames)."""
        # Лимит численности — по максимальному броску всех кубиков строки
        creatures = sum(parse_dice(p.formula).max for p in picks)
        if creatures > self.max_creatures:
            return False
        if not themed and any(
            not creatures_compatible(a.monster, b.monster)
            for a, b in itertools.combinations(picks, 2)
        ):
            return False
        # Потолок — по максимальному броску, нижняя граница — по среднему
        return self.peak(picks) <= self.budget and self.floor <= self.total(picks)

    def fill(self, monster, xp_available: float, max_count: int) -> Optional[Pick]:
        count = min(int(xp_available // monster.xp), max_count)
        if count < 1:
            return None
        # count — это потолок: кость не может выбросить больше, чем позволяет бюджет
        return Pick(monster, count_to_formula(count, count, self.use_dice))

    def _sample(self, items: list, limit: int) -> list:
        items = list(items)
        self.rng.shuffle(items)
        return items[:limit]

    def _related(self, first, second) -> Optional[int]:
        """Чем меньше, тем лучше сочетание; None — статблоки несовместимы."""
        if first.id == second.id or not creatures_compatible(first, second):
            return None
        return affinity(first, second)

    @staticmethod
    def _misc(monster) -> set:
        return set((monster.combat_tags or {}).get("miscTags", []))

    # --- шаблоны ----------------------------------------------------------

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

    def leader_minions(self, mains) -> Optional[List[Pick]]:
        leaders = [
            m for m in mains
            if m.creature_type != "beast" and self.usable(m) and m.xp <= self.budget * 0.7
        ]
        # Сначала более сильные лидеры (от 35% бюджета)
        self.rng.shuffle(leaders)
        leaders.sort(key=lambda m: m.xp < self.budget * 0.35)
        for leader in leaders:
            tiers: dict = {}
            for minion in self.pool:
                if not self.usable(minion) or not is_warband(leader, minion):
                    continue
                # Только числовое условие: без отсева по словам Captain/Boss
                if minion.cr_numeric >= leader.cr_numeric or minion.is_legendary:
                    continue
                # Сначала свои (народ, группа, подроль), затем корзина и кросс-связки
                tier = affinity(leader, minion)
                pick = self.fill(minion, self.budget - leader.xp, self.max_creatures - 1)
                if pick and self.accept([Pick(leader, "1"), pick], themed=True):
                    tiers.setdefault(tier, []).append(pick)
            if tiers:
                return [Pick(leader, "1"), self.rng.choice(tiers[min(tiers)])]
        return None

    def mixed(self, mains) -> Optional[List[Pick]]:
        firsts = [m for m in mains if self.usable(m) and m.xp <= self.budget * 0.6]
        for first in self._sample(firsts, 40):
            others = [
                m for m in self.pool
                if self.usable(m) and not m.is_legendary
                and m.cr_numeric < first.cr_numeric
                and self._related(first, m) is not None
            ]
            if len(others) < 2:
                continue
            for _ in range(15):
                second, third = self.rng.sample(others, 2)
                if not creatures_compatible(second, third):
                    continue
                rest = self.budget - first.xp
                b = self.fill(second, max(second.xp, rest / 2), max(1, self.max_creatures // 2 - 1))
                if not b:
                    continue
                used = parse_dice(b.formula)
                c = self.fill(third, rest - used.max * second.xp, self.max_creatures - 1 - used.max)
                picks = [Pick(first, "1"), b, c]
                if c and self.accept(picks):
                    return picks
        return None

    def duo(self, mains) -> Optional[List[Pick]]:
        """Два сильных не-легендарных существа: один статблок x2 либо пара из одной корзины."""
        tolerance = 0.05 if self.floor_share >= 0.75 else 0.15
        options = []
        for monster in mains:
            if monster.is_legendary or not self.usable(monster):
                continue
            if abs(monster.xp / self.budget - 0.5) <= tolerance:
                picks = [Pick(monster, "2")]
                if self.accept(picks):
                    options.append(picks)
        for first in self._sample([m for m in mains if not m.is_legendary and self.usable(m)], 40):
            for second in self.by_bucket.get(get_monster_bucket(first), []):
                if (
                    second.is_legendary or not self.usable(second)
                    or abs(second.cr_numeric - first.cr_numeric) > 1
                    or self._related(first, second) is None
                ):
                    continue
                picks = [Pick(first, "1"), Pick(second, "1")]
                if self.accept(picks):
                    options.append(picks)
        return self.rng.choice(options) if options else None

    def front_back(self, mains) -> Optional[List[Pick]]:
        """Ближники (MA, без заклинаний) + стрелки/кастеры (RA или заклинания)."""
        fronts = [
            m for m in mains
            if self.usable(m) and "MA" in self._misc(m) and not m.has_spellcasting
        ]
        backs = [
            m for m in self.pool
            if self.usable(m) and not m.is_legendary
            and ("RA" in self._misc(m) or m.has_spellcasting)
        ]
        options = []
        for front in self._sample(fronts, 40):
            for back in self._sample([b for b in backs if self._related(front, b) is not None], 15):
                first = self.fill(front, self.budget * 0.5, self.max_creatures - 1)
                if not first:
                    continue
                second = self.fill(
                    back,
                    self.budget - self.peak([first]),
                    self.max_creatures - parse_dice(first.formula).max,
                )
                if second and self.accept([first, second]):
                    options.append([first, second])
            if options:
                break
        return self.rng.choice(options) if options else None

    def ambush(self, mains) -> Optional[List[Pick]]:
        """1–2 статблока со Stealth, полётом или рытьём."""

        def ambusher(monster) -> bool:
            return has_stealth(monster) or monster.can_burrow or monster.can_fly

        options = []
        pool = [m for m in self.pool if ambusher(m) and self.usable(m)]
        for monster in self._sample([m for m in mains if ambusher(m) and self.usable(m)], 40):
            pick = self.fill(monster, self.budget, self.max_creatures)
            if pick and self.accept([pick]):
                options.append([pick])
            for partner in self._sample([p for p in pool if self._related(monster, p) is not None], 10):
                first = self.fill(monster, self.budget * 0.5, self.max_creatures - 1)
                if not first:
                    break
                second = self.fill(
                    partner,
                    self.budget - self.peak([first]),
                    self.max_creatures - parse_dice(first.formula).max,
                )
                if second and self.accept([first, second]):
                    options.append([first, second])
            if len(options) >= 6:
                break
        return self.rng.choice(options) if options else None

    def beast_master(self, mains) -> Optional[List[Pick]]:
        """Разумный хозяин(а) + XdY прирученных зверей из коренного биома."""
        if self.party_level > data.BEAST_MASTER_MAX_PARTY_LEVEL:
            return None
        beasts = [
            m for m in self.pool
            if m.id in self.native_ids and m.creature_type == "beast"
            and self.usable(m) and not m.is_legendary
        ]
        masters = [
            m for m in mains
            if can_master_beasts(m) and self.usable(m) and m.xp <= self.budget * 0.6
        ]
        if not beasts or not masters:
            return None
        counts = [1, 2]
        self.rng.shuffle(counts)
        for master in self._sample(masters, 40):
            for count in counts:
                if master.xp * count > self.budget * 0.6:
                    continue
                allowed = [b for b in beasts if tames(master, b)]
                for beast in self._sample(allowed, 15):
                    pick = self.fill(
                        beast, self.budget - master.xp * count, self.max_creatures - count
                    )
                    if not pick or parse_dice(pick.formula).max < 2:
                        continue
                    if self.use_dice and "d" not in pick.formula:
                        continue
                    picks = [Pick(master, str(count)), pick]
                    if self.accept(picks, themed=True):
                        return picks
        return None


ARCHETYPE_TITLES = {
    "solo": "Соло-босс",
    "group": "Группа",
    "leader_minions": "Лидер и миньоны",
    "mixed": "Смешанный отряд",
    "duo": "Дуэт",
    "front_back": "Фронт и тылы",
    "ambush": "Засада",
    "beast_master": "Хозяин и звери",
    "single_foe": "Одиночный противник",
}

_ROTATION = [
    "solo", "group", "leader_minions", "mixed", "duo", "front_back", "ambush", "beast_master",
]


class Generator:
    def __init__(self, db: Session, table: models.EncounterTable, params, rng=None):
        self.params = params
        self.rng = rng or random.Random()
        self.party_size = table.party_size
        self.party_level = table_level(table)
        self.environment = normalize_environment(params.environment or table.environment)
        # Сначала все фильтры (включая sources), и только потом дедупликация
        passes = build_monster_filter(params)
        self.monsters = [
            m for m in db.query(models.Monster).order_by(models.Monster.id).all() if passes(m)
        ]
        # Дубли по имени убираются один раз здесь; при deduplicate=False остаются все версии
        if getattr(params, "deduplicate", True):
            self.monsters = deduplicate_monsters(self.monsters)
        self.used_mains: set = set()
        self.used_names: set = set()
        order = list(_ROTATION)
        self.rng.shuffle(order)
        self.rotation = order
        self.turn = 0
        self.native_ids: set = set()

    def reserve(self, monster: models.Monster) -> None:
        self.used_mains.add(monster.id)
        self.used_names.add(name_key(monster))

    def _candidates(self, slot: Slot) -> list:
        cap = cr_cap(slot.level or self.party_level, slot.difficulty)
        legendary_ok = slot.difficulty == "high" and self.params.allow_legendary
        pool = _environment_pool(self.monsters, self.environment, self.params, slot.rare)
        pool = [
            m
            for m in pool
            if m.cr_numeric <= cap
            and (m.cr_numeric > 0 or is_swarm(m))
            and (legendary_ok or not m.is_legendary)
        ]
        self.native_ids = {
            m.id for m in pool if not self.environment or self.environment in (m.environment or [])
        }
        return pool

    def _archetype_order(self, difficulty: str, level: int) -> List[str]:
        allowed = {
            "high": list(_ROTATION),
            "moderate": [a for a in _ROTATION if a not in ("solo", "mixed")],
            "low": [a for a in _ROTATION if a not in ("solo", "mixed")],
        }[difficulty]
        if level > data.BEAST_MASTER_MAX_PARTY_LEVEL:
            allowed = [a for a in allowed if a != "beast_master"]
        order = [name for name in self.rotation if name in allowed]
        shift = self.turn % len(order)
        order = order[shift:] + order[:shift]
        head = order[0]
        # Если шаблон не собрался — откат на Дуэт, Группу или Соло; многослотовый без
        # напарника откатывается сначала к Группе из одного статблока
        multi = head in ("leader_minions", "mixed", "front_back", "beast_master")
        preferred = ("group", "duo", "solo") if multi else ("duo", "group", "solo")
        fallback = [a for a in preferred if a in allowed]
        order = [head] + [a for a in fallback if a != head] + [a for a in order[1:] if a not in fallback]
        # Одиночный враг для Low/Moderate — только если ничего другого не собралось
        return order if difficulty == "high" else order + ["single_foe"]

    def build(self, slot: Slot, anchored: bool):
        """Возвращает (архетип, состав, предупреждения) или (None, [], предупреждения)."""
        pool = self._candidates(slot)
        level = slot.level or self.party_level
        budget = party_budget(self.party_size, level)
        anchors = {t.lower() for t in self.params.anchor_types or []}
        fresh = [
            m for m in pool
            if m.id not in self.used_mains and name_key(m) not in self.used_names
        ]

        attempts = []
        if anchored and anchors:
            attempts.append(([m for m in fresh if m.creature_type in anchors], None))
        attempts.append((fresh, "тему региона выдержать не удалось" if anchored else None))
        attempts.append((pool, "пришлось повторить главного монстра"))

        label = f"Слот {slot.roll_min}–{slot.roll_max}"
        limit = None if self.params.allow_horde else data.MAX_CREATURES_PER_CHARACTER * self.party_size
        order = self._archetype_order(slot.difficulty, level)

        def assemble(builder, archetype, mains):
            method = builder.solo if archetype == "single_foe" else getattr(builder, archetype)
            picks = method(mains) if mains else None
            if picks and limit is not None and not enforce_creature_limit(picks, limit):
                return None
            return picks

        def make_builder(floor_share, use_dice=None):
            return _Builder(
                pool, budget, slot.difficulty, self.party_size, level,
                self.params, self.rng, floor_share, self.native_ids, use_dice,
            )

        def done(archetype, picks, notes):
            self.turn += 1
            self.reserve(picks[0].monster)
            return archetype, picks, [f"{label}: {note}" for note in notes if note]

        for mains, note in attempts:
            # Сначала кости, затем фиксированные числа: они точнее попадают в бюджет
            for floor_share, use_dice in ((0.75, None), (0.5, None), (0.5, False)):
                builder = make_builder(floor_share, use_dice)
                for archetype in order:
                    picks = assemble(builder, archetype, mains)
                    if picks:
                        return done(archetype, picks, [note])

        # Точного попадания нет: до 10 вариантов не выше бюджета, берём ближайший к нему
        builder = make_builder(0)
        options = []
        for turn in range(10):
            archetype = (["group", "solo"] + order)[turn % (len(order) + 2)]
            picks = assemble(builder, archetype, pool)
            if picks:
                options.append((builder.total(picks), turn, archetype, picks))
        if options:
            _, _, archetype, picks = max(options)
            return done(archetype, picks, ["состав слабее целевой сложности"])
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
    tier = effective_tier(table, params)
    locked = [e for e in table.entries if e.is_locked]
    for entry in locked:
        if entry.monsters:
            generator.reserve(entry.monsters[0].monster)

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
            if tier:
                slot.level = TIER_MID_LEVEL[tier]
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
    return list(dict.fromkeys(warnings))


def reroll_entry(db: Session, entry: models.EncounterEntry, params, rng=None) -> List[str]:
    """Заменяет состав строки. ValueError — подходящего состава нет."""
    table = entry.table
    generator = Generator(db, table, params, rng)
    for other in table.entries:
        if other.monsters:
            generator.reserve(other.monsters[0].monster)
    difficulty = params.difficulty or entry.target_difficulty or "moderate"
    rare = difficulty == "high" or (
        table.table_type == "hexcrawl_2d6" and entry.roll_min in (2, 3, 11, 12)
    )
    generator.turn = generator.rng.randrange(4)
    anchored = bool(params.anchor_types) and generator.rng.random() < data.ANCHOR_SLOT_SHARE

    previous = entry.monsters[0].monster_id if entry.monsters else None
    slot = Slot(entry.roll_min, entry.roll_max, difficulty, rare)
    tier = effective_tier(table, params)
    if tier:
        slot.level = TIER_MID_LEVEL[tier]
    archetype, picks, warnings = generator.build(slot, anchored)
    if not picks:
        raise ValueError(warnings[0])
    if picks[0].monster.id == previous:
        warnings = warnings or ["Другого подходящего главного монстра нет"]

    entry.target_difficulty = difficulty
    _apply_picks(entry, archetype, picks)
    db.flush()
    return list(dict.fromkeys(warnings))


def pool_preview(db: Session, table: models.EncounterTable, params) -> dict:
    """Сколько уникальных (по имени) монстров проходит фильтры, уровень и правила биомов."""
    environment = normalize_environment(params.environment or table.environment)
    tier = effective_tier(table, params)
    level = TIER_MID_LEVEL[tier] if tier else table.party_level
    budget = party_budget(table.party_size, level)
    passes = build_monster_filter(params)
    monsters = [
        m for m in db.query(models.Monster).order_by(models.Monster.id).all() if passes(m)
    ]
    if getattr(params, "deduplicate", True):
        monsters = deduplicate_monsters(monsters)
    rank = {"native": 0, "any": 1, "adjacent": 2}
    best: dict = {}
    by_difficulty = {}
    for difficulty in data.DIFFICULTIES:
        cap = cr_cap(level, difficulty)
        min_xp = 0 if params.allow_horde or not tier else budget[difficulty] * data.MIN_XP_SHARE_PER_MONSTER
        legendary_ok = difficulty == "high" and params.allow_legendary
        adjacent_ok = params.include_adjacent and (
            difficulty == "high"
            or (table.table_type == "hexcrawl_2d6" and difficulty == "moderate")
        )
        names = set()
        for m in monsters:
            if not (
                0 < m.xp <= budget[difficulty]
                and m.xp >= min_xp
                and m.cr_numeric <= cap
                and (m.cr_numeric > 0 or is_swarm(m))
                and (legendary_ok or not m.is_legendary)
            ):
                continue
            cls = environment_class(m, environment, params.include_any, adjacent_ok)
            if cls is None:
                continue
            key = name_key(m)
            names.add(key)
            if key not in best or rank[cls] < rank[best[key]]:
                best[key] = cls
        by_difficulty[difficulty] = len(names)

    counts = {"native": 0, "any": 0, "adjacent": 0}
    for cls in best.values():
        counts[cls] += 1

    warnings: List[str] = []
    if not db.query(models.Monster.id).first():
        warnings.append("База монстров пуста")
    elif not monsters:
        warnings.append("Ни один монстр не проходит выбранные фильтры")
    elif not best:
        warnings.append("Нет монстров, подходящих под уровень партии и биом")
    if environment and monsters and best and not counts["native"]:
        warnings.append(f"Нет монстров коренного биома «{environment}»")
    for difficulty, number in by_difficulty.items():
        if monsters and best and number == 0:
            warnings.append(f"Для сложности {difficulty} не осталось монстров")
        elif 0 < number < 3:
            warnings.append(f"Для сложности {difficulty} очень мало монстров ({number})")
    return {
        "total": len(best),
        "native_count": counts["native"],
        "any_count": counts["any"],
        "adjacent_count": counts["adjacent"],
        "by_difficulty": by_difficulty,
        "warnings": list(dict.fromkeys(warnings)),
    }


# =========================================================================
# Бросок по таблице
# =========================================================================


SOURCE_PRIORITY = {"XMM": 1, "MPMM": 2, "MM": 3, "VGM": 4, "MTF": 5}


def deduplicate_monsters(monsters: list) -> list:
    """По одному монстру на имя (name_key): источник с наивысшим приоритетом.

    Остальные источники — по алфавиту; порядок входного списка (по имени) сохраняется.
    Принимает Monster или любые строки с полями name, source.
    """
    best: dict = {}
    for m in monsters:
        key = name_key(m)
        rank = (SOURCE_PRIORITY.get(m.source, 99), m.source or "")
        if key not in best or rank < best[key][0]:
            best[key] = (rank, m)
    kept = {id(v[1]) for v in best.values()}
    return [m for m in monsters if id(m) in kept]


SIZE_ORDER = {"T": 0, "S": 1, "M": 2, "L": 3, "H": 4, "G": 5}


def sort_monsters(monsters: list, sort_by: str = "name", sort_dir: str = "asc") -> list:
    """Сортировка Monster или лёгких строк (name, cr_numeric, creature_type, size).

    desc разворачивает только основной ключ; вторичные остаются по возрастанию.
    """
    def name(m):
        return (m.name or "").lower()

    def size(m):
        first = (m.size or "").split("/")[0].strip().upper()
        return SIZE_ORDER.get(first, 99)

    keys = {
        "name": lambda m: (name(m),),
        "cr": lambda m: (m.cr_numeric, name(m)),
        "type": lambda m: ((m.creature_type or "").lower(), m.cr_numeric, name(m)),
        "size": lambda m: (size(m), name(m)),
    }
    key = keys.get(sort_by, keys["name"])
    secondary = sorted(monsters, key=lambda m: key(m)[1:])
    return sorted(secondary, key=lambda m: key(m)[0], reverse=sort_dir == "desc")


def roll_attitude(preset: str, rng: random.Random):
    value = parse_dice(preset if "d" in preset else f"1d{preset}").roll(rng)
    label = next(label for limit, label in data.ATTITUDE_BANDS if value <= limit)
    return value, label


def distance_formula(environment: Optional[str]) -> str:
    n, sides = data.ENCOUNTER_DISTANCE_DICE.get(
        normalize_environment(environment), data.DEFAULT_ENCOUNTER_DISTANCE_DICE
    )
    return f"{n}d{sides}×10"


def roll_distance(environment: Optional[str], rng: random.Random) -> int:
    n, sides = data.ENCOUNTER_DISTANCE_DICE.get(
        normalize_environment(environment), data.DEFAULT_ENCOUNTER_DISTANCE_DICE
    )
    return sum(rng.randint(1, sides) for _ in range(n)) * 10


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
        result["total_xp"], party_budget(table.party_size, table_level(table))
    )
    # Предупреждения — по фактически выпавшему количеству
    result["warnings"] = evaluate(
        [(link.monster, str(count), link.in_lair) for link, count, _ in rolled if count],
        table.party_size,
        table_level(table),
        entry.target_difficulty,
    )["warnings"]
    result["attitude_roll"], result["attitude"] = roll_attitude(attitude_preset, rng)
    result["personality"] = rng.choice(data.MONSTER_PERSONALITIES)
    result["relationship"] = rng.choice(data.MONSTER_RELATIONSHIPS)
    result["distance_ft"] = roll_distance(table.environment, rng)
    result["distance_formula"] = distance_formula(table.environment)
    return result
