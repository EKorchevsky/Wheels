"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { INPUT } from "./shared";

const SEARCH_THRESHOLD = 10;

export default function MultiSelectDropdown({
  placeholder,
  options,
  selected,
  onChange,
  getLabel = (v) => v,
  groups,
}: {
  groups?: { label: string; values: string[] }[];
  placeholder: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  getLabel?: (value: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const showSearch = options.length > SEARCH_THRESHOLD;
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((o) => getLabel(o).toLowerCase().includes(needle));
  }, [options, filter, getLabel]);

  function toggle(value: string) {
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  }

  // Только группы, у которых есть реально существующие опции
  const presentGroups = useMemo(
    () =>
      (groups ?? [])
        .map((g) => ({ label: g.label, values: g.values.filter((v) => options.includes(v)) }))
        .filter((g) => g.values.length > 0),
    [groups, options],
  );

  function toggleGroup(values: string[]) {
    const allSelected = values.every((v) => selected.includes(v));
    onChange(
      allSelected
        ? selected.filter((v) => !values.includes(v))
        : [...selected, ...values.filter((v) => !selected.includes(v))],
    );
  }

  const label =
    selected.length === 0
      ? placeholder
      : selected.length === 1
        ? getLabel(selected[0])
        : `${placeholder.replace(/^Любо[йе] /, "").replace(/^./, (c) => c.toUpperCase())} (${selected.length})`;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen(!open);
          setFilter("");
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={placeholder}
        title={selected.map(getLabel).join(", ") || placeholder}
        className={`${INPUT} flex items-center justify-between gap-2 text-left cursor-pointer ${
          selected.length === 0 ? "text-zinc-400" : ""
        }`}
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
      </button>
      {open && (
        <div className="absolute z-30 mt-1 w-full min-w-48 rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl p-1.5 space-y-1.5">
          {showSearch && (
            <input
              type="text"
              autoFocus
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Поиск..."
              className={INPUT}
            />
          )}
          {selected.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="w-full text-left px-2 py-1 text-[11px] text-amber-400 hover:text-amber-300 cursor-pointer"
            >
              Сбросить ({selected.length})
            </button>
          )}
          {presentGroups.length > 0 && !filter.trim() && (
            <div className="flex flex-wrap gap-1 px-1 pb-1 border-b border-zinc-800">
              {presentGroups.map((g) => {
                const active = g.values.every((v) => selected.includes(v));
                return (
                  <button
                    key={g.label}
                    type="button"
                    onClick={() => toggleGroup(g.values)}
                    title={g.values.map(getLabel).join(", ")}
                    aria-pressed={active}
                    className={`px-2 py-0.5 rounded border text-[11px] cursor-pointer ${
                      active
                        ? "border-amber-500 bg-amber-500/30 text-amber-200"
                        : "border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    {g.label}
                  </button>
                );
              })}
            </div>
          )}
          <ul role="listbox" aria-multiselectable="true" className="max-h-60 overflow-y-auto">
            {visible.map((option) => {
              const checked = selected.includes(option);
              return (
                <li key={option} role="option" aria-selected={checked}>
                  <label className="flex items-center gap-2 px-2 py-1 rounded text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(option)}
                      className="sr-only"
                    />
                    <span
                      className={`w-3.5 h-3.5 shrink-0 rounded border flex items-center justify-center ${
                        checked ? "border-amber-500 bg-amber-500/30" : "border-zinc-600"
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 text-amber-300" />}
                    </span>
                    <span className="truncate">{getLabel(option)}</span>
                  </label>
                </li>
              );
            })}
            {visible.length === 0 && (
              <li className="px-2 py-1 text-xs text-zinc-500">Ничего не найдено</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
