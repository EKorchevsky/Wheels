import { API_BASE, request } from "@/lib/api";
import { getParent12mHex } from "@/lib/hexMath";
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

/** Эффективные свойства: для 6m — своё значение, иначе значение родительского 12m. */
export function resolveEffective(
  cells: Map<string, HexCell>,
  sel: SelectedHex,
  grid: GridParams,
): EffectiveHex {
  const own = cells.get(cellKey(sel.scale, sel.q, sel.r)) ?? null;
  const parent =
    sel.scale === "6m"
      ? getParent12mHex(sel.q, sel.r, grid.orientation, grid.hex_radius_px, grid.offset_x, grid.offset_y)
      : null;
  const parentCell = parent ? (cells.get(cellKey("12m", parent.q, parent.r)) ?? null) : null;
  const pick = <K extends InheritableField>(k: K): { value: HexCell[K] | null; inherited: boolean } => {
    const mine = own?.[k] ?? null;
    if (mine !== null) return { value: mine, inherited: false };
    const inh = parentCell?.[k] ?? null;
    return { value: inh, inherited: inh !== null };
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
      tier: tier.inherited,
      biome: biome.inherited,
      danger_level: danger.inherited,
      encounter_table_id: table.inherited,
    },
    parent,
  };
}

/** URL изображения карты через прокси Next (/api/uploads/...) */
export function mapImageSrc(imageUrl: string | null): string | null {
  return imageUrl ? `${API_BASE}${imageUrl}` : null;
}
