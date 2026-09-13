"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Store, Database } from "lucide-react";

export default function Navbar() {
  const pathname = usePathname();

  return (
    <nav className="bg-zinc-900 border-b border-zinc-800 px-8 py-3 flex items-center justify-between text-sm">
      <div className="flex items-center gap-6">
        <span className="font-bold text-base text-zinc-100 flex items-center gap-2">
          🎲 DnD Trade
        </span>
        <div className="flex gap-2">
          <Link
            href="/"
            className={`px-3 py-1.5 rounded-lg flex items-center gap-2 transition ${
              pathname === "/" 
                ? "bg-zinc-800 text-white font-medium" 
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Store className="w-4 h-4" />
            Витрина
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
        </div>
      </div>
    </nav>
  );
}