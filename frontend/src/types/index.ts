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
}

export interface ShopLog {
  id: number;
  date: string;
  message: string;
}

export interface Shop {
  id: number;
  name: string;
  city: string;
  price_multiplier: number;
  start_date: string;
  current_date: string;
  next_supply_date: string;
  blacklisted_items: number[];
  logs: ShopLog[];
  items: ShopItem[];
}

export interface ShopShort {
  id: number;
  name: string;
  city: string;
  blacklisted_items?: number[];
}

export interface ShopCreatePayload {
  name: string;
  city: string;
  allowed_categories?: string[];
  total_slots?: number;
  consumable_ratio?: number;
  price_multiplier?: number;
  supply_interval_days?: number;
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

export interface Taxonomy {
  categories: string[];
  sub_categories: Record<string, string[]>;
  rarities: string[];
}
