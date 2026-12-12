"use client";

import React, { useEffect, useMemo, useState } from "react";
import { fetchMonster, fetchTables, generateLoot, rollTable } from "@/lib/encounterApi";
import { cellKey, resetCell, resolveEffective, saveCell } from "@/lib/mapApi";
import { useMonsterFilters } from "@/components/encounters/shared";
import type { LootGenerateResponse, RollResult, TableSummary } from "@/types/encounters";
import type {
  DangerLevel,
  DiscoveryStatus,
  GridParams,
  HexCell,
  HexCellPayload,
  SelectedHex,
} from "@/types/maps";
import TerrainCheatsheet from "./TerrainCheatsheet";

export const DANGER_LABELS: Record<DangerLevel, string> = {
  safe: "Безопасно",
  borderland: "Пограничье",
  dangerous: "Опасно",
  deadly: "Смертельно",
};

export const STATUS_LABELS: Record<DiscoveryStatus, string> = {
  unknown: "Неизвестно",
  rumored: "Слухи",
  explored: "Исследовано",
  cleared: "Зачищено",
};

const INPUT =
  "w-full bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1 text-xs text-zinc-100 focus:outline-none focus:border-sky-500";

interface Props {
  mapId: number;
  selected: SelectedHex | null;
  grid: GridParams;
  cells: Map<string, HexCell>;
  onCellChanged: (cell: HexCell) => void;
  playerMode?: boolean;
  hubIds: string[];
  onToggleHub: (id: string) => void;
}

export default function HexInfoPanel(props: Props) {
  const { selected } = props;
  if (!selected) {
    return (
      <section>
        <h3 className="text-sm font-semibold text-zinc-200 mb-1">Гекс</h3>
        <p className="text-xs text-zinc-500">Кликните по гексу на карте.</p>
      </section>
    );
  }
  if (props.playerMode) return <PlayerHexView selected={selected} cells={props.cells} />;
  // key: форма пересоздаётся при смене гекса
  return <HexEditor key={cellKey(selected.scale, selected.q, selected.r)} {...props} selected={selected} />;
}

/** Режим игрока: только разведка и публичные заметки. */
function PlayerHexView({ selected, cells }: { selected: SelectedHex; cells: Map<string, HexCell> }) {
  const own = cells.get(cellKey(selected.scale, selected.q, selected.r)) ?? null;
  const status = (own?.discovery_status ?? "unknown") as DiscoveryStatus;
  const known = status !== "unknown";
  return (
    <section className="space-y-1.5">
      <h3 className="text-sm font-semibold text-zinc-200">
        Гекс {selected.scale}{" "}
        <span className="font-normal text-zinc-400">
          ({selected.q}, {selected.r})
        </span>
      </h3>
      <p className="text-xs text-zinc-400">
        Статус: <span className="text-zinc-100">{STATUS_LABELS[status]}</span>
      </p>
      {known && own?.region_name && <p className="text-sm text-zinc-100">{own.region_name}</p>}
      {known && own?.notes_public && <p className="text-xs text-zinc-300 whitespace-pre-wrap">{own.notes_public}</p>}
    </section>
  );
}

function Field({
  label,
  inherited,
  children,
}: {
  label: string;
  inherited?: string | null;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="flex items-center gap-1.5 text-[11px] text-zinc-400 mb-0.5">
        {label}
        {inherited && (
          <span className="px-1 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
            {inherited}
          </span>
        )}
      </span>
      {children}
    </label>
  );
}

function formOf(cell: HexCell | null): HexCellPayload {
  return {
    region_name: cell?.region_name ?? null,
    tier: cell?.tier ?? null,
    biome: cell?.biome ?? null,
    danger_level: (cell?.danger_level as DangerLevel | null) ?? null,
    encounter_table_id: cell?.encounter_table_id ?? null,
    discovery_status: (cell?.discovery_status as DiscoveryStatus) ?? "unknown",
    notes_public: cell?.notes_public ?? null,
    notes_dm: cell?.notes_dm ?? null,
    has_road: cell?.has_road ?? false,
  };
}

function parseCr(raw: string): number {
  if (raw.includes("/")) {
    const [a, b] = raw.split("/").map(Number);
    return b ? a / b : 0;
  }
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function HexEditor({
  mapId,
  selected,
  grid,
  cells,
  onCellChanged,
  hubIds,
  onToggleHub,
}: Props & { selected: SelectedHex }) {
  const hexId = cellKey(selected.scale, selected.q, selected.r);
  const own = cells.get(cellKey(selected.scale, selected.q, selected.r)) ?? null;
  const is24 = selected.scale === "24m";
  const is6 = selected.scale === "6m";
  const eff = useMemo(() => resolveEffective(cells, selected, grid), [cells, selected, grid]);
  const srcLabel = (k: keyof typeof eff.source, own: unknown) =>
    !is24 && own === null && eff.source[k] ? (eff.source[k] === "24m" ? "от провинции 24m" : "от региона 12m") : null;
  const { filters } = useMonsterFilters(0);

  const [tables, setTables] = useState<TableSummary[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetchTables()
      .then((t) => {
        if (!cancelled) setTables(t);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const [form, setForm] = useState<HexCellPayload>(() => formOf(own));
  // Ячейку изменили извне (авто-переход, «Отметить разведанным»): переносим в форму
  // только изменившиеся поля, чтобы не потерять несохранённые правки остальных
  const [seen, setSeen] = useState(own);
  if (seen !== own) {
    setSeen(own);
    const before = formOf(seen);
    const after = formOf(own);
    const changed = (Object.keys(after) as (keyof HexCellPayload)[]).filter((k) => before[k] !== after[k]);
    setForm((f) => ({ ...f, ...Object.fromEntries(changed.map((k) => [k, after[k]])) }));
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof HexCellPayload>(k: K, v: HexCellPayload[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const biomes = useMemo(() => {
    const list = filters?.environments ?? [];
    return form.biome && !list.includes(form.biome) ? [form.biome, ...list] : list;
  }, [filters, form.biome]);

  // Форма -> эффективные значения (локальное переопределяет унаследованное)
  const formTableId = form.encounter_table_id ?? (is24 ? null : eff.encounter_table_id);

  const run = async (fn: () => Promise<HexCell>) => {
    setBusy(true);
    setError(null);
    try {
      onCellChanged(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  const onSave = () => run(() => saveCell(mapId, selected.scale, selected.q, selected.r, form));
  const onReset = () =>
    run(async () => {
      const cell = await resetCell(mapId, selected.scale, selected.q, selected.r);
      setForm(formOf(null));
      return cell;
    });

  const text = (v: string | null) => (v === null || v === "" ? null : v);
  const inheritLabel = is24 ? "Не задано" : "Унаследовано";

  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2 flex-wrap">
          Гекс {selected.scale}
          <span className="font-normal text-zinc-400">
            ({selected.q}, {selected.r})
          </span>
          {eff.parent && (
            <span className="text-[11px] font-normal px-1.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300">
              регион 12m ({eff.parent.q}, {eff.parent.r})
            </span>
          )}
          {eff.parent24 && (
            <span className="text-[11px] font-normal px-1.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300">
              провинция 24m ({eff.parent24.q}, {eff.parent24.r})
            </span>
          )}
        </h3>
      </div>

      <TerrainCheatsheet biome={form.biome ?? (is24 ? null : eff.biome)} hasRoad={form.has_road} />
      <div className="flex items-center gap-4">
        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={form.has_road}
            onChange={(e) => set("has_road", e.target.checked)}
            className="accent-sky-500"
          />
          Хорошая дорога
        </label>
        {/* Хаб хранится в состоянии карты и применяется сразу, без «Сохранить гекс» */}
        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={hubIds.includes(hexId)}
            onChange={() => onToggleHub(hexId)}
            className="accent-sky-500"
          />
          База / Хаб
        </label>
      </div>

      <Field label={is6 ? "Название POI" : is24 ? "Название провинции" : "Название региона"}>
        <input
          className={INPUT}
          value={form.region_name ?? ""}
          maxLength={200}
          onChange={(e) => set("region_name", text(e.target.value))}
        />
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Тир" inherited={srcLabel("tier", form.tier)}>
          <select
            className={INPUT}
            value={form.tier ?? ""}
            onChange={(e) => set("tier", e.target.value === "" ? null : Number(e.target.value))}
          >
            <option value="">{inheritLabel}</option>
            {[1, 2, 3, 4].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Опасность" inherited={srcLabel("danger_level", form.danger_level)}>
          <select
            className={INPUT}
            value={form.danger_level ?? ""}
            onChange={(e) => set("danger_level", (e.target.value || null) as DangerLevel | null)}
          >
            <option value="">{inheritLabel}</option>
            {(Object.keys(DANGER_LABELS) as DangerLevel[]).map((d) => (
              <option key={d} value={d}>
                {DANGER_LABELS[d]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field label="Биом" inherited={srcLabel("biome", form.biome)}>
        <select className={INPUT} value={form.biome ?? ""} onChange={(e) => set("biome", text(e.target.value))}>
          <option value="">{inheritLabel}</option>
          {biomes.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label="Таблица энкаунтеров"
        inherited={srcLabel("encounter_table_id", form.encounter_table_id)}
      >
        <select
          className={INPUT}
          value={form.encounter_table_id ?? ""}
          onChange={(e) => set("encounter_table_id", e.target.value === "" ? null : Number(e.target.value))}
        >
          <option value="">{inheritLabel}</option>
          {tables.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Статус разведки">
        <select
          className={INPUT}
          value={form.discovery_status}
          onChange={(e) => set("discovery_status", e.target.value as DiscoveryStatus)}
        >
          {(Object.keys(STATUS_LABELS) as DiscoveryStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Заметки для игроков">
        <textarea
          className={`${INPUT} min-h-[52px]`}
          value={form.notes_public ?? ""}
          onChange={(e) => set("notes_public", text(e.target.value))}
        />
      </Field>
      <Field label="Заметки ДМа">
        <textarea
          className={`${INPUT} min-h-[52px]`}
          value={form.notes_dm ?? ""}
          onChange={(e) => set("notes_dm", text(e.target.value))}
        />
      </Field>

      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onSave}
          className="flex-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
        >
          Сохранить гекс
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onReset}
          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs text-zinc-200 border border-zinc-700 cursor-pointer"
        >
          Сбросить гекс
        </button>
      </div>
      {error && <p className="text-xs text-rose-400">{error}</p>}

      <EncounterBlock tableId={formTableId} tables={tables} inherited={srcLabel("encounter_table_id", form.encounter_table_id)} />
    </section>
  );
}

function EncounterBlock({
  tableId,
  tables,
  inherited,
}: {
  tableId: number | null;
  tables: TableSummary[];
  inherited: string | null;
}) {
  const [result, setResult] = useState<{ tableId: number; roll: RollResult } | null>(null);
  const [loot, setLoot] = useState<LootGenerateResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const table = tables.find((t) => t.id === tableId) ?? null;

  const doRoll = async () => {
    if (tableId === null) return;
    setBusy(true);
    setError(null);
    setLoot(null);
    try {
      setResult({ tableId, roll: await rollTable(tableId, {}) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка броска");
    } finally {
      setBusy(false);
    }
  };

  const doLoot = async (roll: RollResult) => {
    setBusy(true);
    setError(null);
    try {
      const full = await Promise.all(roll.monsters.map((m) => fetchMonster(m.monster_id)));
      const monsters = full.map((m, i) => ({
        cr: parseCr(m.cr),
        count: roll.monsters[i].count,
        treasure: m.treasure ?? [],
      }));
      setLoot(await generateLoot({ mode: "auto", monsters }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка генерации добычи");
    } finally {
      setBusy(false);
    }
  };

  const shown = result && result.tableId === tableId ? result.roll : null;

  return (
    <div className="border-t border-zinc-800 pt-3 space-y-2">
      <h4 className="text-sm font-semibold text-zinc-200">Столкновение</h4>
      {tableId === null ? (
        <p className="text-xs text-zinc-500">Таблица не задана ни для гекса, ни для региона.</p>
      ) : (
        <p className="text-xs text-zinc-400">
          Таблица: <span className="text-zinc-100">{table?.name ?? `#${tableId}`}</span>
          {inherited && <span className="ml-1.5 text-amber-300">({inherited})</span>}
        </p>
      )}
      <button
        type="button"
        disabled={busy || tableId === null}
        onClick={doRoll}
        className="w-full px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
      >
        {shown ? "Перебросить" : "Бросить столкновение"}
      </button>
      {error && <p className="text-xs text-rose-400">{error}</p>}
      {shown && (
        <div className="text-xs space-y-1 bg-zinc-950 border border-zinc-800 rounded-lg p-2">
          <p className="text-zinc-400">
            Бросок {shown.dice_formula}: <span className="text-zinc-100">{shown.roll}</span>
          </p>
          <p className="text-zinc-100 font-medium">{shown.is_empty ? "Ничего не происходит" : (shown.title ?? "Столкновение")}</p>
          {shown.monsters.length > 0 && (
            <ul className="text-zinc-300 list-disc pl-4">
              {shown.monsters.map((m) => (
                <li key={m.monster_id}>
                  {m.name} × {m.count} <span className="text-zinc-500">({m.count_formula}, {m.xp_total} XP)</span>
                </li>
              ))}
            </ul>
          )}
          {shown.difficulty && (
            <p className="text-zinc-400">
              Сложность: {shown.difficulty} · {shown.total_xp} XP
            </p>
          )}
          {shown.distance_ft !== null && <p className="text-zinc-400">Дистанция: {shown.distance_ft} фт</p>}
          {(shown.attitude || shown.personality || shown.relationship) && (
            <p className="text-zinc-400">
              Настроение: {[shown.attitude, shown.personality, shown.relationship].filter(Boolean).join(" · ")}
            </p>
          )}
          {shown.situation && <p className="text-zinc-400">Ситуация: {shown.situation}</p>}
          {shown.warnings.map((w) => (
            <p key={w} className="text-amber-300">
              {w}
            </p>
          ))}
          {shown.monsters.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => doLoot(shown)}
              className="mt-1 px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-zinc-700 text-zinc-200 cursor-pointer"
            >
              Сгенерировать добычу
            </button>
          )}
          {loot && (
            <div className="text-zinc-300 pt-1">
              <p>
                Добыча: {loot.coins.gp} gp
                {loot.coins.pp ? `, ${loot.coins.pp} pp` : ""} (всего {loot.total_gp} gp)
              </p>
              {loot.valuables.map((v) => (
                <p key={v.name} className="text-zinc-400">
                  {v.name} × {v.count} ({v.value_gp} gp)
                </p>
              ))}
              {loot.magic_items.map((i, idx) => (
                <p key={`${i.name}-${idx}`} className="text-violet-300">
                  {i.name} ({i.rarity})
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
