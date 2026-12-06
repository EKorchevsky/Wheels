export type Orientation = "flat" | "pointy";
export type HexScale = "12m" | "6m";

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
}

export interface HexMapDetail extends HexMapSummary {
  cells: HexCell[];
}

export interface MapCreatePayload extends Partial<GridParams> {
  name: string;
  image_width?: number;
  image_height?: number;
}

export type MapUpdatePayload = Partial<GridParams> & { name?: string };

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
}

export type InheritableField = "tier" | "biome" | "danger_level" | "encounter_table_id";

export interface EffectiveHex {
  tier: number | null;
  biome: string | null;
  danger_level: string | null;
  encounter_table_id: number | null;
  /** Поля, значение которых взято у родительского 12m-региона */
  inherited: Record<InheritableField, boolean>;
  parent: { q: number; r: number } | null;
}

export interface SelectedHex {
  scale: HexScale;
  q: number;
  r: number;
}
