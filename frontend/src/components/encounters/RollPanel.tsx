"use client";

import React, { useState } from "react";
import { ClipboardCopy, Coins, Dices } from "lucide-react";
import { rollTable } from "@/lib/encounterApi";
import { AttitudePreset, RollResult, TableOut } from "@/types/encounters";
import {
  ActionLock,
  BTN,
  BTN_PRIMARY,
  CARD,
  DIFFICULTY_LABELS,
  DifficultyBadge,
  ErrorBox,
  INPUT,
} from "./shared";

const PRESETS: [AttitudePreset, string][] = [
  ["1d12", "1d12 — обычный"],
  ["1d6", "1d6 — хищник"],
  ["1d6+3", "1d6+3 — путник"],
  ["1d6+6", "1d6+6 — добродушный"],
];

export function rangeLabel(min: number, max: number, dice: string): string {
  const format = (n: number) => (dice === "1d100" ? String(n).padStart(2, "0") : String(n));
  return min === max ? format(min) : `${format(min)}–${format(max)}`;
}

function sceneMarkdown(table: TableOut, result: RollResult, slot: string): string {
  const lines = [
    `### 🎲 ${table.name}: выпало ${result.roll} (слот ${slot})`,
    result.title ? `**${result.title}**` : "",
  ];
  if (result.is_empty) {
    lines.push("Ничего не происходит.");
  } else {
    for (const m of result.monsters) {
      lines.push(
        `- ${m.name} × ${m.count} (${m.count_formula})${m.in_lair ? ", в логове" : ""} — ${m.xp_total} XP`,
      );
    }
    if (result.difficulty) {
      lines.push(
        "",
        `**XP:** ${result.total_xp} · **Сложность:** ${DIFFICULTY_LABELS[result.difficulty] ?? result.difficulty}`,
      );
    }
  }
  const details: [string, string | null][] = [
    ["Отношение", result.attitude && `${result.attitude} (${result.attitude_roll})`],
    ["Личность", result.personality],
    ["Взаимоотношения", result.relationship],
    ["Дистанция обнаружения", result.distance_ft === null ? null : `${result.distance_ft} фт.${result.distance_formula ? ` (${result.distance_formula})` : ""}`],
    ["Ситуация", result.situation],
  ];
  for (const [label, value] of details) {
    if (value) lines.push(`**${label}:** ${value}  `);
  }
  return lines.filter((line, i) => line !== "" || i > 1).join("\n");
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return;
  }
  // По HTTP с другого устройства Clipboard API недоступен
  const area = document.createElement("textarea");
  area.value = text;
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) throw new Error("Браузер не разрешил копирование");
}

export default function RollPanel({
  table,
  lock,
  onOpenMonster,
  onLoot,
}: {
  table: TableOut;
  lock: ActionLock;
  onOpenMonster: (id: number) => void;
  onLoot: (entryId: number, counts: Map<number, number>) => void;
}) {
  const [preset, setPreset] = useState<AttitudePreset>("1d12");
  const [rolled, setRolled] = useState<{ result: RollResult; slot: string; markdown: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleRoll() {
    setError(null);
    lock.run(async () => {
      const result = await rollTable(table.id, { attitude_preset: preset });
      const entry = table.entries.find((e) => e.id === result.entry_id);
      // Слот и текст фиксируются на момент броска: таблицу могут изменить позже
      const slot = entry ? rangeLabel(entry.roll_min, entry.roll_max, table.dice_formula) : "—";
      setRolled({ result, slot, markdown: sceneMarkdown(table, result, slot) });
      setCopied(false);
    }, setError);
  }

  function handleCopy() {
    if (!rolled) return;
    copyText(rolled.markdown)
      .then(() => setCopied(true))
      .catch((err: Error) => setError(err.message));
  }

  const result = rolled?.result;
  const details: [string, React.ReactNode][] = result
    ? [
        ["Отношение", result.attitude && `${result.attitude} (${result.attitude_roll})`],
        ["Личность", result.personality],
        ["Взаимоотношения", result.relationship],
        ["Дистанция обнаружения", result.distance_ft !== null && `${result.distance_ft} фт.${result.distance_formula ? ` (${result.distance_formula})` : ""}`],
        ["Ситуация", result.situation],
      ]
    : [];

  return (
    <div className={`${CARD} space-y-3`}>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          Кубик отношения:
          <select value={preset} onChange={(e) => setPreset(e.target.value as AttitudePreset)} className={`${INPUT} !w-auto`}>
            {PRESETS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={handleRoll}
          disabled={lock.busy || table.entries.length === 0}
          className={BTN_PRIMARY}
        >
          <Dices className="w-4 h-4" /> Бросить по таблице
        </button>
      </div>

      {error && <ErrorBox message={error} />}

      {rolled && result && (
        <div className="border border-amber-500/30 bg-amber-500/5 rounded-xl p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span className="text-2xl font-bold text-amber-300 font-mono">{result.roll}</span>
              <div>
                <div className="text-sm font-semibold text-white">
                  {result.title ?? (result.is_empty ? "Ничего не происходит" : "Без названия")}
                </div>
                <div className="text-zinc-500">слот {rolled.slot}</div>
              </div>
              {result.difficulty && <DifficultyBadge value={result.difficulty} />}
            </div>
            {result.entry_id !== null && result.monsters.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onLoot(result.entry_id!, new Map(result.monsters.map((m) => [m.monster_id, m.count])))
                }
                className={BTN}
              >
                <Coins className="w-3.5 h-3.5" /> Добыча
              </button>
            )}
            <button type="button" onClick={handleCopy} className={BTN}>
              <ClipboardCopy className="w-3.5 h-3.5" />
              {copied ? "Скопировано" : "Копировать сцену в Markdown"}
            </button>
          </div>

          {result.monsters.length > 0 && (
            <ul className="space-y-1">
              {result.monsters.map((m, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => onOpenMonster(m.monster_id)}
                    className="font-medium text-white hover:text-amber-400 hover:underline cursor-pointer"
                  >
                    {m.name}
                  </button>{" "}
                  <span className="font-mono text-amber-300">
                    {m.count_formula} → {m.count} шт.
                  </span>{" "}
                  <span className="text-zinc-500">
                    {m.xp_total} XP{m.in_lair && " · в логове"}
                  </span>
                </li>
              ))}
              <li className="text-zinc-300 font-semibold">Итого: {result.total_xp} XP</li>
            </ul>
          )}

          <dl className="space-y-1">
            {details.map(
              ([label, value]) =>
                value && (
                  <div key={label}>
                    <dt className="inline text-zinc-500">{label}: </dt>
                    <dd className="inline text-zinc-200">{value}</dd>
                  </div>
                ),
            )}
          </dl>

          {result.warnings.map((warning) => (
            <p key={warning} className="text-amber-400">⚠ {warning}</p>
          ))}
        </div>
      )}
    </div>
  );
}
