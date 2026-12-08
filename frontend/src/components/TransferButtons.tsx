"use client";

import React, { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { request } from "@/lib/api";
import { downloadJson } from "@/lib/download";

type Kind = "monsters" | "tables" | "maps" | "shops";

interface ImportReport {
  created: number;
  skipped: number;
  warnings: string[];
}

const BUTTON =
  "bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40";

function message(err: unknown): string {
  return err instanceof Error ? err.message : "Неизвестная ошибка";
}

export default function TransferButtons({
  kind,
  onImported,
}: {
  kind: Kind;
  onImported: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleExport() {
    setBusy(true);
    try {
      downloadJson(kind, await request(`/transfer/${kind}`, { cache: "no-store" }, "Ошибка экспорта"));
    } catch (err: unknown) {
      alert(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const res = await request<ImportReport>(
        `/transfer/${kind}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: (await file.text()).replace(/^﻿/, ""),
        },
        "Ошибка импорта",
      );
      const warnings = res.warnings.length ? `\n\n${res.warnings.join("\n")}` : "";
      alert(`Импорт завершён!\nДобавлено: ${res.created}\nПропущено (уже есть): ${res.skipped}${warnings}`);
      onImported();
    } catch (err: unknown) {
      alert(message(err));
    } finally {
      setBusy(false);
      input.value = "";
    }
  }

  return (
    <div className="flex items-center gap-2">
      <input ref={inputRef} type="file" accept=".json" onChange={handleFile} className="hidden" />
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        title="Загрузить файл, выгруженный кнопкой «Экспорт»"
        className={BUTTON}
      >
        <Upload className="w-3.5 h-3.5 text-zinc-400" />
        Импорт
      </button>
      <button type="button" disabled={busy} onClick={handleExport} className={BUTTON}>
        <Download className="w-3.5 h-3.5 text-zinc-400" />
        Экспорт
      </button>
    </div>
  );
}
