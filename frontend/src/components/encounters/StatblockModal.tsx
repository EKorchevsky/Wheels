"use client";

import { formatSourceTooltip } from "@/lib/dndSources";
import React, { useEffect, useState } from "react";
import { Trash2, X } from "lucide-react";
import { fetchMonster } from "@/lib/encounterApi";
import { MonsterFull } from "@/types/encounters";
import { biomeLabel, ErrorBox, errorMessage } from "./shared";

type Obj = Record<string, unknown>;

const ABILITIES: [string, string][] = [
  ["str", "СИЛ"], ["dex", "ЛОВ"], ["con", "ТЕЛ"], ["int", "ИНТ"], ["wis", "МДР"], ["cha", "ХАР"],
];

const SIZES: Record<string, string> = {
  T: "Крошечный", S: "Маленький", M: "Средний", L: "Большой", H: "Огромный", G: "Громадный",
};

const ALIGNMENTS: Record<string, string> = {
  L: "законный", N: "нейтральный", C: "хаотичный", G: "добрый", E: "злой",
  U: "без мировоззрения", A: "любое",
};

const SPEEDS: Record<string, string> = {
  walk: "ходьба", fly: "полёт", swim: "плавание", climb: "лазание", burrow: "копание",
};

const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const signed = (value: number) => (value >= 0 ? `+${value}` : `${value}`);

/** Убирает разметку 5e.tools: {@spell fireball|phb} → fireball */
const stripTags = (text: string) =>
  text.replace(/\{@\w+ ([^}|]*)[^}]*\}/g, "$1");

/**
 * Сопротивления/иммунитеты: строки, объекты 2024 и 2014
 * ({resist|immune|conditionImmune: [...], note, preNote} или {special}) — вложенно.
 */
function defenses(value: unknown): string {
  return list(value)
    .map((item) => {
      if (typeof item === "string" || typeof item === "number") return stripTags(String(item));
      if (!isObj(item)) return "";
      if (typeof item.special === "string") return stripTags(item.special);
      const nested = Object.values(item).find(Array.isArray);
      return [item.preNote, defenses(nested), item.note]
        .filter((part): part is string => typeof part === "string" && part !== "")
        .join(" ");
    })
    .filter(Boolean)
    .join(", ");
}

function speedText(value: unknown): string {
  if (typeof value === "number") return `${value} фт.`;
  if (!isObj(value)) return "—";
  return Object.entries(SPEEDS)
    .flatMap(([key, label]) => {
      const speed = value[key];
      if (speed === undefined) return [];
      if (isObj(speed)) return [`${label} ${speed.number} фт. ${speed.condition ?? ""}`.trim()];
      return [`${label} ${speed} фт.`];
    })
    .join(", ");
}

function pairs(value: unknown): string {
  if (!isObj(value)) return "";
  return Object.entries(value)
    .filter(([, bonus]) => typeof bonus === "string" || typeof bonus === "number")
    .map(([name, bonus]) => `${name} ${bonus}`)
    .join(", ");
}

/** Рекурсивный вывод entries формата 5e.tools. */
function Entry({ value }: { value: unknown }): React.ReactNode {
  if (typeof value === "string" || typeof value === "number") return <p>{value}</p>;
  if (!isObj(value)) return null;

  if (value.type === "list") {
    return (
      <ul className="list-disc pl-4 space-y-1">
        {list(value.items).map((item, i) => (
          <li key={i}>
            <Entry value={item} />
          </li>
        ))}
      </ul>
    );
  }
  if (value.type === "table") {
    return (
      <table className="w-full text-left">
        <thead>
          <tr>
            {list(value.colLabels).map((label, i) => (
              <th key={i} className="pr-2">{String(label)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list(value.rows).map((row, i) => (
            <tr key={i}>
              {list(row).map((cell, j) => (
                <td key={j} className="pr-2 align-top">
                  <Entry value={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  return (
    <div className="space-y-1">
      {typeof value.name === "string" && <strong className="text-zinc-100">{value.name}. </strong>}
      {value.entry !== undefined && <Entry value={value.entry} />}
      {list(value.entries).map((entry, i) => (
        <Entry key={i} value={entry} />
      ))}
    </div>
  );
}

function Spellcasting({ block }: { block: Obj }) {
  const hidden = list(block.hidden);
  const spells = (value: unknown) =>
    list(value)
      .map((spell) => stripTags(isObj(spell) ? String(spell.entry ?? "") : String(spell)))
      .join(", ");

  const rows: [string, string][] = [];
  if (block.will && !hidden.includes("will")) rows.push(["Неограниченно", spells(block.will)]);
  const periods: [string, string][] = [
    ["daily", "в день"], ["rest", "за отдых"], ["restLong", "за долгий отдых"],
  ];
  for (const [key, period] of periods) {
    const group = block[key];
    if (!isObj(group) || hidden.includes(key)) continue;
    for (const [uses, value] of Object.entries(group)) {
      const each = uses.endsWith("e") ? " каждое" : "";
      rows.push([`${parseInt(uses, 10)}/${period}${each}`, spells(value)]);
    }
  }
  if (isObj(block.spells) && !hidden.includes("spells")) {
    // Формат 2014: "0" — заговоры, "1".."9" — ячейки (slots) и список заклинаний
    const levels = Object.entries(block.spells).sort(([a], [b]) => Number(a) - Number(b));
    for (const [level, value] of levels) {
      if (!isObj(value)) continue;
      const slots = typeof value.slots === "number" ? ` (ячеек: ${value.slots})` : "";
      const label = level === "0" ? "Заговоры" : `${level} круг${slots}`;
      rows.push([label, spells(value.spells)]);
    }
  }

  return (
    <div className="space-y-1">
      <strong className="text-zinc-100">{String(block.name ?? "Колдовство")}.</strong>
      {list(block.headerEntries).map((entry, i) => (
        <Entry key={i} value={entry} />
      ))}
      {rows.map(([label, value]) => (
        <p key={label}>
          <span className="text-zinc-400">{label}:</span> {value}
        </p>
      ))}
      {list(block.footerEntries).map((entry, i) => (
        <Entry key={i} value={entry} />
      ))}
    </div>
  );
}

function Line({ label, value }: { label: string; value: React.ReactNode }) {
  if (!value) return null;
  return (
    <p>
      <span className="font-semibold text-zinc-100">{label}:</span> {value}
    </p>
  );
}

function Statblock({ monster }: { monster: MonsterFull }) {
  const sb = monster.statblock;
  const hp = isObj(sb.hp) ? sb.hp : {};
  const dex = typeof sb.dex === "number" ? sb.dex : null;
  const proficiency = 2 + Math.max(0, Math.floor((monster.cr_numeric - 1) / 4));
  const initiative =
    typeof sb.initiative === "number"
      ? sb.initiative
      : dex === null
        ? null
        : Math.floor((dex - 10) / 2) +
          (isObj(sb.initiative) ? Number(sb.initiative.proficiency ?? 0) * proficiency : 0);

  const size = monster.size.split("/").map((s) => SIZES[s] ?? s).join(" или ");
  const tags = monster.creature_tags.length ? ` (${monster.creature_tags.join(", ")})` : "";
  const alignment = monster.alignment.map((a) => ALIGNMENTS[a] ?? a).join(" ");

  const spellcasting = list(sb.spellcasting).filter(isObj);
  const sections: [string, string, string][] = [
    ["trait", "Особенности", "Особенности"],
    ["action", "Действия", "action"],
    ["bonus", "Бонусные действия", "bonus"],
    ["reaction", "Реакции", "reaction"],
    ["legendary", "Легендарные действия", "legendary"],
  ];

  return (
    <div className="space-y-4 text-xs text-zinc-300 leading-relaxed">
      <p className="italic text-zinc-400">
        {size} {monster.creature_type}
        {tags}
        {alignment && `, ${alignment}`}
      </p>

      <div className="border-y border-zinc-800 py-2 space-y-0.5">
        <Line label="КД" value={monster.ac ?? "особый"} />
        <Line
          label="Хиты"
          value={
            hp.special
              ? String(hp.special)
              : `${monster.hp_avg ?? "—"}${hp.formula ? ` (${hp.formula})` : ""}`
          }
        />
        <Line label="Скорость" value={speedText(sb.speed)} />
        <Line label="Инициатива" value={initiative === null ? null : signed(initiative)} />
      </div>

      <div className="grid grid-cols-6 gap-1 text-center">
        {ABILITIES.map(([key, label]) => {
          const score = sb[key];
          return (
            <div key={key} className="bg-zinc-950 border border-zinc-800 rounded-lg py-1.5">
              <div className="text-[10px] text-zinc-500">{label}</div>
              <div className="font-semibold text-zinc-100">
                {typeof score === "number" ? score : "—"}
              </div>
              {typeof score === "number" && (
                <div className="text-zinc-400">{signed(Math.floor((score - 10) / 2))}</div>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-0.5">
        <Line label="Спасброски" value={pairs(sb.save)} />
        <Line label="Навыки" value={pairs(sb.skill)} />
        <Line label="Сопротивления" value={defenses(sb.resist)} />
        <Line label="Иммунитет к урону" value={defenses(sb.immune)} />
        <Line label="Иммунитет к состояниям" value={defenses(sb.conditionImmune)} />
        <Line
          label="Чувства"
          value={[
            list(sb.senses).join(", "),
            sb.passive !== undefined ? `пассивное восприятие ${sb.passive}` : "",
          ]
            .filter(Boolean)
            .join(", ")}
        />
        <Line label="Языки" value={list(sb.languages).join(", ")} />
        <Line
          label="CR"
          value={`${monster.cr} (${monster.xp} XP${
            monster.xp_lair ? `, в логове ${monster.xp_lair} XP` : ""
          })`}
        />
        <Line label="Местность" value={monster.environment.map(biomeLabel).join(", ")} />
      </div>

      {sections.map(([key, title, display]) => {
        const blocks = list(sb[key]);
        // Без displayAs колдовство относится к особенностям
        const casting = spellcasting.filter((s) =>
          key === "trait"
            ? !s.displayAs || s.displayAs === "trait"
            : s.displayAs === display,
        );
        if (!blocks.length && !casting.length) return null;
        return (
          <section key={key} className="space-y-2">
            <h4 className="text-sm font-semibold text-amber-300 border-b border-zinc-800 pb-1">
              {title}
            </h4>
            {key === "legendary" && typeof sb.legendaryActionsLair === "number" && (
              <p className="text-zinc-500">Использований в логове: {sb.legendaryActionsLair}</p>
            )}
            {blocks.map((block, i) => (
              <Entry key={i} value={block} />
            ))}
            {casting.map((block, i) => (
              <Spellcasting key={`s${i}`} block={block} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

/** Монтируется с key={monsterId}, поэтому состояние не переносится между монстрами. */
export default function StatblockModal({
  monsterId,
  onClose,
  onDelete,
}: {
  monsterId: number;
  onClose: () => void;
  /** Если передан, в шапке появляется кнопка «Удалить» */
  onDelete?: (name: string) => void;
}) {
  const [monster, setMonster] = useState<MonsterFull | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchMonster(monsterId)
      .then((data) => {
        if (!cancelled) setMonster(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [monsterId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-[60]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800 p-5 pb-3">
          <div>
            <h3 className="text-lg font-semibold text-white">{monster?.name ?? "Загрузка..."}</h3>
            {monster && (
              <p className="text-xs text-zinc-500">
                <span title={formatSourceTooltip(monster.source)}>{monster.source}</span>
                {monster.page !== null && `, стр. ${monster.page}`}
              </p>
            )}
          </div>
          <div className="flex items-center gap-3">
            {onDelete && monster && (
              <button
                type="button"
                onClick={() => onDelete(monster.name)}
                className="flex items-center gap-1 text-xs text-zinc-500 hover:text-red-400 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" /> Удалить
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="text-zinc-500 hover:text-zinc-300 cursor-pointer"
              aria-label="Закрыть"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="overflow-y-auto p-5 pt-3">
          {error && <ErrorBox message={error} />}
          {monster && <Statblock monster={monster} />}
        </div>
      </div>
    </div>
  );
}
