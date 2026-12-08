// Типы строго по backend/encounter_schemas.py

export type TableType = "hexcrawl_2d6" | "region_d100" | "region_d20" | "single";
export type DiceFormula = "2d6" | "1d100" | "1d20" | "single";
export type Difficulty = "low" | "moderate" | "high";
export type AttitudePreset = "1d12" | "1d6" | "1d6+3" | "1d6+6";
export type HexcrawlDanger = "normal" | "dangerous";
export type Tier = 1 | 2 | 3 | 4;

export interface MonsterShort {
  id: number;
  name: string;
  source: string;
  page: number | null;
  cr: string;
  cr_numeric: number;
  xp: number;
  xp_lair: number | null;
  creature_type: string;
  creature_tags: string[];
  size: string;
  alignment: string[];
  ac: number | null;
  hp_avg: number | null;
  environment: string[];
  treasure: string[];
  group_name: string | null;
  is_legendary: boolean;
  has_lair: boolean;
  has_spellcasting: boolean;
  can_fly: boolean;
  can_swim: boolean;
  can_burrow: boolean;
  is_named_npc?: boolean;
}

export interface MonsterFull extends MonsterShort {
  combat_tags: Record<string, unknown>;
  statblock: Record<string, unknown>;
}

export interface MonsterPage {
  items: MonsterShort[];
  total: number;
  limit: number;
  offset: number;
}

export interface MonsterFilters {
  sources: string[];
  creature_types: string[];
  environments: string[];
  tags: string[];
  sizes: string[];
  creature_tags: string[];
  conditions: string[];
  saves: string[];
  action_tags: string[];
  trait_tags: string[];
  misc_tags: string[];
  sense_tags: string[];
  movement_tags: string[];
  damage_immunities: string[];
  damage_resistances: string[];
  treasure: string[];
}

/** Расширенные фильтры: внутри группы — ИЛИ, между группами — И */
export interface ExtendedFilters {
  sizes?: string[] | null;
  creature_tags?: string[] | null;
  conditions?: string[] | null;
  saves?: string[] | null;
  action_tags?: string[] | null;
  trait_tags?: string[] | null;
  misc_tags?: string[] | null;
  sense_tags?: string[] | null;
  movement_tags?: string[] | null;
  damage_immunities?: string[] | null;
  damage_resistances?: string[] | null;
  treasure?: string[] | null;
  has_lair?: boolean | null;
  has_bonus_action?: boolean | null;
  has_reaction?: boolean | null;
  has_telepathy?: boolean | null;
  exclude_sizes?: string[] | null;
  exclude_creature_tags?: string[] | null;
  exclude_conditions?: string[] | null;
  exclude_saves?: string[] | null;
  exclude_action_tags?: string[] | null;
  exclude_trait_tags?: string[] | null;
  exclude_misc_tags?: string[] | null;
  exclude_sense_tags?: string[] | null;
  exclude_movement_tags?: string[] | null;
  exclude_damage_immunities?: string[] | null;
  exclude_damage_resistances?: string[] | null;
  exclude_treasure?: string[] | null;
}

/** Query-параметры GET /monsters/ */
export type MonsterSortBy = "name" | "cr" | "type" | "size";

export interface MonsterQuery extends ExtendedFilters {
  limit?: number;
  offset?: number;
  search?: string;
  cr_min?: number;
  cr_max?: number;
  creature_type?: string[];
  environment?: string[];
  source?: string[];
  is_legendary?: boolean;
  has_spellcasting?: boolean;
  can_fly?: boolean;
  alignment?: string;
  tag?: string[];
  exclude_types?: string[];
  exclude_environments?: string[];
  exclude_sources?: string[];
  exclude_tags?: string[];
  deduplicate?: boolean;
  is_named_npc?: boolean;
  sort_by?: MonsterSortBy;
  sort_dir?: "asc" | "desc";
}

export interface ImportResult {
  imported: number;
  updated: number;
  skipped: number;
  errors: string[];
  files_processed: number;
}

export interface EntryMonsterCreate {
  monster_id: number;
  count_formula?: string;
  in_lair?: boolean;
}

export interface EntryMonsterUpdate {
  monster_id?: number;
  count_formula?: string;
  in_lair?: boolean;
}

export interface EntryUpdate {
  roll_min?: number;
  roll_max?: number;
  title?: string | null;
  is_empty?: boolean;
  is_locked?: boolean;
  target_difficulty?: Difficulty | null;
  condition_tag?: string | null;
  situations?: string[];
  notes?: string | null;
}

export interface EntryCreate extends EntryUpdate {
  roll_min: number;
  roll_max: number;
  monsters?: EntryMonsterCreate[];
}

export interface TableCreate {
  name: string;
  table_type: TableType;
  dice_formula?: DiceFormula | null;
  environment?: string | null;
  party_size?: number;
  party_level?: number;
  tier?: Tier | null;
  notes?: string | null;
}

export interface TableUpdate {
  name?: string;
  table_type?: TableType;
  environment?: string | null;
  party_size?: number;
  party_level?: number;
  tier?: Tier | null;
  notes?: string | null;
}

export interface XPRange {
  min: number;
  avg: number;
  max: number;
}

/** Значения: none, low, moderate, high, beyond_high */
export interface DifficultyRange {
  min: string;
  avg: string;
  max: string;
}

export type Budget = Record<Difficulty, number>;

export interface EntryMonsterOut {
  id: number;
  monster_id: number;
  count_formula: string;
  in_lair: boolean;
  monster: MonsterShort;
}

export interface EntryOut {
  id: number;
  table_id: number;
  roll_min: number;
  roll_max: number;
  title: string | null;
  is_empty: boolean;
  is_locked: boolean;
  target_difficulty: Difficulty | null;
  condition_tag: string | null;
  situations: string[];
  notes: string | null;
  monsters: EntryMonsterOut[];
  xp: XPRange;
  difficulty: DifficultyRange;
  warnings: string[];
}

export interface TableSummary {
  id: number;
  name: string;
  table_type: TableType;
  dice_formula: DiceFormula;
  environment: string | null;
  party_size: number;
  party_level: number;
  tier: Tier | null;
  notes: string | null;
  created_at: string;
  entry_count: number;
}

export interface TableOut extends TableSummary {
  budget: Budget;
  entries: EntryOut[];
  warnings: string[];
}

export interface MonsterCreate {
  name: string;
  cr: number;
  monster_type: string;
  size?: string;
  alignment?: string | null;
  environments?: string[];
  treasure?: string[];
  source?: string;
  ac?: number | null;
  hp?: number | null;
  is_legendary?: boolean;
  is_spellcaster?: boolean;
  can_fly?: boolean;
  is_named_npc?: boolean;
  source_url?: string | null;
}

export interface GenerationParams extends ExtendedFilters {
  environment?: string | null;
  include_any?: boolean;
  include_adjacent?: boolean;
  hexcrawl_danger?: HexcrawlDanger;
  difficulty?: Difficulty | null;
  tier?: Tier | null;
  creature_types?: string[] | null;
  anchor_types?: string[] | null;
  alignments?: string[] | null;
  exclude_alignments?: string[] | null;
  sources?: string[] | null;
  exclude_types?: string[] | null;
  exclude_sources?: string[] | null;
  exclude_damage_tags?: string[] | null;
  deduplicate?: boolean;
  exclude_named_npc?: boolean;
  damage_tags?: string[] | null;
  misc_tags?: string[] | null;
  allow_legendary?: boolean;
  allow_fly?: boolean;
  allow_spellcasters?: boolean;
  allow_horde?: boolean;
  use_dice_counts?: boolean;
}

export interface AutofillResult {
  table: TableOut;
  warnings: string[];
}

export interface PoolPreviewResponse {
  total: number;
  native_count: number;
  any_count: number;
  adjacent_count: number;
  by_difficulty: Record<Difficulty, number>;
  warnings: string[];
}

export interface RerollResult {
  entry: EntryOut;
  warnings: string[];
}

export interface RollParams {
  attitude_preset?: AttitudePreset;
}

export interface RolledMonster {
  monster_id: number;
  name: string;
  count_formula: string;
  count: number;
  in_lair: boolean;
  xp_each: number;
  xp_total: number;
}

export interface RollResult {
  table_id: number;
  dice_formula: DiceFormula;
  roll: number;
  entry_id: number | null;
  title: string | null;
  is_empty: boolean;
  monsters: RolledMonster[];
  total_xp: number;
  difficulty: string | null;
  attitude_roll: number | null;
  attitude: string | null;
  personality: string | null;
  relationship: string | null;
  distance_ft: number | null;
  distance_formula: string | null;
  situation: string | null;
  warnings: string[];
}

// Генератор лута

export type LootMode = "individual" | "hoard" | "auto";

export interface LootMonster {
  cr: number;
  count: number;
  treasure: string[];
}

export interface LootGenerateRequest {
  mode?: LootMode;
  monsters?: LootMonster[];
  cr?: number | null;
  theme?: string | null;
  coin_multiplier?: 0.25 | 0.5 | 1 | 2;
  dragon_lair_magic?: boolean;
  include_flavor?: boolean;
  split_valuables?: boolean;
}

export interface LootValuable {
  kind: "gem" | "art" | "bullion" | "goods";
  name: string;
  value_gp: number;
  count: number;
}

export interface LootFlavor {
  creator: string;
  history: string;
  minor_property: string;
  quirk: string;
}

export interface LootMagicItem {
  rarity: string;
  roll: number;
  item_id: number | null;
  name: string;
  category: string | null;
  sub_category: string | null;
  base_price: number | null;
  source_url: string | null;
  flavor: LootFlavor | null;
}

export interface LootGenerateResponse {
  mode: "individual" | "hoard";
  tier: number;
  max_cr: number;
  rolled: string;
  coins: { gp: number; pp: number };
  valuables: LootValuable[];
  magic_items: LootMagicItem[];
  total_gp: number;
  weight_lb: number;
}
