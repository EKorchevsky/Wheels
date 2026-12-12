from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

Orientation = Literal["flat", "pointy"]

MAX_DIM = 20000


class GridParams(BaseModel):
    orientation: Orientation = "flat"
    hex_radius_px: float = Field(64.0, ge=2, le=5000)
    offset_x: float = Field(0.0, ge=-100000, le=100000)
    offset_y: float = Field(0.0, ge=-100000, le=100000)
    zoom_threshold: float = Field(1.15, gt=0, le=50)


# ---------- Хекскроул: правила и состояние пульта ----------

DiceStr = str  # "1d12", "2d6+1" — формула кости, валидируется на клиенте/при броске


class PaceConfig(BaseModel):
    label: str = Field("", max_length=60)
    miles_per_watch: float = Field(3, ge=0, le=1000)
    perception_mod: int = Field(0, ge=-50, le=50)
    navigation_mod: int = Field(0, ge=-50, le=50)
    can_forage: bool = False
    navigation_mode: Literal["normal", "advantage", "disadvantage"] = "normal"
    wandering_mode: Literal["normal", "advantage", "disadvantage"] = "normal"
    encounter_mode: Literal["normal", "advantage", "disadvantage"] = "normal"


def _default_paces() -> Dict[str, PaceConfig]:
    return {
        "fast": PaceConfig(label="Быстрый", miles_per_watch=18, perception_mod=-5, navigation_mod=-5, can_forage=False),
        "normal": PaceConfig(label="Обычный", miles_per_watch=12, perception_mod=0, navigation_mod=0, can_forage=False),
        "slow": PaceConfig(
            label="Медленный", miles_per_watch=9, navigation_mode="advantage", wandering_mode="disadvantage", can_forage=True
        ),
        "explore": PaceConfig(
            label="Исследование", miles_per_watch=6, navigation_mode="advantage", encounter_mode="advantage", can_forage=True
        ),
    }


class EncounterCheckConfig(BaseModel):
    dice: DiceStr = Field("1d12", max_length=30)
    dice_by_danger: Dict[str, DiceStr] = Field(
        default_factory=lambda: {"safe": "1d12", "borderland": "1d12", "dangerous": "1d12", "deadly": "1d12"}
    )
    wandering_rolls_by_danger: Dict[str, List[int]] = Field(
        default_factory=lambda: {"safe": [], "borderland": [1], "dangerous": [1, 2], "deadly": [1, 2, 3]}
    )
    exploration_rolls: List[int] = Field(default_factory=lambda: [12])
    exploration_requires_movement: bool = True


class HexTravelConfig(BaseModel):
    miles_near_edge: float = Field(6, ge=0, le=1000)
    miles_far_edge: float = Field(12, ge=0, le=1000)


class VeerEntry(BaseModel):
    min: int = 1
    max: int = 1
    direction: str = Field("", max_length=60)


class NavigationConfig(BaseModel):
    base_dc_by_biome: Dict[str, int] = Field(
        default_factory=lambda: {
            "forest": 15, "swamp": 15, "grassland": 10, "coastal": 10,
            "mountain": 15, "underdark": 15, "default": 12,
        }
    )
    veer_dice: DiceStr = Field("1d10", max_length=30)
    veer_table: List[VeerEntry] = Field(
        default_factory=lambda: [
            VeerEntry(min=1, max=2, direction="Налево на 60°"),
            VeerEntry(min=3, max=4, direction="Налево на 30°"),
            VeerEntry(min=5, max=6, direction="Направо на 30°"),
            VeerEntry(min=7, max=8, direction="Направо на 60°"),
            VeerEntry(min=9, max=10, direction="Назад (на 180°)"),
        ]
    )


class ReactionEntry(BaseModel):
    min: Optional[int] = None  # None = без нижней границы
    max: Optional[int] = None  # None = без верхней границы
    label: str = Field("", max_length=60)


class WanderingDetailsConfig(BaseModel):
    sign_lair_dice: DiceStr = Field("1d6", max_length=30)
    sign_rolls: List[int] = Field(default_factory=lambda: [1, 2])
    lair_rolls: List[int] = Field(default_factory=lambda: [6])
    distance_dice: DiceStr = Field("2d6", max_length=30)
    distance_multipliers: Dict[str, float] = Field(
        default_factory=lambda: {"poor": 10, "moderate": 20, "clear": 60}
    )
    reaction_dice: DiceStr = Field("2d6", max_length=30)
    reaction_table: List[ReactionEntry] = Field(
        default_factory=lambda: [
            ReactionEntry(min=None, max=2, label="Враждебны"),
            ReactionEntry(min=3, max=5, label="Недружелюбны"),
            ReactionEntry(min=6, max=8, label="Осторожны"),
            ReactionEntry(min=9, max=11, label="Благосклонны"),
            ReactionEntry(min=12, max=None, label="Дружелюбны"),
        ]
    )


CellScale = Literal["24m", "12m", "6m"]
ALL_SCALES: List[CellScale] = ["24m", "12m", "6m"]


class RulesetConfig(BaseModel):
    # Порог зума между слоями 24m и 12m (map.zoom_threshold остаётся порогом 12m/6m)
    zoom_threshold_12m: float = Field(0.75, gt=0, le=50)
    watches_per_day: int = Field(6, ge=1, le=48)
    hours_per_watch: int = Field(4, ge=1, le=24)
    ration_watch: int = Field(6, ge=1, le=48)
    visible_scales: List[CellScale] = Field(default_factory=lambda: list(ALL_SCALES))
    encounter_check: EncounterCheckConfig = Field(default_factory=EncounterCheckConfig)
    paces: Dict[str, PaceConfig] = Field(default_factory=_default_paces)
    hex_travel: HexTravelConfig = Field(default_factory=HexTravelConfig)
    navigation: NavigationConfig = Field(default_factory=NavigationConfig)
    wandering_details: WanderingDetailsConfig = Field(default_factory=WanderingDetailsConfig)

    @field_validator("visible_scales")
    @classmethod
    def _normalize_scales(cls, v):
        # Без дублей, в порядке от крупного к мелкому; пустой список -> все слои
        return [s for s in ALL_SCALES if s in v] or list(ALL_SCALES)


class WatchTick(BaseModel):
    id: str = Field(..., max_length=64)
    label: str = Field("", max_length=200)
    remaining_watches: int = Field(1, ge=0, le=100000)
    note: str = Field("", max_length=2000)


class StandingOrder(BaseModel):
    id: str = Field(..., max_length=64)
    character_name: str = Field("", max_length=100)
    role: str = Field("", max_length=60)
    skill_bonus: int = Field(0, ge=-50, le=50)
    passive_perception: int = Field(10, ge=0, le=60)
    default_action: str = Field("", max_length=300)


class WatchLogEntry(BaseModel):
    id: str = Field(..., max_length=64)
    day: int = Field(0, ge=0, le=100000)
    watch: int = Field(1, ge=1, le=48)
    summary: str = Field("", max_length=1000)


class WatchState(BaseModel):
    current_watch: int = Field(1, ge=1, le=48)
    progress_miles: float = Field(0, ge=0, le=100000)
    target_hex_id: Optional[str] = Field(None, max_length=40)  # "12m:q:r"
    travel_watches_today: int = Field(0, ge=0, le=1000)
    weather: Optional[str] = Field(None, max_length=300)
    ticks: List[WatchTick] = Field(default_factory=list)
    standing_orders: List[StandingOrder] = Field(default_factory=list)
    log: List[WatchLogEntry] = Field(default_factory=list, max_length=30)
    # Переход, базы и вахты текущего дня
    route_hex_ids: list[str] = Field(default_factory=list, max_length=10000)
    banked_miles: float = Field(0.0, ge=0, le=100000)
    party_scale: str = Field("6m", pattern="^(6m|12m|24m)$")
    hub_hex_ids: list[str] = Field(default_factory=list, max_length=1000)
    # Пустой словарь — кубики вахты ещё не брошены
    watch_rows: list[dict[str, Any]] = Field(default_factory=list, max_length=48)


class MapCreate(GridParams):
    name: str = Field(..., min_length=1, max_length=200)
    image_width: int = Field(2000, ge=100, le=MAX_DIM)
    image_height: int = Field(1500, ge=100, le=MAX_DIM)


class MapUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    orientation: Optional[Orientation] = None
    hex_radius_px: Optional[float] = Field(None, ge=2, le=5000)
    offset_x: Optional[float] = Field(None, ge=-100000, le=100000)
    offset_y: Optional[float] = Field(None, ge=-100000, le=100000)
    zoom_threshold: Optional[float] = Field(None, gt=0, le=50)
    travel_day: Optional[int] = Field(None, ge=0, le=100000)
    ruleset_config: Optional[RulesetConfig] = None
    watch_state: Optional[WatchState] = None


class HexCellOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    map_id: int
    scale: str
    q: int
    r: int
    region_name: Optional[str] = None
    tier: Optional[int] = None
    biome: Optional[str] = None
    danger_level: Optional[str] = None
    encounter_table_id: Optional[int] = None
    discovery_status: str = "unknown"
    notes_public: Optional[str] = None
    notes_dm: Optional[str] = None
    has_road: bool = False


DiscoveryStatus = Literal["unknown", "rumored", "explored", "cleared"]
DangerLevel = Literal["safe", "borderland", "dangerous", "deadly"]


class HexCellUpsert(BaseModel):
    region_name: Optional[str] = Field(None, max_length=200)
    tier: Optional[int] = Field(None, ge=1, le=4)
    biome: Optional[str] = Field(None, max_length=100)
    danger_level: Optional[DangerLevel] = None
    encounter_table_id: Optional[int] = None
    discovery_status: DiscoveryStatus = "unknown"
    notes_public: Optional[str] = Field(None, max_length=20000)
    notes_dm: Optional[str] = Field(None, max_length=20000)
    has_road: bool = False


class MapOut(GridParams):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    image_url: Optional[str] = None
    image_width: int
    image_height: int
    party_q6: Optional[int] = None
    party_r6: Optional[int] = None
    travel_day: int = 1
    created_at: Optional[datetime] = None
    ruleset_config: RulesetConfig = Field(default_factory=RulesetConfig)
    watch_state: WatchState = Field(default_factory=WatchState)

    @field_validator("ruleset_config", "watch_state", mode="before")
    @classmethod
    def _none_to_defaults(cls, v, info):
        # У старых карт колонки NULL -> подставляем дефолты
        if v is None:
            return RulesetConfig() if info.field_name == "ruleset_config" else WatchState()
        return v


class MapDetail(MapOut):
    cells: List[HexCellOut] = []


class PartyMove(BaseModel):
    party_q6: int = Field(..., ge=-100000, le=100000)
    party_r6: int = Field(..., ge=-100000, le=100000)
    travel_day: Optional[int] = Field(None, ge=1, le=1000000)
    auto_explore: bool = False


class PartyMoveOut(MapOut):
    # Ячейка, изменённая авто-разведкой (None, если статус не менялся)
    cell: Optional[HexCellOut] = None
