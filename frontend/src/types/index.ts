export interface ShopItem {
  inventory_id: number;
  item_id: number;
  name: string;
  category: string;
  sub_category: string | null;
  rarity: string;
  is_consumable: boolean;
  is_template: boolean;
  quantity: number;
  price: number;
  source_url?: string | null;
  is_base_shelf: boolean;
  caravans_survived: number;
}

export interface ShopLog {
  id: number;
  date: string;
  message: string;
}

export interface BaseShelfEntry {
  item_id: number;
  min_qty: number;
  max_qty: number;
}

export interface ShopSettings {
  name: string;
  city: string;
  total_slots: number;
  consumable_ratio: number;
  supply_interval_days: number;
  price_multiplier: number;
  allowed_categories: string[] | null;
  blacklisted_items: number[];
  base_shelf: BaseShelfEntry[];
  whitelist: number[];
  price_limit: number | null;
  order_speed_multiplier: number;
  /** Веса редкостей каравана, null — стандартные */
  rarity_weights: Record<string, number> | null;
}

export interface Shop extends ShopSettings {
  id: number;
  referenced_items: { id: number; name: string }[];
  start_date: string;
  current_date: string;
  next_supply_date: string;
  logs: ShopLog[];
  items: ShopItem[];
}

export interface ShopShort {
  id: number;
  name: string;
  city: string;
  blacklisted_items?: number[];
}

export interface ShopCreatePayload extends ShopSettings {
  start_date?: string;
}

export interface CatalogItem {
  id: number;
  name: string;
  source_url: string | null;
  category: string;
  sub_category: string | null;
  rarity: string;
  is_consumable: boolean;
  base_price: number;
  is_template: boolean;
  is_enspelled: boolean;
  enspelled_schools: string[] | null;
  enspelled_levels: number[] | null;
}

export interface ItemCreatePayload {
  name: string;
  source_url?: string | null;
  category: string;
  sub_category?: string | null;
  rarity: string;
  base_price: number;
  is_consumable: boolean;
  is_template: boolean;
  is_enspelled?: boolean;
  enspelled_schools?: string[] | null;
  enspelled_levels?: number[] | null;
}

export type ItemUpdatePayload = Partial<ItemCreatePayload>;

export interface PaginatedItemsResponse {
  items: CatalogItem[];
  total: number;
  page: number;
  limit: number;
  total_pages: number;
}

export interface SpecialOrder {
  id: number;
  item_name: string;
  customer_name: string;
  order_date: string;
  delivery_date: string;
  price: number;
  status: string;
}

export interface Spell {
  id: number;
  name: string;
  level: number;
  school: string | null;
  casting_time: string | null;
  range: string | null;
  components: string | null;
  duration: string | null;
  description: string | null;
  source_url: string | null;
}

export type SpellPayload = Omit<Spell, "id">;

export interface SpellFilters {
  search?: string;
  level?: string;
  school?: string;
}

export interface SpellImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
}

export interface Taxonomy {
  categories: string[];
  sub_categories: Record<string, string[]>;
  rarities: string[];
}
