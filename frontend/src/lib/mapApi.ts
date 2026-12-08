import { API_BASE, request } from "@/lib/api";
import { getParent12mHex, getParent24mHex } from "@/lib/hexMath";
import type {
  EffectiveHex,
  GridParams,
  HexCell,
  HexCellPayload,
  HexMapDetail,
  HexMapSummary,
  HexScale,
  InheritableField,
  MapCreatePayload,
  MapUpdatePayload,
  PartyMovePayload,
  PartyMoveResult,
  SelectedHex,
} from "@/types/maps";

export { mergeRuleset, mergeWatchState, defaultRuleset, defaultWatchState } from "@/lib/hexcrawlDefaults";

const JSON_HEADERS = { "Content-Type": "application/json" };

export function fetchMaps(): Promise<HexMapSummary[]> {
  return request("/maps/", { cache: "no-store" }, "Не удалось загрузить список карт");
}

export function fetchMap(id: number): Promise<HexMapDetail> {
  return request(`/maps/${id}`, { cache: "no-store" }, "Карта не найдена");
}

export function createMap(payload: MapCreatePayload): Promise<HexMapSummary> {
  return request(
    "/maps/",
    { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(payload) },
    "Не удалось создать карту",
  );
}

export function updateMap(id: number, payload: MapUpdatePayload): Promise<HexMapSummary> {
  return request(
    `/maps/${id}`,
    { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(payload) },
    "Не удалось сохранить карту",
  );
}

export function moveParty(id: number, payload: PartyMovePayload): Promise<PartyMoveResult> {
  return request(
    `/maps/${id}/party/move`,
    { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(payload) },
    "Не удалось переместить партию",
  );
}

export function deleteMap(id: number): Promise<{ status: string; deleted_id: number }> {
  return request(`/maps/${id}`, { method: "DELETE" }, "Не удалось удалить карту");
}

export function uploadMapImage(
  id: number,
  file: File,
  size?: { width: number; height: number },
): Promise<HexMapSummary> {
  const form = new FormData();
  form.append("file", file);
  if (size) {
    form.append("image_width", String(size.width));
    form.append("image_height", String(size.height));
  }
  return request(`/maps/${id}/image`, { method: "POST", body: form }, "Не удалось загрузить изображение");
}

export function saveCell(
  mapId: number,
  scale: HexScale,
  q: number,
  r: number,
  payload: HexCellPayload,
): Promise<HexCell> {
  return request(
    `/maps/${mapId}/cells/${scale}/${q}/${r}`,
    { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(payload) },
    "Не удалось сохранить гекс",
  );
}

export function resetCell(mapId: number, scale: HexScale, q: number, r: number): Promise<HexCell> {
  return request(`/maps/${mapId}/cells/${scale}/${q}/${r}`, { method: "DELETE" }, "Не удалось сбросить гекс");
}

export function cellKey(scale: HexScale, q: number, r: number): string {
  return `${scale}:${q}:${r}`;
}

/** Эффективные свойства: 6m -> 12m -> 24m -> по умолчанию. */
export function resolveEffective(
  cells: Map<string, HexCell>,
  sel: SelectedHex,
  grid: GridParams,
): EffectiveHex {
  const { orientation: o, hex_radius_px: R, offset_x: ox, offset_y: oy } = grid;
  const own = cells.get(cellKey(sel.scale, sel.q, sel.r)) ?? null;
  const parent = sel.scale === "6m" ? getParent12mHex(sel.q, sel.r, o, R, ox, oy) : null;
  const parent24 = sel.scale === "24m" ? null : getParent24mHex(sel.scale, sel.q, sel.r, o, R, ox, oy);
  const c12 = parent ? (cells.get(cellKey("12m", parent.q, parent.r)) ?? null) : null;
  const c24 = parent24 ? (cells.get(cellKey("24m", parent24.q, parent24.r)) ?? null) : null;
  const pick = <K extends InheritableField>(
    k: K,
  ): { value: HexCell[K] | null; source: "12m" | "24m" | null } => {
    const mine = own?.[k] ?? null;
    if (mine !== null) return { value: mine, source: null };
    const v12 = c12?.[k] ?? null;
    if (v12 !== null) return { value: v12, source: "12m" };
    const v24 = c24?.[k] ?? null;
    return { value: v24, source: v24 !== null ? "24m" : null };
  };
  const tier = pick("tier");
  const biome = pick("biome");
  const danger = pick("danger_level");
  const table = pick("encounter_table_id");
  return {
    tier: tier.value,
    biome: biome.value,
    danger_level: danger.value,
    encounter_table_id: table.value,
    inherited: {
      tier: tier.source !== null,
      biome: biome.source !== null,
      danger_level: danger.source !== null,
      encounter_table_id: table.source !== null,
    },
    source: {
      tier: tier.source,
      biome: biome.source,
      danger_level: danger.source,
      encounter_table_id: table.source,
    },
    parent,
    parent24,
  };
}

/** URL изображения карты через прокси Next (/api/uploads/...) */
export function mapImageSrc(imageUrl: string | null): string | null {
  return imageUrl ? `${API_BASE}${imageUrl}` : null;
}
