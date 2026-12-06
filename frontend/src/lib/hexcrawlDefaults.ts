import type {
  DangerLevel,
  HexcrawlRulesetConfig,
  HexcrawlWatchState,
} from "@/types/maps";

export function defaultRuleset(): HexcrawlRulesetConfig {
  return {
    watches_per_day: 6,
    hours_per_watch: 4,
    ration_watch: 6,
    encounter_check: {
      dice: "1d12",
      wandering_rolls_by_danger: { safe: [], borderland: [1], dangerous: [1, 2], deadly: [1, 2, 3] },
      exploration_rolls: [12],
      exploration_requires_movement: true,
    },
    paces: {
      fast: { label: "Быстрый", miles_per_watch: 4, perception_mod: -5, navigation_mod: -2, can_forage: false },
      normal: { label: "Обычный", miles_per_watch: 3, perception_mod: 0, navigation_mod: 0, can_forage: false },
      slow: { label: "Медленный", miles_per_watch: 2, perception_mod: 0, navigation_mod: 2, can_forage: true },
      explore: { label: "Исследование", miles_per_watch: 1, perception_mod: 0, navigation_mod: 0, can_forage: true },
    },
    hex_travel: { miles_near_edge: 6, miles_far_edge: 12 },
    navigation: {
      base_dc_by_biome: {
        forest: 15, swamp: 15, grassland: 10, coastal: 10, mountain: 15, underdark: 15, default: 12,
      },
      veer_dice: "1d10",
      veer_table: [
        { min: 1, max: 2, direction: "Налево на 60°" },
        { min: 3, max: 4, direction: "Налево на 30°" },
        { min: 5, max: 6, direction: "Направо на 30°" },
        { min: 7, max: 8, direction: "Направо на 60°" },
        { min: 9, max: 10, direction: "Назад (на 180°)" },
      ],
    },
    wandering_details: {
      sign_lair_dice: "1d6",
      sign_rolls: [1, 2],
      lair_rolls: [6],
      distance_dice: "2d6",
      distance_multipliers: { poor: 10, moderate: 20, clear: 60 },
      reaction_dice: "2d6",
      reaction_table: [
        { min: null, max: 2, label: "Враждебны" },
        { min: 3, max: 5, label: "Недружелюбны" },
        { min: 6, max: 8, label: "Осторожны" },
        { min: 9, max: 11, label: "Благосклонны" },
        { min: 12, max: null, label: "Дружелюбны" },
      ],
    },
  };
}

export function defaultWatchState(): HexcrawlWatchState {
  return { current_watch: 1, progress_miles: 0, ticks: [], standing_orders: [] };
}

const DANGERS: DangerLevel[] = ["safe", "borderland", "dangerous", "deadly"];

/** Мерж частичного/пустого конфига с дефолтами (старые карты отдают null). */
export function mergeRuleset(
  src: Partial<HexcrawlRulesetConfig> | null | undefined,
): HexcrawlRulesetConfig {
  const d = defaultRuleset();
  if (!src) return d;
  const ec = src.encounter_check;
  const nav = src.navigation;
  const wd = src.wandering_details;
  const wandering = { ...d.encounter_check.wandering_rolls_by_danger };
  for (const k of DANGERS) {
    const v = ec?.wandering_rolls_by_danger?.[k];
    if (Array.isArray(v)) wandering[k] = v;
  }
  const paces = { ...d.paces };
  for (const [k, v] of Object.entries(src.paces ?? {})) paces[k] = { ...(d.paces[k] ?? d.paces.normal), ...v };
  return {
    watches_per_day: src.watches_per_day ?? d.watches_per_day,
    hours_per_watch: src.hours_per_watch ?? d.hours_per_watch,
    ration_watch: src.ration_watch ?? d.ration_watch,
    encounter_check: {
      dice: ec?.dice ?? d.encounter_check.dice,
      wandering_rolls_by_danger: wandering,
      exploration_rolls: ec?.exploration_rolls ?? d.encounter_check.exploration_rolls,
      exploration_requires_movement:
        ec?.exploration_requires_movement ?? d.encounter_check.exploration_requires_movement,
    },
    paces,
    hex_travel: { ...d.hex_travel, ...(src.hex_travel ?? {}) },
    navigation: {
      base_dc_by_biome: nav?.base_dc_by_biome ?? d.navigation.base_dc_by_biome,
      veer_dice: nav?.veer_dice ?? d.navigation.veer_dice,
      veer_table: nav?.veer_table ?? d.navigation.veer_table,
    },
    wandering_details: {
      sign_lair_dice: wd?.sign_lair_dice ?? d.wandering_details.sign_lair_dice,
      sign_rolls: wd?.sign_rolls ?? d.wandering_details.sign_rolls,
      lair_rolls: wd?.lair_rolls ?? d.wandering_details.lair_rolls,
      distance_dice: wd?.distance_dice ?? d.wandering_details.distance_dice,
      distance_multipliers: { ...d.wandering_details.distance_multipliers, ...(wd?.distance_multipliers ?? {}) },
      reaction_dice: wd?.reaction_dice ?? d.wandering_details.reaction_dice,
      reaction_table: wd?.reaction_table ?? d.wandering_details.reaction_table,
    },
  };
}

export function mergeWatchState(
  src: Partial<HexcrawlWatchState> | null | undefined,
): HexcrawlWatchState {
  const d = defaultWatchState();
  if (!src) return d;
  return {
    current_watch: src.current_watch ?? d.current_watch,
    progress_miles: src.progress_miles ?? d.progress_miles,
    ticks: src.ticks ?? [],
    standing_orders: src.standing_orders ?? [],
  };
}
