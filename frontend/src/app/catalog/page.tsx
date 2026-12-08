"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { CatalogItem, Taxonomy } from "@/types";
import EnspelledSettings, { EMPTY_ENSPELLED } from "@/components/EnspelledSettings";
import {
  createItem,
  deleteCatalogItem,
  exportCatalogJson,
  fetchItemsPaginated,
  fetchTaxonomy,
  importCatalogJson,
  updateCatalogItem,
} from "@/lib/api";

type SortField = "name" | "category" | "rarity" | "base_price";

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Неизвестная ошибка";
}

function toggleSubCategoryValue(currentStr: string, item: string): string {
  const list = currentStr
    ? currentStr
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const next = list.includes(item) ? list.filter((s) => s !== item) : [...list, item];
  return next.join(", ");
}

interface SubCategorySelectorProps {
  category: string;
  isTemplate: boolean;
  value: string;
  options: string[];
  onChange: (nextValue: string) => void;
}

function SubCategorySelector({
  category,
  isTemplate,
  value,
  options,
  onChange,
}: SubCategorySelectorProps) {
  if (category === "Щит" || options.length === 0) {
    return null;
  }

  const selectedList = value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className="block text-zinc-400">
          {isTemplate ? "Базы шаблона (кликни для выбора)" : `Базовый тип (${category})`}
        </label>
        {isTemplate && value && (
          <button
            type="button"
            onClick={() => onChange("")}
            className="text-[10px] text-amber-400 hover:underline cursor-pointer"
          >
            Сбросить (любой)
          </button>
        )}
      </div>

      {isTemplate ? (
        <div className="flex flex-wrap gap-1 p-2 bg-zinc-950 border border-zinc-800 rounded max-h-32 overflow-y-auto">
          {options.map((sub) => {
            const selected = selectedList.includes(sub);
            return (
              <button
                type="button"
                key={sub}
                onClick={() => onChange(toggleSubCategoryValue(value, sub))}
                className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                  selected
                    ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                    : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:border-zinc-700"
                }`}
              >
                {sub}
              </button>
            );
          })}
        </div>
      ) : (
        <select
          required
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-zinc-950 border border-zinc-800 rounded px-2.5 py-2 outline-none text-zinc-200"
        >
          <option value="">Выберите тип...</option>
          {options.map((sub) => (
            <option key={sub} value={sub}>
              {sub}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export default function CatalogPage() {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [taxonomy, setTaxonomy] = useState<Taxonomy | null>(null);
  const [search, setSearch] = useState("");
  const [filterRarity, setFilterRarity] = useState("Все");
  const [filterCategory, setFilterCategory] = useState("Все");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  // Форма добавления
  const [isTemplate, setIsTemplate] = useState(false);
  const [isConsumable, setIsConsumable] = useState(false);
  const [formName, setFormName] = useState("");
  const [formSourceUrl, setFormSourceUrl] = useState("");
  const [formCategory, setFormCategory] = useState("Оружие");
  const [formSubCategory, setFormSubCategory] = useState("");
  const [formRarity, setFormRarity] = useState("Обычный");
  const [formPrice, setFormPrice] = useState(50);
  const [formEnspelled, setFormEnspelled] = useState(EMPTY_ENSPELLED);
  const [loading, setLoading] = useState(false);

  // Модалка редактирования
  const [editingItem, setEditingItem] = useState<CatalogItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editSourceUrl, setEditSourceUrl] = useState("");
  const [editPrice, setEditPrice] = useState(50);
  const [editRarity, setEditRarity] = useState("Обычный");
  const [editCategory, setEditCategory] = useState("Оружие");
  const [editSubCategory, setEditSubCategory] = useState("");
  const [editConsumable, setEditConsumable] = useState(false);
  const [editTemplate, setEditTemplate] = useState(false);
  const [editEnspelled, setEditEnspelled] = useState(EMPTY_ENSPELLED);
  const [editLoading, setEditLoading] = useState(false);

  const [refreshTick, setRefreshTick] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetchTaxonomy()
      .then((data) => {
        if (!cancelled) setTaxonomy(data);
      })
      .catch((err) => console.error("Ошибка загрузки таксономии:", err));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchItemsPaginated({
      page,
      limit: 20,
      search,
      category: filterCategory,
      rarity: filterRarity,
      sort_by: sortField,
      sort_asc: sortAsc,
    })
      .then((paginatedData) => {
        if (cancelled) return;
        setItems(paginatedData.items || []);
        setTotalPages(paginatedData.total_pages || 1);
        setTotalCount(paginatedData.total || 0);
      })
      .catch((err) => console.error("Ошибка загрузки каталога:", err));
    return () => {
      cancelled = true;
    };
  }, [page, search, filterCategory, filterRarity, sortField, sortAsc, refreshTick]);

  const reloadItems = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
    setPage(1);
  }

  function handleCategoryChange(cat: string) {
    setFormCategory(cat);
    setFormSubCategory("");
    setIsConsumable(cat === "Зелья" || cat === "Свитки");
  }

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await createItem({
        name: formName,
        source_url: formSourceUrl.trim() || null,
        category: formCategory,
        sub_category: formCategory === "Щит" ? null : formSubCategory.trim() || null,
        rarity: formRarity,
        base_price: Number(formPrice),
        is_template: isTemplate,
        is_consumable: isConsumable,
        ...formEnspelled,
      });
      setFormName("");
      setFormSourceUrl("");
      reloadItems();
    } catch (err: unknown) {
      alert(`Ошибка добавления:\n${getErrorMessage(err)}`);
    } finally {
      setLoading(false);
    }
  }

  function openEditModal(item: CatalogItem) {
    setEditingItem(item);
    setEditName(item.name);
    setEditSourceUrl(item.source_url || "");
    setEditPrice(item.base_price);
    setEditRarity(item.rarity);
    setEditCategory(item.category);
    setEditSubCategory(item.sub_category || "");
    setEditConsumable(Boolean(item.is_consumable));
    setEditTemplate(Boolean(item.is_template));
    setEditEnspelled({
      is_enspelled: Boolean(item.is_enspelled),
      enspelled_schools: item.enspelled_schools ?? [],
      enspelled_levels: item.enspelled_levels ?? [],
    });
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingItem) return;
    setEditLoading(true);
    try {
      await updateCatalogItem(editingItem.id, {
        name: editName,
        source_url: editSourceUrl.trim() || null,
        base_price: Number(editPrice),
        rarity: editRarity,
        category: editCategory,
        sub_category: editCategory === "Щит" ? null : editSubCategory.trim() || null,
        is_consumable: editConsumable,
        is_template: editTemplate,
        ...editEnspelled,
      });
      setEditingItem(null);
      reloadItems();
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    } finally {
      setEditLoading(false);
    }
  }

  async function handleDelete(item: CatalogItem) {
    if (
      !confirm(
        `Удалить предмет "${item.name}" из каталога?\nОн также исчезнет с полок лавок.`,
      )
    ) {
      return;
    }
    try {
      await deleteCatalogItem(item.id);
      reloadItems();
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await importCatalogJson(file);
      alert(
        `Импорт завершен!\nДобавлено новых: ${res.created}\nПропущено дубликатов: ${res.skipped}`,
      );
      setPage(1);
      reloadItems();
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function renderSortIcon(field: SortField) {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-zinc-600" />;
    }
    return sortAsc ? (
      <ArrowUp className="w-3 h-3 text-amber-400" />
    ) : (
      <ArrowDown className="w-3 h-3 text-amber-400" />
    );
  }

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
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2 transition cursor-pointer"
          >
            <Upload className="w-4 h-4 text-zinc-400" />
            Импорт JSON
          </button>
          <button
            type="button"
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

            <EnspelledSettings value={formEnspelled} onChange={setFormEnspelled} />

            <SubCategorySelector
              category={formCategory}
              isTemplate={isTemplate}
              value={formSubCategory}
              options={taxonomy?.sub_categories?.[formCategory] || []}
              onChange={setFormSubCategory}
            />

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
              className="w-full bg-zinc-100 hover:bg-white text-zinc-950 font-medium py-2 rounded-lg transition mt-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? "Сохранение..." : "Записать в каталог"}
            </button>
          </form>
        </div>

        {/* Таблица предметов и пагинация */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Поиск по названию..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-9 pr-3 py-2 text-xs outline-none text-white"
              />
            </div>

            <select
              value={filterCategory}
              onChange={(e) => {
                setFilterCategory(e.target.value);
                setPage(1);
              }}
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
              onChange={(e) => {
                setFilterRarity(e.target.value);
                setPage(1);
              }}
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
                      {renderSortIcon("name")}
                    </div>
                  </th>

                  <th
                    onClick={() => handleSort("category")}
                    className="p-3 cursor-pointer select-none hover:text-white transition"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Категория</span>
                      {renderSortIcon("category")}
                    </div>
                  </th>

                  <th className="p-3">Свойства</th>

                  <th
                    onClick={() => handleSort("rarity")}
                    className="p-3 cursor-pointer select-none hover:text-white transition"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Редкость</span>
                      {renderSortIcon("rarity")}
                    </div>
                  </th>

                  <th
                    onClick={() => handleSort("base_price")}
                    className="p-3 cursor-pointer select-none hover:text-white transition"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Базовая цена</span>
                      {renderSortIcon("base_price")}
                    </div>
                  </th>

                  <th className="p-3 text-right">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60 font-sans">
                {items.map((item) => (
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
                      {item.is_enspelled && (
                        <span className="text-violet-400 bg-violet-950/40 px-1.5 py-0.5 rounded text-[10px] border border-violet-900/50">
                          Заклинание
                        </span>
                      )}
                      {!item.is_consumable && !item.is_template && !item.is_enspelled && (
                        <span className="text-zinc-600">—</span>
                      )}
                    </td>
                    <td className="p-3">{item.rarity}</td>
                    <td className="p-3 font-mono text-amber-400">{item.base_price} зм</td>
                    <td className="p-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="text-zinc-400 hover:text-white transition p-1 cursor-pointer"
                        title="Редактировать"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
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

            {/* Пагинация */}
            <div className="flex items-center justify-between p-3 border-t border-zinc-800 bg-zinc-900/60 text-xs text-zinc-400 font-sans">
              <span>
                Всего предметов: <strong className="text-zinc-200">{totalCount}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 bg-zinc-950 border border-zinc-800 rounded hover:bg-zinc-800 text-zinc-300 disabled:opacity-30 disabled:pointer-events-none cursor-pointer transition"
                >
                  Назад
                </button>
                <span className="font-mono text-zinc-300 px-2">
                  {page} / {totalPages || 1}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1 bg-zinc-950 border border-zinc-800 rounded hover:bg-zinc-800 text-zinc-300 disabled:opacity-30 disabled:pointer-events-none cursor-pointer transition"
                >
                  Вперед
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Модалка редактирования предмета */}
      {editingItem && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-lg max-h-full overflow-y-auto p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-amber-400" />
                Редактировать: {editingItem.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="text-zinc-500 hover:text-zinc-300 cursor-pointer"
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
                      <option key={c} value={c}>
                        {c}
                      </option>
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
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <SubCategorySelector
                category={editCategory}
                isTemplate={editTemplate}
                value={editSubCategory}
                options={taxonomy?.sub_categories?.[editCategory] || []}
                onChange={setEditSubCategory}
              />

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

              <EnspelledSettings value={editEnspelled} onChange={setEditEnspelled} />

              <div className="flex justify-end gap-2 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-4 py-2 rounded-lg transition cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={editLoading}
                  className="bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold px-4 py-2 rounded-lg transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
