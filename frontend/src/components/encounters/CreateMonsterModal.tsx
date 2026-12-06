"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import { createMonster } from "@/lib/encounterApi";
import {
  biomeLabel,
  biomeOptions,
  BTN,
  BTN_PRIMARY,
  Checkbox,
  ErrorBox,
  INPUT,
  useActionLock,
} from "./shared";
import { MonsterFilters } from "@/types/encounters";

const CR_OPTIONS: [string, number][] = [
  ["0", 0], ["1/8", 0.125], ["1/4", 0.25], ["1/2", 0.5],
  ...Array.from({ length: 30 }, (_, i): [string, number] => [String(i + 1), i + 1]),
];
const SIZES: [string, string][] = [
  ["Tiny", "Крошечный"], ["Small", "Маленький"], ["Medium", "Средний"],
  ["Large", "Большой"], ["Huge", "Огромный"], ["Gargantuan", "Громадный"],
];
const TREASURE = ["individual", "any", "arcana", "armaments", "implements", "relics"];

function Chip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`px-2 py-1 rounded-lg border text-[11px] cursor-pointer transition ${
        active
          ? "border-amber-500 bg-amber-500/20 text-amber-300"
          : "border-zinc-700 text-zinc-400 hover:border-zinc-500"
      }`}
    >
      {label}
    </button>
  );
}

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function optionalInt(value: string): number | null {
  return value.trim() === "" ? null : Number(value);
}

export default function CreateMonsterModal({
  filters,
  onClose,
  onCreated,
}: {
  filters: MonsterFilters | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [cr, setCr] = useState("0");
  const [type, setType] = useState("");
  const [size, setSize] = useState("Medium");
  const [source, setSource] = useState("Homebrew");
  const [environments, setEnvironments] = useState<string[]>([]);
  const [treasure, setTreasure] = useState<string[]>([]);
  const [ac, setAc] = useState("");
  const [hp, setHp] = useState("");
  const [url, setUrl] = useState("");
  const [fly, setFly] = useState(false);
  const [caster, setCaster] = useState(false);
  const [legendary, setLegendary] = useState(false);
  const [named, setNamed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useActionLock();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !type.trim()) {
      setError("Укажите название и тип существа");
      return;
    }
    setError(null);
    run(async () => {
      await createMonster({
        name: name.trim(),
        cr: Number(cr),
        monster_type: type.trim(),
        size,
        source: source.trim() || "Homebrew",
        environments: environments.length ? environments : ["any"],
        treasure,
        ac: optionalInt(ac),
        hp: optionalInt(hp),
        source_url: url.trim() || null,
        can_fly: fly,
        is_spellcaster: caster,
        is_legendary: legendary,
        is_named_npc: named,
      });
      onCreated();
      onClose();
    }, setError);
  }

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <form
        onSubmit={handleSubmit}
        className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-xl max-h-[90vh] flex flex-col shadow-2xl text-xs"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 p-5 pb-3">
          <h3 className="text-base font-semibold text-white">Новый монстр (homebrew)</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="text-zinc-500 hover:text-zinc-300 cursor-pointer"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-zinc-400 col-span-2">
              <span>Название *</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={INPUT} autoFocus />
            </label>
            <label className="space-y-1 text-zinc-400">
              <span>CR *</span>
              <select value={cr} onChange={(e) => setCr(e.target.value)} className={INPUT}>
                {CR_OPTIONS.map(([label, value]) => (
                  <option key={label} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-zinc-400">
              <span>Тип существа *</span>
              <input
                value={type}
                onChange={(e) => setType(e.target.value)}
                list="homebrew-creature-types"
                maxLength={40}
                className={INPUT}
              />
              <datalist id="homebrew-creature-types">
                {(filters?.creature_types ?? []).map((t) => <option key={t} value={t} />)}
              </datalist>
            </label>
            <label className="space-y-1 text-zinc-400">
              <span>Размер</span>
              <select value={size} onChange={(e) => setSize(e.target.value)} className={INPUT}>
                {SIZES.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-zinc-400">
              <span>Источник</span>
              <input value={source} onChange={(e) => setSource(e.target.value)} maxLength={40} className={INPUT} />
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-zinc-400">Биомы (пусто — any)</span>
            <div className="flex flex-wrap gap-1.5">
              {biomeOptions(filters).map((env) => (
                <Chip
                  key={env}
                  label={biomeLabel(env)}
                  active={environments.includes(env)}
                  onClick={() => setEnvironments(toggle(environments, env))}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-zinc-400">Тема добычи</span>
            <div className="flex flex-wrap gap-1.5">
              {TREASURE.map((t) => (
                <Chip key={t} label={t} active={treasure.includes(t)} onClick={() => setTreasure(toggle(treasure, t))} />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-zinc-400">
              <span>КД</span>
              <input type="number" min={0} max={100} value={ac} onChange={(e) => setAc(e.target.value)} className={INPUT} />
            </label>
            <label className="space-y-1 text-zinc-400">
              <span>Хиты</span>
              <input type="number" min={0} max={100000} value={hp} onChange={(e) => setHp(e.target.value)} className={INPUT} />
            </label>
            <label className="space-y-1 text-zinc-400 col-span-2">
              <span>Ссылка</span>
              <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" className={INPUT} />
            </label>
          </div>

          <div className="flex flex-wrap gap-4">
            <Checkbox label="Летающий" checked={fly} onChange={setFly} />
            <Checkbox label="Заклинатель" checked={caster} onChange={setCaster} />
            <Checkbox label="Легендарный" checked={legendary} onChange={setLegendary} />
            <Checkbox label="Именной НИП" checked={named} onChange={setNamed} />
          </div>

          {error && <ErrorBox message={error} />}
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-800 p-4">
          <button type="button" onClick={onClose} disabled={busy} className={BTN}>Отмена</button>
          <button type="submit" disabled={busy} className={BTN_PRIMARY}>
            {busy ? "Создание..." : "Создать"}
          </button>
        </div>
      </form>
    </div>
  );
}
