"use client";

import React, { useRef, useState } from "react";
import { Download, Upload, X } from "lucide-react";
import { itemsToRefs, resolveItemRefs, type ItemRef } from "@/lib/api";
import CatalogResults from "@/components/CatalogResults";
import { BaseShelfEntry, CatalogItem, Shop, ShopSettings } from "@/types";

interface ShopSettingsModalProps {
  /** null — создание новой лавки */
  shop: Shop | null;
  categories: string[];
  busy: boolean;
  onSave: (settings: ShopSettings) => void;
  onClose: () => void;
}

const INPUT = "w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-white outline-none";
const QTY_INPUT = "w-16 text-center bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-white outline-none";
const MULTIPLIERS = [0.5, 0.8, 0.9, 1.0, 1.2, 1.5, 2.0];
// Держать в согласии с DEFAULT_RARITY_WEIGHTS в backend/services.py
const DEFAULT_RARITY_WEIGHTS: Record<string, number> = {
  "Обычный": 2000,
  "Необычный": 400,
  "Редкий": 40,
  "Очень редкий": 4,
  "Легендарный": 1,
};
const RARITIES = Object.keys(DEFAULT_RARITY_WEIGHTS);

function toInputs(weights: Record<string, number>): Record<string, string> {
  return Object.fromEntries(RARITIES.map((r) => [r, String(weights[r] ?? 0)]));
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-zinc-400 space-y-1">
      <span className="block">{label}</span>
      {children}
    </label>
  );
}

function ItemChips({
  title,
  hint,
  ids,
  nameOf,
  onRemove,
  onExport,
  onImport,
}: {
  title: string;
  hint: string;
  ids: number[];
  nameOf: (id: number) => string;
  onRemove: (id: number) => void;
  onExport?: () => void;
  onImport?: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2 text-zinc-300 font-medium">
        <span className="flex-1">
          {title} ({ids.length})
        </span>
        {onImport && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) onImport(file);
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1 text-zinc-400 hover:text-zinc-200 font-normal cursor-pointer"
              title="Добавить предметы из JSON-файла к списку"
            >
              <Upload className="w-3.5 h-3.5" /> Импорт
            </button>
          </>
        )}
        {onExport && (
          <button
            type="button"
            onClick={onExport}
            disabled={ids.length === 0}
            className="flex items-center gap-1 text-zinc-400 hover:text-zinc-200 font-normal cursor-pointer disabled:opacity-30"
            title="Скачать список в JSON"
          >
            <Download className="w-3.5 h-3.5" /> Экспорт
          </button>
        )}
      </div>
      <div className="text-zinc-500">{hint}</div>
      <div className="flex flex-wrap gap-1.5">
        {ids.map((id) => (
          <button
            type="button"
            key={id}
            onClick={() => onRemove(id)}
            className="flex items-center gap-1 border border-zinc-700 rounded px-2 py-1 text-zinc-200 hover:border-red-800 cursor-pointer"
            title="Убрать из списка"
          >
            {nameOf(id)}
            <X className="w-3 h-3" />
          </button>
        ))}
      </div>
    </div>
  );
}

export default function ShopSettingsModal({
  shop,
  categories,
  busy,
  onSave,
  onClose,
}: ShopSettingsModalProps) {
  const [name, setName] = useState(shop?.name ?? "");
  const [city, setCity] = useState(shop?.city ?? "Глубоководье");
  const [slots, setSlots] = useState(String(shop?.total_slots ?? 12));
  const [ratio, setRatio] = useState(String(shop?.consumable_ratio ?? 30));
  const [interval, setSupplyInterval] = useState(String(shop?.supply_interval_days ?? 7));
  const [multiplier, setMultiplier] = useState(shop?.price_multiplier ?? 1.0);
  const [allowed, setAllowed] = useState<string[]>(shop?.allowed_categories ?? categories);
  const [blacklist, setBlacklist] = useState<number[]>(shop?.blacklisted_items ?? []);
  const [whitelist, setWhitelist] = useState<number[]>(shop?.whitelist ?? []);
  const [baseShelf, setBaseShelf] = useState<BaseShelfEntry[]>(shop?.base_shelf ?? []);
  const [priceLimit, setPriceLimit] = useState(shop?.price_limit?.toString() ?? "");
  const [speed, setSpeed] = useState(String(shop?.order_speed_multiplier ?? 1.0));
  // null — лавка пользуется стандартными весами
  const [weights, setWeights] = useState(() =>
    shop?.rarity_weights ? toInputs(shop.rarity_weights) : null,
  );
  const [search, setSearch] = useState("");
  const [names, setNames] = useState<Record<number, string>>(() =>
    Object.fromEntries((shop?.referenced_items ?? []).map((i) => [i.id, i.name])),
  );

  const nameOf = (id: number) => names[id] ?? `#${id}`;
  const multiplierOptions = Array.from(new Set([...MULTIPLIERS, multiplier])).sort((a, b) => a - b);

  const shownWeights = weights ?? toInputs(DEFAULT_RARITY_WEIGHTS);
  const weightSum = RARITIES.reduce((sum, r) => sum + (Number(shownWeights[r]) || 0), 0);

  function percentOf(rarity: string) {
    // При нулевой сумме действуют стандартные веса
    const total = weightSum > 0 ? weightSum : Object.values(DEFAULT_RARITY_WEIGHTS).reduce((a, b) => a + b, 0);
    const value = weightSum > 0 ? Number(shownWeights[rarity]) || 0 : DEFAULT_RARITY_WEIGHTS[rarity];
    return `${Number(((value / total) * 100).toFixed(2))}%`;
  }

  const [listNote, setListNote] = useState<string | null>(null);

  async function exportList(kind: "blacklist" | "whitelist", ids: number[]) {
    try {
      const refs = await itemsToRefs(ids);
      const blob = new Blob([JSON.stringify({ kind, items: refs }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${kind}-${(name || "shop").replace(/[^\p{L}\p{N}_-]+/gu, "_")}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setListNote(null);
    } catch (err) {
      setListNote(err instanceof Error ? err.message : "Ошибка экспорта");
    }
  }

  async function importList(file: File, setList: React.Dispatch<React.SetStateAction<number[]>>) {
    try {
      const data = JSON.parse(await file.text());
      const refs: ItemRef[] = (Array.isArray(data) ? data : data?.items ?? [])
        .map((x: unknown) => (typeof x === "string" ? { name: x } : x))
        .filter((x: ItemRef) => x && typeof x.name === "string");
      if (refs.length === 0) throw new Error("В файле нет предметов");
      const { found, missing } = await resolveItemRefs(refs);
      setNames((prev) => ({ ...prev, ...Object.fromEntries(found.map((i) => [i.id, i.name])) }));
      setList((prev) => {
        const next = new Set(prev);
        found.forEach((i) => next.add(i.id));
        return Array.from(next);
      });
      setListNote(
        `Импорт: добавлено ${found.length}` +
          (missing.length ? `, не найдено в каталоге: ${missing.length} (${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""})` : ""),
      );
    } catch (err) {
      setListNote(err instanceof Error ? err.message : "Не удалось прочитать файл");
    }
  }

  function remember(item: CatalogItem) {
    setNames((prev) => ({ ...prev, [item.id]: item.name }));
  }

  function updateEntry(itemId: number, patch: Partial<BaseShelfEntry>) {
    setBaseShelf((prev) => prev.map((e) => (e.item_id === itemId ? { ...e, ...patch } : e)));
  }

  function toggleCategory(cat: string) {
    setAllowed((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (allowed.length === 0) {
      alert("Выберите хотя бы одну разрешенную категорию товаров!");
      return;
    }
    // Лавку без ограничения по категориям не сужаем, пока отмечены все
    const unrestricted =
      shop !== null && shop.allowed_categories === null && categories.every((c) => allowed.includes(c));
    onSave({
      name,
      city,
      total_slots: Number(slots),
      consumable_ratio: Number(ratio),
      supply_interval_days: Number(interval),
      price_multiplier: multiplier,
      allowed_categories: unrestricted ? null : allowed,
      blacklisted_items: blacklist,
      whitelist,
      base_shelf: baseShelf,
      price_limit: priceLimit.trim() === "" ? null : Number(priceLimit),
      order_speed_multiplier: Number(speed),
      rarity_weights:
        weights && Object.fromEntries(RARITIES.map((r) => [r, Number(weights[r]) || 0])),
    });
  }

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <form
        onSubmit={handleSubmit}
        className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl text-xs"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <h3 className="text-base font-semibold text-white">
            {shop ? `Настройки лавки: ${shop.name}` : "Создание новой лавки"}
          </h3>
          <button type="button" onClick={onClose} className="text-zinc-500 hover:text-zinc-300 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Название лавки">
            <input
              type="text"
              required
              placeholder="Клинок и Свиток"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={INPUT}
            />
          </Field>
          <Field label="Город / Локация">
            <input type="text" required value={city} onChange={(e) => setCity(e.target.value)} className={INPUT} />
          </Field>
          <Field label="Всего полок (слотов)">
            <input
              type="number"
              min="1"
              max="100"
              required
              value={slots}
              onChange={(e) => setSlots(e.target.value)}
              className={INPUT}
            />
          </Field>
          <Field label="Расходники (% от полок)">
            <input
              type="number"
              min="0"
              max="100"
              required
              value={ratio}
              onChange={(e) => setRatio(e.target.value)}
              className={INPUT}
            />
          </Field>
          <Field label="Интервал каравана (дней)">
            <input
              type="number"
              min="1"
              max="365"
              required
              value={interval}
              onChange={(e) => setSupplyInterval(e.target.value)}
              className={INPUT}
            />
          </Field>
          <Field label="Наценка">
            <select
              value={multiplier}
              onChange={(e) => setMultiplier(Number(e.target.value))}
              className={`${INPUT} cursor-pointer`}
            >
              {multiplierOptions.map((m) => (
                <option key={m} value={m}>
                  {m}x
                </option>
              ))}
            </select>
          </Field>
          <Field label="Потолок цены, зм">
            <input
              type="number"
              min="0"
              max="1000000"
              step="any"
              placeholder="Без ограничения"
              value={priceLimit}
              onChange={(e) => setPriceLimit(e.target.value)}
              className={INPUT}
            />
          </Field>
          <Field label="Множитель срока спецзаказов">
            <input
              type="number"
              min="0.1"
              max="10"
              step="any"
              required
              value={speed}
              onChange={(e) => setSpeed(e.target.value)}
              className={INPUT}
            />
          </Field>
        </div>

        <div className="space-y-1.5">
          <div className="text-zinc-300 font-medium">Ассортимент лавки (категории)</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {categories.map((cat) => {
              const active = allowed.includes(cat);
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

        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="text-zinc-300 font-medium">Шансы редкостей каравана</div>
            {weights === null && <span className="text-zinc-500">По умолчанию</span>}
            <button
              type="button"
              disabled={weights === null}
              onClick={() => setWeights(null)}
              className="ml-auto text-sky-400 hover:text-sky-300 cursor-pointer disabled:opacity-30"
            >
              Сбросить
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
            {RARITIES.map((rarity) => (
              <Field key={rarity} label={rarity}>
                <input
                  type="number"
                  min="0"
                  max="1000000"
                  step="any"
                  value={shownWeights[rarity]}
                  onChange={(e) => setWeights({ ...shownWeights, [rarity]: e.target.value })}
                  className={INPUT}
                />
                <span className="block text-zinc-500">{percentOf(rarity)}</span>
              </Field>
            ))}
          </div>
          {weightSum === 0 && (
            <div className="text-amber-300">Все веса нулевые: будут действовать стандартные.</div>
          )}
          <div className="text-zinc-500">Редкость с весом 0 караван не привозит.</div>
        </div>

        <div className="space-y-1.5">
          <div className="text-zinc-300 font-medium">Базовая полка (всегда в наличии)</div>
          {baseShelf.length === 0 && <div className="text-zinc-600">Пусто</div>}
          {baseShelf.map((entry) => (
            <div key={entry.item_id} className="flex items-center gap-2">
              <span className="flex-1 text-zinc-200 truncate">{nameOf(entry.item_id)}</span>
              <input
                type="number"
                min="1"
                max="10000"
                required
                title="Минимум"
                value={entry.min_qty || ""}
                onChange={(e) => updateEntry(entry.item_id, { min_qty: Number(e.target.value) })}
                className={QTY_INPUT}
              />
              <span className="text-zinc-600">–</span>
              <input
                type="number"
                min={Math.max(1, entry.min_qty)}
                max="10000"
                required
                title="Максимум"
                value={entry.max_qty || ""}
                onChange={(e) => updateEntry(entry.item_id, { max_qty: Number(e.target.value) })}
                className={QTY_INPUT}
              />
              <button
                type="button"
                onClick={() => setBaseShelf((prev) => prev.filter((x) => x.item_id !== entry.item_id))}
                className="text-zinc-500 hover:text-red-400 cursor-pointer"
                title="Убрать с базовой полки"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>

        <ItemChips
          title="Белый список"
          hint="Если не пуст, караван берёт случайные товары только из него (с учётом категорий, чёрного списка и потолка цены)."
          ids={whitelist}
          nameOf={nameOf}
          onRemove={(id) => setWhitelist((prev) => prev.filter((x) => x !== id))}
          onExport={() => exportList("whitelist", whitelist)}
          onImport={(f) => importList(f, setWhitelist)}
        />
        <ItemChips
          title="Чёрный список"
          hint="Эти предметы караван в лавку не привозит."
          ids={blacklist}
          nameOf={nameOf}
          onRemove={(id) => setBlacklist((prev) => prev.filter((x) => x !== id))}
          onExport={() => exportList("blacklist", blacklist)}
          onImport={(f) => importList(f, setBlacklist)}
        />
        {listNote && <div className="text-amber-400">{listNote}</div>}

        <div className="space-y-1.5">
          <input
            type="text"
            placeholder="Поиск по каталогу: добавить на полку или в список..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
            className={INPUT}
          />
          <div className="max-h-40 overflow-y-auto space-y-1">
            <CatalogResults search={search} emptyText="Ничего не найдено">
              {(results) => results.map((ci) => (
                <div key={ci.id} className="flex items-center gap-2 border border-zinc-800 rounded px-2 py-1">
                  <span className="flex-1 text-zinc-300 truncate">
                    {ci.name} ({ci.rarity}) — {ci.base_price} зм
                  </span>
                  <button
                    type="button"
                    disabled={baseShelf.some((e) => e.item_id === ci.id)}
                    onClick={() => {
                      remember(ci);
                      setBaseShelf((prev) => [...prev, { item_id: ci.id, min_qty: 1, max_qty: 1 }]);
                    }}
                    className="text-sky-400 hover:text-sky-300 cursor-pointer disabled:opacity-30"
                  >
                    + полка
                  </button>
                  <button
                    type="button"
                    disabled={whitelist.includes(ci.id)}
                    onClick={() => {
                      remember(ci);
                      setWhitelist((prev) => [...prev, ci.id]);
                    }}
                    className="text-emerald-400 hover:text-emerald-300 cursor-pointer disabled:opacity-30"
                  >
                    + белый
                  </button>
                  <button
                    type="button"
                    disabled={blacklist.includes(ci.id)}
                    onClick={() => {
                      remember(ci);
                      setBlacklist((prev) => [...prev, ci.id]);
                    }}
                    className="text-red-400 hover:text-red-300 cursor-pointer disabled:opacity-30"
                  >
                    + чёрный
                  </button>
                </div>
              ))}
            </CatalogResults>
          </div>
        </div>

        <div className="pt-3 border-t border-zinc-800 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg cursor-pointer">
            Отмена
          </button>
          <button type="submit" disabled={busy} className="px-5 py-2 bg-zinc-100 hover:bg-white text-zinc-950 font-medium rounded-lg cursor-pointer disabled:opacity-40">
            {shop ? "Сохранить" : "Сгенерировать лавку"}
          </button>
        </div>
      </form>
    </div>
  );
}
