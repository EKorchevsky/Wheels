"use client";

import React, { useState } from "react";
import { BookOpen, Dices } from "lucide-react";
import BestiaryTab from "@/components/encounters/BestiaryTab";
import EncounterTableTab from "@/components/encounters/EncounterTableTab";

type Tab = "tables" | "bestiary";

const TABS: { id: Tab; label: string; icon: typeof Dices }[] = [
  { id: "tables", label: "Таблицы и бросок", icon: Dices },
  { id: "bestiary", label: "Бестиарий", icon: BookOpen },
];

export default function EncountersPage() {
  const [tab, setTab] = useState<Tab>("tables");
  // Растёт после импорта: списки фильтров и монстров перечитываются
  const [bestiaryVersion, setBestiaryVersion] = useState(0);

  return (
    <main className="p-4 sm:p-8 max-w-7xl mx-auto space-y-6 font-sans">
      <header className="flex flex-wrap items-center justify-between border-b border-zinc-800 pb-4 gap-4">
        <h1 className="text-xl font-semibold">Конструктор энкаунтеров</h1>
        <div className="flex gap-2" role="tablist">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              type="button"
              role="tab"
              aria-selected={tab === id}
              key={id}
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-lg text-sm flex items-center gap-2 transition cursor-pointer ${
                tab === id ? "bg-zinc-800 text-white font-medium" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Обе вкладки смонтированы, чтобы не терять результат броска и фильтры */}
      <div hidden={tab !== "tables"}>
        <EncounterTableTab bestiaryVersion={bestiaryVersion} />
      </div>
      <div hidden={tab !== "bestiary"}>
        <BestiaryTab version={bestiaryVersion} onImported={() => setBestiaryVersion((v) => v + 1)} />
      </div>
    </main>
  );
}
