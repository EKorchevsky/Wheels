"use client";

import { useSyncExternalStore } from "react";

export type SourcePreset = { id: string; name: string; include: string[]; exclude: string[] };

const KEY = "wheels_custom_source_presets_v1";
// storage приходит только в другие вкладки, поэтому в своей оповещаем собственным событием
const EVENT = "wheels:source-presets";
const EMPTY: SourcePreset[] = [];

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");

function isPreset(v: unknown): v is SourcePreset {
  const p = v as Partial<SourcePreset> | null;
  return (
    typeof p?.id === "string" && typeof p.name === "string" && isStrings(p.include) && isStrings(p.exclude)
  );
}

// Снимок кэшируется по сырой строке: useSyncExternalStore требует стабильной ссылки
let cachedRaw: string | null = null;
let cached: SourcePreset[] = EMPTY;

function read(): SourcePreset[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === cachedRaw) return cached;
    cachedRaw = raw;
    const data: unknown = raw ? JSON.parse(raw) : [];
    cached = Array.isArray(data) ? data.filter(isPreset) : EMPTY;
  } catch {
    // Хранилище недоступно или в нём не JSON
    cached = EMPTY;
  }
  return cached;
}

function write(presets: SourcePreset[]): boolean {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(presets));
  } catch {
    return false;
  }
  window.dispatchEvent(new CustomEvent(EVENT));
  return true;
}

function subscribe(notify: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) notify();
  };
  window.addEventListener(EVENT, notify);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, notify);
    window.removeEventListener("storage", onStorage);
  };
}

/** Одноимённый пресет (без учёта регистра) обновляется. false — не сохранено. */
function addPreset(name: string, include: string[], exclude: string[]): boolean {
  const title = name.trim();
  if (!title || include.length + exclude.length === 0) return false;
  const presets = read();
  const same = presets.find((p) => p.name.toLowerCase() === title.toLowerCase());
  const next: SourcePreset = {
    id: same?.id ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: title,
    include: [...include],
    exclude: [...exclude],
  };
  return write(same ? presets.map((p) => (p === same ? next : p)) : [...presets, next]);
}

function deletePreset(id: string): void {
  write(read().filter((p) => p.id !== id));
}

export function useSourcePresets() {
  const presets = useSyncExternalStore(subscribe, read, () => EMPTY);
  return { presets, addPreset, deletePreset };
}
