import { Shop, Taxonomy } from "../types";

export const API_BASE = "/api";

export async function fetchShop(id: number): Promise<Shop> {
  const res = await fetch(`${API_BASE}/shops/${id}`, { cache: "no-store" });
  if (!res.ok) throw new Error("Магазин не найден");
  return res.json();
}

export async function nextDay(id: number): Promise<Shop> {
  const res = await fetch(`${API_BASE}/shops/${id}/next-day`, { method: "POST" });
  if (!res.ok) throw new Error("Ошибка симуляции следующего дня");
  return res.json();
}
export async function deleteInventoryItem(inventoryId: number) {
  const res = await fetch(`${API_BASE}/inventory/${inventoryId}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Не удалось удалить товар с витрины");
  return res.json();
}
export interface ShopShort {
  id: number;
  name: string;
  city: string;
}
export async function fetchItemsPaginated(params: {
  
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  rarity?: string;
  sort_by?: string;
  sort_asc?: boolean;
}) {
  const query = new URLSearchParams();
  if (params.page) query.set("page", params.page.toString());
  if (params.limit) query.set("limit", params.limit.toString());
  if (params.search) query.set("search", params.search);
  if (params.category) query.set("category", params.category);
  if (params.rarity) query.set("rarity", params.rarity);
  if (params.sort_by) query.set("sort_by", params.sort_by);
  if (params.sort_asc !== undefined) query.set("sort_asc", params.sort_asc.toString());

  const res = await fetch(`/api/items/?${query.toString()}`);
  if (!res.ok) throw new Error("Ошибка загрузки предметов");
  return res.json();
}

export async function toggleShopBlacklist(shopId: number, itemId: number) {
  const url = API_BASE + "/shops/" + shopId + "/blacklist";

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ item_id: itemId }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText);
  }

  return res.json();
}
export async function deleteShop(shopId: number) {
  const res = await fetch(`${API_BASE}/shops/${shopId}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Не удалось удалить магазин");
  return res.json();
}
export async function fetchShopsList(): Promise<ShopShort[]> {
  const res = await fetch(`${API_BASE}/shops/`, { cache: "no-store" });
  if (!res.ok) throw new Error("Не удалось загрузить список магазинов");
  return res.json();
}

export async function fetchAllItems() {
  const res = await fetch("/api/items/?limit=1000");
  if (!res.ok) throw new Error("Ошибка загрузки каталога");
  const data = await res.json();
  // Если бэкенд возвращает пагинированный объект { items: [...] }, берем data.items
  return Array.isArray(data) ? data : (data.items || []);
}

export async function createShop(payload: any): Promise<Shop> {
  const res = await fetch(`${API_BASE}/shops/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Ошибка создания лавки");
  return res.json();
}

export async function updateInventoryItem(inventoryId: number, data: { price?: number; quantity?: number }) {
  const res = await fetch(`${API_BASE}/inventory/${inventoryId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error("Не удалось обновить параметры товара");
  return res.json();
}
export async function prevDay(id: number): Promise<Shop> {
  const res = await fetch(`${API_BASE}/shops/${id}/prev-day`, { method: "POST" });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail || "Нельзя вернуться дальше стартовой даты");
  }
  return res.json();
}

export async function updatePriceMultiplier(shopId: number, multiplier: number): Promise<Shop> {
  const res = await fetch(`${API_BASE}/shops/${shopId}/price-multiplier`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ price_multiplier: multiplier }), // Ключ обязан называться строго price_multiplier
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail ? JSON.stringify(errorData.detail) : "Сбой обновления наценки");
  }

  return res.json();
}

export async function exportCatalogJson(): Promise<void> {
  const res = await fetch(`${API_BASE}/items/export/json`);
  if (!res.ok) throw new Error("Ошибка экспорта каталога");
  const data = await res.json();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `dnd_catalog_${new Date().toISOString().split("T")[0]}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function sellShopItem(shopId: number, inventoryId: number): Promise<Shop> {
  const res = await fetch(`${API_BASE}/shops/${shopId}/inventory/${inventoryId}/sell`, {
    method: "POST",
  });
  if (!res.ok) throw new Error("Ошибка оформления продажи");
  return res.json();
}
export async function updateCatalogItem(itemId: number, payload: Partial<any>): Promise<any> {
  const res = await fetch(`${API_BASE}/items/${itemId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail || "Ошибка обновления предмета");
  }
  return res.json();
}

export async function fetchShopOrders(shopId: number): Promise<any[]> {
  const res = await fetch(`${API_BASE}/shops/${shopId}/orders`);
  if (!res.ok) throw new Error("Ошибка загрузки заказов");
  return res.json();
}

export async function createSpecialOrder(
  shopId: number,
  payload: { item_id: number; customer_name: string; days_to_deliver: number; custom_price?: number }
): Promise<any> {
  const res = await fetch(`${API_BASE}/shops/${shopId}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Ошибка создания заказа");
  return res.json();
}

export async function cancelSpecialOrder(shopId: number, orderId: number): Promise<void> {
  const res = await fetch(`${API_BASE}/shops/${shopId}/orders/${orderId}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error("Ошибка отмены заказа");
}

export async function deleteCatalogItem(itemId: number): Promise<void> {
  const res = await fetch(`${API_BASE}/items/${itemId}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail || "Ошибка удаления предмета");
  }
}
export async function addItemToShop(
  shopId: number,
  payload: {
    item_id: number;
    quantity: number;
    custom_price?: number;
    custom_name?: string;
  }
): Promise<Shop> {
  const res = await fetch(`${API_BASE}/shops/${shopId}/inventory/add`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Ошибка добавления предмета в магазин");
  return res.json();
}

export async function importCatalogJson(file: File): Promise<{ created: number; skipped: number }> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(`${API_BASE}/items/import/json`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail || "Ошибка импорта каталога");
  }
  return res.json();
}

export async function fetchTaxonomy(): Promise<Taxonomy> {
  const res = await fetch(`${API_BASE}/items/meta/taxonomy`);
  if (!res.ok) throw new Error("Не удалось загрузить таксономию");
  return res.json();
}

export async function createItem(data: any) {
  const res = await fetch(`${API_BASE}/items/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail?.[0]?.msg || "Ошибка валидации предмета");
  }
  return res.json();
}