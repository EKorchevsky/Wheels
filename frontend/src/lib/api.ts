import {
  CatalogItem,
  ItemCreatePayload,
  ItemUpdatePayload,
  PaginatedItemsResponse,
  Shop,
  ShopCreatePayload,
  ShopShort,
  SpecialOrder,
  Taxonomy,
} from "@/types";

export const API_BASE = "/api";

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") {
      return data.detail;
    }
    if (Array.isArray(data?.detail) && data.detail[0]?.msg) {
      return data.detail[0].msg;
    }
    if (data?.detail) {
      return JSON.stringify(data.detail);
    }
  } catch {
    const text = await res.text().catch(() => "");
    if (text) return text;
  }
  return fallback;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  errorFallback = "Ошибка запроса к серверу",
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, options);
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, errorFallback));
  }
  return res.json() as Promise<T>;
}

// ---------------------------------------------------------------------------
// Shops
// ---------------------------------------------------------------------------

export function fetchShopsList(): Promise<ShopShort[]> {
  return request<ShopShort[]>("/shops/", { cache: "no-store" }, "Не удалось загрузить список магазинов");
}

export function fetchShop(id: number): Promise<Shop> {
  return request<Shop>(`/shops/${id}`, { cache: "no-store" }, "Магазин не найден");
}

export function createShop(payload: ShopCreatePayload): Promise<Shop> {
  return request<Shop>(
    "/shops/",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    "Ошибка создания лавки",
  );
}

export function deleteShop(shopId: number): Promise<{ detail: string }> {
  return request<{ detail: string }>(
    `/shops/${shopId}`,
    { method: "DELETE" },
    "Не удалось удалить магазин",
  );
}

export function nextDay(id: number): Promise<Shop> {
  return request<Shop>(
    `/shops/${id}/next-day`,
    { method: "POST" },
    "Ошибка симуляции следующего дня",
  );
}

export function prevDay(id: number): Promise<Shop> {
  return request<Shop>(
    `/shops/${id}/prev-day`,
    { method: "POST" },
    "Нельзя вернуться дальше стартовой даты",
  );
}

export function updatePriceMultiplier(shopId: number, multiplier: number): Promise<Shop> {
  return request<Shop>(
    `/shops/${shopId}/price-multiplier`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ price_multiplier: multiplier }),
    },
    "Сбой обновления наценки",
  );
}

export function toggleShopBlacklist(
  shopId: number,
  itemId: number,
): Promise<{ blacklisted_items: number[] }> {
  return request<{ blacklisted_items: number[] }>(
    `/shops/${shopId}/blacklist`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item_id: itemId }),
    },
    "Ошибка изменения черного списка",
  );
}

// ---------------------------------------------------------------------------
// Shop Inventory
// ---------------------------------------------------------------------------

export function addItemToShop(
  shopId: number,
  payload: {
    item_id: number;
    quantity: number;
    custom_price?: number;
    custom_name?: string;
    custom_sub_category?: string;
  },
): Promise<Shop> {
  return request<Shop>(
    `/shops/${shopId}/inventory/add`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    "Ошибка добавления предмета в магазин",
  );
}

export function sellShopItem(shopId: number, inventoryId: number): Promise<Shop> {
  return request<Shop>(
    `/shops/${shopId}/inventory/${inventoryId}/sell`,
    { method: "POST" },
    "Ошибка оформления продажи",
  );
}

export function updateInventoryItem(
  inventoryId: number,
  data: { price?: number; quantity?: number },
): Promise<unknown> {
  return request<unknown>(
    `/inventory/${inventoryId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
    "Не удалось обновить параметры товара",
  );
}

export function deleteInventoryItem(inventoryId: number): Promise<{ detail: string }> {
  return request<{ detail: string }>(
    `/inventory/${inventoryId}`,
    { method: "DELETE" },
    "Не удалось удалить товар с витрины",
  );
}

// ---------------------------------------------------------------------------
// Special Orders
// ---------------------------------------------------------------------------

export function fetchShopOrders(shopId: number): Promise<SpecialOrder[]> {
  return request<SpecialOrder[]>(
    `/shops/${shopId}/orders`,
    { cache: "no-store" },
    "Ошибка загрузки заказов",
  );
}

export function createSpecialOrder(
  shopId: number,
  payload: {
    item_id: number;
    customer_name: string;
    days_to_deliver: number;
    custom_price?: number;
  },
): Promise<{ status: string; order_id: number }> {
  return request<{ status: string; order_id: number }>(
    `/shops/${shopId}/orders`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    "Ошибка создания заказа",
  );
}

export async function cancelSpecialOrder(shopId: number, orderId: number): Promise<void> {
  await request<{ status: string }>(
    `/shops/${shopId}/orders/${orderId}`,
    { method: "DELETE" },
    "Ошибка отмены заказа",
  );
}

// ---------------------------------------------------------------------------
// Items Catalog
// ---------------------------------------------------------------------------

export function fetchTaxonomy(): Promise<Taxonomy> {
  return request<Taxonomy>("/items/meta/taxonomy", {}, "Не удалось загрузить таксономию");
}

export function fetchItemsPaginated(params: {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  rarity?: string;
  sort_by?: string;
  sort_asc?: boolean;
}): Promise<PaginatedItemsResponse> {
  const query = new URLSearchParams();
  if (params.page) query.set("page", params.page.toString());
  if (params.limit) query.set("limit", params.limit.toString());
  if (params.search) query.set("search", params.search);
  if (params.category) query.set("category", params.category);
  if (params.rarity) query.set("rarity", params.rarity);
  if (params.sort_by) query.set("sort_by", params.sort_by);
  if (params.sort_asc !== undefined) query.set("sort_asc", params.sort_asc.toString());

  return request<PaginatedItemsResponse>(
    `/items/?${query.toString()}`,
    { cache: "no-store" },
    "Ошибка загрузки предметов",
  );
}

export async function fetchAllItems(): Promise<CatalogItem[]> {
  const data = await request<PaginatedItemsResponse>(
    "/items/?limit=1000",
    { cache: "no-store" },
    "Ошибка загрузки каталога",
  );
  return data.items || [];
}

export function createItem(data: ItemCreatePayload): Promise<CatalogItem> {
  return request<CatalogItem>(
    "/items/",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
    "Ошибка валидации предмета",
  );
}

export function updateCatalogItem(
  itemId: number,
  payload: ItemUpdatePayload,
): Promise<CatalogItem> {
  return request<CatalogItem>(
    `/items/${itemId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    "Ошибка обновления предмета",
  );
}

export async function deleteCatalogItem(itemId: number): Promise<void> {
  await request<{ status: string; deleted_id: number }>(
    `/items/${itemId}`,
    { method: "DELETE" },
    "Ошибка удаления предмета",
  );
}

export async function exportCatalogJson(): Promise<void> {
  const data = await request<CatalogItem[]>("/items/export/json", {}, "Ошибка экспорта каталога");
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `dnd_catalog_${new Date().toISOString().split("T")[0]}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function importCatalogJson(
  file: File,
): Promise<{ created: number; skipped: number }> {
  const formData = new FormData();
  formData.append("file", file);
  return request<{ created: number; skipped: number }>(
    "/items/import/json",
    {
      method: "POST",
      body: formData,
    },
    "Ошибка импорта каталога",
  );
}
