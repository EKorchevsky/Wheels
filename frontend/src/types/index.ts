export interface ShopItem {
  inventory_id: number;
  name: string;
  category: string;
  sub_category: string | null;
  rarity: string;
  is_consumable: boolean;
  quantity: number;
  price: number;
  source_url?: string | null; // <-- СЮДА
}

export interface Shop {
  id: number;
  name: string;
  city: string;
  price_multiplier: number;
  start_date: string;
  current_date: string;
  next_supply_date: string;
  blacklisted_items?: number[];
  logs: string[];
  items: ShopItem[];
}

export interface ShopShort {
  id: number;
  name: string;
  city: string;
}

export interface Taxonomy {
  categories: string[];
  sub_categories: Record<string, string[]>;
  rarities: string[];
}