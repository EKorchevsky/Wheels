"use client";

import React, { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { defaultRuleset, mergeRuleset } from "@/lib/hexcrawlDefaults";
import type {
  DangerLevel,
  HexcrawlRulesetConfig,
  HexcrawlWatchState,
  StandingOrder,
} from "@/types/maps";

interface Props {
  ruleset: HexcrawlRulesetConfig;
  watchState: HexcrawlWatchState;
  onClose: () => void;
  onSave: (ruleset: HexcrawlRulesetConfig, watchState: HexcrawlWatchState) => Promise<void>;
}

const inputCls =
  "w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-sm text-zinc-100 focus:outline-none focus:border-sky-500";
const labelCls = "block text-xs text-zinc-400 space-y-1";
const btnGhost =
  "inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-zinc-300 hover:bg-zinc-800 cursor-pointer";

type TabKey = "watch" | "checks" | "nav" | "details" | "orders";
const TABS: { key: TabKey; label: string }[] = [
  { key: "watch", label: "Вахты и движение" },
  { key: "checks", label: "Проверки столкновений" },
  { key: "nav", label: "Навигация и отклонения" },
  { key: "details", label: "Детализация встреч" },
  { key: "orders", label: "Постоянные приказы" },
];

const DANGER_LABELS: Record<DangerLevel, string> = {
  safe: "Безопасно (safe)",
  borderland: "Пограничье (borderland)",
  dangerous: "Опасно (dangerous)",
  deadly: "Смертельно (deadly)",
};

const ROLES = ["Навигатор", "Дозорный", "Погонщик", "Разведчик", "Следопыт", "Добытчик"];

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function NumInput({
  value,
  onChange,
  nullable,
  step,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  nullable?: boolean;
  step?: number;
}) {
  return (
    <input
      type="number"
      step={step}
      value={value ?? ""}
      placeholder={nullable ? "∞" : undefined}
      onChange={(e) => {
        const n = e.target.valueAsNumber;
        if (Number.isNaN(n)) onChange(nullable ? null : 0);
        else onChange(n);
      }}
      className={inputCls}
    />
  );
}

/** Список чисел через запятую; разбирается при потере фокуса. */
function NumListInput({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const [text, setText] = useState(value.join(", "));
  return (
    <input
      value={text}
      placeholder="напр. 1, 2"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const nums = text
          .split(/[,\s;]+/)
          .map((t) => parseInt(t, 10))
          .filter((n) => Number.isFinite(n));
        onChange(nums);
        setText(nums.join(", "));
      }}
      className={inputCls}
    />
  );
}

export default function HexcrawlSettingsModal({ ruleset, watchState, onClose, onSave }: Props) {
  const [rs, setRs] = useState<HexcrawlRulesetConfig>(() => structuredClone(ruleset));
  const [ws, setWs] = useState<HexcrawlWatchState>(() => structuredClone(watchState));
  const [tab, setTab] = useState<TabKey>("watch");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Счётчик для пересоздания полей со списками при сбросе
  const [resetN, setResetN] = useState(0);
  const [newBiome, setNewBiome] = useState("");

  const patch = (p: Partial<HexcrawlRulesetConfig>) => setRs((r) => ({ ...r, ...p }));

  const reset = () => {
    if (!confirm("Сбросить все правила хекскроула к стандартным значениям? (Приказы сохранятся.)")) return;
    setRs(mergeRuleset(defaultRuleset()));
    setResetN((n) => n + 1);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const state = { ...ws, current_watch: Math.min(Math.max(1, ws.current_watch), rs.watches_per_day + 1, 48) };
      await onSave(rs, state);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить правила");
    } finally {
      setBusy(false);
    }
  };

  const setOrder = (id: string, p: Partial<StandingOrder>) =>
    setWs((s) => ({
      ...s,
      standing_orders: s.standing_orders.map((o) => (o.id === id ? { ...o, ...p } : o)),
    }));

  const ec = rs.encounter_check;
  const nav = rs.navigation;
  const wd = rs.wandering_details;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-zinc-900 border border-zinc-800 rounded-xl">
        <div className="flex items-center justify-between px-5 py-3 border-b border-zinc-800">
          <h2 className="font-semibold">Настройки хекскроула</h2>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="text-zinc-400 hover:text-zinc-200 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex flex-wrap gap-1 px-5 pt-3">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`px-3 py-1.5 rounded-lg text-sm cursor-pointer ${
                tab === t.key ? "bg-sky-600 text-white" : "text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5" key={resetN}>
          {tab === "watch" && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <label className={labelCls}>
                  Порог зума 24m → 12m
                  <NumInput step={0.05} value={rs.zoom_threshold_12m} onChange={(v) => patch({ zoom_threshold_12m: Math.max(0.01, v ?? 0.75) })} />
                </label>
                <label className={labelCls}>
                  Часов в вахте
                  <NumInput value={rs.hours_per_watch} onChange={(v) => patch({ hours_per_watch: Math.max(1, v ?? 1) })} />
                </label>
                <label className={labelCls}>
                  Вахт в сутках
                  <NumInput value={rs.watches_per_day} onChange={(v) => patch({ watches_per_day: Math.max(1, v ?? 1) })} />
                </label>
                <label className={labelCls}>
                  Вахта списания припасов
                  <NumInput value={rs.ration_watch} onChange={(v) => patch({ ration_watch: Math.max(1, v ?? 1) })} />
                </label>
                <label className={labelCls}>
                  Миль до ближней грани гекса
                  <NumInput value={rs.hex_travel.miles_near_edge} onChange={(v) => patch({ hex_travel: { ...rs.hex_travel, miles_near_edge: v ?? 0 } })} />
                </label>
                <label className={labelCls}>
                  Миль до дальней грани гекса
                  <NumInput value={rs.hex_travel.miles_far_edge} onChange={(v) => patch({ hex_travel: { ...rs.hex_travel, miles_far_edge: v ?? 0 } })} />
                </label>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-zinc-400 text-left">
                      <th className="pb-1 pr-2">Темп</th>
                      <th className="pb-1 pr-2">Название</th>
                      <th className="pb-1 pr-2">Миль/вахту</th>
                      <th className="pb-1 pr-2">Внимательность</th>
                      <th className="pb-1 pr-2">Навигация</th>
                      <th className="pb-1">Фуражировка</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(rs.paces).map(([key, p]) => {
                      const upd = (q: Partial<typeof p>) =>
                        patch({ paces: { ...rs.paces, [key]: { ...p, ...q } } });
                      return (
                        <tr key={key}>
                          <td className="pr-2 py-1 text-zinc-500">{key}</td>
                          <td className="pr-2 py-1"><input value={p.label} onChange={(e) => upd({ label: e.target.value })} className={inputCls} /></td>
                          <td className="pr-2 py-1"><NumInput step={0.5} value={p.miles_per_watch} onChange={(v) => upd({ miles_per_watch: v ?? 0 })} /></td>
                          <td className="pr-2 py-1"><NumInput value={p.perception_mod} onChange={(v) => upd({ perception_mod: v ?? 0 })} /></td>
                          <td className="pr-2 py-1"><NumInput value={p.navigation_mod} onChange={(v) => upd({ navigation_mod: v ?? 0 })} /></td>
                          <td className="py-1 text-center">
                            <input type="checkbox" checked={p.can_forage} onChange={(e) => upd({ can_forage: e.target.checked })} className="accent-sky-500" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {tab === "checks" && (
            <>
              <label className={`${labelCls} max-w-xs`}>
                Кость проверки столкновения
                <input value={ec.dice} onChange={(e) => patch({ encounter_check: { ...ec, dice: e.target.value } })} className={inputCls} />
              </label>
              <div>
                <h3 className="text-sm text-zinc-300 mb-2">Куб проверки по уровню опасности</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {(Object.keys(DANGER_LABELS) as DangerLevel[]).map((d) => (
                    <label key={d} className={labelCls}>
                      {d}
                      <input
                        value={ec.dice_by_danger[d]}
                        onChange={(e) =>
                          patch({ encounter_check: { ...ec, dice_by_danger: { ...ec.dice_by_danger, [d]: e.target.value } } })
                        }
                        className={inputCls}
                      />
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="text-sm text-zinc-300 mb-2">Грани бродячей встречи по уровню опасности</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(Object.keys(DANGER_LABELS) as DangerLevel[]).map((d) => (
                    <label key={d} className={labelCls}>
                      {DANGER_LABELS[d]}
                      <NumListInput
                        value={ec.wandering_rolls_by_danger[d]}
                        onChange={(v) =>
                          patch({ encounter_check: { ...ec, wandering_rolls_by_danger: { ...ec.wandering_rolls_by_danger, [d]: v } } })
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>
              <label className={`${labelCls} max-w-xs`}>
                Грани исследовательского столкновения
                <NumListInput value={ec.exploration_rolls} onChange={(v) => patch({ encounter_check: { ...ec, exploration_rolls: v } })} />
              </label>
              <label className="flex items-center gap-2 text-sm text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ec.exploration_requires_movement}
                  onChange={(e) => patch({ encounter_check: { ...ec, exploration_requires_movement: e.target.checked } })}
                  className="accent-sky-500"
                />
                Требуется движение / исследование
              </label>
            </>
          )}

          {tab === "nav" && (
            <>
              <div>
                <h3 className="text-sm text-zinc-300 mb-2">Базовые СЛ навигации по биомам</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {Object.entries(nav.base_dc_by_biome).map(([biome, dc]) => (
                    <div key={biome} className="flex items-center gap-2">
                      <span className="w-32 text-sm text-zinc-300 truncate">{biome}</span>
                      <NumInput value={dc} onChange={(v) => patch({ navigation: { ...nav, base_dc_by_biome: { ...nav.base_dc_by_biome, [biome]: v ?? 0 } } })} />
                      {biome !== "default" && (
                        <button
                          type="button"
                          aria-label="Удалить биом"
                          className={btnGhost}
                          onClick={() => {
                            const next = { ...nav.base_dc_by_biome };
                            delete next[biome];
                            patch({ navigation: { ...nav, base_dc_by_biome: next } });
                          }}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-2 mt-2 max-w-sm">
                  <input value={newBiome} onChange={(e) => setNewBiome(e.target.value)} placeholder="ключ биома, напр. desert" className={inputCls} />
                  <button
                    type="button"
                    className={btnGhost}
                    onClick={() => {
                      const k = newBiome.trim().toLowerCase();
                      if (!k || k in nav.base_dc_by_biome) return;
                      patch({ navigation: { ...nav, base_dc_by_biome: { ...nav.base_dc_by_biome, [k]: 12 } } });
                      setNewBiome("");
                    }}
                  >
                    <Plus className="w-4 h-4" /> Добавить
                  </button>
                </div>
              </div>
              <label className={`${labelCls} max-w-xs`}>
                Кость отклонения
                <input value={nav.veer_dice} onChange={(e) => patch({ navigation: { ...nav, veer_dice: e.target.value } })} className={inputCls} />
              </label>
              <div>
                <h3 className="text-sm text-zinc-300 mb-2">Таблица направлений отклонения</h3>
                <div className="space-y-2">
                  {nav.veer_table.map((row, i) => {
                    const upd = (q: Partial<typeof row>) =>
                      patch({ navigation: { ...nav, veer_table: nav.veer_table.map((r, j) => (j === i ? { ...r, ...q } : r)) } });
                    return (
                      <div key={i} className="flex items-center gap-2">
                        <div className="w-20"><NumInput value={row.min} onChange={(v) => upd({ min: v ?? 0 })} /></div>
                        <span className="text-zinc-500">–</span>
                        <div className="w-20"><NumInput value={row.max} onChange={(v) => upd({ max: v ?? 0 })} /></div>
                        <input value={row.direction} onChange={(e) => upd({ direction: e.target.value })} className={inputCls} />
                        <button type="button" aria-label="Удалить строку" className={btnGhost} onClick={() => patch({ navigation: { ...nav, veer_table: nav.veer_table.filter((_, j) => j !== i) } })}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button type="button" className={`${btnGhost} mt-2`} onClick={() => patch({ navigation: { ...nav, veer_table: [...nav.veer_table, { min: 1, max: 1, direction: "" }] } })}>
                  <Plus className="w-4 h-4" /> Добавить строку
                </button>
              </div>
            </>
          )}

          {tab === "details" && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className={labelCls}>
                  Кость следов / логова
                  <input value={wd.sign_lair_dice} onChange={(e) => patch({ wandering_details: { ...wd, sign_lair_dice: e.target.value } })} className={inputCls} />
                </label>
                <label className={labelCls}>
                  Грани «следы»
                  <NumListInput value={wd.sign_rolls} onChange={(v) => patch({ wandering_details: { ...wd, sign_rolls: v } })} />
                </label>
                <label className={labelCls}>
                  Грани «логово»
                  <NumListInput value={wd.lair_rolls} onChange={(v) => patch({ wandering_details: { ...wd, lair_rolls: v } })} />
                </label>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <label className={labelCls}>
                  Кость дистанции
                  <input value={wd.distance_dice} onChange={(e) => patch({ wandering_details: { ...wd, distance_dice: e.target.value } })} className={inputCls} />
                </label>
                {(["poor", "moderate", "clear"] as const).map((k) => (
                  <label key={k} className={labelCls}>
                    Множитель: {k === "poor" ? "плохая" : k === "moderate" ? "средняя" : "хорошая"} видимость
                    <NumInput
                      value={wd.distance_multipliers[k]}
                      onChange={(v) => patch({ wandering_details: { ...wd, distance_multipliers: { ...wd.distance_multipliers, [k]: v ?? 0 } } })}
                    />
                  </label>
                ))}
              </div>
              <label className={`${labelCls} max-w-xs`}>
                Кость реакции
                <input value={wd.reaction_dice} onChange={(e) => patch({ wandering_details: { ...wd, reaction_dice: e.target.value } })} className={inputCls} />
              </label>
              <div>
                <h3 className="text-sm text-zinc-300 mb-2">Таблица реакции (пустая граница = без предела)</h3>
                <div className="space-y-2">
                  {wd.reaction_table.map((row, i) => {
                    const upd = (q: Partial<typeof row>) =>
                      patch({ wandering_details: { ...wd, reaction_table: wd.reaction_table.map((r, j) => (j === i ? { ...r, ...q } : r)) } });
                    return (
                      <div key={i} className="flex items-center gap-2">
                        <div className="w-20"><NumInput nullable value={row.min} onChange={(v) => upd({ min: v })} /></div>
                        <span className="text-zinc-500">–</span>
                        <div className="w-20"><NumInput nullable value={row.max} onChange={(v) => upd({ max: v })} /></div>
                        <input value={row.label} onChange={(e) => upd({ label: e.target.value })} className={inputCls} />
                        <button type="button" aria-label="Удалить строку" className={btnGhost} onClick={() => patch({ wandering_details: { ...wd, reaction_table: wd.reaction_table.filter((_, j) => j !== i) } })}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button type="button" className={`${btnGhost} mt-2`} onClick={() => patch({ wandering_details: { ...wd, reaction_table: [...wd.reaction_table, { min: null, max: null, label: "" }] } })}>
                  <Plus className="w-4 h-4" /> Добавить строку
                </button>
              </div>
            </>
          )}

          {tab === "orders" && (
            <div className="space-y-3">
              {ws.standing_orders.length === 0 && (
                <p className="text-sm text-zinc-500">Постоянных приказов пока нет.</p>
              )}
              {ws.standing_orders.map((o) => (
                <div key={o.id} className="grid grid-cols-2 md:grid-cols-[1.2fr_1fr_80px_80px_1.5fr_auto] gap-2 items-end border border-zinc-800 rounded-lg p-2">
                  <label className={labelCls}>
                    Персонаж
                    <input value={o.character_name} onChange={(e) => setOrder(o.id, { character_name: e.target.value })} className={inputCls} />
                  </label>
                  <label className={labelCls}>
                    Роль
                    <input list="hexcrawl-roles" value={o.role} onChange={(e) => setOrder(o.id, { role: e.target.value })} className={inputCls} />
                  </label>
                  <label className={labelCls}>
                    Бонус
                    <NumInput value={o.skill_bonus} onChange={(v) => setOrder(o.id, { skill_bonus: v ?? 0 })} />
                  </label>
                  <label className={labelCls}>
                    Пасс. Вним.
                    <NumInput value={o.passive_perception} onChange={(v) => setOrder(o.id, { passive_perception: v ?? 0 })} />
                  </label>
                  <label className={labelCls}>
                    Приказ по умолчанию
                    <input value={o.default_action} onChange={(e) => setOrder(o.id, { default_action: e.target.value })} className={inputCls} />
                  </label>
                  <button type="button" aria-label="Удалить приказ" className={btnGhost} onClick={() => setWs((s) => ({ ...s, standing_orders: s.standing_orders.filter((x) => x.id !== o.id) }))}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              <datalist id="hexcrawl-roles">
                {ROLES.map((r) => (<option key={r} value={r} />))}
              </datalist>
              <button
                type="button"
                className={btnGhost}
                onClick={() =>
                  setWs((s) => ({
                    ...s,
                    standing_orders: [
                      ...s.standing_orders,
                      { id: newId(), character_name: "", role: ROLES[0], skill_bonus: 0, passive_perception: 10, default_action: "" },
                    ],
                  }))
                }
              >
                <Plus className="w-4 h-4" /> Добавить персонажа
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-zinc-800">
          <button type="button" onClick={reset} className="px-3 py-1.5 rounded-lg text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer">
            Сбросить к стандарту
          </button>
          <div className="flex items-center gap-2">
            {error && <span className="text-sm text-rose-400">{error}</span>}
            <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer">
              Отмена
            </button>
            <button type="button" onClick={submit} disabled={busy} className="px-3 py-1.5 rounded-lg text-sm bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white cursor-pointer">
              {busy ? "Сохранение…" : "Сохранить правила"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
