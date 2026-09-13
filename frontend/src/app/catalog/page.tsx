"use client";
import React, { useState, useEffect, useRef } from "react";
import { Taxonomy } from "@/types";
import { 
  fetchTaxonomy, 
  createItem, 
  fetchAllItems, 
  fetchItemsPaginated,
  exportCatalogJson, 
  importCatalogJson,
  updateCatalogItem,
  deleteCatalogItem
} from "@/lib/api";
import { Database, Plus, Search, Download, Upload, Trash2, Edit3, X, Check, ArrowUpDown, ArrowUp, ArrowDown, ExternalLink } from "lucide-react";

export default function CatalogPage() {
  const [items, setItems] = useState<any[]>([]);
  const [taxonomy, setTaxonomy] = useState<Taxonomy | null>(null);
  const [search, setSearch] = useState("");
  const [filterRarity, setFilterRarity] = useState("Все");
  const [filterCategory, setFilterCategory] = useState("Все");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  // Форма добавления
  const [isTemplate, setIsTemplate] = useState(false);
  const [isConsumable, setIsConsumable] = useState(false);
  const [formName, setFormName] = useState("");
  const [formSourceUrl, setFormSourceUrl] = useState(""); // <-- ДОБАВИТЬ
  const [formCategory, setFormCategory] = useState("Оружие");
  const [formSubCategory, setFormSubCategory] = useState("");
  const [formRarity, setFormRarity] = useState("Обычный");
  const [formPrice, setFormPrice] = useState(50);
  const [loading, setLoading] = useState(false);

  // Модалка редактирования
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [editName, setEditName] = useState("");
  const [editSourceUrl, setEditSourceUrl] = useState(""); // <-- ДОБАВИТЬ
  const [editPrice, setEditPrice] = useState(50);
  const [editRarity, setEditRarity] = useState("Обычный");
  const [editCategory, setEditCategory] = useState("Оружие");
  const [editSubCategory, setEditSubCategory] = useState("");
  const [editConsumable, setEditConsumable] = useState(false);
  const [editTemplate, setEditTemplate] = useState(false);
  const [editLoading, setEditLoading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  type SortField = "name" | "category" | "rarity" | "base_price";
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const rarityWeights: Record<string, number> = {
    "Обычный": 1,
    "Необычный": 2,
    "Редкий": 3,
    "Очень редкий": 4,
    "Легендарный": 5,
    "Артефакт": 6,
  };

  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  }

  useEffect(() => {
    loadData();
  }, [page, search, filterCategory, filterRarity, sortField, sortAsc]);

  async function loadData() {
    try {
      const [taxData, paginatedData] = await Promise.all([
        fetchTaxonomy(),
        fetchItemsPaginated({
          page,
          limit: 20,
          search,
          category: filterCategory,
          rarity: filterRarity,
          sort_by: sortField,
          sort_asc: sortAsc,
        }),
      ]);
      setTaxonomy(taxData);
      setItems(paginatedData.items || []);
      setTotalPages(paginatedData.total_pages || 1);
      setTotalCount(paginatedData.total || 0);
    } catch (e) {
      console.error(e);
    }
  }

  function handleCategoryChange(cat: string) {
    setFormCategory(cat);
    setFormSubCategory("");
    if (cat === "Зелья" || cat === "Свитки") {
      setIsConsumable(true);
    } else {
      setIsConsumable(false);
    }
  }
  function toggleSubCategory(currentStr: string, item: string): string {
    const list = currentStr ? currentStr.split(",").map((s) => s.trim()).filter(Boolean) : [];
    const next = list.includes(item) ? list.filter((s) => s !== item) : [...list, item];
    return next.join(", ");
  }

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await createItem({
        name: formName,
        source_url: formSourceUrl.trim() || null, // <-- ДОБАВИТЬ
        category: formCategory,
        sub_category: formCategory === "Щит" ? null : (formSubCategory.trim() || null),
        rarity: formRarity,
        base_price: Number(formPrice),
        is_template: isTemplate,
        is_consumable: isConsumable,
      });
      setFormName("");
      setFormSourceUrl(""); // <-- СБРОСИТЬ
      await loadData();
    } catch (e: any) {
      alert(`Ошибка добавления:\n${e.message}`);
    } finally {
      setLoading(false);
    }
  }

  function openEditModal(item: any) {
    setEditingItem(item);
    setEditName(item.name);
    setEditSourceUrl(item.source_url || ""); // <-- ДОБАВИТЬ
    setEditPrice(item.base_price);
    setEditRarity(item.rarity);
    setEditCategory(item.category);
    setEditSubCategory(item.sub_category || "");
    setEditConsumable(Boolean(item.is_consumable));
    setEditTemplate(Boolean(item.is_template));
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingItem) return;
    setEditLoading(true);
    try {
      await updateCatalogItem(editingItem.id, {
        name: editName,
        source_url: editSourceUrl.trim() || null, // <-- ДОБАВИТЬ
        base_price: Number(editPrice),
        rarity: editRarity,
        category: editCategory,
        sub_category: editCategory === "Щит" ? null : (editSubCategory.trim() || null),
        is_consumable: editConsumable,
        is_template: editTemplate,
      });
      setEditingItem(null);
      await loadData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setEditLoading(false);
    }
  }

  async function handleDelete(item: any) {
    if (!confirm(`Удалить предмет "${item.name}" из каталога?\nОн также исчезнет с полок лавок.`)) {
      return;
    }
    try {
      await deleteCatalogItem(item.id);
      await loadData();
    } catch (err: any) {
      alert(err.message);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await importCatalogJson(file);
      alert(`Импорт завершен!\nДобавлено новых: ${res.created}\nПропущено дубликатов: ${res.skipped}`);
      await loadData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const hasSubcategories = Boolean(
    !isTemplate && 
    formCategory !== "Щит" && 
    taxonomy?.sub_categories?.[formCategory]?.length
  );

  const editHasSubcategories = Boolean(
    !editTemplate && 
    editCategory !== "Щит" && 
    taxonomy?.sub_categories?.[editCategory]?.length
  );

  const filteredItems = items

  return (
    <main className="p-8 max-w-7xl mx-auto space-y-8 font-sans">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3">
            <Database className="w-7 h-7 text-zinc-400" />
            Глобальный каталог предметов
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            База магических предметов, шаблонов DMG и расходников.
          </p>
        </div>

        {/* Кнопки Импорта / Экспорта */}
        <div className="flex items-center gap-2">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            accept=".json"
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2 transition cursor-pointer"
          >
            <Upload className="w-4 h-4 text-zinc-400" />
            Импорт JSON
          </button>
          <button
            onClick={() => exportCatalogJson()}
            className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2 transition cursor-pointer"
          >
            <Download className="w-4 h-4 text-zinc-400" />
            Экспорт JSON
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        {/* Форма добавления предмета */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold flex items-center gap-2 text-zinc-200">
            <Plus className="w-4 h-4 text-zinc-400" />
            Добавить предмет
          </h2>
          <form onSubmit={handleCreateItem} className="space-y-3 text-xs">
            <div>
              <label className="block text-zinc-400 mb-1">Название предмета</label>
              <input
                type="text"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder={isTemplate ? "Оружие +1 / Доспех защиты" : "Зелье невидимости"}
                className="w-full bg-zinc-950 border border-zinc-800 rounded px-3 py-2 outline-none focus:border-zinc-600 text-white"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Ссылка на источник (URL)</label>
              <input
                type="url"
                value={formSourceUrl}
                onChange={(e) => setFormSourceUrl(e.target.value)}
                placeholder="https://tt-g.club/items/..."
                className="w-full bg-zinc-950 border border-zinc-800 rounded px-3 py-2 outline-none focus:border-zinc-600 text-white"
              />
            </div>

            {/* Чекбоксы: Шаблон и Расходник */}
            <div className="flex flex-col gap-2 pt-1 pb-1">
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isTemplate}
                  onChange={(e) => setIsTemplate(e.target.checked)}
                  className="rounded bg-zinc-950 border-zinc-800 cursor-pointer"
                />
                <span>DMG-шаблон (случайный подтип базы)</span>
              </label>

              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isConsumable}
                  onChange={(e) => setIsConsumable(e.target.checked)}
                  className="rounded bg-zinc-950 border-zinc-800 cursor-pointer"
                />
                <span>Расходуемый предмет</span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-zinc-400 mb-1">Категория</label>
                <select
                  value={formCategory}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded px-2.5 py-2 outline-none text-zinc-200"
                >
                  {taxonomy?.categories?.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-zinc-400 mb-1">Редкость</label>
                <select
                  value={formRarity}
                  onChange={(e) => setFormRarity(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded px-2.5 py-2 outline-none text-zinc-200"
                >
                  {taxonomy?.rarities?.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {formCategory !== "Щит" && Boolean(taxonomy?.sub_categories?.[formCategory]?.length) &&
              React.createElement(
                "div",
                null,
                React.createElement(
                  "div",
                  { className: "flex items-center justify-between mb-1" },
                  React.createElement(
                    "label",
                    { className: "block text-zinc-400" },
                    isTemplate ? "Базы шаблона (кликни для выбора)" : `Базовый тип (${formCategory})`
                  ),
                  isTemplate && formSubCategory
                    ? React.createElement(
                        "button",
                        {
                          type: "button",
                          onClick: () => setFormSubCategory(""),
                          className: "text-[10px] text-amber-400 hover:underline cursor-pointer",
                        },
                        "Сбросить (любой)"
                      )
                    : null
                ),
                isTemplate
                  ? React.createElement(
                      "div",
                      { className: "flex flex-wrap gap-1 p-2 bg-zinc-950 border border-zinc-800 rounded max-h-32 overflow-y-auto" },
                      taxonomy?.sub_categories[formCategory]?.map((sub) => {
                        const selected = formSubCategory.split(",").map((s) => s.trim()).includes(sub);
                        return React.createElement(
                          "button",
                          {
                            type: "button",
                            key: sub,
                            onClick: () => setFormSubCategory(toggleSubCategory(formSubCategory, sub)),
                            className:
                              "px-2 py-0.5 rounded text-[11px] border transition cursor-pointer " +
                              (selected
                                ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                                : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:border-zinc-700"),
                          },
                          sub
                        );
                      })
                    )
                  : React.createElement(
                      "select",
                      {
                        required: true,
                        value: formSubCategory,
                        onChange: (e) => setFormSubCategory((e.target as HTMLSelectElement).value),
                        className: "w-full bg-zinc-950 border border-zinc-800 rounded px-2.5 py-2 outline-none text-zinc-200",
                      },
                      React.createElement("option", { value: "" }, "Выберите тип..."),
                      taxonomy?.sub_categories[formCategory]?.map((sub) =>
                        React.createElement("option", { key: sub, value: sub }, sub)
                      )
                    )
              )}

            <div>
              <label className="block text-zinc-400 mb-1">Базовая цена (зм)</label>
              <input
                type="number"
                min="1"
                required
                value={formPrice}
                onChange={(e) => setFormPrice(Number(e.target.value))}
                className="w-full bg-zinc-950 border border-zinc-800 rounded px-3 py-2 outline-none text-white font-mono"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-zinc-100 hover:bg-white text-zinc-950 font-medium py-2 rounded-lg transition mt-2 cursor-pointer"
            >
              {loading ? "Сохранение..." : "Записать в каталог"}
            </button>
          </form>
        </div>

        {/* Таблица */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Поиск по названию..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-9 pr-3 py-2 text-xs outline-none text-white"
              />
            </div>

            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs outline-none text-zinc-300 cursor-pointer"
            >
              <option value="Все">Все категории</option>
              {taxonomy?.categories?.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={filterRarity}
              onChange={(e) => setFilterRarity(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs outline-none text-zinc-300 cursor-pointer"
            >
              <option value="Все">Вся редкость</option>
              {taxonomy?.rarities?.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div className="border border-zinc-800 rounded-xl overflow-hidden bg-zinc-900/40">
            <table className="w-full text-left text-xs text-zinc-300">
              <thead className="bg-zinc-900 border-b border-zinc-800 text-zinc-400 uppercase font-mono text-[10px]">
                <tr>
                  <th 
                    onClick={() => handleSort("name")}
                    className="p-3 cursor-pointer select-none hover:text-white transition"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Название</span>
                      {sortField === "name" ? (
                        sortAsc ? <ArrowUp className="w-3 h-3 text-amber-400" /> : <ArrowDown className="w-3 h-3 text-amber-400" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-zinc-600" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleSort("category")}
                    className="p-3 cursor-pointer select-none hover:text-white transition"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Категория</span>
                      {sortField === "category" ? (
                        sortAsc ? <ArrowUp className="w-3 h-3 text-amber-400" /> : <ArrowDown className="w-3 h-3 text-amber-400" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-zinc-600" />
                      )}
                    </div>
                  </th>

                  <th className="p-3">Свойства</th>

                  <th 
                    onClick={() => handleSort("rarity")}
                    className="p-3 cursor-pointer select-none hover:text-white transition"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Редкость</span>
                      {sortField === "rarity" ? (
                        sortAsc ? <ArrowUp className="w-3 h-3 text-amber-400" /> : <ArrowDown className="w-3 h-3 text-amber-400" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-zinc-600" />
                      )}
                    </div>
                  </th>

                  <th 
                    onClick={() => handleSort("base_price")}
                    className="p-3 cursor-pointer select-none hover:text-white transition"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Базовая цена</span>
                      {sortField === "base_price" ? (
                        sortAsc ? <ArrowUp className="w-3 h-3 text-amber-400" /> : <ArrowDown className="w-3 h-3 text-amber-400" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-zinc-600" />
                      )}
                    </div>
                  </th>

                  <th className="p-3 text-right">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 font-sans">
                {filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-zinc-900/60 transition">
                    <td className="p-3 font-medium text-white">
                      <div className="flex items-center gap-1.5">
                        <span>{item.name}</span>
                        {item.source_url && (
                          <a
                            href={item.source_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-zinc-500 hover:text-amber-400 transition"
                            title="Открыть внешнюю страницу"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      {item.sub_category && (
                        <span className="text-zinc-500 block text-[11px]">
                          {item.sub_category}
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-zinc-400">{item.category}</td>
                    <td className="p-3 space-x-1">
                      {item.is_consumable && (
                        <span className="text-blue-400 bg-blue-950/40 px-1.5 py-0.5 rounded text-[10px] border border-blue-900/50">
                          Расходник
                        </span>
                      )}
                      {item.is_template && (
                        <span className="text-emerald-400 bg-emerald-950/40 px-1.5 py-0.5 rounded text-[10px] border border-emerald-900/50">
                          DMG
                        </span>
                      )}
                      {!item.is_consumable && !item.is_template && (
                        <span className="text-zinc-600">—</span>
                      )}
                    </td>
                    <td className="p-3">{item.rarity}</td>
                    <td className="p-3 font-mono text-amber-400">{item.base_price} зм</td>
                    <td className="p-3 text-right space-x-2">
                      <button
                        onClick={() => openEditModal(item)}
                        className="text-zinc-400 hover:text-white transition p-1 cursor-pointer"
                        title="Редактировать"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDelete(item)}
                        className="text-zinc-500 hover:text-red-400 transition p-1 cursor-pointer"
                        title="Удалить предмет"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      {React.createElement(
              "div",
              { className: "flex items-center justify-between p-3 border-t border-zinc-800 bg-zinc-900/60 text-xs text-zinc-400 font-sans" },
              React.createElement(
                "span",
                null,
                "Всего предметов: ",
                React.createElement("strong", { className: "text-zinc-200" }, totalCount)
              ),
              React.createElement(
                "div",
                { className: "flex items-center gap-2" },
                React.createElement(
                  "button",
                  {
                    type: "button",
                    disabled: page <= 1,
                    onClick: () => setPage((p) => Math.max(1, p - 1)),
                    className: "px-3 py-1 bg-zinc-950 border border-zinc-800 rounded hover:bg-zinc-800 text-zinc-300 disabled:opacity-30 disabled:pointer-events-none cursor-pointer transition",
                  },
                  "Назад"
                ),
                React.createElement(
                  "span",
                  { className: "font-mono text-zinc-300 px-2" },
                  page + " / " + (totalPages || 1)
                ),
                React.createElement(
                  "button",
                  {
                    type: "button",
                    disabled: page >= totalPages,
                    onClick: () => setPage((p) => p + 1),
                    className: "px-3 py-1 bg-zinc-950 border border-zinc-800 rounded hover:bg-zinc-800 text-zinc-300 disabled:opacity-30 disabled:pointer-events-none cursor-pointer transition",
                  },
                  "Вперед"
                )
              )
            )}
      {/* Модалка редактирования предмета */}
      {editingItem && (
        <div 
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          style={{ zIndex: 99999 }}
        >
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-lg p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-amber-400" />
                Редактировать: {editingItem.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="text-zinc-500 hover:text-zinc-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              <div>
                <label className="block text-zinc-400 mb-1">Название</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded px-3 py-2 outline-none text-white"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Ссылка на источник (URL)</label>
                <input
                  type="url"
                  value={editSourceUrl}
                  onChange={(e) => setEditSourceUrl(e.target.value)}
                  placeholder="https://tt-g.club/items/..."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded px-3 py-2 outline-none text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 mb-1">Категория</label>
                  <select
                    value={editCategory}
                    onChange={(e) => {
                      setEditCategory(e.target.value);
                      setEditSubCategory("");
                    }}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded px-2.5 py-2 outline-none text-zinc-200"
                  >
                    {taxonomy?.categories?.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-zinc-400 mb-1">Редкость</label>
                  <select
                    value={editRarity}
                    onChange={(e) => setEditRarity(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded px-2.5 py-2 outline-none text-zinc-200"
                  >
                    {taxonomy?.rarities?.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
              </div>
              
              {editCategory !== "Щит" && Boolean(taxonomy?.sub_categories?.[editCategory]?.length) &&
                React.createElement(
                  "div",
                  null,
                  React.createElement(
                    "div",
                    { className: "flex items-center justify-between mb-1" },
                    React.createElement(
                      "label",
                      { className: "block text-zinc-400" },
                      editTemplate ? "Базы шаблона (кликни для выбора)" : `Базовый тип (${editCategory})`
                    ),
                    editTemplate && editSubCategory
                      ? React.createElement(
                          "button",
                          {
                            type: "button",
                            onClick: () => setEditSubCategory(""),
                            className: "text-[10px] text-amber-400 hover:underline cursor-pointer",
                          },
                          "Сбросить (любой)"
                        )
                      : null
                  ),
                  editTemplate
                    ? React.createElement(
                        "div",
                        { className: "flex flex-wrap gap-1 p-2 bg-zinc-950 border border-zinc-800 rounded max-h-32 overflow-y-auto" },
                        taxonomy?.sub_categories[editCategory]?.map((sub) => {
                          const selected = editSubCategory.split(",").map((s) => s.trim()).includes(sub);
                          return React.createElement(
                            "button",
                            {
                              type: "button",
                              key: sub,
                              onClick: () => setEditSubCategory(toggleSubCategory(editSubCategory, sub)),
                              className:
                                "px-2 py-0.5 rounded text-[11px] border transition cursor-pointer " +
                                (selected
                                  ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                                  : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:border-zinc-700"),
                            },
                            sub
                          );
                        })
                      )
                    : React.createElement(
                        "select",
                        {
                          required: true,
                          value: editSubCategory,
                          onChange: (e) => setEditSubCategory((e.target as HTMLSelectElement).value),
                          className: "w-full bg-zinc-950 border border-zinc-800 rounded px-2.5 py-2 outline-none text-zinc-200",
                        },
                        React.createElement("option", { value: "" }, "Выберите тип..."),
                        taxonomy?.sub_categories[editCategory]?.map((sub) =>
                          React.createElement("option", { key: sub, value: sub }, sub)
                        )
                      )
                )}

              <div>
                <label className="block text-zinc-400 mb-1">Базовая цена (зм)</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={editPrice}
                  onChange={(e) => setEditPrice(Number(e.target.value))}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded px-3 py-2 outline-none text-white font-mono"
                />
              </div>

              <div className="flex gap-4 pt-1">
                <label className="flex items-center gap-2 text-zinc-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={editConsumable}
                    onChange={(e) => setEditConsumable(e.target.checked)}
                    className="rounded bg-zinc-950 border-zinc-800 cursor-pointer"
                  />
                  <span>Расходник</span>
                </label>

                <label className="flex items-center gap-2 text-zinc-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={editTemplate}
                    onChange={(e) => setEditTemplate(e.target.checked)}
                    className="rounded bg-zinc-950 border-zinc-800 cursor-pointer"
                  />
                  <span>DMG-шаблон</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-4 py-2 rounded-lg transition"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={editLoading}
                  className="bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold px-4 py-2 rounded-lg transition flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  {editLoading ? "Сохранение..." : "Сохранить"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}