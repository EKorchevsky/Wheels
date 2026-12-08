"use client";

import { formatSourceTooltip } from "@/lib/dndSources";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Coins, Download, Lock, LockOpen, Pencil, Plus, RefreshCw, Settings, Trash2 } from "lucide-react";
import { exportTableToFoundryJson, exportTableToMarkdown } from "@/lib/encounterExport";
import {
  autofillTable,
  createTable,
  deleteEntry,
  deleteTable,
  fetchTable,
  fetchTables,
  rerollEntry,
  updateEntry,
  updateTable,
} from "@/lib/encounterApi";
import TransferButtons from "@/components/TransferButtons";
import {
  EntryOut,
  GenerationParams,
  LootMonster,
  MonsterFilters,
  TableOut,
  TableSummary,
  TableType,
  Tier,
} from "@/types/encounters";
import AutofillPanel, { DEFAULT_PARAMS } from "./AutofillPanel";
import EntryEditorModal from "./EntryEditorModal";
import LootModal from "./LootModal";
import RollPanel, { rangeLabel } from "./RollPanel";
import StatblockModal from "./StatblockModal";
import {
  ActionLock,
  biomeLabel,
  biomeOptions,
  BTN,
  BTN_ICON,
  BTN_PRIMARY,
  CARD,
  DifficultyBadge,
  ErrorBox,
  errorMessage,
  INPUT,
  TABLE_TYPE_LABELS,
  useActionLock,
  useMonsterFilters,
} from "./shared";

// -------------------------------------------------------------------------
// Форма параметров таблицы (создание и редактирование)
// -------------------------------------------------------------------------

interface TableFormValues {
  name: string;
  table_type: TableType;
  environment: string | null;
  party_size: number;
  party_level: number;
  tier: Tier | null;
  notes: string | null;
}

const TIER_OPTIONS: [Tier, string][] = [
  [1, "1 тир (1–4 ур.)"],
  [2, "2 тир (5–10 ур.)"],
  [3, "3 тир (11–16 ур.)"],
  [4, "4 тир (17–20 ур.)"],
];

function tierLabel(tier: Tier): string {
  return TIER_OPTIONS.find(([value]) => value === tier)?.[1] ?? `${tier} тир`;
}

function TableForm({
  initial,
  filters,
  busy,
  withType,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: TableFormValues;
  filters: MonsterFilters | null;
  busy: boolean;
  withType: boolean;
  submitLabel: string;
  onSubmit: (values: TableFormValues) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(initial);
  const patch = (change: Partial<TableFormValues>) => setValues((prev) => ({ ...prev, ...change }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const name = values.name.trim();
        if (name) onSubmit({ ...values, name, notes: values.notes?.trim() || null });
      }}
      className="space-y-2 text-xs text-zinc-400"
    >
      <label className="block space-y-1">
        <span>Название</span>
        <input type="text" required maxLength={200} value={values.name} onChange={(e) => patch({ name: e.target.value })} className={INPUT} />
      </label>
      {withType && (
        <label className="block space-y-1">
          <span>Профиль</span>
          <select value={values.table_type} onChange={(e) => patch({ table_type: e.target.value as TableType })} className={INPUT}>
            {Object.entries(TABLE_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      )}
      <label className="block space-y-1">
        <span>Биом</span>
        <select value={values.environment ?? ""} onChange={(e) => patch({ environment: e.target.value || null })} className={INPUT}>
          <option value="">Любой</option>
          {biomeOptions(filters, initial.environment).map((b) => (
            <option key={b} value={b}>{biomeLabel(b)}</option>
          ))}
        </select>
      </label>
      <div className="space-y-1">
        <span>Режим расчёта</span>
        <div className="flex gap-1" role="radiogroup" aria-label="Режим расчёта">
          {([["party", "Под партию"], ["tier", "По тиру"]] as const).map(([mode, label]) => {
            const active = (mode === "tier") === (values.tier != null);
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => patch({ tier: mode === "tier" ? (values.tier ?? 1) : null })}
                className={`${active ? BTN_PRIMARY : BTN} flex-1 justify-center`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span>Размер партии</span>
          <input type="number" required min={1} max={12} value={values.party_size || ""} onChange={(e) => patch({ party_size: Number(e.target.value) })} className={INPUT} />
        </label>
        {values.tier == null ? (
          <label className="space-y-1">
            <span>Уровень партии</span>
            <input type="number" required min={1} max={20} value={values.party_level || ""} onChange={(e) => patch({ party_level: Number(e.target.value) })} className={INPUT} />
          </label>
        ) : (
          <label className="space-y-1">
            <span>Тир</span>
            <select value={values.tier} onChange={(e) => patch({ tier: Number(e.target.value) as Tier })} className={INPUT}>
              {TIER_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <label className="block space-y-1">
        <span>Заметки</span>
        <textarea rows={2} value={values.notes ?? ""} onChange={(e) => patch({ notes: e.target.value })} className={INPUT} />
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className={BTN}>Отмена</button>
        <button type="submit" disabled={busy} className={BTN_PRIMARY}>{submitLabel}</button>
      </div>
    </form>
  );
}

// -------------------------------------------------------------------------
// Строка таблицы
// -------------------------------------------------------------------------

/** Число особей из формулы количества: "3" или "2d4" (берётся среднее). */
function countFromFormula(formula: string): number {
  const dice = /^(\d+)d(\d+)(?:\s*([+-])\s*(\d+))?$/.exec(formula.trim());
  if (dice) {
    const base = (Number(dice[1]) * (Number(dice[2]) + 1)) / 2;
    const add = dice[3] ? (dice[3] === "-" ? -1 : 1) * Number(dice[4]) : 0;
    return Math.max(1, Math.round(base + add));
  }
  const n = parseInt(formula, 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function lootMonsters(entry: EntryOut, counts?: Map<number, number>): LootMonster[] {
  return entry.monsters.map((m) => ({
    cr: m.monster.cr_numeric,
    count: counts?.get(m.monster_id) ?? countFromFormula(m.count_formula),
    treasure: m.monster.treasure,
  }));
}

function EntryRow({
  entry,
  dice,
  busy,
  onToggleLock,
  onReroll,
  onLoot,
  onEdit,
  onDelete,
  onOpenMonster,
}: {
  entry: EntryOut;
  dice: string;
  busy: boolean;
  onToggleLock: () => void;
  onReroll: () => void;
  onLoot: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenMonster: (id: number) => void;
}) {
  return (
    <div
      className={`rounded-xl border p-3 flex flex-wrap sm:flex-nowrap gap-3 text-xs ${
        entry.is_locked ? "border-amber-500/40 bg-amber-500/5" : "border-zinc-800 bg-zinc-900/60"
      }`}
    >
      <div className="w-16 shrink-0 font-mono font-semibold text-sm text-amber-300">
        {rangeLabel(entry.roll_min, entry.roll_max, dice)}
      </div>

      <div className="flex-1 min-w-48 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`font-semibold ${entry.is_empty ? "text-zinc-500" : "text-white"}`}>
            {entry.title ?? (entry.is_empty ? "Пусто / Ничего" : "Без названия")}
          </span>
          {entry.condition_tag && (
            <span className="text-[11px] px-1.5 py-0.5 rounded border border-blue-800/50 bg-blue-950/20 text-blue-300">
              {entry.condition_tag}
            </span>
          )}
        </div>
        {entry.monsters.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {entry.monsters.map((m) => (
              <span key={m.id}>
                <span className="font-mono text-zinc-400">{m.count_formula}</span> ×{" "}
                <button
                  type="button"
                  onClick={() => onOpenMonster(m.monster_id)}
                  title={formatSourceTooltip(m.monster.source)}
                  className="text-zinc-100 hover:text-amber-400 underline decoration-zinc-700 cursor-pointer"
                >
                  {m.monster.name}
                </button>
                <span className="text-zinc-500">
                  {" "}CR {m.monster.cr}{m.in_lair && ", в логове"}
                </span>
              </span>
            ))}
          </div>
        )}
        {entry.situations.length > 0 && (
          <p className="text-zinc-500">Ситуации: {entry.situations.join(" · ")}</p>
        )}
        {entry.notes && <p className="text-zinc-500 italic">{entry.notes}</p>}
        {entry.monsters.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-zinc-500">
            <DifficultyBadge value={entry.difficulty.avg} />
            <span className="font-mono">
              XP {entry.xp.min}–{entry.xp.max} (ср. {entry.xp.avg})
            </span>
            {entry.difficulty.min !== entry.difficulty.max && (
              <span className="flex items-center gap-1">
                вилка: <DifficultyBadge value={entry.difficulty.min} />–
                <DifficultyBadge value={entry.difficulty.max} />
              </span>
            )}
          </div>
        )}
        {entry.warnings.map((warning) => (
          <p key={warning} className="text-amber-400/90">⚠ {warning}</p>
        ))}
      </div>

      <div className="flex items-start gap-1 ml-auto">
        <button
          type="button"
          onClick={onToggleLock}
          disabled={busy}
          aria-pressed={entry.is_locked}
          title={entry.is_locked ? "Разблокировать" : "Заблокировать от перегенерации"}
          className={`${BTN_ICON} ${entry.is_locked ? "!text-amber-400" : ""}`}
        >
          {entry.is_locked ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
        </button>
        <button type="button" onClick={onReroll} disabled={busy || entry.is_locked} title="Перебросить строку" className={BTN_ICON}>
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
        {entry.monsters.length > 0 && (
          <button type="button" onClick={onLoot} title="Добыча" className={BTN_ICON}>
            <Coins className="w-3.5 h-3.5" />
          </button>
        )}
        <button type="button" onClick={onEdit} disabled={busy} title="Редактировать" className={BTN_ICON}>
          <Pencil className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={onDelete} disabled={busy} title="Удалить строку" className={`${BTN_ICON} hover:!text-red-400`}>
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

// -------------------------------------------------------------------------
// Экспорт
// -------------------------------------------------------------------------

function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .replace(/\s+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80);
  return cleaned || "encounter-table";
}

function downloadText(fileName: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function ExportMenu({ table }: { table: TableOut }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  function flash(ok: boolean) {
    setCopied(ok);
    setFailed(!ok);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setCopied(false);
      setFailed(false);
    }, 1800);
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(exportTableToMarkdown(table));
      flash(true);
    } catch {
      flash(false);
    }
    setOpen(false);
  }

  const itemClass =
    "w-full text-left px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer";

  return (
    <div ref={rootRef} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} className={BTN}>
        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Download className="w-3.5 h-3.5" />}
        {copied ? "Скопировано" : failed ? "Не удалось" : "Экспорт"}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-1 w-52 rounded-xl border border-zinc-700 bg-zinc-900 py-1 shadow-lg">
          <button type="button" role="menuitem" onClick={copyMarkdown} className={itemClass}>
            Копировать Markdown
          </button>
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              downloadText(`${safeFileName(table.name)}.md`, exportTableToMarkdown(table), "text/markdown");
              setOpen(false);
            }}
          >
            Скачать .md
          </button>
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={() => {
              downloadText(`${safeFileName(table.name)}.json`, exportTableToFoundryJson(table), "application/json");
              setOpen(false);
            }}
          >
            Скачать Foundry JSON
          </button>
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------------------
// Рабочая область одной таблицы
// -------------------------------------------------------------------------

/**
 * Монтируется с key={tableId}: при переключении всё состояние сбрасывается,
 * а запоздавшие ответы по прежней таблице попадают в размонтированный компонент.
 */
function TableWorkspace({
  tableId,
  lock,
  filters,
  onChanged,
}: {
  tableId: number;
  lock: ActionLock;
  filters: MonsterFilters | null;
  onChanged: () => Promise<void>;
}) {
  const [table, setTable] = useState<TableOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notices, setNotices] = useState<string[]>([]);
  const [params, setParams] = useState<GenerationParams>(DEFAULT_PARAMS);
  const [editingTable, setEditingTable] = useState(false);
  const [editor, setEditor] = useState<{ entry: EntryOut | null } | null>(null);
  const [monsterId, setMonsterId] = useState<number | null>(null);
  const [loot, setLoot] = useState<{ title: string; monsters: LootMonster[] } | null>(null);
  const closeLoot = useCallback(() => setLoot(null), []);
  const closeStatblock = useCallback(() => setMonsterId(null), []);

  useEffect(() => {
    let cancelled = false;
    fetchTable(tableId)
      .then((data) => {
        if (!cancelled) setTable(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [tableId]);

  async function reload() {
    setTable(await fetchTable(tableId));
    await onChanged();
  }

  function mutate(action: () => Promise<void>) {
    setError(null);
    setNotices([]);
    lock.run(action, (message) => {
      setError(message);
      // Строка могла измениться в другой вкладке — показываем актуальное состояние
      fetchTable(tableId).then(setTable).catch(() => {});
    });
  }

  if (!table) {
    return error ? <ErrorBox message={error} /> : <p className="text-xs text-zinc-500">Загрузка таблицы...</p>;
  }

  const maxRoll = { "2d6": 12, "1d100": 100, "1d20": 20, single: 1 }[table.dice_formula];
  const environmentParam = params.environment ?? null;

  function handleAutofill() {
    const replaced = table!.entries.filter((e) => !e.is_locked).length;
    if (
      replaced > 0 &&
      !window.confirm(`Перегенерировать таблицу? Незаблокированные строки (${replaced}) будут заменены.`)
    ) {
      return;
    }
    mutate(async () => {
      const result = await autofillTable(tableId, {
        ...params,
        environment: environmentParam,
        difficulty: table!.table_type === "single" ? (params.difficulty ?? "moderate") : null,
      });
      setTable(result.table);
      setNotices(result.warnings);
      await onChanged();
    });
  }

  function handleReroll(entry: EntryOut) {
    mutate(async () => {
      // Сложность берётся из самой строки
      const result = await rerollEntry(entry.id, { ...params, difficulty: null });
      await reload();
      setNotices(result.warnings);
    });
  }

  return (
    <div className="space-y-4">
      <div className={`${CARD} space-y-3`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">{table.name}</h2>
            <p className="text-xs text-zinc-400">
              {TABLE_TYPE_LABELS[table.table_type]} ·{" "}
              {table.environment ? biomeLabel(table.environment) : "любой биом"} · партия{" "}
              {table.tier != null
                ? `${table.party_size} · ${tierLabel(table.tier)}`
                : `${table.party_size} × ${table.party_level} ур.`}
            </p>
            <p className="text-xs text-zinc-500 font-mono">
              XP-бюджет: низкая {table.budget.low} · средняя {table.budget.moderate} · высокая{" "}
              {table.budget.high}
            </p>
            {table.notes && <p className="text-xs text-zinc-500 whitespace-pre-wrap">{table.notes}</p>}
          </div>
          <div className="flex items-center gap-2">
            <ExportMenu table={table} />
            <button type="button" onClick={() => setEditingTable(!editingTable)} aria-expanded={editingTable} className={BTN}>
              <Settings className="w-3.5 h-3.5" /> Настройки таблицы
            </button>
          </div>
        </div>
        {editingTable && (
          <TableForm
            initial={table}
            filters={filters}
            busy={lock.busy}
            withType={false}
            submitLabel="Сохранить"
            onCancel={() => setEditingTable(false)}
            onSubmit={({ name, environment, party_size, party_level, tier, notes }) =>
              mutate(async () => {
                setTable(
                  await updateTable(tableId, { name, environment, party_size, party_level, tier, notes }),
                );
                setEditingTable(false);
                await onChanged();
              })
            }
          />
        )}
      </div>

      <AutofillPanel
        tableId={tableId}
        tableTier={table.tier}
        params={params}
        onChange={setParams}
        tableType={table.table_type}
        tableEnvironment={table.environment}
        filters={filters}
        busy={lock.busy}
        onAutofill={handleAutofill}
      />

      <RollPanel
        table={table}
        lock={lock}
        onOpenMonster={setMonsterId}
        onLoot={(entryId, counts) => {
          const entry = table.entries.find((e) => e.id === entryId);
          if (entry) setLoot({ title: entry.title ?? "Бросок по таблице", monsters: lootMonsters(entry, counts) });
        }}
      />

      {error && <ErrorBox message={error} />}
      {(notices.length > 0 || table.warnings.length > 0) && (
        <ul className="text-xs text-amber-300 bg-amber-950/20 border border-amber-800/50 rounded-xl p-3 space-y-0.5 max-h-32 overflow-y-auto">
          {[...table.warnings, ...notices].map((warning, i) => (
            <li key={i}>⚠ {warning}</li>
          ))}
        </ul>
      )}

      <div className="space-y-2">
        {table.entries.map((entry) => (
          <EntryRow
            key={entry.id}
            entry={entry}
            dice={table.dice_formula}
            busy={lock.busy}
            onOpenMonster={setMonsterId}
            onEdit={() => setEditor({ entry })}
            onReroll={() => handleReroll(entry)}
            onLoot={() => setLoot({ title: entry.title ?? "Строка таблицы", monsters: lootMonsters(entry) })}
            onToggleLock={() =>
              mutate(async () => {
                await updateEntry(entry.id, { is_locked: !entry.is_locked });
                await reload();
              })
            }
            onDelete={() => {
              if (!window.confirm("Удалить строку?")) return;
              mutate(async () => {
                await deleteEntry(entry.id);
                await reload();
              });
            }}
          />
        ))}
        {table.entries.length === 0 && (
          <div className="p-10 text-center border border-dashed border-zinc-800 rounded-xl text-zinc-500 text-sm">
            Строк пока нет. Автозаполните таблицу или добавьте строку вручную.
          </div>
        )}
        <button type="button" onClick={() => setEditor({ entry: null })} disabled={lock.busy} className={`${BTN} w-full`}>
          <Plus className="w-3.5 h-3.5" /> Добавить строку
        </button>
      </div>

      {editor && (
        <EntryEditorModal
          tableId={tableId}
          entry={editor.entry}
          maxRoll={maxRoll}
          lock={lock}
          onClose={() => setEditor(null)}
          onOpenMonster={setMonsterId}
          onSaved={async (partialError) => {
            setEditor(null);
            setNotices([]);
            setError(partialError ?? null);
            // Редактор уже закрыт, поэтому ошибку перечитывания показываем здесь
            await reload().catch((err: unknown) => setError(errorMessage(err)));
          }}
        />
      )}
      {loot && <LootModal title={loot.title} monsters={loot.monsters} onClose={closeLoot} />}
      {monsterId !== null && (
        <StatblockModal key={monsterId} monsterId={monsterId} onClose={closeStatblock} />
      )}
    </div>
  );
}

// -------------------------------------------------------------------------
// Вкладка
// -------------------------------------------------------------------------

const NEW_TABLE: TableFormValues = {
  name: "",
  table_type: "hexcrawl_2d6",
  environment: null,
  party_size: 4,
  party_level: 1,
  tier: null,
  notes: null,
};

export default function EncounterTableTab({ bestiaryVersion }: { bestiaryVersion: number }) {
  const [tables, setTables] = useState<TableSummary[] | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useActionLock();
  const { filters, error: filtersError } = useMonsterFilters(bestiaryVersion);

  useEffect(() => {
    let cancelled = false;
    fetchTables()
      .then((list) => {
        if (cancelled) return;
        setTables(list);
        setActiveId((prev) => prev ?? list[0]?.id ?? null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function refreshList() {
    setTables(await fetchTables());
  }

  function handleDelete(table: TableSummary) {
    if (!window.confirm(`Удалить таблицу «${table.name}» со всеми строками?`)) return;
    setError(null);
    lock.run(async () => {
      await deleteTable(table.id);
      const rest = await fetchTables();
      setTables(rest);
      setActiveId((prev) => (prev === table.id ? (rest[0]?.id ?? null) : prev));
    }, setError);
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[18rem_1fr] gap-6">
      <aside className="space-y-3">
        <button type="button" onClick={() => setCreating(!creating)} aria-expanded={creating} className={`${BTN} w-full`}>
          <Plus className="w-4 h-4" /> Новая таблица
        </button>
        <TransferButtons
          kind="tables"
          onImported={() =>
            lock.run(async () => {
              const list = await fetchTables();
              setTables(list);
              setActiveId((prev) => prev ?? list[0]?.id ?? null);
            }, setError)
          }
        />
        {creating && (
          <div className={CARD}>
            <TableForm
              initial={NEW_TABLE}
              filters={filters}
              busy={lock.busy}
              withType
              submitLabel="Создать"
              onCancel={() => setCreating(false)}
              onSubmit={(values) => {
                setError(null);
                lock.run(async () => {
                  const created = await createTable(values);
                  setCreating(false);
                  setActiveId(created.id);
                  await refreshList();
                }, setError);
              }}
            />
          </div>
        )}
        {error && <ErrorBox message={error} />}
        {filtersError && <ErrorBox message={filtersError} />}
        {tables === null && !error && <p className="text-xs text-zinc-500">Загрузка...</p>}
        {tables?.length === 0 && <p className="text-xs text-zinc-500">Таблиц пока нет.</p>}
        <ul className="space-y-1.5 max-h-[60vh] overflow-y-auto">
          {tables?.map((t) => (
            <li
              key={t.id}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${
                t.id === activeId ? "border-zinc-600 bg-zinc-800" : "border-zinc-800 bg-zinc-900/60"
              }`}
            >
              <button type="button" onClick={() => setActiveId(t.id)} className="flex-1 text-left cursor-pointer">
                <span className="block text-sm font-medium text-white">{t.name}</span>
                <span className="block text-[11px] text-zinc-500">
                  {TABLE_TYPE_LABELS[t.table_type]} · строк: {t.entry_count}
                </span>
              </button>
              <button type="button" onClick={() => handleDelete(t)} disabled={lock.busy} title="Удалить таблицу" className={`${BTN_ICON} hover:!text-red-400`}>
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="min-w-0">
        {activeId !== null ? (
          <TableWorkspace key={activeId} tableId={activeId} lock={lock} filters={filters} onChanged={refreshList} />
        ) : (
          <div className="p-12 text-center border border-dashed border-zinc-800 rounded-xl text-zinc-500 text-sm">
            Выберите или создайте таблицу.
          </div>
        )}
      </section>
    </div>
  );
}
