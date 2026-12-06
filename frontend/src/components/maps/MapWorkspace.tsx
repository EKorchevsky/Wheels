"use client";

import React, { useState } from "react";
import { cellKey, updateMap } from "@/lib/mapApi";
import type { GridParams, HexCell, HexMapDetail, SelectedHex } from "@/types/maps";
import type { Point } from "@/lib/hexMath";
import GridCalibrationPanel from "./GridCalibrationPanel";
import HexInfoPanel from "./HexInfoPanel";
import HexMapCanvas from "./HexMapCanvas";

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
  const [rulerMode, setRulerMode] = useState(false);
  const [rulerA, setRulerA] = useState<Point | null>(null);
  const [rulerB, setRulerB] = useState<Point | null>(null);

  const dirty = (Object.keys(grid) as (keyof GridParams)[]).some((k) => grid[k] !== saved[k]);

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
      <div className="h-[70vh] min-h-[360px]">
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
        />
      </div>
      <aside className="space-y-5 bg-zinc-900 border border-zinc-800 rounded-xl p-4 h-fit">
        <HexInfoPanel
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
            const next = { ...grid, hex_radius_px: Math.round(radius * 100) / 100 };
            setGrid(next);
            setRulerMode(false);
            setRulerA(null);
            setRulerB(null);
            void persist(next);
          }}
        />
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </aside>
    </div>
  );
}
