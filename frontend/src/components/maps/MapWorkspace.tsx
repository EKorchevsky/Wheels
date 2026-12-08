"use client";

import React, { useEffect, useState } from "react";
import { cellKey, mergeRuleset, mergeWatchState, updateMap } from "@/lib/mapApi";
import type {
  GridParams,
  HexCell,
  HexcrawlRulesetConfig,
  HexcrawlWatchState,
  HexMapDetail,
  HexMapSummary,
  HexScale,
  PartyState,
  SelectedHex,
} from "@/types/maps";
import type { Point } from "@/lib/hexMath";
import { loadHubs, routeStats, routeSummary, saveHubs } from "@/lib/hexRoute";
import { TRAVEL_PACES } from "@/lib/terrainRules";
import GridCalibrationPanel, { type LayerSettings } from "./GridCalibrationPanel";
import HexcrawlSettingsModal from "./HexcrawlSettingsModal";
import HexInfoPanel from "./HexInfoPanel";
import HexMapCanvas from "./HexMapCanvas";
import WatchConsole from "./WatchConsole";

function gridOf(m: GridParams): GridParams {
  return {
    orientation: m.orientation,
    hex_radius_px: m.hex_radius_px,
    offset_x: m.offset_x,
    offset_y: m.offset_y,
    zoom_threshold: m.zoom_threshold,
  };
}

// banked_miles и party_scale бэкенд не хранит — переживает перезагрузку через localStorage
const bankKey = (mapId: number) => `wheels:banked-miles:${mapId}`;

function loadBanked(mapId: number): number {
  try {
    return Math.max(0, Number(localStorage.getItem(bankKey(mapId))) || 0);
  } catch {
    return 0;
  }
}

const scaleKey = (mapId: number) => `wheels:party-scale:${mapId}`;

function loadScale(mapId: number): HexScale | null {
  try {
    const v = localStorage.getItem(scaleKey(mapId));
    return v === "6m" || v === "12m" || v === "24m" ? v : null;
  } catch {
    return null;
  }
}

const routeKey = (mapId: number) => `wheels:route:${mapId}`;

/** Маршрут из localStorage, только если он ведёт к сохранённой на сервере цели. */
function loadRoute(mapId: number, target: string | null): string[] {
  if (!target) return [];
  try {
    const v: unknown = JSON.parse(localStorage.getItem(routeKey(mapId)) ?? "[]");
    if (Array.isArray(v) && v[v.length - 1] === target) return v as string[];
  } catch {}
  return [target];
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
  const [watchState, setWatchState] = useState(() => {
    const merged = mergeWatchState(map.watch_state);
    return {
      ...merged,
      banked_miles: loadBanked(map.id),
      party_scale: loadScale(map.id) ?? merged.party_scale,
      route_hex_ids: loadRoute(map.id, merged.target_hex_id),
    };
  });
  useEffect(() => {
    try {
      localStorage.setItem(bankKey(map.id), String(watchState.banked_miles));
      localStorage.setItem(scaleKey(map.id), watchState.party_scale);
      localStorage.setItem(routeKey(map.id), JSON.stringify(watchState.route_hex_ids));
    } catch {}
  }, [map.id, watchState.banked_miles, watchState.party_scale, watchState.route_hex_ids]);
  const [hubs, setHubs] = useState(() => loadHubs(map.id));
  const toggleHub = (id: string) => {
    const next = hubs.includes(id) ? hubs.filter((x) => x !== id) : [...hubs, id];
    setHubs(next);
    saveHubs(map.id, next);
  };
  const [paceKey, setPaceKey] = useState("normal");
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [settingsOpen,setSettingsOpen] = useState(false);
  const [playerMode, setPlayerMode] = useState(false);
  const [tab, setTab] = useState<"day" | "hex" | "grid">("day");
  const [rulerMode, setRulerMode] = useState(false);
  const [rulerA, setRulerA] = useState<Point | null>(null);
  const [rulerB, setRulerB] = useState<Point | null>(null);

  // Несохранённые правки слоёв поверх сохранённого ruleset (сразу видны на холсте)
  const [layerDraft, setLayerDraft] = useState<Partial<LayerSettings>>({});
  const layers: LayerSettings = {
    zoom_threshold_12m: layerDraft.zoom_threshold_12m ?? ruleset.zoom_threshold_12m,
    visible_scales: layerDraft.visible_scales ?? ruleset.visible_scales,
  };
  const [zoom, setZoom] = useState<number | null>(null);

  const layersDirty =
    layers.zoom_threshold_12m !== ruleset.zoom_threshold_12m ||
    layers.visible_scales.join() !== ruleset.visible_scales.join();
  const stats = routeStats(
    watchState.route_hex_ids,
    cells,
    grid,
    TRAVEL_PACES.find((x) => x.key === paceKey)?.miles ?? TRAVEL_PACES[0].miles,
    watchState.progress_miles,
    watchState.banked_miles,
  );
  const routeLabel = !stats
    ? ""
    : stats.blocked
      ? "путь перекрыт"
      : routeSummary(stats);
  const dirty =
    layersDirty ||
    (Object.keys(grid) as (keyof GridParams)[]).some((k) => grid[k] !== saved[k]);

  const persist = async (next: GridParams, nextLayers?: LayerSettings) => {
    setSaving(true);
    setError(null);
    try {
      const updated = await updateMap(
        map.id,
        nextLayers ? { ...next, ruleset_config: { ...ruleset, ...nextLayers } } : next,
      );
      if (nextLayers) {
        setRuleset(mergeRuleset(updated.ruleset_config));
        setLayerDraft({});
      }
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
    setWatchState({ ...mergeWatchState(updated.watch_state), banked_miles: ws.banked_miles, party_scale: ws.party_scale, route_hex_ids: ws.route_hex_ids });
    setLayerDraft({});
    setSettingsVersion((v) => v + 1);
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
    <div className="flex w-full flex-col gap-4 lg:flex-row lg:items-start">
      <div className="h-[70vh] lg:h-[calc(100vh-130px)] min-h-[360px] min-w-0 lg:flex-1 lg:sticky lg:top-4 flex flex-col gap-2">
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
            zoomThreshold12={layers.zoom_threshold_12m}
            visibleScales={layers.visible_scales}
            onZoomChange={setZoom}
            selected={selected}
            cells={cells}
            onSelect={setSelected}
            rulerMode={rulerMode}
            rulerA={rulerA}
            rulerB={rulerB}
            onRulerPoint={onRulerPoint}
            party={party}
            routeIds={watchState.route_hex_ids}
            routeLabel={routeLabel}
            hubIds={hubs}
            playerMode={playerMode}
          />
        </div>
      </div>
      <aside className="space-y-3 bg-zinc-900 border border-zinc-800 rounded-xl p-4 h-fit lg:w-[420px] lg:shrink-0">
        <div className="flex gap-1">
          {([["day", "День"], ["hex", "Гекс"], ["grid", "Сетка"]] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`flex-1 px-2 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                tab === k ? "bg-sky-600 text-white" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className={tab === "day" ? "" : "hidden"}>
        <WatchConsole
          key={settingsVersion}
          mapId={map.id}
          mapWidth={map.image_width}
          mapHeight={map.image_height}
          hubIds={hubs}
          paceKey={paceKey}
          onPaceChange={setPaceKey}
          grid={grid}
          cells={cells}
          selected={selected}
          onSelect={setSelected}
          party={party}
          day={day}
          ruleset={ruleset}
          watchState={watchState}
          playerMode={playerMode}
          onMoved={onMoved}
          onSaved={(d, ws) => {
            setDay(d);
            setWatchState(ws);
          }}
        />
        </div>
        <div className={tab === "hex" ? "" : "hidden"}>
        <HexInfoPanel
          playerMode={playerMode}
          mapId={map.id}
          selected={selected}
          grid={grid}
          cells={cells}
          onCellChanged={onCellChanged}
          hubIds={hubs}
          onToggleHub={toggleHub}
        />
        </div>
        <div className={tab === "grid" ? "" : "hidden"}>
        <GridCalibrationPanel
          grid={grid}
          dirty={dirty}
          saving={saving}
          onChange={(patch) => setGrid((g) => ({ ...g, ...patch }))}
          onSave={() => persist(grid, layers)}
          layers={layers}
          onLayersChange={(patch) => setLayerDraft((d) => ({ ...d, ...patch }))}
          zoom={zoom}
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
        </div>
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
