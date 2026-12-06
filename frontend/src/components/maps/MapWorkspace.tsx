"use client";

import React, { useState } from "react";
import { cellKey, mergeRuleset, mergeWatchState, updateMap } from "@/lib/mapApi";
import type {
  GridParams,
  HexCell,
  HexcrawlRulesetConfig,
  HexcrawlWatchState,
  HexMapDetail,
  HexMapSummary,
  PartyState,
  SelectedHex,
} from "@/types/maps";
import type { Point } from "@/lib/hexMath";
import GridCalibrationPanel from "./GridCalibrationPanel";
import HexcrawlSettingsModal from "./HexcrawlSettingsModal";
import HexInfoPanel from "./HexInfoPanel";
import HexMapCanvas from "./HexMapCanvas";
import TravelPanel from "./TravelPanel";

function gridOf(m: GridParams): GridParams {
  return {
    orientation: m.orientation,
    hex_radius_px: m.hex_radius_px,
    offset_x: m.offset_x,
    offset_y: m.offset_y,
    zoom_threshold: m.zoom_threshold,
  };
}

/** Монтируется с key={map.id}: состояние сбрасывается при смене карты. */
export default function MapWorkspace({ map }: { map: HexMapDetail }) {
  const [saved, setSaved] = useState<GridParams>(() => gridOf(map));
  const [grid, setGrid] = useState<GridParams>(() => gridOf(map));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SelectedHex | null>(null);
  const [cells, setCells] = useState<Map<string, HexCell>>(
    () => new Map(map.cells.map((c) => [cellKey(c.scale, c.q, c.r), c])),
  );
  const [party, setParty] = useState<PartyState | null>(
    map.party_q6 !== null && map.party_r6 !== null
      ? { q: map.party_q6, r: map.party_r6 }
      : null,
  );
  const [day, setDay] = useState(map.travel_day);
  const [ruleset, setRuleset] = useState(() => mergeRuleset(map.ruleset_config));
  const [watchState, setWatchState] = useState(() => mergeWatchState(map.watch_state));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [playerMode, setPlayerMode] = useState(false);
  const [rulerMode, setRulerMode] = useState(false);
  const [rulerA, setRulerA] = useState<Point | null>(null);
  const [rulerB, setRulerB] = useState<Point | null>(null);

  const dirty = (Object.keys(grid) as (keyof GridParams)[]).some(
    (k) => grid[k] !== saved[k],
  );

  const persist = async (next: GridParams) => {
    setSaving(true);
    setError(null);
    try {
      const updated = await updateMap(map.id, next);
      const fresh = gridOf(updated);
      setSaved(fresh);
      setGrid(fresh);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };

  /** Обновляет локальный кэш ячеек: пустая (id 0) запись означает удаление. */
  const onCellChanged = (cell: HexCell) => {
    setCells((prev) => {
      const next = new Map(prev);
      const key = cellKey(cell.scale, cell.q, cell.r);
      if (cell.id === 0) next.delete(key);
      else next.set(key, cell);
      return next;
    });
  };

  const onMoved = (m: HexMapSummary, cell: HexCell | null) => {
    setParty(
      m.party_q6 !== null && m.party_r6 !== null
        ? { q: m.party_q6, r: m.party_r6 }
        : null,
    );
    setDay(m.travel_day);
    if (cell) onCellChanged(cell);
  };

  const saveHexcrawl = async (rs: HexcrawlRulesetConfig, ws: HexcrawlWatchState) => {
    const updated = await updateMap(map.id, { ruleset_config: rs, watch_state: ws });
    setRuleset(mergeRuleset(updated.ruleset_config));
    setWatchState(mergeWatchState(updated.watch_state));
  };

  const toggleRuler = () => {
    setRulerMode((m) => !m);
    setRulerA(null);
    setRulerB(null);
  };

  const onRulerPoint = (p: Point) => {
    if (!rulerA || rulerB) {
      setRulerA(p);
      setRulerB(null);
    } else {
      setRulerB(p);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4">
      <div className="h-[70vh] min-h-[360px] flex flex-col gap-2">
        <div className="flex items-center justify-end gap-4">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="px-3 py-1 rounded-lg text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer"
          >
            Настройки хекскроула
          </button>
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={playerMode}
              onChange={(e) => setPlayerMode(e.target.checked)}
              className="accent-sky-500"
            />
            Режим игрока
          </label>
        </div>
        <div className="flex-1 min-h-0">
          <HexMapCanvas
            imageUrl={map.image_url}
            width={map.image_width}
            height={map.image_height}
            grid={grid}
            selected={selected}
            cells={cells}
            onSelect={setSelected}
            rulerMode={rulerMode}
            rulerA={rulerA}
            rulerB={rulerB}
            onRulerPoint={onRulerPoint}
            party={party}
            playerMode={playerMode}
          />
        </div>
      </div>
      <aside className="space-y-5 bg-zinc-900 border border-zinc-800 rounded-xl p-4 h-fit">
        <TravelPanel
          mapId={map.id}
          grid={grid}
          cells={cells}
          selected={selected}
          party={party}
          day={day}
          playerMode={playerMode}
          onMoved={onMoved}
        />
        <HexInfoPanel
          playerMode={playerMode}
          mapId={map.id}
          selected={selected}
          grid={grid}
          cells={cells}
          onCellChanged={onCellChanged}
        />
        <GridCalibrationPanel
          grid={grid}
          dirty={dirty}
          saving={saving}
          onChange={(patch) => setGrid((g) => ({ ...g, ...patch }))}
          onSave={() => persist(grid)}
          rulerMode={rulerMode}
          onToggleRuler={toggleRuler}
          rulerA={rulerA}
          rulerB={rulerB}
          onApplyRuler={(radius) => {
            const next = {
              ...grid,
              hex_radius_px: Math.round(radius * 100) / 100,
            };
            setGrid(next);
            setRulerMode(false);
            setRulerA(null);
            setRulerB(null);
            void persist(next);
          }}
        />
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </aside>
      {settingsOpen && (
        <HexcrawlSettingsModal
          ruleset={ruleset}
          watchState={watchState}
          onClose={() => setSettingsOpen(false)}
          onSave={saveHexcrawl}
        />
      )}
    </div>
  );
}
