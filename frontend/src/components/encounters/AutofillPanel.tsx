"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, Wand2 } from "lucide-react";
import { Difficulty, GenerationParams, MonsterFilters, TableType } from "@/types/encounters";
import {
  biomeLabel,
  biomeOptions,
  BTN,
  BTN_PRIMARY,
  CARD,
  Checkbox,
  DIFFICULTY_LABELS,
  INPUT,
} from "./shared";

// Коды 5e.tools
const DAMAGE_TAGS: [string, string][] = [
  ["B", "дробящий"], ["P", "колющий"], ["S", "рубящий"], ["A", "кислота"], ["C", "холод"],
  ["F", "огонь"], ["O", "силовое поле"], ["L", "электричество"], ["N", "некротический"],
  ["I", "яд"], ["Y", "психический"], ["R", "излучение"], ["T", "звук"],
];
const MISC_TAGS: [string, string][] = [
  ["MA", "ближние атаки"], ["RA", "дальние атаки"], ["RCH", "досягаемость"], ["THW", "метательное"],
];
const ALIGNMENTS: [string, string][] = [
  ["L", "законные"], ["C", "хаотичные"], ["G", "добрые"], ["E", "злые"], ["N", "нейтральные"],
  ["U", "без мировоззрения"],
];

type ListKey =
  | "anchor_types" | "creature_types" | "sources" | "damage_tags" | "misc_tags"
  | "alignments" | "exclude_alignments";

function Chips({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: [string, string][];
  selected: string[];
  onChange: (value: string[]) => void;
}) {
  if (options.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="text-xs text-zinc-400">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([value, text]) => {
          const active = selected.includes(value);
          return (
            <button
              type="button"
              key={value}
              aria-pressed={active}
              onClick={() =>
                onChange(active ? selected.filter((v) => v !== value) : [...selected, value])
              }
              className={`px-2 py-1 rounded-lg text-xs transition cursor-pointer ${
                active
                  ? "bg-zinc-200 text-zinc-950 font-medium"
                  : "bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {text}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export const DEFAULT_PARAMS: GenerationParams = {
  environment: null,
  include_any: true,
  include_adjacent: true,
  hexcrawl_danger: "normal",
  allow_legendary: true,
  allow_fly: true,
  allow_spellcasters: true,
  allow_horde: false,
  use_dice_counts: true,
};

export default function AutofillPanel({
  params,
  onChange,
  tableType,
  tableEnvironment,
  filters,
  busy,
  onAutofill,
}: {
  params: GenerationParams;
  onChange: (params: GenerationParams) => void;
  tableType: TableType;
  tableEnvironment: string | null;
  filters: MonsterFilters | null;
  busy: boolean;
  onAutofill: () => void;
}) {
  const [open, setOpen] = useState(false);
  const patch = (change: GenerationParams) => onChange({ ...params, ...change });
  const same = (values: string[]): [string, string][] => values.map((v) => [v, v]);

  const chips: [ListKey, string, [string, string][]][] = [
    ["anchor_types", "Тема региона (около 40% боевых слотов)", same(filters?.creature_types ?? [])],
    ["creature_types", "Только эти типы существ", same(filters?.creature_types ?? [])],
    ["sources", "Источники", same(filters?.sources ?? [])],
    ["damage_tags", "Наносят урон", DAMAGE_TAGS],
    ["misc_tags", "Тактика", MISC_TAGS],
    ["alignments", "Только мировоззрения (любое из)", ALIGNMENTS],
    ["exclude_alignments", "Исключить мировоззрения", ALIGNMENTS],
  ];
  const flags: [keyof GenerationParams, string][] = [
    ["include_any", "Включать биом any"],
    ["include_adjacent", "Смежные биомы"],
    ["allow_legendary", "Легендарные (только High)"],
    ["allow_fly", "Летающие"],
    ["allow_spellcasters", "Заклинатели"],
    ["allow_horde", "Разрешить орды"],
    ["use_dice_counts", "Количество кубиками"],
  ];

  return (
    <div className={`${CARD} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={BTN}>
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          Параметры генерации
        </button>
        <button type="button" onClick={onAutofill} disabled={busy} className={BTN_PRIMARY}>
          <Wand2 className="w-4 h-4" /> Автозаполнить таблицу
        </button>
      </div>

      {open && (
        <div className="space-y-3 border-t border-zinc-800 pt-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-zinc-400">
            <label className="space-y-1">
              <span>Биом</span>
              <select
                value={params.environment ?? ""}
                onChange={(e) => patch({ environment: e.target.value || null })}
                className={INPUT}
              >
                <option value="">
                  Как у таблицы ({tableEnvironment ? biomeLabel(tableEnvironment) : "любой"})
                </option>
                {biomeOptions(filters).map((b) => (
                  <option key={b} value={b}>{biomeLabel(b)}</option>
                ))}
              </select>
            </label>
            {tableType === "hexcrawl_2d6" && (
              <label className="space-y-1">
                <span>Опасность гекскроула</span>
                <select
                  value={params.hexcrawl_danger}
                  onChange={(e) =>
                    patch({ hexcrawl_danger: e.target.value as "normal" | "dangerous" })
                  }
                  className={INPUT}
                >
                  <option value="normal">Обычная (5–10 пусто)</option>
                  <option value="dangerous">Опасная (6–9 пусто)</option>
                </select>
              </label>
            )}
            {tableType === "single" && (
              <label className="space-y-1">
                <span>Сложность сцены</span>
                <select
                  value={params.difficulty ?? "moderate"}
                  onChange={(e) => patch({ difficulty: e.target.value as Difficulty })}
                  className={INPUT}
                >
                  {(["low", "moderate", "high"] as const).map((d) => (
                    <option key={d} value={d}>{DIFFICULTY_LABELS[d]}</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {flags.map(([key, label]) => (
              <Checkbox
                key={key}
                label={label}
                checked={Boolean(params[key])}
                onChange={(value) => patch({ [key]: value })}
              />
            ))}
          </div>

          {chips.map(([key, label, options]) => (
            <Chips
              key={key}
              label={label}
              options={options}
              selected={params[key] ?? []}
              onChange={(value) => patch({ [key]: value.length ? value : null })}
            />
          ))}

          <button type="button" onClick={() => onChange(DEFAULT_PARAMS)} className={BTN}>
            Сбросить параметры
          </button>
        </div>
      )}
    </div>
  );
}
