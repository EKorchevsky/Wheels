import { rollDice } from "@/lib/diceRoller";
import { getParent12mHex, getParent24mHex, hexDistance } from "@/lib/hexMath";
import type { GridParams, HexScale, PaceConfig, PartyState, SelectedHex } from "@/types/maps";

export type MaxPace = "slow" | "normal" | "fast" | "special";

export interface TerrainRule {
  max_pace: MaxPace;
  note?: string;
  /** Дистанция обнаружения */
  dist: string;
  forage: number;
  nav: number;
  search: number;
}

/** Таблица местности DMG 2024 */
export const TERRAIN_RULES: Record<string, TerrainRule> = {
  arctic: { max_pace: "fast", note: "с лыжами/снаряжением", dist: "6d6 × 10 фт.", forage: 20, nav: 10, search: 10 },
  coastal: { max_pace: "normal", dist: "2d10 × 10 фт.", forage: 10, nav: 5, search: 15 },
  desert: { max_pace: "normal", dist: "6d6 × 10 фт.", forage: 20, nav: 10, search: 10 },
  forest: { max_pace: "normal", dist: "2d8 × 10 фт.", forage: 10, nav: 15, search: 15 },
  grassland: { max_pace: "fast", dist: "6d6 × 10 фт.", forage: 15, nav: 5, search: 15 },
  hill: { max_pace: "normal", dist: "2d10 × 10 фт.", forage: 15, nav: 10, search: 15 },
  mountain: { max_pace: "slow", dist: "4d10 × 10 фт.", forage: 20, nav: 15, search: 20 },
  swamp: { max_pace: "slow", dist: "2d8 × 10 фт.", forage: 10, nav: 15, search: 20 },
  underdark: { max_pace: "normal", dist: "2d6 × 10 фт.", forage: 20, nav: 10, search: 20 },
  urban: { max_pace: "normal", dist: "2d6 × 10 фт.", forage: 20, nav: 15, search: 15 },
  water: { max_pace: "special", note: "транспорт", dist: "6d6 × 10 фт.", forage: 15, nav: 10, search: 15 },
};

/** В проекте водный биом называется underwater. */
export function terrainRule(biome: string | null): TerrainRule | null {
  if (!biome) return null;
  const key = biome.toLowerCase();
  return TERRAIN_RULES[key === "underwater" ? "water" : key] ?? null;
}

export interface TravelPace {
  key: "slow" | "normal" | "fast";
  label: string;
  miles: number;
}

/** Темпы перехода по возрастанию; мили за вахту по умолчанию (как в defaultRuleset). */
export const TRAVEL_PACES: readonly TravelPace[] = [
  { key: "slow", label: "Медл.", miles: 9 },
  { key: "normal", label: "Норм.", miles: 12 },
  { key: "fast", label: "Быстр.", miles: 18 },
];

/** Темпы со скоростями из настроек карты; незаданные и нулевые — по умолчанию. */
export function travelPaces(paces?: Record<string, PaceConfig>): TravelPace[] {
  return TRAVEL_PACES.map((p) => {
    const miles = paces?.[p.key]?.miles_per_watch;
    return miles && miles > 0 ? { ...p, miles } : p;
  });
}

/** Сколько вахт пути в день до форсированного марша (8 часов). */
export function dailyTravelLimit(hoursPerWatch: number): number {
  return Math.max(1, Math.floor(8 / (hoursPerWatch || 4)));
}

/** Максимальный темп с учётом дороги (+1 шаг). */
export function maxPace(rule: TerrainRule, hasRoad: boolean): MaxPace {
  if (!hasRoad || rule.max_pace === "special") return rule.max_pace;
  return rule.max_pace === "slow" ? "normal" : "fast";
}

/** Индекс потолка в TRAVEL_PACES; неизвестная местность и вода не ограничивают. */
export function paceCeiling(biome: string | null, hasRoad: boolean): number {
  const rule = terrainRule(biome);
  const max = rule ? maxPace(rule, hasRoad) : "special";
  const i = TRAVEL_PACES.findIndex((p) => p.key === max);
  return i < 0 ? TRAVEL_PACES.length - 1 : i;
}

export const HEX_MILES: Record<HexScale, number> = { "6m": 6, "12m": 12, "24m": 24 };

export function parseHexId(id: string | null): SelectedHex | null {
  const m = id?.match(/^(6m|12m|24m):(-?\d+):(-?\d+)$/);
  return m ? { scale: m[1] as HexScale, q: Number(m[2]), r: Number(m[3]) } : null;
}

/** 6m-гекс в центре гекса любого слоя (позиция «П» хранится на сетке 6m). */
export function partyHexAtTarget(h: SelectedHex): { q: number; r: number } {
  const k = HEX_MILES[h.scale] / 6;
  return { q: h.q * k, r: h.r * k };
}

/** Соседствует ли гекс с тем гексом того же слоя, где стоит партия. */
export function isAdjacentToParty(hex: SelectedHex, party: PartyState, grid: GridParams): boolean {
  const { orientation: o, hex_radius_px: R, offset_x: ox, offset_y: oy } = grid;
  const here =
    hex.scale === "6m"
      ? party
      : hex.scale === "12m"
        ? getParent12mHex(party.q, party.r, o, R, ox, oy)
        : getParent24mHex("6m", party.q, party.r, o, R, ox, oy);
  return hexDistance(here.q, here.r, hex.q, hex.r) === 1;
}

const d = (formula: string) => rollDice(formula)?.total ?? 0;

/** Погода DMG 2024: 3×d20 — температура, ветер, осадки. */
export function rollWeather(): string {
  const [t, w, p] = [d("1d20"), d("1d20"), d("1d20")];
  const temp =
    t <= 14 ? "обычная для сезона" : `${t <= 17 ? "холоднее" : "жарче"} на ${d("1d4") * 10} °F`;
  const wind = w <= 12 ? "нет" : w <= 17 ? "слабый" : "сильный";
  const rain = p <= 12 ? "нет" : p <= 17 ? "лёгкий дождь/снег" : "сильный дождь/снег";
  return `температура ${temp} (${t}) · ветер: ${wind} (${w}) · осадки: ${rain} (${p})`;
}
