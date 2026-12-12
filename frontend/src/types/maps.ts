export type Orientation = "flat" | "pointy";
export type HexScale = "24m" | "12m" | "6m";

export interface GridParams {
  orientation: Orientation;
  hex_radius_px: number;
  offset_x: number;
  offset_y: number;
  zoom_threshold: number;
}

export interface HexCell {
  id: number;
  map_id: number;
  scale: HexScale;
  q: number;
  r: number;
  region_name: string | null;
  tier: number | null;
  biome: string | null;
  danger_level: string | null;
  encounter_table_id: number | null;
  discovery_status: string;
  notes_public: string | null;
  notes_dm: string | null;
  has_road: boolean;
}

export interface HexMapSummary extends GridParams {
  id: number;
  name: string;
  image_url: string | null;
  image_width: number;
  image_height: number;
  party_q6: number | null;
  party_r6: number | null;
  travel_day: number;
  created_at: string | null;
  ruleset_config?: HexcrawlRulesetConfig | null;
  watch_state?: HexcrawlWatchState | null;
}

export interface HexMapDetail extends HexMapSummary {
  cells: HexCell[];
}

export interface MapCreatePayload extends Partial<GridParams> {
  name: string;
  image_width?: number;
  image_height?: number;
}

export type MapUpdatePayload = Partial<GridParams> & {
  name?: string;
  travel_day?: number;
  ruleset_config?: HexcrawlRulesetConfig;
  watch_state?: HexcrawlWatchState;
};

export interface PartyMovePayload {
  party_q6: number;
  party_r6: number;
  travel_day?: number;
  auto_explore?: boolean;
}

export interface PartyMoveResult extends HexMapSummary {
  /** Ячейка, изменённая авто-разведкой */
  cell: HexCell | null;
}

export interface PartyState {
  q: number;
  r: number;
}

export type DiscoveryStatus = "unknown" | "rumored" | "explored" | "cleared";
export type DangerLevel = "safe" | "borderland" | "dangerous" | "deadly";

export interface HexCellPayload {
  region_name: string | null;
  tier: number | null;
  biome: string | null;
  danger_level: DangerLevel | null;
  encounter_table_id: number | null;
  discovery_status: DiscoveryStatus;
  notes_public: string | null;
  notes_dm: string | null;
  has_road: boolean;
}

export type InheritableField = "tier" | "biome" | "danger_level" | "encounter_table_id";

export interface EffectiveHex {
  tier: number | null;
  biome: string | null;
  danger_level: string | null;
  encounter_table_id: number | null;
  /** Поля, значение которых унаследовано от родителя (12m или 24m) */
  inherited: Record<InheritableField, boolean>;
  /** Откуда взято унаследованное значение */
  source: Record<InheritableField, "12m" | "24m" | null>;
  /** Родительский 12m-гекс (только для 6m) */
  parent: { q: number; r: number } | null;
  /** Родительский 24m-гекс (для 12m и 6m) */
  parent24: { q: number; r: number } | null;
}

export interface SelectedHex {
  scale: HexScale;
  q: number;
  r: number;
}

// ---------- Хекскроул: правила и состояние пульта ----------

export type PaceKey = "fast" | "normal" | "slow" | "explore";

export type RollMode = "normal" | "advantage" | "disadvantage";

export interface PaceConfig {
  label: string;
  miles_per_watch: number;
  perception_mod: number;
  navigation_mod: number;
  can_forage: boolean;
  navigation_mode?: RollMode;
  wandering_mode?: RollMode;
  encounter_mode?: RollMode;
}

export interface VeerEntry {
  min: number;
  max: number;
  direction: string;
}

export interface ReactionEntry {
  min: number | null;
  max: number | null;
  label: string;
}

export interface HexcrawlRulesetConfig {
  zoom_threshold_12m: number;
  watches_per_day: number;
  hours_per_watch: number;
  ration_watch: number;
  /** Слои сетки, отображаемые на холсте (минимум один) */
  visible_scales: HexScale[];
  encounter_check: {
    dice: string;
    dice_by_danger: Record<DangerLevel, string>;
    wandering_rolls_by_danger: Record<DangerLevel, number[]>;
    exploration_rolls: number[];
    exploration_requires_movement: boolean;
  };
  paces: Record<string, PaceConfig>;
  hex_travel: { miles_near_edge: number; miles_far_edge: number };
  navigation: {
    base_dc_by_biome: Record<string, number>;
    veer_dice: string;
    veer_table: VeerEntry[];
  };
  wandering_details: {
    sign_lair_dice: string;
    sign_rolls: number[];
    lair_rolls: number[];
    distance_dice: string;
    distance_multipliers: { poor: number; moderate: number; clear: number };
    reaction_dice: string;
    reaction_table: ReactionEntry[];
  };
}

export interface WatchTick {
  id: string;
  label: string;
  remaining_watches: number;
  note: string;
}

export type StandingRole =
  | "Навигатор"
  | "Дозорный"
  | "Погонщик"
  | "Разведчик"
  | "Следопыт"
  | "Добытчик";

export interface StandingOrder {
  id: string;
  character_name: string;
  role: string;
  skill_bonus: number;
  passive_perception: number;
  default_action: string;
}

export interface WatchLogEntry {
  id: string;
  day: number;
  watch: number;
  summary: string;
}

export interface WatchRow {
  d1: number;
  d2: number;
  /** Вахта закрыта пошаговым действием; условия броска зафиксированы */
  done?: { pace: string; moving: boolean; danger: string | null; biome: string | null; action: string };
}

export interface HexcrawlWatchState {
  log?: WatchLogEntry[];
  current_watch: number;
  progress_miles: number;
  /** Запас миль текущей вахты, в милях выбранного темпа */
  banked_miles: number;
  /** Слой, на котором стоит «П» */
  party_scale: HexScale;
  /** Цель перехода в формате cellKey: "12m:q:r" */
  target_hex_id: string | null;
  /** Оставшиеся гексы маршрута до target_hex_id */
  route_hex_ids: string[];
  /** Базы / хабы партии */
  hub_hex_ids: string[];
  /** Вахты текущего дня; пустой объект — кубики не брошены */
  watch_rows: Partial<WatchRow>[];
  travel_watches_today: number;
  weather: string | null;
  ticks: WatchTick[];
  standing_orders: StandingOrder[];
}
