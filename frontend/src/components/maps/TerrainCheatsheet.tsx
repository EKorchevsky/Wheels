import React from "react";
import { maxPace, terrainRule, type MaxPace } from "@/lib/terrainRules";

const PACE_LABEL: Record<MaxPace, string> = {
  slow: "медленный",
  normal: "нормальный",
  fast: "быстрый",
  special: "особый",
};

function Badge({ label, value, tone }: { label: string; value: React.ReactNode; tone: string }) {
  return (
    <span className={`inline-flex items-baseline gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${tone}`}>
      {label}
      <b className="text-sm font-bold text-white">{value}</b>
    </span>
  );
}

export default function TerrainCheatsheet({ biome, hasRoad }: { biome: string | null; hasRoad: boolean }) {
  const rule = terrainRule(biome);
  if (!rule) return <p className="text-xs text-zinc-300">Местность: нет данных DMG для этого биома.</p>;
  return (
    <div className="flex flex-wrap gap-1">
      <Badge label="Макс. темп" value={PACE_LABEL[maxPace(rule, hasRoad)]} tone="border-zinc-500 bg-zinc-800 text-zinc-200" />
      <Badge label="Нав DC" value={rule.nav} tone="border-sky-500 bg-sky-950 text-sky-200" />
      <Badge label="Еда DC" value={rule.forage} tone="border-emerald-500 bg-emerald-950 text-emerald-200" />
      <Badge label="Поиск DC" value={rule.search} tone="border-violet-500 bg-violet-950 text-violet-200" />
      <Badge label="Обнаружение:" value={rule.dist} tone="border-amber-500 bg-amber-950 text-amber-200" />
      {rule.note && <span className="self-center text-[11px] text-zinc-300">{rule.note}</span>}
    </div>
  );
}
