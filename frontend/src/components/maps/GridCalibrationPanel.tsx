"use client";

import React, { useState } from "react";
import { Ruler, Save } from "lucide-react";
import { radiusFromRuler, type Point } from "@/lib/hexMath";
import type { GridParams, Orientation } from "@/types/maps";

interface Props {
  grid: GridParams;
  dirty: boolean;
  saving: boolean;
  onChange: (patch: Partial<GridParams>) => void;
  onSave: () => void;
  rulerMode: boolean;
  onToggleRuler: () => void;
  rulerA: Point | null;
  rulerB: Point | null;
  /** Радиус вычислен по линейке: применить к сетке и сохранить */
  onApplyRuler: (radius: number) => void;
}

const inputCls =
  "w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-sm text-zinc-100 focus:outline-none focus:border-sky-500";

function NumField({
  label,
  value,
  step,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block text-xs text-zinc-400">
      {label}
      <input
        type="number"
        step={step}
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => {
          const v = e.target.valueAsNumber;
          if (Number.isFinite(v)) onChange(v);
        }}
        className={inputCls}
      />
    </label>
  );
}

export default function GridCalibrationPanel({
  grid,
  dirty,
  saving,
  onChange,
  onSave,
  rulerMode,
  onToggleRuler,
  rulerA,
  rulerB,
  onApplyRuler,
}: Props) {
  const [miles, setMiles] = useState("");
  const dist = rulerA && rulerB ? Math.hypot(rulerB.x - rulerA.x, rulerB.y - rulerA.y) : null;
  const milesNum = parseFloat(miles.replace(",", "."));
  const canApply = dist !== null && dist > 0 && Number.isFinite(milesNum) && milesNum > 0;

  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-zinc-200">Сетка</h3>
      <label className="block text-xs text-zinc-400">
        Ориентация
        <select
          value={grid.orientation}
          onChange={(e) => onChange({ orientation: e.target.value as Orientation })}
          className={inputCls}
        >
          <option value="flat">Flat-top (плоская вершина)</option>
          <option value="pointy">Pointy-top (острая вершина)</option>
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <NumField label="Радиус 12 миль, px" value={grid.hex_radius_px} step={0.5} onChange={(v) => onChange({ hex_radius_px: Math.max(2, v) })} />
        <NumField label="Порог зума 6 миль" value={grid.zoom_threshold} step={0.05} onChange={(v) => onChange({ zoom_threshold: Math.max(0.05, v) })} />
        <NumField label="Смещение X, px" value={grid.offset_x} step={1} onChange={(v) => onChange({ offset_x: v })} />
        <NumField label="Смещение Y, px" value={grid.offset_y} step={1} onChange={(v) => onChange({ offset_y: v })} />
      </div>
      <button
        type="button"
        onClick={onSave}
        disabled={!dirty || saving}
        className="w-full px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-sm text-white flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
      >
        <Save className="w-4 h-4" />
        {saving ? "Сохранение…" : "Сохранить настройки сетки"}
      </button>

      <div className="border-t border-zinc-800 pt-3 space-y-2">
        <button
          type="button"
          onClick={onToggleRuler}
          className={`w-full px-3 py-1.5 rounded-lg text-sm flex items-center justify-center gap-2 border cursor-pointer ${
            rulerMode ? "bg-rose-900/50 border-rose-700 text-rose-100" : "bg-zinc-900 border-zinc-700 text-zinc-200 hover:bg-zinc-800"
          }`}
        >
          <Ruler className="w-4 h-4" />
          {rulerMode ? "Отменить калибровку" : "Калибровать по линейке"}
        </button>
        {rulerMode && (
          <div className="space-y-2 text-xs text-zinc-400">
            <p>Кликните по точке A и точке B на масштабной линейке карты.</p>
            <p className="text-zinc-200">
              Длина: {dist !== null ? `${dist.toFixed(1)} px` : "—"}
            </p>
            <label className="block">
              Длина отрезка (миль)
              <input
                type="text"
                inputMode="decimal"
                value={miles}
                onChange={(e) => setMiles(e.target.value)}
                className={inputCls}
              />
            </label>
            <button
              type="button"
              disabled={!canApply}
              onClick={() => {
                if (dist !== null && canApply) onApplyRuler(radiusFromRuler(dist, milesNum));
              }}
              className="w-full px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-sm text-white cursor-pointer disabled:cursor-not-allowed"
            >
              Применить
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
