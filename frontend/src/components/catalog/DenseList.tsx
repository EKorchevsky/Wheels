"use client";

import React from "react";
import {
  Crosshair,
  FlaskConical,
  Gem,
  Package,
  ScrollText,
  Shield,
  Shirt,
  Sparkles,
  Sword,
  Trash2,
  Wand,
  WandSparkles,
  CircleDot,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ctrlClickOpen } from "./grouping";

/** Одна строка плотного списка: значок, название, цветная метка справа. */
export interface DenseEntry {
  id: number;
  name: string;
  icon: LucideIcon;
  /** Цвет метки справа (Tailwind-класс bg-*) */
  markerClass: string;
  tooltip: string;
  url?: string | null;
}

export interface DenseGroup {
  key: string;
  label: string;
  entries: DenseEntry[];
}

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Оружие: Sword,
  Броня: Shirt,
  Щит: Shield,
  Боеприпасы: Crosshair,
  Зелья: FlaskConical,
  Свитки: ScrollText,
  "Чудесные предметы": Gem,
  Посохи: Wand,
  "Волшебные палочки": WandSparkles,
  Кольца: CircleDot,
};
export const DEFAULT_ICON: LucideIcon = Package;
export const SPELL_ICON: LucideIcon = Sparkles;

export interface LegendItem {
  label: string;
  markerClass: string;
}

export default function DenseList({
  groups,
  legend,
  onOpen,
  onDelete,
}: {
  groups: DenseGroup[];
  legend: LegendItem[];
  onOpen: (id: number) => void;
  onDelete: (id: number) => void;
}) {
  if (groups.every((g) => g.entries.length === 0)) {
    return <div className="p-6 text-center text-xs text-zinc-500">Ничего не найдено</div>;
  }
  return (
    <div className="p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-400">
        {legend.map((item) => (
          <span key={item.label} className="flex items-center gap-1.5">
            <span className={`inline-block w-2 h-3 rounded-sm ${item.markerClass}`} />
            {item.label}
          </span>
        ))}
        <span className="text-zinc-600">· клик — редактировать · Ctrl + ЛКМ — открыть источник</span>
      </div>

      {groups
        .filter((g) => g.entries.length > 0)
        .map((group) => (
          <section key={group.key} className="flex gap-2">
            {group.label && (
              <div
                className="shrink-0 text-[11px] uppercase tracking-wide text-zinc-500 text-center select-none"
                style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
              >
                {group.label} · {group.entries.length}
              </div>
            )}
            <div
              className="flex-1 min-w-0"
              style={{ columnWidth: "15rem", columnGap: "1.5rem" }}
            >
              {group.entries.map((entry) => {
                const Icon = entry.icon;
                return (
                  <div
                    key={entry.id}
                    className="group flex items-center gap-1.5 border-b border-zinc-800/70 hover:bg-zinc-800/50 break-inside-avoid"
                    title={entry.tooltip}
                    onClickCapture={ctrlClickOpen(entry.url)}
                  >
                    <button
                      type="button"
                      onClick={() => onOpen(entry.id)}
                      className="flex flex-1 min-w-0 items-center gap-1.5 py-0.5 text-left text-xs text-zinc-200 cursor-pointer"
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
                      <span className="truncate">{entry.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(entry.id)}
                      className="hidden group-hover:block text-zinc-500 hover:text-red-400 cursor-pointer"
                      title="Удалить"
                      aria-label={`Удалить ${entry.name}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                    <span className={`shrink-0 w-1.5 h-3 rounded-sm ${entry.markerClass}`} />
                  </div>
                );
              })}
            </div>
          </section>
        ))}
    </div>
  );
}
