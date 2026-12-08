"use client";

import React, { useState } from "react";
import { Ruler, Save } from "lucide-react";
import { radiusFromRuler, type Point } from "@/lib/hexMath";
import { ALL_SCALES, normalizeScales } from "@/lib/hexcrawlDefaults";
import type { GridParams, HexcrawlRulesetConfig, HexScale, Orientation } from "@/types/maps";

export type LayerSettings = Pick<HexcrawlRulesetConfig, "zoom_threshold_12m" | "visible_scales">;

const SCALE_LABELS: Record<HexScale, string> = { "24m": "24 миль", "12m": "12 миль", "6m": "6 миль" };

interface Props {
  grid: GridParams;
  dirty: boolean;
  saving: boolean;
  onChange: (patch: Partial<GridParams>) => void;
  onSave: () => void;
  layers: LayerSettings;
  onLayersChange: (patch: Partial<LayerSettings>) => void;
  /** Текущий зум холста (null, пока холст не измерен) */
  zoom: number | null;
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

function ThresholdField({
  label,
  value,
  zoom,
  onChange,
}: {
  label: string;
  value: number;
  zoom: number | null;
  onChange: (v: number) => void;
}) {
  const apply = (v: number) => onChange(Math.min(50, Math.max(0.05, v)));
  return (
    <div className="flex flex-col justify-between gap-1">
      <NumField label={label} value={value} step={0.05} onChange={apply} />
      <button
        type="button"
        disabled={zoom === null}
        onClick={() => {
          if (zoom !== null) apply(Math.round(zoom * 100) / 100);
        }}
        className="w-full px-2 py-1 rounded-lg text-[11px] bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer disabled:text-zinc-500 disabled:cursor-not-allowed"
      >
        Взять текущий зум
      </button>
    </div>
  );
}

export default function GridCalibrationPanel({
  grid,
  dirty,
  saving,
  onChange,
  onSave,
  layers,
  onLayersChange,
  zoom,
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
        <NumField label="Смещение X, px" value={grid.offset_x} step={1} onChange={(v) => onChange({ offset_x: v })} />
        <NumField label="Смещение Y, px" value={grid.offset_y} step={1} onChange={(v) => onChange({ offset_y: v })} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <ThresholdField
          label="Порог зума 24м → 12м"
          value={layers.zoom_threshold_12m}
          zoom={zoom}
          onChange={(v) => onLayersChange({ zoom_threshold_12m: v })}
        />
        <ThresholdField
          label="Порог зума 12м → 6м"
          value={grid.zoom_threshold}
          zoom={zoom}
          onChange={(v) => onChange({ zoom_threshold: v })}
        />
      </div>
      <fieldset className="space-y-1">
        <legend className="text-xs text-zinc-400 mb-1">Видимые масштабы</legend>
        <div className="flex gap-1">
          {ALL_SCALES.map((s) => {
            const on = layers.visible_scales.includes(s);
            const last = on && layers.visible_scales.length === 1;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={on}
                disabled={last}
                title={last ? "Хотя бы один слой должен остаться" : undefined}
                onClick={() =>
                  onLayersChange({
                    visible_scales: normalizeScales(
                      on ? layers.visible_scales.filter((x) => x !== s) : [...layers.visible_scales, s],
                    ),
                  })
                }
                className={`flex-1 px-2 py-1 rounded-lg text-xs border cursor-pointer disabled:cursor-not-allowed ${
                  on ? "bg-sky-600 border-sky-500 text-white" : "bg-zinc-800 border-zinc-700 text-zinc-400 hover:bg-zinc-700"
                }`}
              >
                {SCALE_LABELS[s]}
              </button>
            );
          })}
        </div>
      </fieldset>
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
