"use client";

import React from "react";
import { Edit3, ExternalLink, Trash2 } from "lucide-react";
import { CatalogItem } from "@/types";
import { RARITY_MARKER, RARITY_STYLE, ViewMode } from "./FilterUi";
import DenseList, { CATEGORY_ICONS, DEFAULT_ICON } from "./DenseList";
import { Group, ctrlClickOpen } from "./grouping";

interface Props {
  groups: Group<CatalogItem>[];
  mode: Exclude<ViewMode, "table">;
  onEdit: (item: CatalogItem) => void;
  onDelete: (item: CatalogItem) => void;
}

type ActionProps = Pick<Props, "onEdit" | "onDelete"> & { item: CatalogItem };

function Flags({ item }: { item: CatalogItem }) {
  return (
    <span className="inline-flex gap-1">
      {item.is_consumable && (
        <span className="text-blue-400 bg-blue-950/40 px-1.5 py-0.5 rounded text-[10px] border border-blue-900/50">
          Расходник
        </span>
      )}
      {item.is_template && (
        <span className="text-emerald-400 bg-emerald-950/40 px-1.5 py-0.5 rounded text-[10px] border border-emerald-900/50">
          DMG
        </span>
      )}
      {item.is_enspelled && (
        <span className="text-violet-400 bg-violet-950/40 px-1.5 py-0.5 rounded text-[10px] border border-violet-900/50">
          Заклинание
        </span>
      )}
    </span>
  );
}

function Actions({ item, onEdit, onDelete }: ActionProps) {
  return (
    <span className="inline-flex items-center gap-1">
      {item.source_url && (
        <a
          href={item.source_url}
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
        onClick={() => onEdit(item)}
        className="text-zinc-400 hover:text-white transition p-1 cursor-pointer"
        title="Редактировать"
      >
        <Edit3 className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onDelete(item)}
        className="text-zinc-500 hover:text-red-400 transition p-1 cursor-pointer"
        title="Удалить предмет"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </span>
  );
}

function Card({ item, onEdit, onDelete }: ActionProps) {
  const style = RARITY_STYLE[item.rarity] ?? "text-zinc-300 border-zinc-700";
  return (
    <div
      onClickCapture={ctrlClickOpen(item.source_url)}
      className={`rounded-xl border bg-zinc-900/60 p-3 flex flex-col gap-2 ${style.split(" ")[1]}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium text-white text-sm leading-tight break-words">{item.name}</div>
          <div className="text-[11px] text-zinc-500">
            {item.category}
            {item.sub_category ? ` · ${item.sub_category}` : ""}
          </div>
        </div>
        <Actions item={item} onEdit={onEdit} onDelete={onDelete} />
      </div>
      <div className="flex items-center justify-between gap-2 mt-auto">
        <span className={`text-[11px] ${style.split(" ")[0]}`}>{item.rarity}</span>
        <span className="font-mono text-amber-400 text-xs">{item.base_price} зм</span>
      </div>
      <Flags item={item} />
    </div>
  );
}

function CompactRow({ item, onEdit, onDelete }: ActionProps) {
  const style = RARITY_STYLE[item.rarity] ?? "text-zinc-300 border-zinc-700";
  return (
    <div
      onClickCapture={ctrlClickOpen(item.source_url)}
      className="flex items-center gap-3 px-3 py-1.5 text-xs hover:bg-zinc-900/60 transition"
    >
      <span className="flex-1 min-w-0 truncate text-white">
        {item.name}
        {item.sub_category ? <span className="text-zinc-500"> · {item.sub_category}</span> : null}
      </span>
      <span className="hidden sm:inline w-32 truncate text-zinc-500">{item.category}</span>
      <span className={`w-24 text-right ${style.split(" ")[0]}`}>{item.rarity}</span>
      <span className="w-24 text-right font-mono text-amber-400">{item.base_price} зм</span>
      <Actions item={item} onEdit={onEdit} onDelete={onDelete} />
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

export default function ItemViews({ groups, mode, onEdit, onDelete }: Props) {
  const all = groups.flatMap((g) => g.items);
  if (all.length === 0) {
    return <div className="p-6 text-center text-xs text-zinc-500">Ничего не найдено</div>;
  }

  if (mode === "dense") {
    const byId = new Map(all.map((item) => [item.id, item]));
    return (
      <DenseList
        groups={groups.map((group) => ({
          key: group.key,
          label: group.label,
          entries: group.items.map((item) => ({
            id: item.id,
            name: item.name,
            icon: CATEGORY_ICONS[item.category] ?? DEFAULT_ICON,
            markerClass: RARITY_MARKER[item.rarity] ?? "bg-zinc-600",
            url: item.source_url,
            tooltip: [
              item.category + (item.sub_category ? ` · ${item.sub_category}` : ""),
              `${item.rarity}, ${item.base_price} зм`,
              [item.is_template && "DMG-шаблон", item.is_consumable && "расходник", item.is_enspelled && "с заклинанием"]
                .filter(Boolean)
                .join(", "),
            ]
              .filter(Boolean)
              .join(" — "),
          })),
        }))}
        legend={Object.entries(RARITY_MARKER).map(([label, markerClass]) => ({ label, markerClass }))}
        onOpen={(id) => {
          const item = byId.get(id);
          if (item) onEdit(item);
        }}
        onDelete={(id) => {
          const item = byId.get(id);
          if (item) onDelete(item);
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
              {group.items.map((item) => (
                <Card key={item.id} item={item} onEdit={onEdit} onDelete={onDelete} />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/60">
              {group.items.map((item) => (
                <CompactRow key={item.id} item={item} onEdit={onEdit} onDelete={onDelete} />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
