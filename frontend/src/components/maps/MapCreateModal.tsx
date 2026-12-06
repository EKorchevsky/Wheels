"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import { createMap, uploadMapImage } from "@/lib/mapApi";
import type { HexMapSummary } from "@/types/maps";

interface Props {
  onClose: () => void;
  onCreated: (map: HexMapSummary) => void;
}

const inputCls =
  "w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-sky-500";

function readImageSize(file: File): Promise<{ width: number; height: number } | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve(undefined);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

export default function MapCreateModal({ onClose, onCreated }: Props) {
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [width, setWidth] = useState(2000);
  const [height, setHeight] = useState(1500);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Введите название карты");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let map = await createMap(file ? { name: name.trim() } : { name: name.trim(), image_width: width, image_height: height });
      if (file) {
        try {
          map = await uploadMapImage(map.id, file, await readImageSize(file));
        } catch (err) {
          // Карта уже создана — открываем её, но сообщаем о проблеме с картинкой
          onCreated(map);
          alert(err instanceof Error ? err.message : "Не удалось загрузить изображение");
          return;
        }
      }
      onCreated(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <form onSubmit={submit} className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Новая карта</h2>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="text-zinc-400 hover:text-zinc-200 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <label className="block text-sm text-zinc-400">
          Название
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </label>
        <label className="block text-sm text-zinc-400">
          Изображение карты (PNG / JPG / WebP, до 20 МБ) — необязательно
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block mt-1 text-xs text-zinc-300"
          />
        </label>
        {!file && (
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm text-zinc-400">
              Ширина холста, px
              <input type="number" min={100} max={20000} value={width} onChange={(e) => setWidth(e.target.valueAsNumber || 0)} className={inputCls} />
            </label>
            <label className="block text-sm text-zinc-400">
              Высота холста, px
              <input type="number" min={100} max={20000} value={height} onChange={(e) => setHeight(e.target.valueAsNumber || 0)} className={inputCls} />
            </label>
          </div>
        )}
        {error && <p className="text-sm text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer">
            Отмена
          </button>
          <button type="submit" disabled={busy} className="px-3 py-1.5 rounded-lg text-sm bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white cursor-pointer">
            {busy ? "Создание…" : "Создать"}
          </button>
        </div>
      </form>
    </div>
  );
}
