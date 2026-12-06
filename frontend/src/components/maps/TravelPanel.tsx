"use client";

import React, { useMemo, useState } from "react";
import { rollTable } from "@/lib/encounterApi";
import { getParent12mHex, hexDistance } from "@/lib/hexMath";
import { cellKey, moveParty, resolveEffective } from "@/lib/mapApi";
import type { RollResult } from "@/types/encounters";
import type { GridParams, HexCell, HexMapSummary, PartyState, SelectedHex } from "@/types/maps";
import { DANGER_LABELS } from "./HexInfoPanel";

/** Порог d20 для столкновения по уровню опасности. */
export const DANGER_DC: Record<string, number> = {
  safe: 20,
  borderland: 18,
  dangerous: 15,
  deadly: 11,
};

interface CheckResult {
  d20: number;
  dc: number | null;
  triggered: boolean;
  days: number;
  roll: RollResult | null;
  note: string | null;
}

interface Props {
  mapId: number;
  grid: GridParams;
  cells: Map<string, HexCell>;
  selected: SelectedHex | null;
  party: PartyState | null;
  day: number;
  playerMode: boolean;
  onMoved: (map: HexMapSummary, cell: HexCell | null) => void;
}

const BTN =
  "w-full px-3 py-1.5 rounded-lg text-xs font-medium text-white disabled:opacity-50 cursor-pointer";

export default function TravelPanel({ mapId, grid, cells, selected, party, day, playerMode, onMoved }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);

  const here = useMemo(() => {
    if (!party) return null;
    const sel: SelectedHex = { scale: "6m", q: party.q, r: party.r };
    const eff = resolveEffective(cells, sel, grid);
    const own = cells.get(cellKey("6m", party.q, party.r));
    const parent = getParent12mHex(party.q, party.r, grid.orientation, grid.hex_radius_px, grid.offset_x, grid.offset_y);
    const region = own?.region_name ?? cells.get(cellKey("12m", parent.q, parent.r))?.region_name ?? null;
    return { eff, region };
  }, [party, cells, grid]);

  const canAct = selected?.scale === "6m";

  const place = async () => {
    if (!selected || !canAct) return;
    setBusy(true);
    setError(null);
    try {
      const res = await moveParty(mapId, { party_q6: selected.q, party_r6: selected.r });
      const { cell, ...map } = res;
      onMoved(map, cell);
      setCheck(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  const travel = async () => {
    if (!selected || !canAct) return;
    setBusy(true);
    setError(null);
    try {
      const days = party ? hexDistance(party.q, party.r, selected.q, selected.r) : 0;
      const res = await moveParty(mapId, {
        party_q6: selected.q,
        party_r6: selected.r,
        travel_day: day + days,
        auto_explore: true,
      });
      const { cell, ...map } = res;
      // Эффективные значения целевого гекса считаем по кэшу с учётом свежей записи
      const merged = new Map(cells);
      if (cell) merged.set(cellKey(cell.scale, cell.q, cell.r), cell);
      const eff = resolveEffective(merged, { scale: "6m", q: selected.q, r: selected.r }, grid);
      onMoved(map, cell);

      const dc = eff.danger_level ? (DANGER_DC[eff.danger_level] ?? null) : null;
      const d20 = 1 + Math.floor(Math.random() * 20);
      const triggered = dc !== null && days > 0 && d20 >= dc;
      let roll: RollResult | null = null;
      let note: string | null = null;
      if (dc === null) note = "Уровень опасности не задан — проверка не проводилась.";
      else if (days === 0) note = "Партия осталась на месте — проверка не проводилась.";
      else if (triggered) {
        if (eff.encounter_table_id !== null) {
          try {
            roll = await rollTable(eff.encounter_table_id, {});
          } catch (e) {
            note = e instanceof Error ? e.message : "Не удалось бросить таблицу";
          }
        } else note = "Столкновение! Таблица энкаунтеров не задана.";
      }
      setCheck({ d20, dc, triggered, days, roll, note });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-2 border-b border-zinc-800 pb-4">
      <h3 className="text-sm font-semibold text-zinc-200 flex items-center justify-between">
        Путешествие
        <span className="text-xs font-normal px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-200">
          День {day}
        </span>
      </h3>
      <p className="text-xs text-zinc-400">
        Партия:{" "}
        <span className="text-zinc-100">{party ? `6m (${party.q}, ${party.r})` : "не размещена"}</span>
      </p>
      {here && !playerMode && (
        <p className="text-xs text-zinc-400">
          Регион: <span className="text-zinc-100">{here.region ?? "—"}</span> · Тир:{" "}
          <span className="text-zinc-100">{here.eff.tier ?? "—"}</span> · Биом:{" "}
          <span className="text-zinc-100">{here.eff.biome ?? "—"}</span> · Опасность:{" "}
          <span className="text-zinc-100">
            {here.eff.danger_level ? (DANGER_LABELS[here.eff.danger_level as keyof typeof DANGER_LABELS] ?? here.eff.danger_level) : "—"}
          </span>
        </p>
      )}
      {!playerMode && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy || !canAct} onClick={place} className={`${BTN} bg-zinc-700 hover:bg-zinc-600`}>
              Поставить партию сюда
            </button>
            <button type="button" disabled={busy || !canAct} onClick={travel} className={`${BTN} bg-sky-600 hover:bg-sky-500`}>
              Перейти в выбранный гекс
            </button>
          </div>
          {!canAct && <p className="text-[11px] text-zinc-500">Выберите 6-мильный гекс (приблизьте карту).</p>}
          {error && <p className="text-xs text-rose-400">{error}</p>}
          {check && <CheckView check={check} />}
        </>
      )}
    </section>
  );
}

function CheckView({ check }: { check: CheckResult }) {
  const { roll } = check;
  return (
    <div className="text-xs space-y-1 bg-zinc-950 border border-zinc-800 rounded-lg p-2">
      <p className="text-zinc-400">
        Путь: {check.days} дн. · d20: <span className="text-zinc-100">{check.d20}</span>
        {check.dc !== null && <> (нужно ≥ {check.dc})</>} ·{" "}
        <span className={check.triggered ? "text-amber-300" : "text-emerald-400"}>
          {check.triggered ? "Столкновение!" : "Тихо"}
        </span>
      </p>
      {check.note && <p className="text-zinc-400">{check.note}</p>}
      {roll && (
        <>
          <p className="text-zinc-400">
            Бросок {roll.dice_formula}: <span className="text-zinc-100">{roll.roll}</span>
          </p>
          <p className="text-zinc-100 font-medium">{roll.is_empty ? "Ничего не происходит" : (roll.title ?? "Столкновение")}</p>
          {roll.monsters.length > 0 && (
            <ul className="text-zinc-300 list-disc pl-4">
              {roll.monsters.map((m) => (
                <li key={m.monster_id}>
                  {m.name} × {m.count}
                </li>
              ))}
            </ul>
          )}
          {roll.difficulty && (
            <p className="text-zinc-400">
              Сложность: {roll.difficulty} · {roll.total_xp} XP
            </p>
          )}
        </>
      )}
    </div>
  );
}
