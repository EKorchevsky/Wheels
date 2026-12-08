"use client";

import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Wand2 } from "lucide-react";
import { fetchPoolPreview } from "@/lib/encounterApi";
import {
  Difficulty,
  GenerationParams,
  MonsterFilters,
  PoolPreviewResponse,
  Tier,
  TableType,
} from "@/types/encounters";
import {
  Accordion,
  Chips,
  clearExtended,
  countSelected,
  errorMessage,
  EXT_BOOL_LABELS,
  ExtChips,
  extOptions,
  SourcesFilter,
  TriState,
  withExcludeKeys,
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
const ALIGNMENTS: [string, string][] = [
  ["L", "законные"], ["C", "хаотичные"], ["G", "добрые"], ["E", "злые"], ["N", "нейтральные"],
  ["U", "без мировоззрения"],
];

// Группа фильтра и её список исключений
const EXCLUDE_KEY = {
  creature_types: "exclude_types",
  sources: "exclude_sources",
  damage_tags: "exclude_damage_tags",
  misc_tags: "exclude_misc_tags",
  alignments: "exclude_alignments",
} as const;

export const DEFAULT_PARAMS: GenerationParams = {
  environment: null,
  include_any: true,
  include_adjacent: true,
  deduplicate: true,
  exclude_named_npc: true,
  hexcrawl_danger: "normal",
  tier: null,
  allow_legendary: true,
  allow_fly: true,
  allow_spellcasters: true,
  allow_horde: false,
  use_dice_counts: true,
};

const MISC_FALLBACK: [string, string][] = [
  ["MW", "Ближнее оружие"], ["RW", "Дальнее оружие"], ["MA", "Ближние атаки"],
  ["RA", "Дальние атаки"], ["RCH", "Досягаемость"], ["THW", "Метательное"],
];

const COMBAT_KEYS = ["damage_tags", "conditions", "saves", "action_tags", "trait_tags", "misc_tags"];
const SENSE_KEYS = [
  "sense_tags", "movement_tags", "damage_immunities", "damage_resistances",
  "has_lair", "has_bonus_action", "has_reaction", "has_telepathy",
];
const FACTION_KEYS = ["creature_tags", "treasure"];

/** Живой счётчик пула: debounce 300 мс, устаревшие ответы отбрасываются. */
function PoolCounter({
  tableId,
  tableTier,
  params,
}: {
  tableId: number;
  tableTier: Tier | null | undefined;
  params: GenerationParams;
}) {
  const [state, setState] = useState<{
    key: string;
    data: PoolPreviewResponse | null;
    error: string | null;
  } | null>(null);
  // Тир берётся сервером из таблицы, поэтому его смена должна пересчитывать пул
  const key = `${tableTier ?? ""}|${JSON.stringify(params)}`;

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchPoolPreview(tableId, JSON.parse(key.slice(key.indexOf("|") + 1)) as GenerationParams)
        .then((data) => {
          if (!cancelled) setState({ key, data, error: null });
        })
        .catch((err: unknown) => {
          if (!cancelled) setState({ key, data: null, error: errorMessage(err) });
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tableId, key]);

  const current = state && state.key === key ? state : null;
  if (!current) return <span className="text-xs text-zinc-500">Подсчёт пула...</span>;
  if (current.error || !current.data) {
    return <span className="text-xs text-red-400">Пул: {current.error}</span>;
  }
  const { total, by_difficulty: d, warnings } = current.data;
  const color = total === 0 ? "text-red-400" : total < 3 ? "text-amber-400" : "text-zinc-200";
  return (
    <div className="text-xs space-y-0.5" aria-live="polite">
      <p>
        <span className={`font-semibold ${color}`}>Подходит: {total}</span>
        <span className="text-zinc-500">
          {" "}· Низк: {d.low} · Сред: {d.moderate} · Выс: {d.high}
        </span>
      </p>
      {warnings.map((w, i) => (
        <p key={i} className="text-amber-400/90">⚠ {w}</p>
      ))}
    </div>
  );
}

export default function AutofillPanel({
  tableId,
  tableTier,
  params,
  onChange,
  tableType,
  tableEnvironment,
  filters,
  busy,
  onAutofill,
}: {
  tableId: number;
  tableTier: Tier | null | undefined;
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

  const patchPair = (key: keyof typeof EXCLUDE_KEY, inc: string[], exc: string[]) =>
    patch({ [key]: inc.length ? inc : null, [EXCLUDE_KEY[key]]: exc.length ? exc : null });
  const chip = (key: keyof typeof EXCLUDE_KEY, label: string, options: [string, string][]) => (
    <Chips
      key={key}
      label={label}
      options={options}
      selected={params[key] ?? []}
      excluded={params[EXCLUDE_KEY[key]] ?? []}
      onChange={(inc, exc) => patchPair(key, inc, exc)}
    />
  );
  const ext = (field: Parameters<typeof ExtChips>[0]["field"]) => (
    <ExtChips key={field} field={field} values={params} filters={filters} onChange={patch} />
  );
  const flags: [keyof GenerationParams, string][] = [
    ["deduplicate", "Скрыть дубли (приоритет XMM)"],
    ["exclude_named_npc", "Исключить именных НИПов"],
    ["include_any", "Включать биом any"],
    ["include_adjacent", "Смежные биомы"],
    ["allow_legendary", "Легендарные (только High)"],
    ["allow_fly", "Летающие"],
    ["allow_spellcasters", "Заклинатели"],
    ["allow_horde", "Разрешить орды"],
    ["use_dice_counts", "Количество кубиками"],
  ];
  const miscOptions = extOptions("misc_tags", filters);

  // Параметры совпадают с теми, что уйдут в автозаполнение
  const effective: GenerationParams = {
    ...params,
    environment: params.environment ?? null,
    difficulty: tableType === "single" ? (params.difficulty ?? "moderate") : null,
  };
  const basicCount =
    countSelected(params, [
      "anchor_types", "creature_types", "exclude_types", "sizes", "exclude_sizes",
      "alignments", "exclude_alignments",
    ]) +
    (params.environment != null ? 1 : 0) +
    (tableType === "hexcrawl_2d6" && params.hexcrawl_danger !== DEFAULT_PARAMS.hexcrawl_danger ? 1 : 0) +
    flags.filter(([key]) => Boolean(params[key]) !== Boolean(DEFAULT_PARAMS[key])).length;

  return (
    <div className={`${CARD} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={BTN}>
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          Параметры генерации
        </button>
        <div className="flex flex-wrap items-center gap-3">
          <PoolCounter tableId={tableId} tableTier={tableTier} params={effective} />
          <button type="button" onClick={onAutofill} disabled={busy} className={BTN_PRIMARY}>
            <Wand2 className="w-4 h-4" /> Автозаполнить таблицу
          </button>
        </div>
      </div>

      {open && (
        <div className="space-y-3 border-t border-zinc-800 pt-3">
          <Accordion title="Базовые" count={basicCount} defaultOpen>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-zinc-400">
              <label className="space-y-1">
                <span>Переопределить биом</span>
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
            {/* Тема — предпочтение, а не фильтр: исключения делаются в «Типах существ» */}
            <Chips
              twoState
              label="Тема региона (около 40% боевых слотов)"
              options={same(filters?.creature_types ?? [])}
              selected={params.anchor_types ?? []}
              onChange={(value) => patch({ anchor_types: value.length ? value : null })}
            />
            {chip("creature_types", "Типы существ", same(filters?.creature_types ?? []))}
            {ext("sizes")}
            {chip("alignments", "Мировоззрения", ALIGNMENTS)}
          </Accordion>

          <Accordion title="Источники" count={countSelected(params, ["sources", "exclude_sources"])}>
            <SourcesFilter
              available={filters?.sources ?? []}
              selected={params.sources ?? []}
              excluded={params.exclude_sources ?? []}
              onChange={(inc, exc) => patchPair("sources", inc, exc)}
            />
          </Accordion>

          <Accordion title="Бой и контроль" count={countSelected(params, withExcludeKeys(COMBAT_KEYS))}>
            {chip("damage_tags", "Наносят урон", DAMAGE_TAGS)}
            {ext("conditions")}
            {ext("saves")}
            {ext("action_tags")}
            {ext("trait_tags")}
            <Chips
              label="Расширенная тактика"
              options={miscOptions.length ? miscOptions : MISC_FALLBACK}
              selected={params.misc_tags ?? []}
              excluded={params.exclude_misc_tags ?? []}
              onChange={(inc, exc) => patchPair("misc_tags", inc, exc)}
            />
          </Accordion>

          <Accordion title="Чувства, мобильность и защита" count={countSelected(params, withExcludeKeys(SENSE_KEYS))}>
            {ext("sense_tags")}
            {ext("movement_tags")}
            {ext("damage_immunities")}
            {ext("damage_resistances")}
            <div className="space-y-2">
              <p className="text-xs text-zinc-400">Особенности статблока</p>
              {(Object.keys(EXT_BOOL_LABELS) as (keyof typeof EXT_BOOL_LABELS)[]).map((key) => (
                <TriState
                  key={key}
                  label={EXT_BOOL_LABELS[key]}
                  value={params[key]}
                  onChange={(value) => patch({ [key]: value })}
                />
              ))}
            </div>
          </Accordion>

          <Accordion title="Фракции и добыча" count={countSelected(params, withExcludeKeys(FACTION_KEYS))}>
            {ext("creature_tags")}
            {ext("treasure")}
          </Accordion>

          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_PARAMS, ...clearExtended() })}
            className={BTN}
          >
            Сбросить параметры
          </button>
        </div>
      )}
    </div>
  );
}
