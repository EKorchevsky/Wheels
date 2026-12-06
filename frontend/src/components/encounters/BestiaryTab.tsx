"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Upload } from "lucide-react";
import { importMonsters } from "@/lib/encounterApi";
import { ExtendedFilters, ImportResult, MonsterQuery } from "@/types/encounters";
import StatblockModal from "./StatblockModal";
import {
  biomeLabel,
  clearExtended,
  countSelected,
  EXT_BOOL_KEYS,
  EXT_BOOL_LABELS,
  EXT_LIST_KEYS,
  ExtChips,
  TriState,
  BTN,
  BTN_PRIMARY,
  CARD,
  Checkbox,
  ErrorBox,
  INPUT,
  useActionLock,
  useMonsterSearch,
  useMonsterFilters,
} from "./shared";

const CR_OPTIONS: [string, number][] = [
  ["0", 0], ["1/8", 0.125], ["1/4", 0.25], ["1/2", 0.5],
  ...Array.from({ length: 30 }, (_, i): [string, number] => [String(i + 1), i + 1]),
];

function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
    reader.readAsText(file);
  });
}

function ImportPanel({ onImported }: { onImported: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useActionLock();

  function handleImport() {
    if (!file) return;
    setError(null);
    setReport(null);
    run(async () => {
      let payload: unknown;
      try {
        // BOM ломает JSON.parse
        payload = JSON.parse((await readText(file)).replace(/^﻿/, ""));
      } catch (err) {
        throw new Error(`Файл не является корректным JSON: ${(err as Error).message}`);
      }
      setReport(await importMonsters(payload));
      onImported();
    }, setError);
  }

  return (
    <div className={`${CARD} space-y-3`}>
      <h2 className="text-sm font-semibold flex items-center gap-2">
        <Upload className="w-4 h-4 text-zinc-400" />
        Импорт бестиария (JSON 5e.tools)
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setReport(null);
            setError(null);
          }}
          className="text-xs text-zinc-400 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-800 file:text-zinc-200 file:px-3 file:py-1.5 file:cursor-pointer"
        />
        <button type="button" onClick={handleImport} disabled={!file || busy} className={BTN_PRIMARY}>
          {busy ? "Импорт..." : "Импортировать"}
        </button>
      </div>
      {error && <ErrorBox message={error} />}
      {report && (
        <div className="text-xs space-y-2">
          <p className="text-zinc-300">
            Добавлено: <strong className="text-emerald-400">{report.imported}</strong> · обновлено:{" "}
            <strong className="text-blue-400">{report.updated}</strong> · пропущено:{" "}
            <strong className="text-amber-400">{report.skipped}</strong>
          </p>
          {report.errors.length > 0 && (
            <ul className="max-h-32 overflow-y-auto text-red-300 space-y-0.5">
              {report.errors.map((message, i) => (
                <li key={i}>{message}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export default function BestiaryTab({
  version,
  onImported,
}: {
  version: number;
  onImported: () => void;
}) {
  const [query, setQuery] = useState<MonsterQuery>({});
  const [openId, setOpenId] = useState<number | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const filters = useMonsterFilters(version);
  const { items, total, loading, error, hasMore, loadingMore, loadMore } = useMonsterSearch(
    query,
    version,
  );

  // Любое изменение фильтров меняет ключ запроса: useMonsterSearch начинает с offset = 0
  // и отбрасывает ответы по прежнему запросу
  function patch(change: MonsterQuery) {
    setQuery((prev) => ({ ...prev, ...change }));
  }
  const advancedCount = countSelected(query as ExtendedFilters, [...EXT_LIST_KEYS, ...EXT_BOOL_KEYS]);

  const selects: [keyof MonsterQuery, string, string[], (v: string) => string][] = [
    ["creature_type", "Любой тип", filters?.creature_types ?? [], (v) => v],
    ["environment", "Любой биом", filters?.environments ?? [], biomeLabel],
    ["source", "Любой источник", filters?.sources ?? [], (v) => v],
    ["tag", "Любой тег", filters?.tags ?? [], (v) => v],
  ];
  const flags: ["is_legendary" | "has_spellcasting" | "can_fly", string][] = [
    ["is_legendary", "Легендарные"],
    ["has_spellcasting", "Заклинатели"],
    ["can_fly", "Летающие"],
  ];

  return (
    <div className="space-y-4">
      <ImportPanel onImported={onImported} />

      <div className={`${CARD} space-y-3`}>
        <input
          type="text"
          placeholder="Поиск по имени..."
          value={query.search ?? ""}
          onChange={(e) => patch({ search: e.target.value || undefined })}
          className={INPUT}
        />
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
          {(["cr_min", "cr_max"] as const).map((key) => (
            <select
              key={key}
              value={query[key] ?? ""}
              onChange={(e) =>
                patch({ [key]: e.target.value === "" ? undefined : Number(e.target.value) })
              }
              className={INPUT}
              aria-label={key === "cr_min" ? "CR от" : "CR до"}
            >
              <option value="">{key === "cr_min" ? "CR от" : "CR до"}</option>
              {CR_OPTIONS.map(([label, value]) => (
                <option key={label} value={value}>
                  {key === "cr_min" ? "от" : "до"} {label}
                </option>
              ))}
            </select>
          ))}
          {selects.map(([key, placeholder, options, label]) => (
            <select
              key={key}
              value={String(query[key] ?? "")}
              onChange={(e) => patch({ [key]: e.target.value || undefined })}
              className={INPUT}
              aria-label={placeholder}
            >
              <option value="">{placeholder}</option>
              {options.map((option) => (
                <option key={option} value={option}>
                  {label(option)}
                </option>
              ))}
            </select>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {flags.map(([key, label]) => (
            <Checkbox
              key={key}
              label={label}
              checked={query[key] === true}
              onChange={(value) => patch({ [key]: value || undefined })}
            />
          ))}
          <button
            type="button"
            onClick={() => setAdvancedOpen(!advancedOpen)}
            aria-expanded={advancedOpen}
            className={BTN}
          >
            {advancedOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            Расширенные фильтры{advancedCount > 0 && ` (${advancedCount})`}
          </button>
          <button type="button" onClick={() => setQuery({})} className={`${BTN} ml-auto`}>
            Сбросить фильтры
          </button>
        </div>
        {advancedOpen && (
          <div className="space-y-3 border-t border-zinc-800 pt-3">
            {EXT_LIST_KEYS.map((field) => (
              <ExtChips key={field} field={field} values={query} filters={filters} onChange={patch} />
            ))}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {EXT_BOOL_KEYS.map((key) => (
                <TriState
                  key={key}
                  label={EXT_BOOL_LABELS[key]}
                  value={query[key]}
                  onChange={(value) => patch({ [key]: value })}
                />
              ))}
            </div>
            <button type="button" onClick={() => patch(clearExtended())} className={BTN}>
              Сбросить расширенные
            </button>
          </div>
        )}
      </div>

      {error && <ErrorBox message={error} />}
      <p className="text-xs text-zinc-500">
        {loading ? "Загрузка..." : `Показано ${items.length} из ${total}`}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {items.map((monster) => (
          <button
            type="button"
            key={monster.id}
            onClick={() => setOpenId(monster.id)}
            className="text-left p-3 rounded-xl border border-zinc-800 bg-zinc-900/60 hover:border-zinc-600 transition cursor-pointer space-y-1"
          >
            <div className="flex justify-between gap-2">
              <span className="font-semibold text-sm text-white">{monster.name}</span>
              <span className="text-xs font-mono text-amber-400 shrink-0">CR {monster.cr}</span>
            </div>
            <div className="text-xs text-zinc-400">
              {monster.size} · {monster.creature_type} · {monster.xp} XP
            </div>
            <div className="text-[11px] text-zinc-500">
              КД {monster.ac ?? "—"} · хиты {monster.hp_avg ?? "—"} · {monster.source}
              {monster.is_legendary && " · легендарный"}
              {monster.can_fly && " · полёт"}
              {monster.has_spellcasting && " · заклинания"}
            </div>
          </button>
        ))}
      </div>

      {!loading && !error && items.length === 0 && (
        <div className="p-12 text-center border border-dashed border-zinc-800 rounded-xl text-zinc-500 text-sm">
          Монстры не найдены. Если бестиарий пуст, импортируйте JSON.
        </div>
      )}
      {hasMore && (
        <button type="button" onClick={loadMore} disabled={loadingMore} className={`${BTN} w-full`}>
          {loadingMore ? "Загрузка..." : "Показать ещё"}
        </button>
      )}

      {openId !== null && (
        <StatblockModal key={openId} monsterId={openId} onClose={() => setOpenId(null)} />
      )}
    </div>
  );
}
