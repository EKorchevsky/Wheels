"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Ban,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Clock,
  Coins,
  ExternalLink,
  Filter,
  Package,
  Pencil,
  Plus,
  PlusCircle,
  Scroll,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { CatalogItem, Shop, ShopShort, SpecialOrder } from "@/types";
import {
  addItemToShop,
  cancelSpecialOrder,
  createShop,
  createSpecialOrder,
  deleteInventoryItem,
  deleteShop,
  fetchAllItems,
  fetchShop,
  fetchShopOrders,
  fetchShopsList,
  fetchTaxonomy,
  nextDay,
  prevDay,
  sellShopItem,
  toggleShopBlacklist,
  updateInventoryItem,
  updatePriceMultiplier,
} from "@/lib/api";

const DEFAULT_CATEGORIES = [
  "Оружие",
  "Броня",
  "Щит",
  "Зелья",
  "Свитки",
  "Чудесные предметы",
  "Посохи",
  "Волшебные палочки",
  "Кольца",
];

const RARITY_COLORS: Record<string, string> = {
  Обычный: "text-zinc-300 border-zinc-800 bg-zinc-900/60",
  Необычный: "text-emerald-400 border-emerald-800/50 bg-emerald-950/20",
  Редкий: "text-blue-400 border-blue-800/50 bg-blue-950/20",
  "Очень редкий": "text-purple-400 border-purple-800/50 bg-purple-950/20",
  Легендарный: "text-amber-400 border-amber-800/50 bg-amber-950/20",
};

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Неизвестная ошибка";
}

export default function ShopPage() {
  const [shopsList, setShopsList] = useState<ShopShort[]>([]);
  const [shopId, setShopId] = useState<number | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [selectedMultiplier, setSelectedMultiplier] = useState<string>("1.0");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Каталог и фильтры витрины
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [availableCategories, setAvailableCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [selectedCategory, setSelectedCategory] = useState<string>("Все");

  // Модалка добавления предмета
  const [showAddModal, setShowAddModal] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [addQty, setAddQty] = useState(1);

  // Модалка чёрного списка
  const [showBlacklistModal, setShowBlacklistModal] = useState(false);

  // Спецзаказы
  const [orders, setOrders] = useState<SpecialOrder[]>([]);
  const [showOrdersModal, setShowOrdersModal] = useState(false);
  const [orderItemId, setOrderItemId] = useState<number | "">("");
  const [orderCustomer, setOrderCustomer] = useState("Партия");
  const [orderDays, setOrderDays] = useState(7);

  // Модалка создания лавки
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [newShopName, setNewShopName] = useState("");
  const [newShopCity, setNewShopCity] = useState("Глубоководье");
  const [newShopSlots, setNewShopSlots] = useState(12);
  const [supplyIntervalDays, setSupplyIntervalDays] = useState(7);
  const [consumablesPercent, setConsumablesPercent] = useState(30);
  const [baseMultiplier, setBaseMultiplier] = useState(1.0);
  const [selectedAllowedCats, setSelectedAllowedCats] = useState<string[]>(DEFAULT_CATEGORIES);

  const applyShop = useCallback((data: Shop) => {
    setShop(data);
    setSelectedMultiplier(Number(data.price_multiplier ?? 1.0).toFixed(1));
  }, []);

  const loadShopsList = useCallback(async () => {
    try {
      const list = await fetchShopsList();
      setShopsList(list);
      setShopId((prev) => prev ?? (list.length > 0 ? list[0].id : null));
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    }
  }, []);

  const loadShop = useCallback(async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchShop(id);
      applyShop(data);
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [applyShop]);

  const loadOrders = useCallback(async (id: number) => {
    try {
      const data = await fetchShopOrders(id);
      setOrders(data);
    } catch (err: unknown) {
      console.error("Ошибка загрузки заказов:", err);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchShopsList()
      .then((list) => {
        if (cancelled) return;
        setShopsList(list);
        setShopId((prev) => prev ?? (list.length > 0 ? list[0].id : null));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(getErrorMessage(err));
      });

    fetchTaxonomy()
      .then((tax) => {
        if (cancelled || tax.categories.length === 0) return;
        setAvailableCategories(tax.categories);
        setSelectedAllowedCats(tax.categories);
      })
      .catch(() => {
        // Используем список категорий по умолчанию
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!shopId) return;
    let cancelled = false;
    fetchShop(shopId)
      .then((data) => {
        if (cancelled) return;
        applyShop(data);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(getErrorMessage(err));
      });

    fetchShopOrders(shopId)
      .then((data) => {
        if (!cancelled) setOrders(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) console.error("Ошибка загрузки заказов:", err);
      });

    return () => {
      cancelled = true;
    };
  }, [shopId, applyShop]);

  function toggleCategory(cat: string) {
    setSelectedAllowedCats((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  }

  async function ensureCatalogLoaded(): Promise<CatalogItem[]> {
    const items = await fetchAllItems();
    setCatalogItems(items);
    return items;
  }

  async function openAddModal() {
    try {
      await ensureCatalogLoaded();
      setShowAddModal(true);
    } catch (err: unknown) {
      alert("Не удалось загрузить каталог: " + getErrorMessage(err));
    }
  }

  async function openBlacklistModal() {
    try {
      if (catalogItems.length === 0) {
        await ensureCatalogLoaded();
      }
      setShowBlacklistModal(true);
    } catch (err: unknown) {
      alert("Не удалось загрузить каталог: " + getErrorMessage(err));
    }
  }

  async function openOrdersModal() {
    try {
      if (catalogItems.length === 0) {
        await ensureCatalogLoaded();
      }
      setShowOrdersModal(true);
    } catch (err: unknown) {
      alert("Не удалось загрузить каталог для заказов: " + getErrorMessage(err));
    }
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!shop || !orderItemId) return;
    try {
      await createSpecialOrder(shop.id, {
        item_id: Number(orderItemId),
        customer_name: orderCustomer,
        days_to_deliver: Number(orderDays),
      });
      setOrderItemId("");
      await loadOrders(shop.id);
      const updatedShop = await fetchShop(shop.id);
      setShop(updatedShop);
    } catch (err: unknown) {
      alert("Ошибка оформления заказа: " + getErrorMessage(err));
    }
  }

  async function handleCancelOrder(orderId: number) {
    if (!shop) return;
    try {
      await cancelSpecialOrder(shop.id, orderId);
      await loadOrders(shop.id);
    } catch (err: unknown) {
      alert("Ошибка отмены заказа: " + getErrorMessage(err));
    }
  }

  function copyMarkdownToClipboard() {
    if (!shop) return;
    let md = `### 🏬 Витрина лавки: ${shop.name} (${shop.city})\n`;
    md += `*Дата: ${shop.current_date}* | *Множитель цен: x${Number(shop.price_multiplier || 1.0).toFixed(1)}*\n\n`;
    md += "| Предмет | Категория | Редкость | Кол-во | Цена |\n";
    md += "| :--- | :--- | :--- | :---: | :---: |\n";

    filteredItems.forEach((item) => {
      const typeStr = item.sub_category
        ? `${item.category} (${item.sub_category})`
        : item.category;
      md += `| **${item.name}** | ${typeStr} | ${item.rarity} | ${item.quantity} шт. | **${item.price} зм** |\n`;
    });

    navigator.clipboard.writeText(md);
    alert("Таблица витрины в формате Markdown скопирована в буфер обмена!");
  }

  async function handleQuickSell(inventoryId: number) {
    if (!shop) return;
    try {
      const updated = await sellShopItem(shop.id, inventoryId);
      setShop(updated);
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    }
  }

  async function handleAddItem(itemId: number) {
    if (!shop) return;
    try {
      const updated = await addItemToShop(shop.id, {
        item_id: itemId,
        quantity: addQty,
      });
      setShop(updated);
      setShowAddModal(false);
      setAddQty(1);
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    }
  }

  async function handleToggleBlacklist(itemId: number, e: React.MouseEvent) {
    e.stopPropagation();
    if (!shop) return;
    try {
      const res = await toggleShopBlacklist(shop.id, itemId);
      setShop({
        ...shop,
        blacklisted_items: res.blacklisted_items,
      });
    } catch (err: unknown) {
      alert("Ошибка изменения черного списка: " + getErrorMessage(err));
    }
  }

  async function handleDeleteShop() {
    if (!shop) return;
    if (!window.confirm(`Вы уверены, что хотите удалить магазин "${shop.name}"?`)) {
      return;
    }

    try {
      await deleteShop(shop.id);
      const remainingShops = shopsList.filter((s) => s.id !== shop.id);
      setShopsList(remainingShops);
      if (remainingShops.length > 0) {
        setSelectedCategory("Все");
        setShopId(remainingShops[0].id);
      } else {
        setShopId(null);
        setShop(null);
        setOrders([]);
      }
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    }
  }

  async function handleNextDay() {
    if (!shop) return;
    setError(null);
    try {
      const data = await nextDay(shop.id);
      applyShop(data);
      await loadOrders(shop.id);
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    }
  }

  async function handlePrevDay() {
    if (!shop) return;
    setError(null);
    try {
      const data = await prevDay(shop.id);
      applyShop(data);
      await loadOrders(shop.id);
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    }
  }

  async function handleMultiplierChange(valStr: string) {
    if (!shop) return;
    setSelectedMultiplier(valStr);
    try {
      const data = await updatePriceMultiplier(shop.id, parseFloat(valStr));
      applyShop(data);
    } catch (err: unknown) {
      setError(getErrorMessage(err));
    }
  }

  async function handleDeleteItem(inventoryId: number) {
    try {
      await deleteInventoryItem(inventoryId);
      if (shop) await loadShop(shop.id);
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    }
  }

  async function handleEditPrice(inventoryId: number, currentPrice: number) {
    const raw = prompt("Новая цена (зм):", currentPrice.toString());
    if (raw === null) return;
    const newPrice = parseInt(raw, 10);
    if (isNaN(newPrice) || newPrice < 0) {
      alert("Некорректная цена");
      return;
    }

    try {
      await updateInventoryItem(inventoryId, { price: newPrice });
      if (shop) await loadShop(shop.id);
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    }
  }

  async function handleEditQuantity(inventoryId: number, currentQty: number) {
    const raw = prompt("Новое количество:", currentQty.toString());
    if (raw === null) return;
    const newQty = parseInt(raw, 10);
    if (isNaN(newQty) || newQty < 0) {
      alert("Некорректное количество");
      return;
    }

    try {
      await updateInventoryItem(inventoryId, { quantity: newQty });
      if (shop) await loadShop(shop.id);
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    }
  }

  async function handleCreateShopSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (selectedAllowedCats.length === 0) {
      alert("Выберите хотя бы одну разрешенную категорию товаров!");
      return;
    }

    try {
      const created = await createShop({
        name: newShopName,
        city: newShopCity,
        allowed_categories: selectedAllowedCats,
        total_slots: Number(newShopSlots),
        consumable_ratio: Number(consumablesPercent),
        price_multiplier: Number(baseMultiplier),
        supply_interval_days: Number(supplyIntervalDays),
      });

      setShowCreateModal(false);
      setNewShopName("");
      setBaseMultiplier(1.0);
      await loadShopsList();
      setSelectedCategory("Все");
      setShopId(created.id);
    } catch (err: unknown) {
      alert(`Ошибка создания лавки:\n${getErrorMessage(err)}`);
    }
  }

  const categories = ["Все", ...Array.from(new Set(shop?.items?.map((i) => i.category) || []))];
  const filteredItems = (shop?.items || [])
    .filter((item) => selectedCategory === "Все" || item.category === selectedCategory)
    .sort((a, b) => a.inventory_id - b.inventory_id);

  const pendingOrdersCount = orders.filter((o) => o.status === "pending").length;
  const blacklistedCount = shop?.blacklisted_items?.length || 0;

  return (
    <main className="p-8 max-w-7xl mx-auto space-y-8 font-sans">
      {/* Шапка лавки */}
      <header className="flex flex-wrap items-center justify-between border-b border-zinc-800 pb-6 gap-4">
        <div className="flex items-center gap-2">
          {shopsList.length > 0 ? (
            <select
              value={shopId || ""}
              onChange={(e) => {
                setSelectedCategory("Все");
                setShopId(Number(e.target.value));
              }}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-2 font-semibold text-xl outline-none text-zinc-100 hover:border-zinc-700 transition cursor-pointer"
            >
              {shopsList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.city})
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xl font-semibold text-zinc-400">Нет лавок</span>
          )}

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 p-2.5 rounded-xl transition flex items-center gap-2 text-sm font-medium cursor-pointer"
            title="Создать новую лавку"
          >
            <Plus className="w-5 h-5" />
            <span className="hidden sm:inline">Новая лавка</span>
          </button>

          {shop && (
            <button
              type="button"
              onClick={handleDeleteShop}
              className="bg-zinc-900 border border-zinc-800 hover:border-red-800/80 hover:bg-red-950/30 text-zinc-500 hover:text-red-400 p-2.5 rounded-xl transition cursor-pointer"
              title="Удалить текущий магазин"
            >
              <Trash2 className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Навигация по дням */}
        <div className="flex items-center gap-4 bg-zinc-900 border border-zinc-800 px-4 py-2 rounded-xl">
          <button
            type="button"
            onClick={handlePrevDay}
            className="p-1.5 hover:bg-zinc-800 rounded-lg transition cursor-pointer"
            title="Предыдущий день"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 text-sm font-medium">
            <Calendar className="w-4 h-4 text-zinc-400" />
            <span>{shop?.current_date || "—"}</span>
          </div>
          <button
            type="button"
            onClick={handleNextDay}
            className="p-1.5 hover:bg-zinc-800 rounded-lg transition cursor-pointer"
            title="Следующий день"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {/* Наценка лавки */}
        <div className="flex items-center gap-3 bg-zinc-900 border border-zinc-800 px-4 py-2 rounded-xl text-sm">
          <Coins className="w-4 h-4 text-amber-400" />
          <span className="text-zinc-400">Наценка:</span>
          <select
            value={selectedMultiplier}
            onChange={(e) => handleMultiplierChange(e.target.value)}
            className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 outline-none text-amber-300 font-semibold cursor-pointer"
          >
            <option value="0.5">0.5x (-50%)</option>
            <option value="0.8">0.8x (-20%)</option>
            <option value="0.9">0.9x (-10%)</option>
            <option value="1.0">1.0x (Норма)</option>
            <option value="1.2">1.2x (+20%)</option>
            <option value="1.5">1.5x (+50%)</option>
            <option value="2.0">2.0x (+100%)</option>
          </select>
        </div>
      </header>

      {error && (
        <div className="p-4 bg-red-950/40 border border-red-800 text-red-300 rounded-xl text-sm flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Основная рабочая область */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Витрина товаров */}
        <section className="lg:col-span-2 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-semibold flex items-center gap-2 mr-1">
                <Package className="w-5 h-5 text-zinc-400" />
                Витрина ({filteredItems.length} из {shop?.items?.length ?? 0})
              </h2>
              <button
                type="button"
                onClick={openAddModal}
                disabled={!shop}
                className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40"
              >
                <PlusCircle className="w-3.5 h-3.5 text-emerald-400" />
                Положить предмет
              </button>
              <button
                type="button"
                onClick={openBlacklistModal}
                disabled={!shop}
                className="bg-red-950/40 hover:bg-red-900/50 text-red-300 border border-red-800/60 px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40"
              >
                <Ban className="w-3.5 h-3.5 text-red-400" />
                Чёрный список ({blacklistedCount})
              </button>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyMarkdownToClipboard}
                  disabled={!shop}
                  className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-300 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40"
                  title="Скопировать для Discord / Foundry"
                >
                  <ClipboardCopy className="w-3.5 h-3.5 text-zinc-400" />
                  Экспорт в MD
                </button>
                <button
                  type="button"
                  onClick={openOrdersModal}
                  disabled={!shop}
                  className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40"
                >
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  Спецзаказы ({pendingOrdersCount})
                </button>
              </div>

              <span className="text-xs text-zinc-500 font-mono pl-1 border-l border-zinc-800">
                След. караван: {shop?.next_supply_date || "—"}
              </span>
            </div>
          </div>

          {/* Быстрые фильтры по категориям */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <Filter className="w-3.5 h-3.5 text-zinc-500 mr-1 shrink-0" />
            {categories.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => setSelectedCategory(c)}
                className={`px-2.5 py-1 rounded-lg text-xs transition shrink-0 cursor-pointer ${
                  selectedCategory === c
                    ? "bg-zinc-200 text-zinc-950 font-medium"
                    : "bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          {/* Сетка карточек */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filteredItems.map((item) => (
              <div
                key={item.inventory_id}
                className={`p-4 rounded-xl border flex flex-col justify-between transition group relative ${
                  RARITY_COLORS[item.rarity] || "border-zinc-800 bg-zinc-900/50"
                }`}
              >
                <div>
                  <div className="flex justify-between items-start gap-2">
                    {item.source_url ? (
                      <a
                        href={item.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-sm leading-tight text-white hover:text-amber-400 hover:underline flex items-center gap-1.5 transition group/link"
                        title="Открыть описание предмета"
                      >
                        <span>{item.name}</span>
                        <ExternalLink className="w-3.5 h-3.5 text-zinc-500 group-hover/link:text-amber-400 shrink-0" />
                      </a>
                    ) : (
                      <h3 className="font-semibold text-sm leading-tight text-white">
                        {item.name}
                      </h3>
                    )}

                    <button
                      type="button"
                      onClick={() => handleEditPrice(item.inventory_id, item.price)}
                      className="text-xs font-mono font-medium shrink-0 text-amber-400 hover:text-amber-300 flex items-center gap-1 bg-zinc-950/60 px-1.5 py-0.5 rounded border border-zinc-800 hover:border-amber-500/50 cursor-pointer"
                      title="Изменить цену"
                    >
                      {item.price} зм
                      <Pencil className="w-2.5 h-2.5 opacity-40 group-hover:opacity-100" />
                    </button>
                  </div>

                  <div className="text-xs text-zinc-400 mt-1 flex gap-2">
                    <span>{item.category}</span>
                    {item.sub_category && <span>• {item.sub_category}</span>}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-zinc-800/80 pt-3 mt-1">
                  <span className="text-xs font-medium text-zinc-400">{item.rarity}</span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleEditQuantity(item.inventory_id, item.quantity)}
                      className="text-xs text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
                      title="Изменить количество"
                    >
                      Кол-во: <strong className="text-zinc-200">{item.quantity}</strong>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleQuickSell(item.inventory_id)}
                      title="Продать 1 шт. игрокам"
                      className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-1 rounded text-xs flex items-center gap-1 transition cursor-pointer"
                    >
                      <ShoppingBag className="w-3 h-3" />
                      Продать
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item.inventory_id)}
                      className="text-zinc-500 hover:text-red-400 transition p-1 cursor-pointer"
                      title="Удалить с полки"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {filteredItems.length === 0 && !loading && (
            <div className="p-12 text-center border border-dashed border-zinc-800 rounded-xl text-zinc-500 text-sm">
              Позиции не найдены или полки лавки пусты.
            </div>
          )}
        </section>

        {/* Правый сайдбар: журнал событий */}
        <aside className="space-y-6">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Scroll className="w-4 h-4 text-zinc-400" />
              Журнал событий
            </h2>
            <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1 text-xs text-zinc-400">
              {!shop?.logs?.length ? (
                <p className="italic text-zinc-600">Сегодня ничего не произошло.</p>
              ) : (
                shop.logs.map((log) => (
                  <div
                    key={log.id}
                    className="text-xs py-1 border-b border-zinc-800/50 last:border-0"
                  >
                    <span className="text-zinc-500 font-mono text-[10px] mr-2">[{log.date}]</span>
                    <span className="text-zinc-300">{log.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Модальное окно создания лавки */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-lg p-6 space-y-5 my-8">
            <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-lg font-semibold text-white">Создание новой лавки</h3>
                <p className="text-xs text-zinc-400">
                  Настройка процедурной генерации и поставок
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-zinc-500 hover:text-zinc-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateShopSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 mb-1">Название лавки</label>
                  <input
                    type="text"
                    required
                    placeholder="Клинок и Свиток"
                    value={newShopName}
                    onChange={(e) => setNewShopName(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 outline-none focus:border-zinc-600"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Город / Локация</label>
                  <input
                    type="text"
                    required
                    value={newShopCity}
                    onChange={(e) => setNewShopCity(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 outline-none focus:border-zinc-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-zinc-400 mb-1.5">Ассортимент лавки (категории)</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {availableCategories.map((cat) => {
                    const active = selectedAllowedCats.includes(cat);
                    return (
                      <button
                        type="button"
                        key={cat}
                        onClick={() => toggleCategory(cat)}
                        className={`px-2.5 py-1.5 rounded-lg border text-left transition flex items-center justify-between cursor-pointer ${
                          active
                            ? "bg-zinc-800 border-zinc-600 text-white font-medium"
                            : "bg-zinc-950 border-zinc-800 text-zinc-500 hover:border-zinc-700"
                        }`}
                      >
                        <span>{cat}</span>
                        <span className="text-[10px] opacity-60">{active ? "✓" : ""}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-zinc-400 mb-1">Всего полок (слотов)</label>
                  <input
                    type="number"
                    min="2"
                    max="40"
                    required
                    value={newShopSlots}
                    onChange={(e) => setNewShopSlots(Number(e.target.value))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Расходники (% от полок)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="5"
                    value={consumablesPercent}
                    onChange={(e) => setConsumablesPercent(Number(e.target.value))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 mb-1">Интервал каравана (дней)</label>
                  <input
                    type="number"
                    min="1"
                    max="60"
                    required
                    value={supplyIntervalDays}
                    onChange={(e) => setSupplyIntervalDays(Number(e.target.value))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Множитель цен</label>
                  <select
                    value={Number(baseMultiplier).toFixed(1)}
                    onChange={(e) => setBaseMultiplier(parseFloat(e.target.value))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-2 outline-none text-amber-300 font-semibold cursor-pointer"
                  >
                    <option value="0.8">0.8x (-20%)</option>
                    <option value="0.9">0.9x (-10%)</option>
                    <option value="1.0">1.0x (Норма)</option>
                    <option value="1.2">1.2x (+20%)</option>
                    <option value="1.5">1.5x (+50%)</option>
                  </select>
                </div>
              </div>

              <div className="pt-3 border-t border-zinc-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg transition cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-zinc-100 hover:bg-white text-zinc-950 font-medium rounded-lg transition cursor-pointer"
                >
                  Сгенерировать лавку
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Модальное окно добавления предмета на витрину */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-xl p-6 space-y-4 max-h-[85vh] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-lg font-semibold text-white">Добавить предмет на витрину</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-zinc-500 hover:text-zinc-300 text-lg px-2 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex gap-3">
              <input
                type="text"
                placeholder="Поиск по каталогу..."
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs outline-none focus:border-zinc-600 text-white"
                autoFocus
              />
              <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                <span>Кол-во:</span>
                <input
                  type="number"
                  min="1"
                  value={addQty}
                  onChange={(e) => setAddQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-16 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-2 text-center text-white outline-none"
                />
              </div>
            </div>

            <div className="overflow-y-auto flex-1 space-y-1 pr-1 max-h-[50vh]">
              {catalogItems
                .filter((ci) => ci.name.toLowerCase().includes(catalogSearch.toLowerCase()))
                .map((ci) => {
                  const isBanned = Boolean(shop?.blacklisted_items?.includes(ci.id));
                  return (
                    <div
                      key={ci.id}
                      onClick={() => handleAddItem(ci.id)}
                      className={`flex items-center justify-between p-2.5 rounded-lg border cursor-pointer transition text-xs ${
                        isBanned
                          ? "bg-red-950/20 border-red-900/40 hover:bg-red-950/30"
                          : "bg-zinc-950/60 hover:bg-zinc-800 border-zinc-800/60"
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-white">{ci.name}</span>
                          {isBanned && (
                            <span className="text-[10px] text-red-400 bg-red-950/60 border border-red-800 px-1.5 py-0.5 rounded">
                              В бане лавки
                            </span>
                          )}
                        </div>
                        <span className="text-zinc-500 text-[11px]">
                          {ci.category} • {ci.rarity}
                          {ci.is_consumable ? " • Расходник" : ""}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={(e) => handleToggleBlacklist(ci.id, e)}
                          className={`p-1.5 rounded border transition cursor-pointer ${
                            isBanned
                              ? "bg-red-900/40 border-red-700 text-red-400 hover:bg-red-900/70"
                              : "bg-zinc-900 border-zinc-700 text-zinc-500 hover:text-red-400 hover:border-red-900/50"
                          }`}
                          title={isBanned ? "Убрать из черного списка" : "Забанить для этой лавки"}
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                        <div className="text-amber-400 font-mono font-semibold">
                          {Math.round(ci.base_price * (shop?.price_multiplier || 1.0))} зм
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Модальное окно чёрного списка */}
      {showBlacklistModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-xl p-6 space-y-4 max-h-[85vh] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <Ban className="w-5 h-5 text-red-400" />
                <h3 className="text-base font-semibold text-white">
                  Чёрный список лавки: {shop?.name || ""}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBlacklistModal(false)}
                className="text-zinc-500 hover:text-zinc-300 text-lg px-2 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-zinc-400">
              Эти предметы исключены из поставок каравана конкретно в эту лавку.
            </p>

            <div className="overflow-y-auto flex-1 space-y-1.5 pr-1 max-h-[50vh]">
              {!blacklistedCount ? (
                <div className="text-center text-zinc-500 py-8 text-xs">
                  В этой лавке нет запрещенных предметов
                </div>
              ) : (
                catalogItems
                  .filter((ci) => shop?.blacklisted_items?.includes(ci.id))
                  .map((ci) => (
                    <div
                      key={ci.id}
                      className="flex items-center justify-between p-2.5 rounded-lg bg-zinc-950 border border-red-900/30 text-xs"
                    >
                      <div>
                        <span className="font-medium text-white block">{ci.name}</span>
                        <span className="text-zinc-500 text-[11px]">
                          {ci.category} • {ci.rarity}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleToggleBlacklist(ci.id, e)}
                        className="bg-zinc-900 hover:bg-zinc-800 text-red-400 border border-zinc-800 hover:border-red-800/50 px-2.5 py-1 rounded transition text-xs cursor-pointer"
                      >
                        Разбанить
                      </button>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Модальное окно спецзаказов */}
      {showOrdersModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-2xl p-6 space-y-4 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-400" />
                Спецзаказы лавки ({shop?.name})
              </h3>
              <button
                type="button"
                onClick={() => setShowOrdersModal(false)}
                className="text-zinc-500 hover:text-zinc-300 text-lg px-2 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleCreateOrder}
              className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 grid grid-cols-1 md:grid-cols-4 gap-2 text-xs"
            >
              <select
                required
                value={orderItemId}
                onChange={(e) => setOrderItemId(e.target.value ? Number(e.target.value) : "")}
                className="bg-zinc-900 border border-zinc-800 rounded px-2 py-1.5 text-zinc-200 outline-none md:col-span-2 cursor-pointer"
              >
                <option value="">Выберите предмет из каталога...</option>
                {catalogItems.map((ci) => (
                  <option key={ci.id} value={ci.id}>
                    {ci.name} ({ci.rarity}) —{" "}
                    {Math.round(ci.base_price * (shop?.price_multiplier || 1.0))} зм
                  </option>
                ))}
              </select>

              <input
                type="text"
                placeholder="Имя заказчика"
                value={orderCustomer}
                onChange={(e) => setOrderCustomer(e.target.value)}
                className="bg-zinc-900 border border-zinc-800 rounded px-2 py-1.5 text-white outline-none"
              />

              <div className="flex gap-1">
                <input
                  type="number"
                  min="1"
                  title="Срок доставки (дней)"
                  placeholder="Дней"
                  value={orderDays}
                  onChange={(e) => setOrderDays(Number(e.target.value))}
                  className="w-16 bg-zinc-900 border border-zinc-800 rounded px-2 py-1.5 text-white text-center outline-none"
                />
                <button
                  type="submit"
                  className="flex-1 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold rounded px-2 transition cursor-pointer"
                >
                  Заказ
                </button>
              </div>
            </form>

            <div className="overflow-y-auto flex-1 space-y-2 pr-1 max-h-[50vh]">
              {orders.length === 0 ? (
                <div className="text-center text-zinc-500 py-8 text-xs">
                  Нет активных спецзаказов
                </div>
              ) : (
                orders.map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between p-3 rounded-lg bg-zinc-950/60 border border-zinc-800/80 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-white flex items-center gap-2">
                        <span>{o.item_name}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded border ${
                            o.status === "ready"
                              ? "bg-emerald-950/50 text-emerald-400 border-emerald-800"
                              : "bg-amber-950/50 text-amber-400 border-amber-800"
                          }`}
                        >
                          {o.status === "ready" ? "Готов к выдаче" : "В пути"}
                        </span>
                      </div>
                      <span className="text-zinc-500 text-[11px] block mt-0.5">
                        Для: <strong className="text-zinc-300">{o.customer_name}</strong> |
                        Доставка: {o.delivery_date}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="font-mono text-amber-400 font-medium">{o.price} зм</span>
                      <button
                        type="button"
                        onClick={() => handleCancelOrder(o.id)}
                        className="text-zinc-500 hover:text-red-400 p-1 transition cursor-pointer"
                        title="Отменить заказ"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
