"use client";

import { formatSourceTooltip } from "@/lib/dndSources";
import React, { useState } from "react";
import { ChevronDown, ChevronRight, Plus, Trash2, Upload } from "lucide-react";
import { importMonsters } from "@/lib/encounterApi";
import TransferButtons from "@/components/TransferButtons";
import { ExtendedFilters, ImportResult, MonsterQuery, MonsterSortBy } from "@/types/encounters";
import StatblockModal from "./StatblockModal";
import CreateMonsterModal from "./CreateMonsterModal";
import DeleteMonsterModal from "./DeleteMonsterModal";
import MultiSelectDropdown from "./MultiSelectDropdown";

type MultiKey = "creature_type" | "environment" | "tag";
type ExcludeKey = "exclude_types" | "exclude_environments" | "exclude_tags";

import {
  biomeLabel,
  clearExtended,
  countSelected,
  EXT_BOOL_KEYS,
  EXT_BOOL_LABELS,
  EXT_LIST_KEYS,
  ExtChips,
  SourcesFilter,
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
  withExcludeKeys,
} from "./shared";

// Быстрые группы планарных биомов (учитываются только реально существующие опции)
const BIOME_GROUPS = [
  {
    label: "Все Lower-планы",
    values: ["planar, lower", "planar, abyss", "planar, nine hells", "planar, gehenna", "planar, acheron", "planar, limbo"],
  },
  { label: "Все Upper-планы", values: ["planar, upper", "planar, beastlands"] },
  {
    label: "Стихии",
    values: ["planar, elemental", "planar, air", "planar, earth", "planar, fire", "planar, water", "planar, elemental chaos"],
  },
  {
    label: "Переходные/другие планы",
    values: ["planar, astral", "planar, ethereal", "planar, feywild", "planar, shadowfell", "planar, emerald dream", "planar, twisting nether"],
  },
];

const CR_OPTIONS: [string, number][] = [
  ["0", 0], ["1/8", 0.125], ["1/4", 0.25], ["1/2", 0.5],
  ...Array.from({ length: 30 }, (_, i): [string, number] => [String(i + 1), i + 1]),
];

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} КБ` : `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}

function ImportPanel({ onImported }: { onImported: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [report, setReport] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useActionLock();

  function addFiles(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list).filter((f) => f.name.toLowerCase().endsWith(".json"));
    setFiles((prev) => {
      const keys = new Set(prev.map((f) => `${f.name}:${f.size}:${f.lastModified}`));
      return [...prev, ...incoming.filter((f) => !keys.has(`${f.name}:${f.size}:${f.lastModified}`))];
    });
    setReport(null);
    setError(null);
  }

  function handleImport() {
    if (files.length === 0) return;
    setError(null);
    setReport(null);
    run(async () => {
      setReport(await importMonsters(files));
      setFiles([]);
      onImported();
    }, setError);
  }

  return (
    <div
      className={`${CARD} space-y-3 ${dragOver ? "border-amber-500" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (!busy) addFiles(e.dataTransfer.files);
      }}
    >
      <h2 className="text-sm font-semibold flex items-center gap-2">
        <Upload className="w-4 h-4 text-zinc-400" />
        Импорт бестиария (JSON 5e.tools, можно несколько файлов или перетащить сюда)
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept=".json,application/json"
          multiple
          disabled={busy}
          value=""
          onChange={(e) => addFiles(e.target.files)}
          className="text-xs text-zinc-400 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-800 file:text-zinc-200 file:px-3 file:py-1.5 file:cursor-pointer"
        />
        <button type="button" onClick={handleImport} disabled={files.length === 0 || busy} className={BTN_PRIMARY}>
          {busy ? "Импорт..." : `Импортировать${files.length > 0 ? ` (${files.length})` : ""}`}
        </button>
        {files.length > 0 && (
          <button type="button" onClick={() => setFiles([])} disabled={busy} className={BTN}>
            Очистить
          </button>
        )}
      </div>
      {files.length > 0 && (
        <ul className="text-xs text-zinc-300 space-y-1">
          {files.map((file, i) => (
            <li key={`${file.name}-${i}`} className="flex items-center gap-2">
              <span className="truncate">{file.name}</span>
              <span className="text-zinc-500 shrink-0">{formatSize(file.size)}</span>
              <button
                type="button"
                onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                disabled={busy}
                className="text-zinc-500 hover:text-red-400 cursor-pointer"
                aria-label={`Убрать ${file.name}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <ErrorBox message={error} />}
      {report && (
        <div className="text-xs space-y-2">
          <p className="text-zinc-300">
            Файлов обработано: <strong>{report.files_processed}</strong> · добавлено:{" "}
            <strong className="text-emerald-400">{report.imported}</strong> · обновлено:{" "}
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
  const [createOpen, setCreateOpen] = useState(false);
  const [toDelete, setToDelete] = useState<{ id: number; name: string } | null>(null);
  const { filters, error: filtersError } = useMonsterFilters(version);
  const { items, total, loading, error, hasMore, loadingMore, loadMore } = useMonsterSearch(
    query,
    version,
  );

  // Любое изменение фильтров меняет ключ запроса: useMonsterSearch начинает с offset = 0
  // и отбрасывает ответы по прежнему запросу
  function patch(change: MonsterQuery) {
    setQuery((prev) => ({ ...prev, ...change }));
  }
  const advancedCount =
    countSelected(query as ExtendedFilters, [...withExcludeKeys(EXT_LIST_KEYS), ...EXT_BOOL_KEYS]) +
    (query.source?.length ?? 0) +
    (query.exclude_sources?.length ?? 0);

  const selects: [MultiKey, ExcludeKey, string, string[], (v: string) => string][] = [
    ["creature_type", "exclude_types", "Любой тип", filters?.creature_types ?? [], (v) => v],
    ["environment", "exclude_environments", "Любой биом", filters?.environments ?? [], biomeLabel],
    ["tag", "exclude_tags", "Любой тег", filters?.tags ?? [], (v) => v],
  ];
  const flags: ["is_legendary" | "has_spellcasting" | "can_fly", string][] = [
    ["is_legendary", "Легендарные"],
    ["has_spellcasting", "Заклинатели"],
    ["can_fly", "Летающие"],
  ];
  const sortBy: MonsterSortBy = query.sort_by ?? "name";
  const sortDir = query.sort_dir ?? "asc";
  const sorts: [MonsterSortBy, string][] = [
    ["name", "Название"], ["cr", "Опасность"], ["type", "Тип"], ["size", "Размер"],
  ];
  // Смена ключа меняет запрос, поэтому выдача начинается с первой страницы
  function changeSort(field: MonsterSortBy) {
    if (field === sortBy) patch({ sort_dir: sortDir === "asc" ? "desc" : "asc" });
    else patch({ sort_by: field, sort_dir: "asc" });
  }

  return (
    <div className="space-y-4">
      <ImportPanel onImported={onImported} />
      <div className="flex flex-wrap justify-end gap-2">
        <TransferButtons kind="monsters" onImported={onImported} />
        <button type="button" onClick={() => setCreateOpen(true)} className={BTN_PRIMARY}>
          <Plus className="w-4 h-4" /> Добавить монстра
        </button>
      </div>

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
          {selects.map(([key, excludeKey, placeholder, options, label]) => (
            <MultiSelectDropdown
              key={key}
              placeholder={placeholder}
              options={options}
              selected={query[key] ?? []}
              excluded={query[excludeKey] ?? []}
              getLabel={label}
              groups={key === "environment" ? BIOME_GROUPS : undefined}
              onChange={(inc, exc) =>
                patch({ [key]: inc.length ? inc : undefined, [excludeKey]: exc.length ? exc : undefined })
              }
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Checkbox
            label="Скрыть дубли (приоритет XMM)"
            checked={query.deduplicate !== false}
            onChange={(value) => patch({ deduplicate: value })}
          />
          {flags.map(([key, label]) => (
            <Checkbox
              key={key}
              label={label}
              checked={query[key] === true}
              onChange={(value) => patch({ [key]: value || undefined })}
            />
          ))}
          <TriState
            label="Именные НИПы"
            value={query.is_named_npc}
            onChange={(value) => patch({ is_named_npc: value ?? undefined })}
          />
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
            <SourcesFilter
              available={filters?.sources ?? []}
              selected={query.source ?? []}
              excluded={query.exclude_sources ?? []}
              onChange={(inc, exc) =>
                patch({ source: inc.length ? inc : undefined, exclude_sources: exc.length ? exc : undefined })
              }
            />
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
            <button type="button" onClick={() => patch({ ...clearExtended(), source: undefined, exclude_sources: undefined })} className={BTN}>
              Сбросить расширенные
            </button>
          </div>
        )}
      </div>

      {error && <ErrorBox message={error} />}
      {filtersError && <ErrorBox message={filtersError} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-zinc-500">
          {loading ? "Загрузка..." : `Показано ${items.length} из ${total}`}
        </p>
        <div className="flex items-center gap-1.5" role="group" aria-label="Сортировка">
          <span className="text-[11px] text-zinc-500">Сортировка:</span>
          {sorts.map(([field, label]) => {
            const active = field === sortBy;
            return (
              <button
                key={field}
                type="button"
                onClick={() => changeSort(field)}
                aria-pressed={active}
                className={`px-2 py-1 rounded-lg border text-[11px] cursor-pointer transition ${
                  active
                    ? "border-amber-500 bg-amber-500/20 text-amber-300"
                    : "border-zinc-700 text-zinc-400 hover:border-zinc-500"
                }`}
              >
                {label}
                {active && (sortDir === "asc" ? " ↑" : " ↓")}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
        {items.map((monster) => {
          const tags = [
            monster.is_legendary && "лег.",
            monster.has_spellcasting && "закл.",
            monster.can_fly && "полёт",
            monster.is_named_npc && "именной",
          ].filter(Boolean);
          const info = [
            monster.size,
            monster.creature_type,
            `КД ${monster.ac ?? "—"}`,
            `хп ${monster.hp_avg ?? "—"}`,
          ].join(" · ");
          const tail = tags.map((tag) => ` · ${tag}`).join("");
          return (
            <div key={monster.id} className="relative">
              <button
                type="button"
                onClick={() => setOpenId(monster.id)}
                title={`${monster.name} — ${info} · ${monster.source}${tail}`}
                className="w-full min-w-0 text-left px-3 py-2 rounded-lg border border-zinc-800 bg-zinc-900/60 hover:border-zinc-600 transition cursor-pointer"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-sm text-white truncate">{monster.name}</span>
                  <span className="text-xs font-mono text-amber-400 shrink-0 mr-5">
                    CR {monster.cr}
                  </span>
                </div>
                <div className="text-xs text-zinc-400 truncate">
                  {info} · <span title={formatSourceTooltip(monster.source)}>{monster.source}</span>
                  {tail}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setToDelete({ id: monster.id, name: monster.name })}
                className="absolute top-1.5 right-2 p-0.5 rounded text-zinc-500 hover:text-red-400 cursor-pointer"
                aria-label={`Удалить ${monster.name}`}
                title="Удалить"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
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

      {createOpen && (
        <CreateMonsterModal
          filters={filters}
          onClose={() => setCreateOpen(false)}
          onCreated={onImported}
        />
      )}
      {openId !== null && (
        <StatblockModal
          key={openId}
          monsterId={openId}
          onClose={() => setOpenId(null)}
          onDelete={(name) => {
            setToDelete({ id: openId, name });
            setOpenId(null);
          }}
        />
      )}
      {toDelete && (
        <DeleteMonsterModal
          key={toDelete.id}
          monster={toDelete}
          onClose={() => setToDelete(null)}
          onDeleted={() => {
            setToDelete(null);
            onImported();
          }}
        />
      )}
    </div>
  );
}
