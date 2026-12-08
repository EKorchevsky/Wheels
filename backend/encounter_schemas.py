"""Pydantic-схемы конструктора энкаунтеров."""

from datetime import datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from backend.encounter_data import TABLE_DICE
from backend.encounter_services import parse_count_formula

TableType = Literal["hexcrawl_2d6", "region_d100", "region_d20", "single"]
DiceFormula = Literal["2d6", "1d100", "1d20", "single"]
Difficulty = Literal["low", "moderate", "high"]
AttitudePreset = Literal["1d12", "1d6", "1d6+3", "1d6+6"]


def _check_count_formula(value: str) -> str:
    return parse_count_formula(value).text


def _reject_nulls(model: BaseModel, fields: tuple) -> None:
    for name in fields:
        if name in model.model_fields_set and getattr(model, name) is None:
            raise ValueError(f"поле {name} не может быть null")


# -------------------------------------------------------------------------
# Монстры
# -------------------------------------------------------------------------


class MonsterShort(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    source: str
    page: Optional[int]
    cr: str
    cr_numeric: float
    xp: int
    xp_lair: Optional[int]
    creature_type: str
    creature_tags: List[str]
    size: str
    alignment: List[str]
    ac: Optional[int]
    hp_avg: Optional[int]
    environment: List[str]
    treasure: List[str]
    group_name: Optional[str]
    is_legendary: bool
    has_lair: bool
    has_spellcasting: bool
    can_fly: bool
    can_swim: bool
    can_burrow: bool
    is_named_npc: bool = False


class MonsterFull(MonsterShort):
    combat_tags: dict
    statblock: dict


class MonsterPage(BaseModel):
    items: List[MonsterShort]
    total: int
    limit: int
    offset: int


class MonsterFilters(BaseModel):
    sources: List[str]
    creature_types: List[str]
    environments: List[str]
    tags: List[str]
    sizes: List[str] = Field(default_factory=list)
    creature_tags: List[str] = Field(default_factory=list)
    conditions: List[str] = Field(default_factory=list)
    saves: List[str] = Field(default_factory=list)
    action_tags: List[str] = Field(default_factory=list)
    trait_tags: List[str] = Field(default_factory=list)
    misc_tags: List[str] = Field(default_factory=list)
    sense_tags: List[str] = Field(default_factory=list)
    movement_tags: List[str] = Field(default_factory=list)
    damage_immunities: List[str] = Field(default_factory=list)
    damage_resistances: List[str] = Field(default_factory=list)
    treasure: List[str] = Field(default_factory=list)


class MonsterCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    cr: float
    monster_type: str = Field(min_length=1, max_length=40)
    size: str = "Medium"
    alignment: Optional[str] = None
    environments: List[str] = Field(default_factory=lambda: ["any"])
    treasure: List[str] = Field(default_factory=list)
    source: str = Field(default="Homebrew", min_length=1, max_length=40)
    xp: Optional[int] = Field(default=None, ge=0)
    ac: Optional[int] = Field(default=None, ge=0, le=100)
    hp: Optional[int] = Field(default=None, ge=0, le=100000)
    is_legendary: bool = False
    is_spellcaster: bool = False
    can_fly: bool = False
    is_named_npc: bool = False
    source_url: Optional[str] = None

    @field_validator("name", "monster_type", "source")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("не может быть пустым")
        return value


class ImportResult(BaseModel):
    imported: int
    updated: int
    skipped: int
    errors: List[str]
    files_processed: int = 1


# -------------------------------------------------------------------------
# Таблицы, строки, монстры в строках
# -------------------------------------------------------------------------


class EntryMonsterCreate(BaseModel):
    monster_id: int
    count_formula: str = "1"
    in_lair: bool = False

    _formula = field_validator("count_formula")(_check_count_formula)


class EntryMonsterUpdate(BaseModel):
    monster_id: Optional[int] = None
    count_formula: Optional[str] = None
    in_lair: Optional[bool] = None

    @field_validator("count_formula")
    @classmethod
    def _formula(cls, value):
        return None if value is None else _check_count_formula(value)

    @model_validator(mode="after")
    def _no_nulls(self):
        _reject_nulls(self, ("monster_id", "count_formula", "in_lair"))
        return self


class EntryCreate(BaseModel):
    roll_min: int = Field(ge=1, le=100)
    roll_max: int = Field(ge=1, le=100)
    title: Optional[str] = Field(None, max_length=200)
    is_empty: bool = False
    is_locked: bool = False
    target_difficulty: Optional[Difficulty] = None
    condition_tag: Optional[str] = Field(None, max_length=100)
    situations: List[str] = Field(default_factory=list)
    notes: Optional[str] = None
    monsters: List[EntryMonsterCreate] = Field(default_factory=list)

    @model_validator(mode="after")
    def _range(self):
        if self.roll_min > self.roll_max:
            raise ValueError("roll_min не может быть больше roll_max")
        return self


class EntryUpdate(BaseModel):
    roll_min: Optional[int] = Field(None, ge=1, le=100)
    roll_max: Optional[int] = Field(None, ge=1, le=100)
    title: Optional[str] = Field(None, max_length=200)
    is_empty: Optional[bool] = None
    is_locked: Optional[bool] = None
    target_difficulty: Optional[Difficulty] = None
    condition_tag: Optional[str] = Field(None, max_length=100)
    situations: Optional[List[str]] = None
    notes: Optional[str] = None

    @model_validator(mode="after")
    def _no_nulls(self):
        _reject_nulls(self, ("roll_min", "roll_max", "is_empty", "is_locked", "situations"))
        return self


class TableCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    table_type: TableType
    dice_formula: Optional[DiceFormula] = None
    environment: Optional[str] = Field(None, max_length=50)
    party_size: int = Field(4, ge=1, le=12)
    party_level: int = Field(1, ge=1, le=20)
    tier: Optional[int] = Field(default=None, ge=1, le=4)
    notes: Optional[str] = None

    @model_validator(mode="after")
    def _dice(self):
        expected = TABLE_DICE[self.table_type]
        if self.dice_formula not in (None, expected):
            raise ValueError(f"для {self.table_type} кость таблицы — {expected}")
        self.dice_formula = expected
        return self


class TableUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    table_type: Optional[TableType] = None
    environment: Optional[str] = Field(None, max_length=50)
    party_size: Optional[int] = Field(None, ge=1, le=12)
    party_level: Optional[int] = Field(None, ge=1, le=20)
    tier: Optional[int] = Field(default=None, ge=1, le=4)  # null — режим «под партию»
    notes: Optional[str] = None

    @model_validator(mode="after")
    def _no_nulls(self):
        _reject_nulls(self, ("name", "table_type", "party_size", "party_level"))
        return self


class XPRange(BaseModel):
    min: int
    avg: float
    max: int


class DifficultyRange(BaseModel):
    min: str
    avg: str
    max: str


class EntryMonsterOut(BaseModel):
    id: int
    monster_id: int
    count_formula: str
    in_lair: bool
    monster: MonsterShort


class EntryOut(BaseModel):
    id: int
    table_id: int
    roll_min: int
    roll_max: int
    title: Optional[str]
    is_empty: bool
    is_locked: bool
    target_difficulty: Optional[str]
    condition_tag: Optional[str]
    situations: List[str]
    notes: Optional[str]
    monsters: List[EntryMonsterOut]
    xp: XPRange
    difficulty: DifficultyRange
    warnings: List[str]


class TableSummary(BaseModel):
    id: int
    name: str
    table_type: str
    dice_formula: str
    environment: Optional[str]
    party_size: int
    party_level: int
    tier: Optional[int] = Field(default=None, ge=1, le=4)
    notes: Optional[str]
    created_at: datetime
    entry_count: int


class TableOut(TableSummary):
    budget: dict
    entries: List[EntryOut]
    warnings: List[str]


# -------------------------------------------------------------------------
# Генерация, бросок, оценка
# -------------------------------------------------------------------------


class GenerationParams(BaseModel):
    model_config = ConfigDict(extra="forbid")

    environment: Optional[str] = None  # по умолчанию — биом таблицы
    include_any: bool = True
    include_adjacent: bool = True
    hexcrawl_danger: Literal["normal", "dangerous"] = "normal"
    difficulty: Optional[Difficulty] = None  # для single и reroll
    # Явный тир (перекрывает table.tier): 1 [1–4], 2 [5–10], 3 [11–16], 4 [17–20]; None — брать из таблицы
    tier: Optional[int] = Field(default=None, ge=1, le=4)
    creature_types: Optional[List[str]] = None
    anchor_types: Optional[List[str]] = None
    alignments: Optional[List[str]] = None
    exclude_alignments: Optional[List[str]] = None
    sources: Optional[List[str]] = None
    exclude_named_npc: bool = True  # исключать именных НИПов (isNpc / isNamedCreature)
    deduplicate: bool = True  # скрывать дубли по имени (приоритет XMM > MPMM > MM > VGM > MTF)
    damage_tags: Optional[List[str]] = None
    misc_tags: Optional[List[str]] = None
    # Расширенные фильтры: внутри группы — ИЛИ, между группами — И
    sizes: Optional[List[str]] = None
    creature_tags: Optional[List[str]] = None
    conditions: Optional[List[str]] = None
    saves: Optional[List[str]] = None
    action_tags: Optional[List[str]] = None
    trait_tags: Optional[List[str]] = None
    sense_tags: Optional[List[str]] = None
    movement_tags: Optional[List[str]] = None
    damage_immunities: Optional[List[str]] = None
    damage_resistances: Optional[List[str]] = None
    treasure: Optional[List[str]] = None
    # Исключения: монстр отсеивается, если у него есть любое из значений
    exclude_types: Optional[List[str]] = None
    exclude_sources: Optional[List[str]] = None
    exclude_damage_tags: Optional[List[str]] = None
    exclude_misc_tags: Optional[List[str]] = None
    exclude_sizes: Optional[List[str]] = None
    exclude_creature_tags: Optional[List[str]] = None
    exclude_conditions: Optional[List[str]] = None
    exclude_saves: Optional[List[str]] = None
    exclude_action_tags: Optional[List[str]] = None
    exclude_trait_tags: Optional[List[str]] = None
    exclude_sense_tags: Optional[List[str]] = None
    exclude_movement_tags: Optional[List[str]] = None
    exclude_damage_immunities: Optional[List[str]] = None
    exclude_damage_resistances: Optional[List[str]] = None
    exclude_treasure: Optional[List[str]] = None
    has_lair: Optional[bool] = None
    has_bonus_action: Optional[bool] = None
    has_reaction: Optional[bool] = None
    has_telepathy: Optional[bool] = None
    allow_legendary: bool = True  # действует только на слоты High
    allow_fly: bool = True
    allow_spellcasters: bool = True
    allow_horde: bool = False
    use_dice_counts: bool = True


class AutofillResult(BaseModel):
    table: TableOut
    warnings: List[str]


class PoolDifficulty(BaseModel):
    low: int
    moderate: int
    high: int


class PoolPreview(BaseModel):
    total: int
    native_count: int
    any_count: int
    adjacent_count: int
    by_difficulty: PoolDifficulty
    warnings: List[str]


class RerollResult(BaseModel):
    entry: EntryOut
    warnings: List[str]


class RollParams(BaseModel):
    attitude_preset: AttitudePreset = "1d12"


class RolledMonster(BaseModel):
    monster_id: int
    name: str
    count_formula: str
    count: int
    in_lair: bool
    xp_each: int
    xp_total: int


class RollResult(BaseModel):
    table_id: int
    dice_formula: str
    roll: int
    entry_id: Optional[int]
    title: Optional[str]
    is_empty: bool
    monsters: List[RolledMonster] = Field(default_factory=list)
    total_xp: int = 0
    difficulty: Optional[str] = None
    attitude_roll: Optional[int] = None
    attitude: Optional[str] = None
    personality: Optional[str] = None
    relationship: Optional[str] = None
    distance_ft: Optional[int] = None
    distance_formula: Optional[str] = None
    situation: Optional[str] = None
    warnings: List[str] = Field(default_factory=list)


class EvaluateRequest(BaseModel):
    party_size: int = Field(4, ge=1, le=12)
    party_level: int = Field(1, ge=1, le=20)
    monsters: List[EntryMonsterCreate] = Field(max_length=50)


class EvaluateResult(BaseModel):
    budget: dict
    xp: XPRange
    difficulty: DifficultyRange
    warnings: List[str]


# -------------------------------------------------------------------------
# Генератор лута
# -------------------------------------------------------------------------


class LootMonster(BaseModel):
    cr: float = Field(ge=0, le=30)
    count: int = Field(1, ge=1, le=1000)
    treasure: List[str] = Field(default_factory=list)


class LootRequest(BaseModel):
    mode: Literal["individual", "hoard", "auto"] = "auto"
    monsters: List[LootMonster] = Field(default_factory=list, max_length=50)
    cr: Optional[float] = Field(None, ge=0, le=30)
    theme: Optional[str] = None
    coin_multiplier: float = 1.0  # 0.25 / 0.5 / 1 / 2 — масштаб монет и пула ценностей
    dragon_lair_magic: bool = False  # ×2 маг. предметы (только hoard)
    include_flavor: bool = False
    split_valuables: bool = True

    @field_validator("coin_multiplier")
    @classmethod
    def _coin_multiplier_allowed(cls, v: float) -> float:
        if v not in (0.25, 0.5, 1.0, 2.0):
            raise ValueError("coin_multiplier должен быть 0.25, 0.5, 1 или 2")
        return float(v)

    @model_validator(mode="after")
    def _need_source(self):
        if not self.monsters and self.cr is None:
            raise ValueError("Укажите монстров или cr")
        return self


class LootCoins(BaseModel):
    gp: int = 0
    pp: int = 0


class LootValuable(BaseModel):
    kind: Literal["gem", "art", "bullion", "goods"]
    name: str
    value_gp: int
    count: int


class LootFlavor(BaseModel):
    creator: str
    history: str
    minor_property: str
    quirk: str


class LootMagicItem(BaseModel):
    rarity: str
    roll: int
    item_id: Optional[int] = None
    name: str
    category: Optional[str] = None
    sub_category: Optional[str] = None
    base_price: Optional[int] = None
    source_url: Optional[str] = None
    flavor: Optional[LootFlavor] = None


class LootResponse(BaseModel):
    mode: Literal["individual", "hoard"]
    tier: int
    max_cr: float
    rolled: str
    coins: LootCoins
    valuables: List[LootValuable]
    magic_items: List[LootMagicItem]
    total_gp: int
    weight_lb: float = 0.0
