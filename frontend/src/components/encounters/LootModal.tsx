"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardCopy, Dices, ExternalLink, X } from "lucide-react";
import { generateLoot } from "@/lib/encounterApi";
import { LootGenerateResponse, LootMode, LootMonster } from "@/types/encounters";
import { BTN, BTN_PRIMARY, Checkbox, ErrorBox, errorMessage } from "./shared";

const KIND_LABELS: Record<string, string> = {
  gem: "Драгоценные камни",
  art: "Предметы искусства",
  bullion: "Слитки",
  goods: "Товары",
};

type CoinMultiplier = 0.25 | 0.5 | 1 | 2;
const COIN_MULTIPLIERS: CoinMultiplier[] = [0.25, 0.5, 1, 2];

const fmt = (n: number) => n.toLocaleString("ru-RU");

function lootMarkdown(loot: LootGenerateResponse): string {
  const lines = [
    `### 💰 ${loot.mode === "hoard" ? "Сокровищница" : "Индивидуальные сокровища"} (CR ${loot.max_cr}, ${loot.rolled})`,
    "",
  ];
  const coins = [loot.coins.gp ? `${fmt(loot.coins.gp)} зм` : "", loot.coins.pp ? `${fmt(loot.coins.pp)} пм` : ""]
    .filter(Boolean)
    .join(", ");
  lines.push(`**Монеты:** ${coins || "—"}`);
  if (loot.valuables.length > 0) {
    lines.push("", "**Ценности:**");
    for (const v of loot.valuables) {
      lines.push(`- ${v.name} × ${v.count} (${fmt(v.value_gp)} зм за шт.) — ${KIND_LABELS[v.kind]}`);
    }
  }
  if (loot.magic_items.length > 0) {
    lines.push("", "**Магические предметы:**");
    for (const m of loot.magic_items) {
      lines.push(`- ${m.source_url ? `[${m.name}](${m.source_url})` : m.name} — ${m.rarity}${m.category ? `, ${m.category}` : ""}${m.base_price ? `, ~${fmt(m.base_price)} зм` : ""}`);
      if (m.flavor) {
        lines.push(
          `  - Создатель: ${m.flavor.creator}`,
          `  - История: ${m.flavor.history}`,
          `  - Особенность: ${m.flavor.minor_property}`,
          `  - Причуда: ${m.flavor.quirk}`,
        );
      }
    }
  }
  lines.push("", `**Итого:** ≈ ${fmt(loot.total_gp)} зм (без магических предметов)`);
  lines.push(`**Вес монет и слитков:** ~${fmt(loot.weight_lb)} фнт.`);
  return lines.join("\n");
}

export default function LootModal({
  title,
  monsters,
  onClose,
}: {
  title: string;
  monsters: LootMonster[];
  onClose: () => void;
}) {
  const [mode, setMode] = useState<LootMode>("auto");
  const [coinMult, setCoinMult] = useState<CoinMultiplier>(1);
  const [dragonLair, setDragonLair] = useState(false);
  const [split, setSplit] = useState(true);
  const [flavor, setFlavor] = useState(false);
  const [loot, setLoot] = useState<LootGenerateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const seq = useRef(0);

  const roll = useCallback(async () => {
    const id = ++seq.current;
    setError(null);
    setCopied(false);
    try {
      const result = await generateLoot({
        mode,
        monsters,
        coin_multiplier: coinMult,
        dragon_lair_magic: dragonLair,
        include_flavor: flavor,
        split_valuables: split,
      });
      if (id === seq.current) setLoot(result);
    } catch (err) {
      if (id === seq.current) setError(errorMessage(err));
    }
  }, [mode, monsters, coinMult, dragonLair, flavor, split]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void roll();
  }, [roll]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function copy() {
    if (!loot) return;
    navigator.clipboard
      ?.writeText(lootMarkdown(loot))
      .then(() => setCopied(true))
      .catch(() => setError("Не удалось скопировать"));
  }

  const modes: [LootMode, string][] = [
    ["auto", "Авто"],
    ["individual", "Индивидуальные"],
    ["hoard", "Сокровищница"],
  ];

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-[60]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-label="Добыча" className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-900 p-4 space-y-3 text-xs">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-white">Добыча</h3>
            <p className="text-zinc-500">{title}</p>
          </div>
          <button type="button" onClick={onClose} title="Закрыть" className="text-zinc-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-1" role="radiogroup" aria-label="Режим">
          {modes.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mode === value}
              onClick={() => setMode(value)}
              className={`${mode === value ? BTN_PRIMARY : BTN} flex-1 justify-center`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2" role="radiogroup" aria-label="Множитель монет">
          <span className="text-zinc-400">Монеты:</span>
          {COIN_MULTIPLIERS.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={coinMult === value}
              onClick={() => setCoinMult(value)}
              className={`${coinMult === value ? BTN_PRIMARY : BTN} px-2 py-0.5`}
            >
              ×{value}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <Checkbox label="×2 маг. предметы (логово дракона)" checked={dragonLair} onChange={setDragonLair} />
          <Checkbox label="Разбить на камни/искусство/слитки" checked={split} onChange={setSplit} />
          <Checkbox label="Добавить особенности маг. предметов" checked={flavor} onChange={setFlavor} />
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void roll()} className={BTN_PRIMARY}>
            <Dices className="w-4 h-4" /> Перебросить
          </button>
          <button type="button" onClick={copy} disabled={!loot} className={BTN}>
            <ClipboardCopy className="w-3.5 h-3.5" /> {copied ? "Скопировано" : "Копировать Markdown"}
          </button>
        </div>

        {error && <ErrorBox message={error} />}

        {loot && (
          <div className="space-y-3 border border-amber-500/30 bg-amber-500/5 rounded-xl p-3">
            <p className="text-zinc-400">
              {loot.mode === "hoard" ? "Сокровищница" : "Индивидуальные"} · CR {loot.max_cr} · тир {loot.tier} · {loot.rolled}
            </p>
            <section>
              <h4 className="font-semibold text-white">Монеты</h4>
              <p className="text-zinc-200 font-mono">
                {[loot.coins.gp ? `${fmt(loot.coins.gp)} зм` : "", loot.coins.pp ? `${fmt(loot.coins.pp)} пм` : ""]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </p>
            </section>
            {loot.valuables.length > 0 && (
              <section className="space-y-1">
                <h4 className="font-semibold text-white">Ценности</h4>
                {Object.entries(KIND_LABELS).map(([kind, label]) => {
                  const rows = loot.valuables.filter((v) => v.kind === kind);
                  return rows.length === 0 ? null : (
                    <div key={kind}>
                      <div className="text-zinc-500">{label}</div>
                      <ul className="text-zinc-200">
                        {rows.map((v) => (
                          <li key={v.name + v.value_gp}>
                            {v.name} × {v.count} <span className="font-mono text-amber-300">({fmt(v.value_gp)} зм)</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </section>
            )}
            {loot.magic_items.length > 0 && (
              <section className="space-y-1">
                <h4 className="font-semibold text-white">Магические предметы</h4>
                <ul className="space-y-2">
                  {loot.magic_items.map((m, i) => (
                    <li key={i} className="text-zinc-200">
                      {m.source_url ? (
                        <a
                          href={m.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-white hover:underline"
                        >
                          {m.name}
                          <ExternalLink size={12} className="text-zinc-500" />
                        </a>
                      ) : (
                        <span className="font-medium text-white">{m.name}</span>
                      )}{" "}
                      <span className="text-amber-300">{m.rarity}</span>
                      <span className="text-zinc-500">
                        {m.category && ` · ${m.category}${m.sub_category ? ` (${m.sub_category})` : ""}`}
                        {m.base_price != null && ` · ~${fmt(m.base_price)} зм`}
                      </span>
                      {m.flavor && (
                        <dl className="mt-0.5 pl-3 border-l border-zinc-700 text-zinc-400 space-y-0.5">
                          <div>Создатель: {m.flavor.creator}</div>
                          <div>История: {m.flavor.history}</div>
                          <div>Особенность: {m.flavor.minor_property}</div>
                          <div>Причуда: {m.flavor.quirk}</div>
                        </dl>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <p className="font-semibold text-white">
              Итого: ≈ {fmt(loot.total_gp)} зм <span className="text-zinc-500 font-normal">(без магических предметов)</span>
            </p>
            <p className="text-zinc-400">Вес монет и слитков: ~{fmt(loot.weight_lb)} фнт.</p>
          </div>
        )}
      </div>
    </div>
  );
}
