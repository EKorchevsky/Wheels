"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import MapCreateModal from "@/components/maps/MapCreateModal";
import MapWorkspace from "@/components/maps/MapWorkspace";
import TransferButtons from "@/components/TransferButtons";
import { deleteMap, fetchMap, fetchMaps } from "@/lib/mapApi";
import type { HexMapDetail, HexMapSummary } from "@/types/maps";

export default function MapsPage() {
  const [maps, setMaps] = useState<HexMapSummary[]>([]);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [current, setCurrent] = useState<HexMapDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const open = useCallback(async (id: number) => {
    setCurrentId(id);
    setError(null);
    try {
      setCurrent(await fetchMap(id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка загрузки карты");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchMaps()
      .then((list) => {
        if (cancelled) return;
        setMaps(list);
        if (list.length > 0) void open(list[0].id);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Ошибка загрузки");
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const reloadList = async () => {
    try {
      const list = await fetchMaps();
      setMaps(list);
      if (currentId === null && list.length > 0) void open(list[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка загрузки");
    }
  };

  const remove = async () => {
    if (!current || !window.confirm(`Удалить карту «${current.name}»?`)) return;
    try {
      await deleteMap(current.id);
      const rest = maps.filter((m) => m.id !== current.id);
      setMaps(rest);
      setCurrent(null);
      setCurrentId(null);
      if (rest.length > 0) void open(rest[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось удалить");
    }
  };

  return (
    <main className="w-full max-w-none px-4 py-4 space-y-4 font-sans">
      <header className="flex flex-wrap items-center gap-3 border-b border-zinc-800 pb-4">
        <h1 className="text-xl font-semibold mr-auto">Карта / Гексы</h1>
        <select
          aria-label="Выбор карты"
          value={currentId ?? ""}
          onChange={(e) => void open(Number(e.target.value))}
          className="bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-1.5 text-sm"
          disabled={maps.length === 0}
        >
          {maps.length === 0 && <option value="">Нет карт</option>}
          {maps.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="px-3 py-1.5 rounded-lg text-sm bg-sky-600 hover:bg-sky-500 text-white flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Новая карта
        </button>
        <TransferButtons kind="maps" onImported={() => void reloadList()} />
        {current && (
          <button
            type="button"
            onClick={remove}
            aria-label="Удалить карту"
            title="Удалить карту"
            className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-800 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </header>

      {error && <p className="text-sm text-rose-400">{error}</p>}
      {current ? (
        <MapWorkspace key={current.id} map={current} />
      ) : (
        !error && <p className="text-sm text-zinc-500">Создайте карту, чтобы начать.</p>
      )}

      {showCreate && (
        <MapCreateModal
          onClose={() => setShowCreate(false)}
          onCreated={(m) => {
            setShowCreate(false);
            setMaps((prev) => [m, ...prev]);
            void open(m.id);
          }}
        />
      )}
    </main>
  );
}
