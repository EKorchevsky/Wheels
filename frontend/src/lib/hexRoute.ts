import { axialToPixel, hexDistance, pixelToAxial, radius24, radius6 } from "@/lib/hexMath";
import { cellKey, resolveEffective } from "@/lib/mapApi";
import { HEX_MILES, paceCeiling, parseHexId, TERRAIN_RULES, terrainRule, TRAVEL_PACES, type TravelPace } from "@/lib/terrainRules";
import type { GridParams, HexCell, HexcrawlWatchState, HexScale, SelectedHex } from "@/types/maps";

/** Шаги к шести соседям в осевых координатах. */
const NEIGHBORS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]] as const;

/** Потолок темпа гекса, миль за вахту; 0 — пешком не пройти (вода без дороги). */
export function getHexMaxSpeed(
  hex: SelectedHex,
  cells: Map<string, HexCell>,
  grid: GridParams,
  paces: readonly TravelPace[] = TRAVEL_PACES,
): number {
  const { biome } = resolveEffective(cells, hex, grid);
  const road = cells.get(cellKey(hex.scale, hex.q, hex.r))?.has_road ?? false;
  if (!road && terrainRule(biome) === TERRAIN_RULES.water) return 0;
  return paces[paceCeiling(biome, road)].miles;
}

/** Все гексы слоя с центром в пределах карты: id -> потолок темпа. */
export function hexesOnScale(
  scale: HexScale,
  cells: Map<string, HexCell>,
  grid: GridParams,
  width: number,
  height: number,
  paces?: readonly TravelPace[],
): Map<string, number> {
  const { orientation: o, hex_radius_px: R12, offset_x: ox, offset_y: oy } = grid;
  const radius = scale === "6m" ? radius6(R12) : scale === "24m" ? radius24(R12) : R12;
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) =>
    pixelToAxial(x, y, o, radius, ox, oy),
  );
  const qs = corners.map((c) => c.q);
  const rs = corners.map((c) => c.r);
  const result = new Map<string, number>();
  for (let q = Math.min(...qs) - 1; q <= Math.max(...qs) + 1; q++) {
    for (let r = Math.min(...rs) - 1; r <= Math.max(...rs) + 1; r++) {
      const c = axialToPixel(q, r, o, radius, ox, oy);
      if (c.x < 0 || c.y < 0 || c.x > width || c.y > height) continue;
      result.set(cellKey(scale, q, r), getHexMaxSpeed({ scale, q, r }, cells, grid, paces));
    }
  }
  return result;
}

export interface HexRoute {
  /** Гексы от следующего за стартом до цели включительно */
  ids: string[];
  /** Время пути в вахтах (дробное) */
  cost: number;
}

/** A*: самый быстрый пеший путь; null — пути нет. */
export function findHexRoute(
  start: SelectedHex,
  goal: SelectedHex,
  allHexesOnScale: Map<string, number>,
  desiredMiles: number,
): HexRoute | null {
  if (start.scale !== goal.scale) return null;
  const size = HEX_MILES[start.scale];
  const startId = cellKey(start.scale, start.q, start.r);
  const goalId = cellKey(goal.scale, goal.q, goal.r);
  if (startId === goalId || !allHexesOnScale.get(goalId)) return null;

  type Node = { id: string; q: number; r: number; g: number; f: number };
  // Эвристика не переоценивает: быстрее желаемого темпа идти нельзя
  const estimate = (q: number, r: number) => (hexDistance(q, r, goal.q, goal.r) * size) / desiredMiles;
  const heap: Node[] = [];
  const push = (n: Node) => {
    let i = heap.push(n) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up].f <= n.f) break;
      heap[i] = heap[up];
      i = up;
    }
    heap[i] = n;
  };
  const pop = (): Node => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        let child = i * 2 + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && heap[child + 1].f < heap[child].f) child++;
        if (heap[child].f >= last.f) break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = last;
    }
    return top;
  };

  const best = new Map<string, number>([[startId, 0]]);
  const from = new Map<string, string>();
  push({ id: startId, q: start.q, r: start.r, g: 0, f: estimate(start.q, start.r) });
  while (heap.length) {
    const cur = pop();
    if (cur.g > best.get(cur.id)!) continue;
    if (cur.id === goalId) {
      const ids: string[] = [];
      for (let id = goalId; id !== startId; id = from.get(id)!) ids.unshift(id);
      return { ids, cost: cur.g };
    }
    for (const [dq, dr] of NEIGHBORS) {
      const q = cur.q + dq;
      const r = cur.r + dr;
      const id = cellKey(start.scale, q, r);
      const max = allHexesOnScale.get(id);
      if (!max) continue;
      const g = cur.g + size / Math.min(desiredMiles, max);
      if (g >= (best.get(id) ?? Infinity)) continue;
      best.set(id, g);
      from.set(id, cur.id);
      push({ id, q, r, g, f: g + estimate(q, r) });
    }
  }
  return null;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Расход времени вдоль маршрута: каждый гекс проходится на своей скорости.
 * speeds — мили за вахту для каждого гекса, time и left — в долях вахты.
 * Если не пройден ни один гекс, всё время уходит в progress.
 */
export function advanceRoute(speeds: number[], size: number, progress: number, time: number) {
  let passed = 0;
  let left = time;
  let done = progress;
  while (passed < speeds.length && speeds[passed] > 0) {
    const need = Math.max(0, size - done) / speeds[passed];
    // Допуск гасит округление остатка до сотых мили
    if (left + 1e-3 < need) break;
    left = Math.max(0, left - need);
    done = 0;
    passed++;
  }
  return passed === 0
    ? { passed, progress: round2(done + left * (speeds[0] ?? 0)), left: 0 }
    : { passed, progress: 0, left };
}

/** Остаток времени в милях выбранного темпа. */
export const bankMiles = (left: number, desiredMiles: number) => round2(left * desiredMiles);

export interface RouteStats {
  /** Осталось миль до цели */
  miles: number;
  watches: number;
  /** Темп самого медленного участка, если он ниже желаемого */
  slowTo: number | null;
  /** На пути есть непроходимый гекс */
  blocked: boolean;
}

export function routeStats(
  ids: string[],
  cells: Map<string, HexCell>,
  grid: GridParams,
  desiredMiles: number,
  progress: number,
  banked: number,
  paces?: readonly TravelPace[],
): RouteStats | null {
  const hexes = ids.map(parseHexId).filter((h): h is SelectedHex => h !== null);
  if (hexes.length === 0) return null;
  const size = HEX_MILES[hexes[0].scale];
  const speeds = hexes.map((h) => Math.min(desiredMiles, getHexMaxSpeed(h, cells, grid, paces)));
  const miles = Math.max(0, hexes.length * size - progress);
  const slowest = Math.min(...speeds);
  const blocked = slowest === 0;
  let watches = 0;
  let i = 0;
  let done = progress;
  let rest = banked / desiredMiles;
  while (!blocked && i < speeds.length && watches < 999) {
    const step = advanceRoute(speeds.slice(i), size, done, 1 + rest);
    i += step.passed;
    done = step.progress;
    rest = step.left;
    watches++;
  }
  return { miles, watches, slowTo: !blocked && slowest < desiredMiles ? slowest : null, blocked };
}

/** «36 м · ~3 вахты» */
export function routeSummary({ miles, watches }: RouteStats): string {
  const one = watches % 10 === 1 && watches % 100 !== 11;
  const few = [2, 3, 4].includes(watches % 10) && ![12, 13, 14].includes(watches % 100);
  return `${miles} м · ~${watches} ${one ? "вахта" : few ? "вахты" : "вахт"}`;
}

// Раньше эти поля жили только в браузере; ключи удаляются после переноса в БД
const legacyKeys = (mapId: number) => ({
  banked: `wheels:banked-miles:${mapId}`,
  scale: `wheels:party-scale:${mapId}`,
  route: `wheels:route:${mapId}`,
  hubs: `hub_hex_ids_${mapId}`,
});

function readList(key: string): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Дополняет пустые поля состояния из БД старыми значениями из localStorage. */
export function withLegacyWatch(mapId: number, ws: HexcrawlWatchState) {
  const keys = legacyKeys(mapId);
  const target = ws.target_hex_id;
  let found = false;
  let banked = 0;
  let scale: string | null = null;
  try {
    found = Object.values(keys).some((k) => localStorage.getItem(k) !== null);
    banked = Math.max(0, Number(localStorage.getItem(keys.banked)) || 0);
    scale = localStorage.getItem(keys.scale);
  } catch {}
  const route = readList(keys.route);
  const state: HexcrawlWatchState = {
    ...ws,
    banked_miles: ws.banked_miles || banked,
    party_scale:
      ws.party_scale !== "6m"
        ? ws.party_scale
        : scale === "6m" || scale === "12m" || scale === "24m"
          ? scale
          : (parseHexId(target)?.scale ?? "6m"),
    route_hex_ids: ws.route_hex_ids.length
      ? ws.route_hex_ids
      : !target
        ? []
        : route[route.length - 1] === target
          ? route
          : [target],
    hub_hex_ids: ws.hub_hex_ids.length ? ws.hub_hex_ids : readList(keys.hubs),
  };
  return { state, found };
}

export function clearLegacyWatch(mapId: number) {
  try {
    Object.values(legacyKeys(mapId)).forEach((k) => localStorage.removeItem(k));
  } catch {}
}
