"use client";

import React, { useState } from "react";
import { useSourcePresets } from "@/lib/sourcePresets";

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((v) => b.includes(v));

function describe(include: string[], exclude: string[]): string {
  return [
    include.length > 0 && `Включены: ${include.join(", ")}`,
    exclude.length > 0 && `Исключены: ${exclude.join(", ")}`,
  ]
    .filter(Boolean)
    .join(" | ");
}

const SMALL = "px-2 py-1 rounded-lg text-xs border transition cursor-pointer disabled:opacity-40 disabled:cursor-default";
const IDLE = "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200";

/** Свои пресеты источников и кнопка сохранения; рендерится в одном ряду со встроенными. */
export default function CustomSourcePresets({
  selected,
  excluded,
  onChange,
}: {
  selected: string[];
  excluded: string[];
  onChange: (selected: string[], excluded: string[]) => void;
}) {
  const { presets, addPreset, deletePreset } = useSourcePresets();
  const [name, setName] = useState<string | null>(null); // null — форма закрыта
  const empty = selected.length + excluded.length === 0;

  const save = () => {
    if (name !== null && addPreset(name, selected, excluded)) setName(null);
  };

  return (
    <>
      {presets.map((p) => {
        const active = sameSet(p.include, selected) && sameSet(p.exclude, excluded);
        return (
          <span
            key={p.id}
            className={`inline-flex items-stretch rounded-lg border text-xs ${
              active ? "bg-amber-500/30 border-amber-500/30 text-amber-200 font-medium" : IDLE
            }`}
          >
            <button
              type="button"
              aria-pressed={active}
              title={describe(p.include, p.exclude)}
              onClick={() => (active ? onChange([], []) : onChange([...p.include], [...p.exclude]))}
              className="pl-2 pr-1 py-1 cursor-pointer"
            >
              {p.name}
            </button>
            <button
              type="button"
              aria-label={`Удалить пресет ${p.name}`}
              title="Удалить пресет"
              onClick={(e) => {
                e.stopPropagation();
                deletePreset(p.id);
              }}
              className="pl-1 pr-2 py-1 opacity-60 hover:opacity-100 hover:text-red-400 cursor-pointer"
            >
              ×
            </button>
          </span>
        );
      })}
      {name === null || empty ? (
        <button
          type="button"
          disabled={empty}
          title={empty ? "Сначала выберите или исключите источники" : describe(selected, excluded)}
          onClick={() => setName("")}
          className={`${SMALL} ${IDLE} border-dashed`}
        >
          + Сохранить пресет
        </button>
      ) : (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              } else if (e.key === "Escape") {
                e.stopPropagation();
                setName(null);
              }
            }}
            placeholder="Название пресета..."
            aria-label="Название пресета"
            maxLength={60}
            className="w-44 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-xs text-zinc-100 outline-none focus:border-zinc-600"
          />
          <button type="button" disabled={!name.trim()} onClick={save} className={`${SMALL} ${IDLE}`}>
            Сохранить
          </button>
          <button type="button" onClick={() => setName(null)} className={`${SMALL} ${IDLE}`}>
            Отмена
          </button>
        </span>
      )}
    </>
  );
}
