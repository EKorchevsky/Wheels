"use client";

import { useState, useEffect } from "react";
import { Shop, ShopShort } from "@/types";
import {
  fetchShop,
  fetchShopsList,
  createShop,
  nextDay,
  prevDay,
  updatePriceMultiplier,
  deleteInventoryItem,
  updateInventoryItem,
  deleteShop,
  fetchAllItems,
  sellShopItem,
  addItemToShop,
  toggleShopBlacklist
} from "@/lib/api";
import {
  ChevronLeft,
  ChevronRight,
  Coins,
  Package,
  Calendar,
  Scroll,
  ShieldAlert,
  Trash2,
  Pencil,
  Plus,
  Filter,
  X,
  ClipboardCopy,
  Clock,
  ExternalLink,
  Ban
} from "lucide-react";
import { ShoppingBag, PlusCircle } from "lucide-react"; // проверь импорт иконок
import { fetchShopOrders, createSpecialOrder, cancelSpecialOrder } from "@/lib/api";
import React from "react";

export default function ShopPage() {
  const [showBlacklistModal, setShowBlacklistModal] = useState(false);
  const [selectedMultiplier, setSelectedMultiplier] = useState<string>("1.0");
  const [shopsList, setShopsList] = useState<ShopShort[]>([]);
  const [shopId, setShopId] = useState<number | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [catalogItems, setCatalogItems] = useState<any[]>([]);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [addQty, setAddQty] = useState(1);

  // Фильтрация на витрине
  const [selectedCategory, setSelectedCategory] = useState<string>("Все");
  const [orders, setOrders] = useState<any[]>([]);
  const [showOrdersModal, setShowOrdersModal] = useState(false);
  const [orderItemId, setOrderItemId] = useState<number | "">("");
  const [orderCustomer, setOrderCustomer] = useState("Партия");
  const [orderDays, setOrderDays] = useState(7);
  // Модалка создания лавки
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [newShopName, setNewShopName] = useState("");
  const [newShopCity, setNewShopCity] = useState("Глубоководье");
  const [newShopSlots, setNewShopSlots] = useState(12);
  const [supplyMin, setSupplyMin] = useState(3);
  const [supplyMax, setSupplyMax] = useState(7);
  const [consumablesPercent, setConsumablesPercent] = useState(30);
  const [baseMultiplier, setBaseMultiplier] = useState(1.0);
  const [selectedAllowedCats, setSelectedAllowedCats] = useState<string[]>([
    "Оружие", "Броня", "Щит", "Зелья", "Свитки", "Чудесные предметы"
  ]);

  const allAvailableCategories = ["Оружие", "Броня", "Щит", "Зелья", "Свитки", "Чудесные предметы"];

  function toggleCategory(cat: string) {
    setSelectedAllowedCats((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  }

  useEffect(() => {
    if (shop?.id) {
      loadOrders(shop.id);
    } else {
      setOrders([]);
    }
  }, [shop?.id]);

  async function loadOrders(shopId: number) {
    try {
      const data = await fetchShopOrders(shopId);
      setOrders(data);
    } catch (e) {
      console.error("Ошибка загрузки заказов:", e);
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
      // Обновляем магазин, чтобы подтянулся лог
      const updatedShop = await fetchShop(shop.id);
      setShop(updatedShop);
    } catch (e: any) {
      alert("Ошибка оформления заказа: " + e.message);
    }
  }

  async function handleCancelOrder(orderId: number) {
    if (!shop) return;
    try {
      await cancelSpecialOrder(shop.id, orderId);
      await loadOrders(shop.id);
    } catch (e: any) {
      alert("Ошибка отмены заказа: " + e.message);
    }
  }

  useEffect(() => {
    loadShopsList();
  }, []);

  useEffect(() => {
    if (shopId) {
      loadShop(shopId);
    }
  }, [shopId]);
  
  useEffect(() => {
    if (shop && shop.price_multiplier !== undefined && shop.price_multiplier !== null) {
      setSelectedMultiplier(Number(shop.price_multiplier).toFixed(1));
    }
  }, [shop]);

  async function loadShopsList() {
    try {
      const list = await fetchShopsList();
      setShopsList(list);
      if (list.length > 0 && !shopId) {
        setShopId(list[0].id);
      }
    } catch (e: any) {
      setError(e.message);
    }
  }

  function copyMarkdownToClipboard() {
    if (!shop) return;
    let md = `### 🏬 Витрина лавки: ${shop.name} (${shop.city})\n`;
    md += `*Дата: ${shop.current_date}* | *Множитель цен: x${Number(shop.price_multiplier || 1.0).toFixed(1)}*\n\n`;
    md += `| Предмет | Категория | Редкость | Кол-во | Цена |\n`;
    md += `| :--- | :--- | :--- | :---: | :---: |\n`;

    filteredItems.forEach((item) => {
      const typeStr = item.sub_category ? `${item.category} (${item.sub_category})` : item.category;
      md += `| **${item.name}** | ${typeStr} | ${item.rarity} | ${item.quantity} шт. | **${item.price} зм** |\n`;
    });

    navigator.clipboard.writeText(md);
    alert("Таблица витрины в формате Markdown скопирована в буфер обмена!");
  }
  
  async function openAddModal() {
    console.log("Кнопка нажата: запускаем openAddModal");
    try {
      const items = await fetchAllItems();
      console.log("Каталог загружен, элементов:", items.length);
      setCatalogItems(items);
      setShowAddModal(true);
    } catch (e: any) {
      console.error("Сбой при загрузке каталога:", e);
      alert("Не удалось загрузить каталог: " + e.message);
    }
  }

  async function handleQuickSell(inventoryId: number) {
  if (!shop) return;
  try {
    const updated = await sellShopItem(shop.id, inventoryId);
    setShop(updated);
  } catch (e: any) {
    alert(e.message);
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
    } catch (e: any) {
      alert(e.message);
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
    } catch (e: any) {
      alert("Ошибка изменения черного списка: " + e.message);
    }
  }
  async function loadShop(id: number) {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchShop(id);
      setShop(data);
      if (data.price_multiplier !== undefined) {
        setSelectedMultiplier(Number(data.price_multiplier).toFixed(1));
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
async function openOrdersModal() {
    try {
      if (catalogItems.length === 0) {
        const items = await fetchAllItems();
        setCatalogItems(items);
      }
      setShowOrdersModal(true);
    } catch (e: any) {
      alert("Не удалось загрузить каталог для заказов: " + e.message);
    }
  }
  async function handleDeleteShop() {
    if (!shop) return;
    const confirmed = window.confirm(`Вы уверены, что хотите удалить магазин "${shop.name}"?`);
    if (!confirmed) return;

    try {
      await deleteShop(shop.id);
      const remainingShops = shopsList.filter((s) => s.id !== shop.id);
      setShopsList(remainingShops);
      if (remainingShops.length > 0) {
        setShopId(remainingShops[0].id);
      } else {
        setShopId(null);
        setShop(null);
      }
    } catch (e: any) {
      alert(e.message);
    }
  }
  async function handleNextDay() {
    if (!shop) return;
    try {
      const data = await nextDay(shop.id);
      setShop(data);
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function handlePrevDay() {
    if (!shop) return;
    try {
      const data = await prevDay(shop.id);
      setShop(data);
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function handleMultiplierChange(valStr: string) {
    if (!shop) return;
    setSelectedMultiplier(valStr); // Мгновенно переключает внешний вид селектора
    try {
      const data = await updatePriceMultiplier(shop.id, parseFloat(valStr));
      setShop(data);
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function handleDeleteItem(inventoryId: number) {
    try {
      await deleteInventoryItem(inventoryId);
      if (shop) await loadShop(shop.id);
    } catch (e: any) {
      alert(e.message);
    }
  }

  async function handleEditPrice(inventoryId: number, currentPrice: number) {
    const raw = prompt("Новая цена (зм):", currentPrice.toString());
    if (raw === null) return;
    const newPrice = parseInt(raw, 10);
    if (isNaN(newPrice) || newPrice < 0) return alert("Некорректная цена");

    try {
      await updateInventoryItem(inventoryId, { price: newPrice });
      if (shop) await loadShop(shop.id);
    } catch (e: any) {
      alert(e.message);
    }
  }

  async function handleEditQuantity(inventoryId: number, currentQty: number) {
    const raw = prompt("Новое количество:", currentQty.toString());
    if (raw === null) return;
    const newQty = parseInt(raw, 10);
    if (isNaN(newQty) || newQty < 0) return alert("Некорректное количество");

    try {
      await updateInventoryItem(inventoryId, { quantity: newQty });
      if (shop) await loadShop(shop.id);
    } catch (e: any) {
      alert(e.message);
    }
  }

  async function handleCreateShopSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (selectedAllowedCats.length === 0) {
      alert("Выберите хотя бы одну разрешенную категорию товаров!");
      return;
    }
    if (supplyMin > supplyMax) {
      alert("Минимальный срок поставки не может быть больше максимального!");
      return;
    }

    try {
      const slots = Number(newShopSlots);

      const created = await createShop({
        name: newShopName,
        city: newShopCity,
        allowed_categories: selectedAllowedCats,
        total_slots: slots,
        consumable_ratio: Number(consumablesPercent), // <-- ВОТ ЭТА СТРОКА ОБЯЗАТЕЛЬНА
        can_custom_order: true,
        price_multiplier: Number(baseMultiplier),
        supply_days_min: Number(supplyMin),
        supply_days_max: Number(supplyMax),
      });

      setShowCreateModal(false);
      setNewShopName("");
      setBaseMultiplier(1.0);
      await loadShopsList();
      setShopId(created.id);
    } catch (e: any) {
      alert(`Ошибка создания лавки:\n${e.message}`);
    }
  }

  const rarityColors: Record<string, string> = {
    Обычный: "text-zinc-300 border-zinc-800 bg-zinc-900/60",
    Необычный: "text-emerald-400 border-emerald-800/50 bg-emerald-950/20",
    Редкий: "text-blue-400 border-blue-800/50 bg-blue-950/20",
    "Очень редкий": "text-purple-400 border-purple-800/50 bg-purple-950/20",
    Легендарный: "text-amber-400 border-amber-800/50 bg-amber-950/20",
  };

  const categories = ["Все", ...Array.from(new Set(shop?.items?.map((i) => i.category) || []))];
  const filteredItems = (shop?.items || [])
  .filter((item) => selectedCategory === "Все" || item.category === selectedCategory)
  .sort((a, b) => a.inventory_id - b.inventory_id);

  return (
    <main className="p-8 max-w-7xl mx-auto space-y-8 font-sans">
      {/* Шапка лавки */}
      <header className="flex flex-wrap items-center justify-between border-b border-zinc-800 pb-6 gap-4">
        <div className="flex items-center gap-2">
            {shopsList.length > 0 ? (
              <select
                value={shopId || ""}
                onChange={(e) => setShopId(Number(e.target.value))}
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
              onClick={() => setShowCreateModal(true)}
              className="bg-zinc-800 hover:bg-zinc-700 text-zinc-200 p-2.5 rounded-xl transition flex items-center gap-2 text-sm font-medium"
              title="Создать новую лавку"
            >
              <Plus className="w-5 h-5" />
              <span className="hidden sm:inline">Новая лавка</span>
            </button>

            {shop && (
              <button
                onClick={handleDeleteShop}
                className="bg-zinc-900 border border-zinc-800 hover:border-red-800/80 hover:bg-red-950/30 text-zinc-500 hover:text-red-400 p-2.5 rounded-xl transition"
                title="Удалить текущий магазин"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            )}
          </div>

        {/* Навигация по дням */}
        <div className="flex items-center gap-4 bg-zinc-900 border border-zinc-800 px-4 py-2 rounded-xl">
          <button
            onClick={handlePrevDay}
            className="p-1.5 hover:bg-zinc-800 rounded-lg transition"
            title="Предыдущий день"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 text-sm font-medium">
            <Calendar className="w-4 h-4 text-zinc-400" />
            <span>{shop?.current_date || "—"}</span>
          </div>
          <button
            onClick={handleNextDay}
            className="p-1.5 hover:bg-zinc-800 rounded-lg transition"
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
            {React.createElement(
              "div",
              { className: "flex items-center gap-2" },
              React.createElement(
                "h2",
                { className: "text-lg font-semibold flex items-center gap-2 mr-1" },
                React.createElement(Package, { className: "w-5 h-5 text-zinc-400" }),
                "Витрина (" + filteredItems.length + " из " + (shop?.items?.length ?? 0) + ")"
              ),
              React.createElement(
                "button",
                {
                  type: "button",
                  onClick: () => openAddModal(),
                  className:
                    "bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer",
                },
                React.createElement(PlusCircle, { className: "w-3.5 h-3.5 text-emerald-400" }),
                "Положить предмет"
              ),
              React.createElement(
                "button",
                {
                  type: "button",
                  onClick: async () => {
                    if (catalogItems.length === 0) {
                      const all = await fetchAllItems();
                      setCatalogItems(all);
                    }
                    setShowBlacklistModal(true);
                  },
                  className:
                    "bg-red-950/40 hover:bg-red-900/50 text-red-300 border border-red-800/60 px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer",
                },
                React.createElement(Ban, { className: "w-3.5 h-3.5 text-red-400" }),
                "Чёрный список (" + (shop?.blacklisted_items?.length || 0) + ")"
              )
            )}

            {/* Правая часть: Экспорт, Спецзаказы и таймер каравана */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyMarkdownToClipboard}
                  className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-300 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
                  title="Скопировать для Discord / Foundry"
                >
                  <ClipboardCopy className="w-3.5 h-3.5 text-zinc-400" />
                  Экспорт в MD
                </button>
                <button
                  type="button"
                  onClick={openOrdersModal}
                  className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  Спецзаказы ({orders.filter((o) => o.status === "pending").length})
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
                key={c}
                onClick={() => setSelectedCategory(c)}
                className={`px-2.5 py-1 rounded-lg text-xs transition shrink-0 ${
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
                  rarityColors[item.rarity] || "border-zinc-800 bg-zinc-900/50"
                }`}
              >
                <div>
                  {/* СТАЛО: */}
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
                        <h3 className="font-semibold text-sm leading-tight text-white">{item.name}</h3>
                      )}

                      <button
                        onClick={() => handleEditPrice(item.inventory_id, item.price)}
                        className="text-xs font-mono font-medium shrink-0 text-amber-400 hover:text-amber-300 flex items-center gap-1 bg-zinc-950/60 px-1.5 py-0.5 rounded border border-zinc-800 hover:border-amber-500/50"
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
                <span className="text-xs font-medium text-zinc-400">
                  {item.rarity}
                </span>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-zinc-400">
                    Кол-во: <strong className="text-zinc-200">{item.quantity}</strong>
                  </span>
                  
                  {/* Кнопка быстрой продажи игрокам */}
                  <button
                    onClick={() => handleQuickSell(item.inventory_id)}
                    title="Продать 1 шт. игрокам"
                    className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-1 rounded text-xs flex items-center gap-1 transition"
                  >
                    <ShoppingBag className="w-3 h-3" />
                    Продать
                  </button>

                  <button
                    onClick={() => handleDeleteItem(item.inventory_id)}
                    className="text-zinc-500 hover:text-red-400 transition p-1"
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

        {/* Правый сайдбар: Только события и информация о лавке */}
        <aside className="space-y-6">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Scroll className="w-4 h-4 text-zinc-400" />
              Журнал событий
            </h2>
            <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1 text-xs text-zinc-400">
              {shop?.logs?.length === 0 ? (
                <p className="italic text-zinc-600">Сегодня ничего не произошло.</p>
              ) : (
                shop?.logs?.map((log: any, idx: number) => (
                  <div key={log.id || idx} className="text-xs py-1 border-b border-zinc-800/50 last:border-0">
                    <span className="text-zinc-500 font-mono text-[10px] mr-2">
                      [{typeof log === "object" ? log.date : ""}]
                    </span>
                    <span className="text-zinc-300">
                      {typeof log === "object" ? log.message : log}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Модальное окно создания нового магазина */}
      {/* Продвинутая модалка создания лавки */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-lg p-6 space-y-5 my-8">
            <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-lg font-semibold text-white">Создание новой лавки</h3>
                <p className="text-xs text-zinc-400">Настройка процедурной генерации и поставок</p>
              </div>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-zinc-500 hover:text-zinc-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateShopSubmit} className="space-y-4 text-xs">
              {/* Базовые данные */}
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

              {/* Разрешенные категории товаров */}
              <div>
                <label className="block text-zinc-400 mb-1.5">Ассортимент лавки (категории)</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {allAvailableCategories.map((cat) => {
                    const active = selectedAllowedCats.includes(cat);
                    return (
                      <button
                        type="button"
                        key={cat}
                        onClick={() => toggleCategory(cat)}
                        className={`px-2.5 py-1.5 rounded-lg border text-left transition flex items-center justify-between ${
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

              {/* Слоты и пропорции */}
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

              {/* Поставки и наценка */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-zinc-400 mb-1">Мин. дней каравана</label>
                  <input
                    type="number"
                    min="1"
                    max="30"
                    value={supplyMin}
                    onChange={(e) => setSupplyMin(Number(e.target.value))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Макс. дней каравана</label>
                  <input
                    type="number"
                    min="1"
                    max="60"
                    value={supplyMax}
                    onChange={(e) => setSupplyMax(Number(e.target.value))}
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
                  className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg transition"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-zinc-100 hover:bg-white text-zinc-950 font-medium rounded-lg transition"
                >
                  Сгенерировать лавку
                </button>
              </div>
            </form>
          </div>
        </div>
        
      )}
      {showAddModal && (
        <div 
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          style={{ zIndex: 99999 }}
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-xl p-6 space-y-4 max-h-[85vh] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-lg font-semibold text-white">Добавить предмет на витрину</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-zinc-500 hover:text-zinc-300 text-lg px-2"
              >
                ✕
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
                  onChange={(e) => setAddQty(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-16 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-2 text-center text-white outline-none"
                />
              </div>
            </div>

            <div className="overflow-y-auto flex-1 space-y-1 pr-1 max-h-[50vh]">
              {catalogItems
                .filter((ci) => ci.name.toLowerCase().includes(catalogSearch.toLowerCase()))
                .map((ci) => {
                  const isBanned = Boolean(shop?.blacklisted_items?.includes(ci.id));
                  return React.createElement(
                    "div",
                    {
                      key: ci.id,
                      onClick: () => handleAddItem(ci.id),
                      className:
                        "flex items-center justify-between p-2.5 rounded-lg border cursor-pointer transition text-xs " +
                        (isBanned
                          ? "bg-red-950/20 border-red-900/40 hover:bg-red-950/30"
                          : "bg-zinc-950/60 hover:bg-zinc-800 border-zinc-800/60"),
                    },
                    React.createElement(
                      "div",
                      null,
                      React.createElement(
                        "div",
                        { className: "flex items-center gap-2" },
                        React.createElement("span", { className: "font-medium text-white" }, ci.name),
                        isBanned &&
                          React.createElement(
                            "span",
                            {
                              className:
                                "text-[10px] text-red-400 bg-red-950/60 border border-red-800 px-1.5 py-0.5 rounded",
                            },
                            "В бане лавки"
                          )
                      ),
                      React.createElement(
                        "span",
                        { className: "text-zinc-500 text-[11px]" },
                        ci.category + " • " + ci.rarity + (ci.is_consumable ? " • Расходник" : "")
                      )
                    ),
                    React.createElement(
                      "div",
                      { className: "flex items-center gap-3" },
                      React.createElement(
                        "button",
                        {
                          type: "button",
                          onClick: (e: React.MouseEvent) => handleToggleBlacklist(ci.id, e),
                          className:
                            "p-1.5 rounded border transition " +
                            (isBanned
                              ? "bg-red-900/40 border-red-700 text-red-400 hover:bg-red-900/70"
                              : "bg-zinc-900 border-zinc-700 text-zinc-500 hover:text-red-400 hover:border-red-900/50"),
                          title: isBanned ? "Убрать из черного списка" : "Забанить для этой лавки",
                        },
                        React.createElement(Ban, { className: "w-3.5 h-3.5" })
                      ),
                      React.createElement(
                        "div",
                        { className: "text-amber-400 font-mono font-semibold" },
                        Math.round(ci.base_price * (shop?.price_multiplier || 1.0)) + " зм"
                      )
                    )
                  );
                })}
            </div>
          </div>
        </div>
      )}
      {showBlacklistModal &&
          React.createElement(
            "div",
            {
              className: "fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4",
              style: { zIndex: 99999 },
            },
            React.createElement(
              "div",
              {
                className:
                  "bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-xl p-6 space-y-4 max-h-[85vh] flex flex-col shadow-2xl",
              },
              React.createElement(
                "div",
                { className: "flex items-center justify-between border-b border-zinc-800 pb-3" },
                React.createElement(
                  "div",
                  { className: "flex items-center gap-2" },
                  React.createElement(Ban, { className: "w-5 h-5 text-red-400" }),
                  React.createElement(
                    "h3",
                    { className: "text-base font-semibold text-white" },
                    "Чёрный список лавки: " + (shop?.name || "")
                  )
                ),
                React.createElement(
                  "button",
                  {
                    type: "button",
                    onClick: () => setShowBlacklistModal(false),
                    className: "text-zinc-500 hover:text-zinc-300 text-lg px-2 cursor-pointer",
                  },
                  "✕"
                )
              ),
              React.createElement(
                "p",
                { className: "text-xs text-zinc-400" },
                "Эти предметы исключены из поставок каравана конкретно в эту лавку."
              ),
              React.createElement(
                "div",
                { className: "overflow-y-auto flex-1 space-y-1.5 pr-1 max-h-[50vh]" },
                !shop?.blacklisted_items || shop.blacklisted_items.length === 0
                  ? React.createElement(
                      "div",
                      { className: "text-center text-zinc-500 py-8 text-xs" },
                      "В этой лавке нет запрещенных предметов"
                    )
                  : catalogItems
                      .filter((ci) => shop.blacklisted_items?.includes(ci.id))
                      .map((ci) =>
                        React.createElement(
                          "div",
                          {
                            key: ci.id,
                            className:
                              "flex items-center justify-between p-2.5 rounded-lg bg-zinc-950 border border-red-900/30 text-xs",
                          },
                          React.createElement(
                            "div",
                            null,
                            React.createElement("span", { className: "font-medium text-white block" }, ci.name),
                            React.createElement(
                              "span",
                              { className: "text-zinc-500 text-[11px]" },
                              ci.category + " • " + ci.rarity
                            )
                          ),
                          React.createElement(
                            "button",
                            {
                              type: "button",
                              onClick: (e: React.MouseEvent) => handleToggleBlacklist(ci.id, e),
                              className:
                                "bg-zinc-900 hover:bg-zinc-800 text-red-400 border border-zinc-800 hover:border-red-800/50 px-2.5 py-1 rounded transition text-xs cursor-pointer",
                            },
                            "Разбанить"
                          )
                        )
                      )
              )
            )
          )}
      {/* Модальное окно спецзаказов */}
      {showOrdersModal && (
        <div 
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" 
          style={{ zIndex: 99999 }}
        >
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
                ✕
              </button>
            </div>

            {/* Форма оформления */}
            <form onSubmit={handleCreateOrder} className="bg-zinc-950 p-3 rounded-xl border border-zinc-800 grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
              <select
                required
                value={orderItemId}
                onChange={(e) => setOrderItemId(Number(e.target.value))}
                className="bg-zinc-900 border border-zinc-800 rounded px-2 py-1.5 text-zinc-200 outline-none md:col-span-2 cursor-pointer"
              >
                <option value="">Выберите предмет из каталога...</option>
                {catalogItems.map((ci) => (
                  <option key={ci.id} value={ci.id}>
                    {ci.name} ({ci.rarity}) — {Math.round(ci.base_price * (shop?.price_multiplier || 1.0))} зм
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

            {/* Список заказов */}
            <div className="overflow-y-auto flex-1 space-y-2 pr-1 max-h-[50vh]">
              {orders.length === 0 ? (
                <div className="text-center text-zinc-500 py-8 text-xs">
                  Нет активных спецзаказов
                </div>
              ) : (
                orders.map((o) => (
                  <div key={o.id} className="flex items-center justify-between p-3 rounded-lg bg-zinc-950/60 border border-zinc-800/80 text-xs">
                    <div>
                      <div className="font-semibold text-white flex items-center gap-2">
                        <span>{o.item_name}</span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded border ${
                          o.status === "ready" 
                            ? "bg-emerald-950/50 text-emerald-400 border-emerald-800" 
                            : "bg-amber-950/50 text-amber-400 border-amber-800"
                        }`}>
                          {o.status === "ready" ? "Готов к выдаче" : "В пути"}
                        </span>
                      </div>
                      <span className="text-zinc-500 text-[11px] block mt-0.5">
                        Для: <strong className="text-zinc-300">{o.customer_name}</strong> | Доставка: {o.delivery_date}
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
                        ✕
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