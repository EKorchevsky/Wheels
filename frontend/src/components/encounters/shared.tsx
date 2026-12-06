"use client";

import React, { useEffect, useRef, useState } from "react";
import { fetchMonsterFilters, fetchMonsters } from "@/lib/encounterApi";
import { MonsterFilters, MonsterQuery, MonsterShort, TableType } from "@/types/encounters";

export const INPUT =
  "w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 outline-none focus:border-zinc-600 disabled:opacity-40";
export const BTN =
  "bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-default";
export const BTN_PRIMARY =
  "bg-zinc-100 hover:bg-white text-zinc-950 px-4 py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-default";
export const BTN_ICON =
  "p-1.5 rounded-lg border border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:text-zinc-100 hover:border-zinc-600 transition cursor-pointer disabled:opacity-40 disabled:cursor-default";
export const CARD = "bg-zinc-900 border border-zinc-800 rounded-xl p-4";

export const TABLE_TYPE_LABELS: Record<TableType, string> = {
  hexcrawl_2d6: "Гекскроул 2d6",
  region_d100: "Регион d100",
  region_d20: "Регион d20",
  single: "Одиночная сцена",
};

export const DIFFICULTY_LABELS: Record<string, string> = {
  none: "Нет врагов",
  low: "Низкая",
  moderate: "Средняя",
  high: "Высокая",
  beyond_high: "Выше высокой",
};

const DIFFICULTY_COLORS: Record<string, string> = {
  none: "text-zinc-400 border-zinc-800 bg-zinc-900/60",
  low: "text-emerald-400 border-emerald-800/50 bg-emerald-950/20",
  moderate: "text-amber-400 border-amber-800/50 bg-amber-950/20",
  high: "text-orange-400 border-orange-800/50 bg-orange-950/20",
  beyond_high: "text-red-400 border-red-800/60 bg-red-950/30",
};

export function DifficultyBadge({ value }: { value: string }) {
  return (
    <span
      className={`text-[11px] px-1.5 py-0.5 rounded border whitespace-nowrap ${
        DIFFICULTY_COLORS[value] ?? DIFFICULTY_COLORS.none
      }`}
    >
      {DIFFICULTY_LABELS[value] ?? value}
    </span>
  );
}

const BIOMES: Record<string, string> = {
  arctic: "Арктика",
  coastal: "Побережье",
  desert: "Пустыня",
  forest: "Лес",
  grassland: "Луга",
  hill: "Холмы",
  mountain: "Горы",
  swamp: "Болото",
  underdark: "Подземье",
  underwater: "Под водой",
  urban: "Город",
};

export function biomeLabel(value: string): string {
  return BIOMES[value] ?? value;
}

/** Основные биомы плюс те, что есть в импортированных данных. */
export function biomeOptions(filters: MonsterFilters | null, current?: string | null): string[] {
  const extra = [...(filters?.environments ?? []), ...(current ? [current] : [])];
  return Array.from(new Set([...Object.keys(BIOMES), ...extra])).filter((v) => v !== "any");
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Неизвестная ошибка";
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div role="alert" className="p-3 bg-red-950/40 border border-red-800 text-red-300 rounded-xl text-xs">
      {message}
    </div>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Один изменяющий запрос за раз; ref отсекает двойной клик до перерисовки. */
export function useActionLock() {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  async function run(action: () => Promise<void>, onError: (message: string) => void) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
    } catch (err: unknown) {
      onError(errorMessage(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return { busy, run };
}

export type ActionLock = ReturnType<typeof useActionLock>;

export function useMonsterFilters(version: number): MonsterFilters | null {
  const [filters, setFilters] = useState<MonsterFilters | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchMonsterFilters()
      .then((data) => {
        if (!cancelled) setFilters(data);
      })
      .catch((err: unknown) => console.error("Ошибка загрузки фильтров:", err));
    return () => {
      cancelled = true;
    };
  }, [version]);
  return filters;
}

const PAGE_SIZE = 30;

interface SearchResult {
  key: string;
  items: MonsterShort[];
  total: number;
  error: string | null;
}

/** Поиск по бестиарию с паузой ввода и подгрузкой по 30; запоздавшие ответы отбрасываются. */
export function useMonsterSearch(query: MonsterQuery, version = 0) {
  const queryJson = JSON.stringify(query);
  const key = `${version}:${queryJson}`;
  const [result, setResult] = useState<SearchResult | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchMonsters({ ...(JSON.parse(queryJson) as MonsterQuery), limit: PAGE_SIZE, offset: 0 })
        .then((data) => {
          if (!cancelled) setResult({ key, items: data.items, total: data.total, error: null });
        })
        .catch((err: unknown) => {
          if (!cancelled) setResult({ key, items: [], total: 0, error: errorMessage(err) });
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, queryJson]);

  async function loadMore() {
    if (!result || result.key !== key || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const data = await fetchMonsters({ ...query, limit: PAGE_SIZE, offset: result.items.length });
      setResult((prev) =>
        prev && prev.key === key
          ? { key, items: [...prev.items, ...data.items], total: data.total, error: null }
          : prev,
      );
    } catch (err: unknown) {
      setResult((prev) => (prev && prev.key === key ? { ...prev, error: errorMessage(err) } : prev));
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }

  const current = result && result.key === key ? result : null;
  return {
    loading: current === null,
    items: current?.items ?? [],
    total: current?.total ?? 0,
    error: current?.error ?? null,
    hasMore: current !== null && current.items.length < current.total,
    loadingMore,
    loadMore,
  };
}
