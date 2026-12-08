"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Minus } from "lucide-react";
import FilterChip, {
  altChipState,
  applyChipState,
  chipState,
  FilterChipState,
  groupState,
  nextChipState,
} from "@/components/FilterChip";
import { INPUT } from "./shared";

const SEARCH_THRESHOLD = 10;

export default function MultiSelectDropdown({
  placeholder,
  options,
  selected,
  excluded,
  onChange,
  getLabel = (v) => v,
  groups,
}: {
  groups?: { label: string; values: string[] }[];
  placeholder: string;
  options: string[];
  selected: string[];
  excluded: string[];
  onChange: (selected: string[], excluded: string[]) => void;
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

  function apply(values: string[], state: FilterChipState) {
    onChange(...applyChipState(values, state, selected, excluded));
  }

  // Только группы, у которых есть реально существующие опции
  const presentGroups = useMemo(
    () =>
      (groups ?? [])
        .map((g) => ({ label: g.label, values: g.values.filter((v) => options.includes(v)) }))
        .filter((g) => g.values.length > 0),
    [groups, options],
  );

  const count = selected.length + excluded.length;
  const shown = (v: string) => (excluded.includes(v) ? `− ${getLabel(v)}` : getLabel(v));
  const label =
    count === 0
      ? placeholder
      : count === 1
        ? shown(selected[0] ?? excluded[0])
        : `${placeholder.replace(/^Любо[йе] /, "").replace(/^./, (c) => c.toUpperCase())} (${count})`;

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
        title={[...selected, ...excluded].map(shown).join(", ") || placeholder}
        className={`${INPUT} flex items-center justify-between gap-2 text-left cursor-pointer ${
          count === 0 ? "text-zinc-400" : ""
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
          {count > 0 && (
            <button
              type="button"
              onClick={() => onChange([], [])}
              className="w-full text-left px-2 py-1 text-[11px] text-amber-400 hover:text-amber-300 cursor-pointer"
            >
              Сбросить ({count})
            </button>
          )}
          {presentGroups.length > 0 && !filter.trim() && (
            <div className="flex flex-wrap gap-1 px-1 pb-1 border-b border-zinc-800">
              {presentGroups.map((g) => (
                <FilterChip
                  key={g.label}
                  state={groupState(g.values, selected, excluded)}
                  onChange={(state) => apply(g.values, state)}
                  title={g.values.map(getLabel).join(", ")}
                  className="px-2 py-0.5 rounded text-[11px]"
                  includeClassName="border-amber-500 bg-amber-500/30 text-amber-200"
                  noneClassName="border-zinc-700 text-zinc-300 hover:bg-zinc-800"
                >
                  {g.label}
                </FilterChip>
              ))}
            </div>
          )}
          <ul className="max-h-60 overflow-y-auto">
            {visible.map((option) => {
              const state = chipState(option, selected, excluded);
              return (
                <li key={option}>
                  <button
                    type="button"
                    aria-pressed={state === "exclude" ? "mixed" : state === "include"}
                    onClick={() => apply([option], nextChipState(state))}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      apply([option], altChipState(state));
                    }}
                    className={`w-full flex items-center gap-2 px-2 py-1 rounded text-left text-xs cursor-pointer ${
                      state === "exclude" ? "bg-red-500/20 text-red-200" : "text-zinc-200 hover:bg-zinc-800"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-3.5 h-3.5 shrink-0 rounded border flex items-center justify-center ${
                        state === "include"
                          ? "border-amber-500 bg-amber-500/30"
                          : state === "exclude"
                            ? "border-red-500/60 bg-red-500/20"
                            : "border-zinc-600"
                      }`}
                    >
                      {state === "include" && <Check className="w-3 h-3 text-amber-300" />}
                      {state === "exclude" && <Minus className="w-3 h-3 text-red-200" />}
                    </span>
                    {state === "exclude" && <span className="sr-only">исключено: </span>}
                    <span className={`truncate ${state === "exclude" ? "line-through" : ""}`}>
                      {getLabel(option)}
                    </span>
                  </button>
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
