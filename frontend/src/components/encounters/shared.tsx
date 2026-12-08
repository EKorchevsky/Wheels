"use client";

import FilterChip, { applyChipState, chipState, groupState } from "@/components/FilterChip";
import { formatSourceTooltip } from "@/lib/dndSources";
import React, { useEffect, useRef, useState } from "react";
import CustomSourcePresets from "./CustomSourcePresets";
import { ChevronDown, ChevronRight } from "lucide-react";
import { fetchMonsterFilters, fetchMonsters } from "@/lib/encounterApi";
import { ExtendedFilters, MonsterFilters, MonsterQuery, MonsterShort, TableType } from "@/types/encounters";

export const INPUT =
  "w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 outline-none focus:border-zinc-600 disabled:opacity-40";
export const BTN =
  "bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-default";
export const BTN_PRIMARY =
  "bg-zinc-100 hover:bg-white text-zinc-950 px-4 py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-default";
export const BTN_ICON =
  "p-1.5 rounded-lg border border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:text-zinc-100 hover:border-zinc-600 transition cursor-pointer disabled:opacity-40 disabled:cursor-default";
export const CARD = "bg-zinc-900 border border-zinc-800 rounded-xl p-4";

export const TABLE_TYPE_LABELS: Record<TableType, string> = {
  hexcrawl_2d6: "Гекскроул 2d6",
  region_d100: "Регион d100",
  region_d20: "Регион d20",
  single: "Одиночная сцена",
};

export const DIFFICULTY_LABELS: Record<string, string> = {
  none: "Нет врагов",
  low: "Низкая",
  moderate: "Средняя",
  high: "Высокая",
  beyond_high: "Выше высокой",
};

const DIFFICULTY_COLORS: Record<string, string> = {
  none: "text-zinc-400 border-zinc-800 bg-zinc-900/60",
  low: "text-emerald-400 border-emerald-800/50 bg-emerald-950/20",
  moderate: "text-amber-400 border-amber-800/50 bg-amber-950/20",
  high: "text-orange-400 border-orange-800/50 bg-orange-950/20",
  beyond_high: "text-red-400 border-red-800/60 bg-red-950/30",
};

export function DifficultyBadge({ value }: { value: string }) {
  return (
    <span
      className={`text-[11px] px-1.5 py-0.5 rounded border whitespace-nowrap ${
        DIFFICULTY_COLORS[value] ?? DIFFICULTY_COLORS.none
      }`}
    >
      {DIFFICULTY_LABELS[value] ?? value}
    </span>
  );
}

const BIOMES: Record<string, string> = {
  arctic: "Арктика",
  coastal: "Побережье",
  desert: "Пустыня",
  forest: "Лес",
  grassland: "Луга",
  hill: "Холмы",
  mountain: "Горы",
  swamp: "Болото",
  underdark: "Подземье",
  underwater: "Под водой",
  urban: "Город",
};

export function biomeLabel(value: string): string {
  return BIOMES[value] ?? value;
}

/** Основные биомы плюс те, что есть в импортированных данных. */
export function biomeOptions(filters: MonsterFilters | null, current?: string | null): string[] {
  const extra = [...(filters?.environments ?? []), ...(current ? [current] : [])];
  return Array.from(new Set([...Object.keys(BIOMES), ...extra])).filter((v) => v !== "any");
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Неизвестная ошибка";
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div role="alert" className="p-3 bg-red-950/40 border border-red-800 text-red-300 rounded-xl text-xs">
      {message}
    </div>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Один изменяющий запрос за раз; ref отсекает двойной клик до перерисовки. */
export function useActionLock() {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  async function run(action: () => Promise<void>, onError: (message: string) => void) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
    } catch (err: unknown) {
      onError(errorMessage(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return { busy, run };
}

export type ActionLock = ReturnType<typeof useActionLock>;

export function useMonsterFilters(version: number): {
  filters: MonsterFilters | null;
  error: string | null;
} {
  const [state, setState] = useState<{ filters: MonsterFilters | null; error: string | null }>({
    filters: null,
    error: null,
  });
  useEffect(() => {
    let cancelled = false;
    fetchMonsterFilters()
      .then((data) => {
        if (!cancelled) setState({ filters: data, error: null });
      })
      .catch((err: unknown) => {
        // Прежние фильтры остаются, чтобы списки не опустели из-за разового сбоя
        if (!cancelled) {
          setState((prev) => ({ ...prev, error: `Не удалось загрузить фильтры: ${errorMessage(err)}` }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [version]);
  return state;
}

const PAGE_SIZE = 48;

interface SearchResult {
  key: string;
  items: MonsterShort[];
  total: number;
  error: string | null;
}

/** Поиск по бестиарию с паузой ввода и подгрузкой по PAGE_SIZE; запоздавшие ответы отбрасываются. */
export function useMonsterSearch(query: MonsterQuery, version = 0) {
  const queryJson = JSON.stringify(query);
  const key = `${version}:${queryJson}`;
  const [result, setResult] = useState<SearchResult | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchMonsters({ ...(JSON.parse(queryJson) as MonsterQuery), limit: PAGE_SIZE, offset: 0 })
        .then((data) => {
          if (!cancelled) setResult({ key, items: data.items, total: data.total, error: null });
        })
        .catch((err: unknown) => {
          if (!cancelled) setResult({ key, items: [], total: 0, error: errorMessage(err) });
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, queryJson]);

  async function loadMore() {
    if (!result || result.key !== key || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const data = await fetchMonsters({ ...query, limit: PAGE_SIZE, offset: result.items.length });
      setResult((prev) =>
        prev && prev.key === key
          ? { key, items: [...prev.items, ...data.items], total: data.total, error: null }
          : prev,
      );
    } catch (err: unknown) {
      setResult((prev) => (prev && prev.key === key ? { ...prev, error: errorMessage(err) } : prev));
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }

  const current = result && result.key === key ? result : null;
  return {
    loading: current === null,
    items: current?.items ?? [],
    total: current?.total ?? 0,
    error: current?.error ?? null,
    hasMore: current !== null && current.items.length < current.total,
    loadingMore,
    loadMore,
  };
}

// -------------------------------------------------------------------------
// Расширенные фильтры: подписи и общие компоненты
// -------------------------------------------------------------------------

type ExtListKey =
  | "sizes" | "creature_tags" | "conditions" | "saves" | "action_tags" | "trait_tags"
  | "misc_tags" | "sense_tags" | "movement_tags" | "damage_immunities" | "damage_resistances"
  | "treasure";
export type ExtBoolKey = "has_lair" | "has_bonus_action" | "has_reaction" | "has_telepathy";

export const EXT_LIST_KEYS: ExtListKey[] = [
  "sizes", "creature_tags", "conditions", "saves", "action_tags", "trait_tags", "misc_tags",
  "sense_tags", "movement_tags", "damage_immunities", "damage_resistances", "treasure",
];
export const EXT_BOOL_KEYS: ExtBoolKey[] = [
  "has_lair", "has_bonus_action", "has_reaction", "has_telepathy",
];
export const EXT_BOOL_LABELS: Record<ExtBoolKey, string> = {
  has_lair: "Есть логово",
  has_bonus_action: "Есть бонусное действие",
  has_reaction: "Есть реакция",
  has_telepathy: "Телепатия",
};

const SIZE_LABELS: Record<string, string> = {
  T: "Крошечный", S: "Маленький", M: "Средний", L: "Большой", H: "Огромный", G: "Громадный",
};
const CONDITION_LABELS: Record<string, string> = {
  blinded: "Ослепление", charmed: "Очарование", deafened: "Оглушение (глухота)",
  frightened: "Испуг", grappled: "Захват", incapacitated: "Недееспособность",
  invisible: "Невидимость", paralyzed: "Паралич", petrified: "Окаменение", poisoned: "Отравление",
  prone: "Сбит с ног", restrained: "Опутывание", stunned: "Ошеломление",
  unconscious: "Бессознательность", exhaustion: "Истощение", disease: "Болезнь",
};
const SAVE_LABELS: Record<string, string> = {
  str: "Сила", dex: "Ловкость", con: "Телосложение", int: "Интеллект", wis: "Мудрость",
  cha: "Харизма", strength: "Сила", dexterity: "Ловкость", constitution: "Телосложение",
  intelligence: "Интеллект", wisdom: "Мудрость", charisma: "Харизма",
};
const SENSE_LABELS: Record<string, string> = {
  D: "Тёмное зрение", SD: "Превосходное тёмное зрение", B: "Слепое зрение",
  T: "Чувство вибраций", U: "Истинное зрение",
};
const MISC_LABELS: Record<string, string> = {
  AOE: "Область (AoE)", CUR: "Проклятие", MA: "Ближние атаки", RA: "Дальние атаки",
  RCH: "Досягаемость", THW: "Метательное", MW: "Ближнее оружие", RW: "Дальнее оружие",
  HPR: "Восстановление хитов", DIS: "Болезнь",
  // Синонимы MW/RW: бэкенд сводит их к каноническим кодам, подписи — на случай старых значений
  MLW: "Ближнее оружие", RNG: "Дальнее оружие",
};
const CREATURE_TAG_LABELS: Record<string, string> = {
  chromatic: "Chromatic Dragons", metallic: "Metallic Dragons", gem: "Gem Dragons",
  goblinoid: "Goblinoids", "any race": "Any race",
};
const MOVEMENT_LABELS: Record<string, string> = {
  fly: "Полёт", swim: "Плавание", burrow: "Копание", climb: "Лазание", hover: "Парение",
  stealth: "Скрытность",
};
const TREASURE_LABELS: Record<string, string> = {
  any: "Любая", individual: "Личная", arcana: "Арканы", armaments: "Вооружение",
  implements: "Инструменты", relics: "Реликвии",
};
const TRAIT_LABELS: Record<string, string> = {
  Amphibious: "Земноводный", "Magic Resistance": "Сопротивление магии",
  "Pack Tactics": "Тактика стаи", Regeneration: "Регенерация", Flyby: "Облёт",
  "Keen Senses": "Острые чувства", "Legendary Resistance": "Легендарное сопротивление",
  "Siege Monster": "Разрушитель осад", "Sunlight Sensitivity": "Чувствительность к солнцу",
  "Undead Fortitude": "Стойкость нежити", Rampage: "Буйство", Aggressive: "Агрессивный",
  "False Appearance": "Ложный облик", "Spider Climb": "Паучье лазание",
  "Antimagic Susceptibility": "Уязвимость к антимагии", "Shapechanger": "Оборотень",
  "Innate Spellcasting": "Врождённое колдовство", Reckless: "Безрассудный",
};
const ACTION_LABELS: Record<string, string> = {
  Multiattack: "Мультиатака", Swallow: "Проглатывание", Grapple: "Захват", Shapechanger: "Смена облика",
  Teleport: "Телепортация", "Frightful Presence": "Устрашающее присутствие", Parry: "Парирование",
  Charge: "Рывок", Disengage: "Отход", Dodge: "Уклонение", Hide: "Скрытность",
};
const DAMAGE_LABELS: Record<string, string> = {
  acid: "Кислота", bludgeoning: "Дробящий", cold: "Холод", fire: "Огонь", force: "Силовое поле",
  lightning: "Электричество", necrotic: "Некротический", piercing: "Колющий", poison: "Яд",
  psychic: "Психический", radiant: "Излучение", slashing: "Рубящий", thunder: "Звук",
};

const EXT_DICTS: Record<ExtListKey, Record<string, string>> = {
  sizes: SIZE_LABELS, creature_tags: CREATURE_TAG_LABELS, conditions: CONDITION_LABELS, saves: SAVE_LABELS,
  action_tags: ACTION_LABELS, trait_tags: TRAIT_LABELS, misc_tags: MISC_LABELS,
  sense_tags: SENSE_LABELS, movement_tags: MOVEMENT_LABELS, damage_immunities: DAMAGE_LABELS,
  damage_resistances: DAMAGE_LABELS, treasure: TREASURE_LABELS,
};

export const EXT_TITLES: Record<ExtListKey, string> = {
  sizes: "Размер", creature_tags: "Подтипы и фракции", conditions: "Накладывают состояния",
  saves: "Требуют спасбросок", action_tags: "Действия", trait_tags: "Черты",
  misc_tags: "Расширенная тактика", sense_tags: "Чувства", movement_tags: "Мобильность и стелс",
  damage_immunities: "Иммунитеты к урону", damage_resistances: "Сопротивления урону",
  treasure: "Добыча",
};

/** Русская подпись кода; неизвестные значения (будущие книги) показываются как есть. */
export function extLabel(key: ExtListKey, value: string): string {
  const dict = EXT_DICTS[key];
  const known = dict[value] ?? dict[value.toLowerCase()];
  if (known) return known;
  // Каноничные подтипы приходят в нижнем регистре — показываем с заглавной
  if (key === "creature_tags") return value.replace(/(^|[\s-])(\p{L})/gu, (_, p, c) => p + c.toUpperCase());
  return value;
}

export function extOptions(key: ExtListKey, filters: MonsterFilters | null): [string, string][] {
  const values = (filters?.[key] as string[] | undefined) ?? [];
  return values.map((v) => [v, extLabel(key, v)]);
}

/** Ключи групп вместе с их парами exclude_*. */
export function withExcludeKeys(keys: readonly string[]): string[] {
  return keys.flatMap((k) => [k, `exclude_${k}`]);
}

/** Сколько фильтров выбрано среди переданных ключей (булевы — если не null/undefined). */
export function countSelected(
  values: object,
  keys: readonly string[],
): number {
  return keys.reduce((sum, key) => {
    const v = (values as Record<string, unknown>)[key];
    if (Array.isArray(v)) return sum + v.length;
    return sum + (v === undefined || v === null ? 0 : 1);
  }, 0);
}

export function Chips({
  label,
  options,
  selected,
  excluded = [],
  onChange,
  tooltip,
  twoState,
}: {
  label: string;
  options: [string, string][];
  selected: string[];
  excluded?: string[];
  onChange: (selected: string[], excluded: string[]) => void;
  twoState?: boolean;
  /** Подсказка по значению: мгновенная всплывающая и нативный title. */
  tooltip?: (value: string) => string;
}) {
  const [hint, setHint] = useState<{ text: string; style: React.CSSProperties } | null>(null);
  const showHint = (value: string, target: HTMLElement) => {
    if (!tooltip) return;
    const rect = target.getBoundingClientRect();
    const width = Math.min(288, window.innerWidth - 16);
    // Не даём подсказке выйти за правый край; у нижнего края показываем над чипом
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const above = rect.bottom + 72 > window.innerHeight;
    setHint({
      text: tooltip(value),
      style: above
        ? { left, maxWidth: width, bottom: window.innerHeight - rect.top + 4 }
        : { left, maxWidth: width, top: rect.bottom + 4 },
    });
  };
  // Выбранные значения, которых нет в списке, всё равно остаются видимыми
  const known = new Set(options.map(([v]) => v));
  const all: [string, string][] = [
    ...options,
    ...[...selected, ...excluded].filter((v) => !known.has(v)).map((v): [string, string] => [v, v]),
  ];
  if (all.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="text-xs text-zinc-400">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {all.map(([value, text]) => (
          <FilterChip
            key={value}
            state={chipState(value, selected, excluded)}
            twoState={twoState}
            title={tooltip?.(value)}
            onMouseEnter={(e) => showHint(value, e.currentTarget)}
            onMouseLeave={() => setHint(null)}
            onFocus={(e) => showHint(value, e.currentTarget)}
            onBlur={() => setHint(null)}
            onChange={(state) => onChange(...applyChipState([value], state, selected, excluded))}
          >
            {text}
          </FilterChip>
        ))}
      </div>
      {hint && (
        <div
          role="tooltip"
          style={hint.style}
          className="pointer-events-none fixed z-[100] w-max rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100 shadow-xl"
        >
          {hint.text}
        </div>
      )}
    </div>
  );
}

export const SOURCE_PRESETS: { label: string; values: string[] }[] = [
  { label: "2024 (XMM, MPMM)", values: ["XMM", "MPMM"] },
  { label: "2014 (MM, VGM, MTF)", values: ["MM", "VGM", "MTF"] },
  { label: "Homebrew", values: ["Homebrew"] },
];

/** Источники: поиск по коду и названию книги, пресеты и чипы «включить / исключить». */
export function SourcesFilter({
  available,
  selected,
  excluded,
  onChange,
}: {
  available: string[];
  selected: string[];
  excluded: string[];
  onChange: (selected: string[], excluded: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  // Формат «КОД — Название» покрывает оба вида поиска
  const visible = needle
    ? available.filter((s) => formatSourceTooltip(s).toLowerCase().includes(needle))
    : available;
  const presets = SOURCE_PRESETS.map((p) => ({
    label: p.label,
    values: p.values.filter((v) => available.includes(v)),
  })).filter((p) => p.values.length > 0);

  const count = selected.length + excluded.length;
  if (available.length === 0 && count === 0) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск по коду или названию книги..."
          aria-label="Поиск источника"
          className={`${INPUT} sm:max-w-xs`}
        />
        {count > 0 && (
          <button type="button" onClick={() => onChange([], [])} className={BTN}>
            Сбросить источники ({count})
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {presets.map((p) => (
          <FilterChip
            key={p.label}
            state={groupState(p.values, selected, excluded)}
            includeClassName="bg-amber-500/30 border-amber-500/30 text-amber-200 font-medium"
            onChange={(state) => onChange(...applyChipState(p.values, state, selected, excluded))}
          >
            {p.label}
          </FilterChip>
        ))}
        <CustomSourcePresets selected={selected} excluded={excluded} onChange={onChange} />
      </div>
      {/* Выбранные остаются видимыми, даже если не проходят поиск */}
      <Chips
        label={needle ? `Найдено: ${visible.length}` : `Источники (${available.length})`}
        options={visible.map((s): [string, string] => [s, s])}
        selected={selected}
        excluded={excluded}
        onChange={onChange}
        tooltip={formatSourceTooltip}
      />
    </div>
  );
}

/** Тристейт «Любой / Да / Нет» для булевых фильтров (null — не фильтровать). */
export function TriState({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean | null | undefined;
  onChange: (value: boolean | null) => void;
}) {
  const current = value === true ? "yes" : value === false ? "no" : "any";
  return (
    <label className="flex items-center justify-between gap-2 text-xs text-zinc-300">
      <span>{label}</span>
      <select
        value={current}
        onChange={(e) => onChange(e.target.value === "yes" ? true : e.target.value === "no" ? false : null)}
        className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-xs text-zinc-100"
      >
        <option value="any">Любой</option>
        <option value="yes">Требовать</option>
        <option value="no">Исключить</option>
      </select>
    </label>
  );
}

/** Сворачиваемая секция с бейджем количества выбранных фильтров. */
export function Accordion({
  title,
  count,
  defaultOpen = false,
  children,
}: {
  title: string;
  count: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border border-zinc-800 rounded-xl">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-zinc-200 cursor-pointer"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        {title}
        {count > 0 && (
          <span className="ml-1 px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[11px]">
            {count}
          </span>
        )}
      </button>
      {/* hidden вместо размонтирования — состояние не теряется */}
      <div hidden={!open} className="space-y-3 px-3 pb-3">
        {children}
      </div>
    </div>
  );
}

/** Чипы одной расширенной группы, привязанные к объекту фильтров. */
export function ExtChips({
  field,
  values,
  filters,
  onChange,
}: {
  field: ExtListKey;
  values: ExtendedFilters;
  filters: MonsterFilters | null;
  onChange: (change: ExtendedFilters) => void;
}) {
  return (
    <Chips
      label={EXT_TITLES[field]}
      options={extOptions(field, filters)}
      selected={values[field] ?? []}
      excluded={values[`exclude_${field}`] ?? []}
      onChange={(inc, exc) =>
        onChange({ [field]: inc.length ? inc : null, [`exclude_${field}`]: exc.length ? exc : null })
      }
    />
  );
}

export function clearExtended(): ExtendedFilters {
  return Object.fromEntries([...withExcludeKeys(EXT_LIST_KEYS), ...EXT_BOOL_KEYS].map((k) => [k, null]));
}
