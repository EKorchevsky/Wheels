"use client";

import { formatSourceTooltip } from "@/lib/dndSources";
import React, { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import {
  addEntryMonster,
  createEntry,
  deleteEntryMonster,
  updateEntry,
  updateEntryMonster,
} from "@/lib/encounterApi";
import { Difficulty, EntryOut } from "@/types/encounters";
import {
  ActionLock,
  BTN,
  BTN_ICON,
  BTN_PRIMARY,
  Checkbox,
  DIFFICULTY_LABELS,
  ErrorBox,
  INPUT,
  useMonsterSearch,
} from "./shared";

interface DraftMonster {
  linkId: number | null; // null — ещё не сохранён
  monsterId: number;
  name: string;
  cr: string;
  countFormula: string;
  inLair: boolean;
}

const MAX_SITUATIONS = 3;

/** Те же правила, что и на сервере: целое число или XdY±Z, максимум не меньше 1. */
function isValidFormula(value: string): boolean {
  const text = value.replace(/\s+/g, "").toLowerCase();
  if (/^\d{1,4}$/.test(text)) return Number(text) >= 1;
  const match = /^(\d{1,3})d(\d{1,4})([+-]\d{1,4})?$/.exec(text);
  if (!match) return false;
  const [count, sides, modifier] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
  return count >= 1 && count <= 100 && sides >= 1 && count * sides + modifier >= 1;
}

function MonsterPicker({
  onPick,
  onOpen,
}: {
  onPick: (monster: { id: number; name: string; cr: string }) => void;
  onOpen: (id: number) => void;
}) {
  const [search, setSearch] = useState("");
  const { items, loading, error, hasMore, loadingMore, loadMore } = useMonsterSearch({
    search: search.trim() || undefined,
  });

  return (
    <div className="space-y-1.5">
      <input
        type="text"
        placeholder="Добавить монстра: поиск по бестиарию..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
        className={INPUT}
      />
      <div className="max-h-40 overflow-y-auto space-y-1">
        {loading && <p className="text-zinc-500">Загрузка...</p>}
        {error && <p className="text-red-400">{error}</p>}
        {!loading && !error && items.length === 0 && <p className="text-zinc-500">Ничего не найдено</p>}
        {items.map((monster) => (
          <div
            key={monster.id}
            className="flex items-center justify-between gap-2 border border-zinc-800 bg-zinc-950/60 rounded px-2 py-1"
          >
            <button
              type="button"
              onClick={() => onOpen(monster.id)}
              className="text-left hover:text-amber-400 hover:underline cursor-pointer"
            >
              {monster.name}{" "}
              <span className="text-zinc-500">
                CR {monster.cr} · {monster.xp} XP ·{" "}
                <span title={formatSourceTooltip(monster.source)}>{monster.source}</span>
              </span>
            </button>
            <button type="button" onClick={() => onPick(monster)} className={BTN_ICON} title="Добавить в строку">
              <Plus className="w-3 h-3" />
            </button>
          </div>
        ))}
        {hasMore && (
          <button type="button" onClick={loadMore} disabled={loadingMore} className={`${BTN} w-full`}>
            {loadingMore ? "Загрузка..." : "Показать ещё"}
          </button>
        )}
      </div>
    </div>
  );
}

export default function EntryEditorModal({
  tableId,
  entry,
  maxRoll,
  lock,
  onClose,
  onSaved,
  onOpenMonster,
}: {
  tableId: number;
  entry: EntryOut | null; // null — новая строка
  maxRoll: number;
  lock: ActionLock;
  onClose: () => void;
  /** error задан, если строка сохранилась лишь частично */
  onSaved: (error?: string) => Promise<void>;
  onOpenMonster: (id: number) => void;
}) {
  const [rollMin, setRollMin] = useState(String(entry?.roll_min ?? 1));
  const [rollMax, setRollMax] = useState(String(entry?.roll_max ?? 1));
  const [title, setTitle] = useState(entry?.title ?? "");
  const [isEmpty, setIsEmpty] = useState(entry?.is_empty ?? false);
  const [difficulty, setDifficulty] = useState<Difficulty | "">(entry?.target_difficulty ?? "");
  const [conditionTag, setConditionTag] = useState(entry?.condition_tag ?? "");
  const [situations, setSituations] = useState<string[]>(entry?.situations ?? []);
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [monsters, setMonsters] = useState<DraftMonster[]>(
    () =>
      entry?.monsters.map((m) => ({
        linkId: m.id,
        monsterId: m.monster_id,
        name: m.monster.name,
        cr: m.monster.cr,
        countFormula: m.count_formula,
        inLair: m.in_lair,
      })) ?? [],
  );
  const [error, setError] = useState<string | null>(null);

  function patchMonster(index: number, change: Partial<DraftMonster>) {
    setMonsters((prev) => prev.map((m, i) => (i === index ? { ...m, ...change } : m)));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const min = Number(rollMin);
    const max = Number(rollMax);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max > 100 || min > max) {
      setError("Диапазон броска: целые числа от 1 до 100, «от» не больше «до»");
      return;
    }
    const draft = isEmpty ? [] : monsters;
    const invalid = draft.find((m) => !isValidFormula(m.countFormula));
    if (invalid) {
      setError(`${invalid.name}: неверная формула количества (примеры: 1, 2d6, 1d4+1)`);
      return;
    }

    const fields = {
      roll_min: min,
      roll_max: max,
      title: title.trim() || null,
      is_empty: isEmpty,
      target_difficulty: difficulty || null,
      condition_tag: conditionTag.trim() || null,
      situations: situations.map((s) => s.trim()).filter(Boolean),
      notes: notes.trim() || null,
    };
    setError(null);

    lock.run(async () => {
      if (!entry) {
        await createEntry(tableId, {
          ...fields,
          monsters: draft.map((m) => ({
            monster_id: m.monsterId,
            count_formula: m.countFormula,
            in_lair: m.inLair,
          })),
        });
        await onSaved();
        return;
      }

      let changed = false;
      try {
        for (const old of entry.monsters) {
          if (!draft.some((m) => m.linkId === old.id)) {
            await deleteEntryMonster(old.id);
            changed = true;
          }
        }
        for (const m of draft) {
          const payload = { count_formula: m.countFormula, in_lair: m.inLair };
          const old = entry.monsters.find((o) => o.id === m.linkId);
          if (!old) {
            await addEntryMonster(entry.id, { monster_id: m.monsterId, ...payload });
          } else if (old.count_formula !== m.countFormula || old.in_lair !== m.inLair) {
            await updateEntryMonster(old.id, payload);
          } else {
            continue;
          }
          changed = true;
        }
        // Последним: добавление монстра на сервере снимает is_empty
        await updateEntry(entry.id, fields);
      } catch (err) {
        if (!changed) throw err;
        // Повторное сохранение того же черновика задвоило бы монстров
        await onSaved(`Строка сохранена не полностью, проверьте её: ${(err as Error).message}`);
        return;
      }
      await onSaved();
    }, setError);
  }

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <form
        onSubmit={handleSubmit}
        className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl text-xs"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 p-5 pb-3">
          <h3 className="text-base font-semibold text-white">
            {entry ? "Редактирование строки" : "Новая строка"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={lock.busy}
            className="text-zinc-500 hover:text-zinc-300 cursor-pointer"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="space-y-1 text-zinc-400">
              <span>Бросок от</span>
              <input type="number" min={1} max={100} value={rollMin} onChange={(e) => setRollMin(e.target.value)} className={INPUT} />
            </label>
            <label className="space-y-1 text-zinc-400">
              <span>до (кость: {maxRoll})</span>
              <input type="number" min={1} max={100} value={rollMax} onChange={(e) => setRollMax(e.target.value)} className={INPUT} />
            </label>
            <label className="space-y-1 text-zinc-400">
              <span>Сложность</span>
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty | "")} className={INPUT}>
                <option value="">не задана</option>
                {(["low", "moderate", "high"] as const).map((d) => (
                  <option key={d} value={d}>{DIFFICULTY_LABELS[d]}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-zinc-400">
              <span>Условие</span>
              <input
                type="text"
                maxLength={100}
                list="condition-tags"
                placeholder="День / Ночь / Дорога"
                value={conditionTag}
                onChange={(e) => setConditionTag(e.target.value)}
                className={INPUT}
              />
              <datalist id="condition-tags">
                <option value="День" />
                <option value="Ночь" />
                <option value="Дорога" />
              </datalist>
            </label>
          </div>

          <label className="block space-y-1 text-zinc-400">
            <span>Название</span>
            <input type="text" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={INPUT} />
          </label>

          <Checkbox label="Пусто / Ничего" checked={isEmpty} onChange={setIsEmpty} />

          {isEmpty ? (
            monsters.length > 0 && (
              <p className="text-amber-400">При сохранении монстры будут убраны из строки.</p>
            )
          ) : (
            <div className="space-y-2">
              <p className="text-zinc-400">Состав</p>
              {monsters.map((m, index) => (
                <div key={m.linkId ?? `new-${index}-${m.monsterId}`} className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenMonster(m.monsterId)}
                    className="flex-1 min-w-32 text-left text-zinc-100 hover:text-amber-400 hover:underline cursor-pointer"
                  >
                    {m.name} <span className="text-zinc-500">CR {m.cr}</span>
                  </button>
                  <input
                    type="text"
                    value={m.countFormula}
                    onChange={(e) => patchMonster(index, { countFormula: e.target.value })}
                    className={`${INPUT} !w-24 font-mono`}
                    aria-label="Формула количества"
                  />
                  <Checkbox label="в логове" checked={m.inLair} onChange={(v) => patchMonster(index, { inLair: v })} />
                  <button
                    type="button"
                    onClick={() => setMonsters((prev) => prev.filter((_, i) => i !== index))}
                    className={BTN_ICON}
                    title="Убрать из строки"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <MonsterPicker
                onOpen={onOpenMonster}
                onPick={(m) =>
                  setMonsters((prev) => [
                    ...prev,
                    { linkId: null, monsterId: m.id, name: m.name, cr: m.cr, countFormula: "1", inLair: false },
                  ])
                }
              />
            </div>
          )}

          <div className="space-y-2">
            <p className="text-zinc-400">Ситуации (при броске выбирается одна)</p>
            {situations.map((situation, index) => (
              <div key={index} className="flex gap-2">
                <input
                  type="text"
                  value={situation}
                  onChange={(e) =>
                    setSituations((prev) => prev.map((s, i) => (i === index ? e.target.value : s)))
                  }
                  className={INPUT}
                />
                <button
                  type="button"
                  onClick={() => setSituations((prev) => prev.filter((_, i) => i !== index))}
                  className={BTN_ICON}
                  title="Удалить ситуацию"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {situations.length < MAX_SITUATIONS && (
              <button type="button" onClick={() => setSituations((prev) => [...prev, ""])} className={BTN}>
                <Plus className="w-3.5 h-3.5" /> Ситуация
              </button>
            )}
          </div>

          <label className="block space-y-1 text-zinc-400">
            <span>Заметки</span>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={INPUT} />
          </label>

          {error && <ErrorBox message={error} />}
        </div>

        <div className="border-t border-zinc-800 p-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={lock.busy} className={BTN}>
            Отмена
          </button>
          <button type="submit" disabled={lock.busy} className={BTN_PRIMARY}>
            {lock.busy ? "Сохранение..." : "Сохранить"}
          </button>
        </div>
      </form>
    </div>
  );
}
