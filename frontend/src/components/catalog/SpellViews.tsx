"use client";

import React from "react";
import { Edit3, ExternalLink, Trash2 } from "lucide-react";
import { Spell } from "@/types";
import { ViewMode } from "./FilterUi";
import DenseList, { SPELL_ICON } from "./DenseList";
import { Group, ctrlClickOpen } from "./grouping";

/** Цвет метки школы в плотном списке. */
export const SCHOOL_MARKER: Record<string, string> = {
  Воплощение: "bg-red-500",
  Вызов: "bg-orange-500",
  Иллюзия: "bg-fuchsia-500",
  Некромантия: "bg-lime-600",
  Ограждение: "bg-sky-500",
  Очарование: "bg-pink-400",
  Преобразование: "bg-amber-500",
  Прорицание: "bg-indigo-400",
};
const NO_SCHOOL_MARKER = "bg-zinc-600";

interface Props {
  groups: Group<Spell>[];
  mode: Exclude<ViewMode, "table">;
  levelLabel: (level: number) => string;
  onEdit: (spell: Spell) => void;
  onDelete: (spell: Spell) => void;
}

type ActionProps = Pick<Props, "onEdit" | "onDelete"> & { spell: Spell };

function Actions({ spell, onEdit, onDelete }: ActionProps) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {spell.source_url && (
        <a
          href={spell.source_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-zinc-500 hover:text-amber-400 transition p-1"
          title="Открыть внешнюю страницу"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      )}
      <button
        type="button"
        onClick={() => onEdit(spell)}
        className="text-zinc-400 hover:text-white transition p-1 cursor-pointer"
        title="Редактировать"
      >
        <Edit3 className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onDelete(spell)}
        className="text-zinc-500 hover:text-red-400 transition p-1 cursor-pointer"
        title="Удалить заклинание"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </span>
  );
}

function Row({ spell, levelLabel, onEdit, onDelete }: ActionProps & Pick<Props, "levelLabel">) {
  return (
    <div
      onClickCapture={ctrlClickOpen(spell.source_url)}
      className="flex items-center gap-3 px-3 py-1.5 text-xs hover:bg-zinc-900/60 transition"
    >
      <span className="flex-1 min-w-0 truncate text-white">{spell.name}</span>
      <span className="w-20 text-amber-400 font-mono">{levelLabel(spell.level)}</span>
      <span className="hidden sm:inline w-36 truncate text-zinc-500">{spell.school || "—"}</span>
      <Actions spell={spell} onEdit={onEdit} onDelete={onDelete} />
    </div>
  );
}

function GroupHeader({ label, count }: { label: string; count: number }) {
  return (
    <div className="flex items-center justify-between px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900/80 border-y border-zinc-800">
      <span>{label}</span>
      <span className="text-zinc-500 font-normal">{count}</span>
    </div>
  );
}

export default function SpellViews({ groups, mode, levelLabel, onEdit, onDelete }: Props) {
  const all = groups.flatMap((g) => g.items);
  if (all.length === 0) {
    return <div className="p-6 text-center text-xs text-zinc-500">Ничего не найдено</div>;
  }

  if (mode === "dense") {
    const byId = new Map(all.map((spell) => [spell.id, spell]));
    return (
      <DenseList
        groups={groups.map((group) => ({
          key: group.key,
          label: group.label,
          entries: group.items.map((spell) => ({
            id: spell.id,
            name: spell.name,
            icon: SPELL_ICON,
            markerClass: SCHOOL_MARKER[spell.school ?? ""] ?? NO_SCHOOL_MARKER,
            url: spell.source_url,
            tooltip: `${levelLabel(spell.level)} · ${spell.school || "школа не указана"}`,
          })),
        }))}
        legend={[
          ...Object.entries(SCHOOL_MARKER).map(([label, markerClass]) => ({ label, markerClass })),
          { label: "Без школы", markerClass: NO_SCHOOL_MARKER },
        ]}
        onOpen={(id) => {
          const spell = byId.get(id);
          if (spell) onEdit(spell);
        }}
        onDelete={(id) => {
          const spell = byId.get(id);
          if (spell) onDelete(spell);
        }}
      />
    );
  }

  return (
    <div>
      {groups.map((group) => (
        <section key={group.key}>
          {group.label && <GroupHeader label={group.label} count={group.items.length} />}
          {mode === "cards" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 p-3">
              {group.items.map((spell) => (
                <div
                  key={spell.id}
                  onClickCapture={ctrlClickOpen(spell.source_url)}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 font-medium text-white text-sm leading-tight break-words">
                      {spell.name}
                    </div>
                    <Actions spell={spell} onEdit={onEdit} onDelete={onDelete} />
                  </div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-amber-400 font-mono">{levelLabel(spell.level)}</span>
                    <span className="text-zinc-400">{spell.school || "—"}</span>
                  </div>
                  {spell.description && (
                    <p className="text-[11px] text-zinc-500 line-clamp-3">{spell.description}</p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/60">
              {group.items.map((spell) => (
                <Row key={spell.id} spell={spell} levelLabel={levelLabel} onEdit={onEdit} onDelete={onDelete} />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
