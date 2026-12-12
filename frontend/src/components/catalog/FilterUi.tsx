"use client";

import React, { useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";

/** Набор кнопок с множественным выбором — как панель фильтров генератора встреч. */
export function ChipGroup({
  title,
  options,
  selected,
  onToggle,
  hint,
}: {
  title: string;
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  hint?: string;
}) {
  if (options.length === 0) return null;
  return (
    <div>
      <div className="text-[11px] text-zinc-500 mb-1">
        {title}
        {hint ? <span className="text-zinc-600"> · {hint}</span> : null}
      </div>
      <div className="flex flex-wrap gap-1">
        {options.map((option) => {
          const active = selected.includes(option);
          return (
            <button
              type="button"
              key={option}
              onClick={() => onToggle(option)}
              className={`px-2 py-0.5 rounded-lg text-[11px] border transition cursor-pointer ${
                active
                  ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                  : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:border-zinc-700"
              }`}
            >
              {option}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CheckboxFlag({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer select-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-amber-500"
      />
      {label}
    </label>
  );
}

export function toggleIn(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export type ViewMode = "table" | "cards" | "compact" | "dense";

export const VIEW_MODES: { key: ViewMode; label: string }[] = [
  { key: "table", label: "Таблица" },
  { key: "cards", label: "Карточки" },
  { key: "compact", label: "Компактный список" },
  { key: "dense", label: "Плотный (колонки)" },
];

export function isViewMode(value: string | null): value is ViewMode {
  return VIEW_MODES.some((mode) => mode.key === value);
}

/** Булево значение, которое запоминается в localStorage (читается после монтирования). */
export function usePersistedFlag(key: string, initial: boolean): [boolean, (next: boolean) => void] {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    const saved = window.localStorage.getItem(key);
    if (saved !== null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setValue(saved === "1");
    }
  }, [key]);
  return [
    value,
    (next: boolean) => {
      setValue(next);
      window.localStorage.setItem(key, next ? "1" : "0");
    },
  ];
}

/** Кнопка, скрывающая/показывающая сортировку и фильтры. */
export function FiltersToggle({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={shown}
      title={shown ? "Скрыть сортировку и фильтры" : "Показать сортировку и фильтры"}
      className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs cursor-pointer transition ${
        shown
          ? "bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700"
          : "bg-amber-500/10 border-amber-500/40 text-amber-300"
      }`}
    >
      <SlidersHorizontal className="w-3.5 h-3.5" />
      {shown ? "Скрыть фильтры" : "Фильтры"}
    </button>
  );
}

/** Цвет рамки/текста по редкости для карточек и групп. */
export const RARITY_STYLE: Record<string, string> = {
  Обычный: "text-zinc-300 border-zinc-700",
  Необычный: "text-emerald-300 border-emerald-800",
  Редкий: "text-sky-300 border-sky-800",
  "Очень редкий": "text-violet-300 border-violet-800",
  Легендарный: "text-amber-300 border-amber-700",
};

/** Цвет метки редкости в плотном списке. */
export const RARITY_MARKER: Record<string, string> = {
  Обычный: "bg-zinc-400",
  Необычный: "bg-emerald-500",
  Редкий: "bg-sky-500",
  "Очень редкий": "bg-violet-500",
  Легендарный: "bg-amber-500",
};

/** Выбор группировки: первый вариант — «Без группировки». */
export function GroupSelect<K extends string>({
  value,
  options,
  onChange,
}: {
  value: K;
  options: { key: K; label: string }[];
  onChange: (next: K) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as K)}
      className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs outline-none text-zinc-300 cursor-pointer"
      aria-label="Группировать по"
    >
      {options.map((o) => (
        <option key={o.key} value={o.key}>
          Группировка: {o.label}
        </option>
      ))}
    </select>
  );
}

export function ViewModeSelect({
  value,
  onChange,
}: {
  value: ViewMode;
  onChange: (next: ViewMode) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as ViewMode)}
      className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs outline-none text-zinc-300 cursor-pointer"
      aria-label="Вид отображения"
    >
      {VIEW_MODES.map((mode) => (
        <option key={mode.key} value={mode.key}>
          {mode.label}
        </option>
      ))}
    </select>
  );
}
