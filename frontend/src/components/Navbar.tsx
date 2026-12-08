"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Store, Database, Swords, Map, Sparkles } from "lucide-react";

export default function Navbar() {
  const pathname = usePathname();

  return (
    <nav className="bg-zinc-900 border-b border-zinc-800 px-4 sm:px-8 py-3 flex items-center justify-between text-sm">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <span className="font-bold text-base text-zinc-100 flex items-center gap-2">
          🎲 DnD Trade
        </span>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/"
            className={`px-3 py-1.5 rounded-lg flex items-center gap-2 transition ${
              pathname === "/" 
                ? "bg-zinc-800 text-white font-medium" 
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Store className="w-4 h-4" />
            Лавки
          </Link>
          <Link
            href="/encounters"
            className={`px-3 py-1.5 rounded-lg flex items-center gap-2 transition ${
              pathname === "/encounters"
                ? "bg-zinc-800 text-white font-medium"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Swords className="w-4 h-4" />
            Энкаунтеры
          </Link>
          <Link
            href="/maps"
            className={`px-3 py-1.5 rounded-lg flex items-center gap-2 transition ${
              pathname === "/maps"
                ? "bg-zinc-800 text-white font-medium"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Map className="w-4 h-4" />
            Карта / Гексы
          </Link>
          <Link
            href="/catalog"
            className={`px-3 py-1.5 rounded-lg flex items-center gap-2 transition ${
              pathname === "/catalog" 
                ? "bg-zinc-800 text-white font-medium" 
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Database className="w-4 h-4" />
            Каталог предметов
          </Link>
          <Link
            href="/spells"
            className={`px-3 py-1.5 rounded-lg flex items-center gap-2 transition ${
              pathname === "/spells"
                ? "bg-zinc-800 text-white font-medium"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Sparkles className="w-4 h-4" />
            Заклинания
          </Link>
        </div>
      </div>
    </nav>
  );
}