"use client";

import React, { useState } from "react";
import { deleteMonster } from "@/lib/encounterApi";
import { BTN, ErrorBox, useActionLock } from "./shared";

/** Подтверждение удаления монстра; при 409 показывает таблицы и предлагает force. */
export default function DeleteMonsterModal({
  monster,
  onClose,
  onDeleted,
}: {
  monster: { id: number; name: string };
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [tables, setTables] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useActionLock();

  function confirm() {
    setError(null);
    run(async () => {
      const used = await deleteMonster(monster.id, tables !== null);
      if (used) setTables(used);
      else onDeleted();
    }, setError);
  }

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-[60]">
      <div
        role="alertdialog"
        aria-modal="true"
        className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-5 space-y-3 shadow-2xl"
      >
        <h3 className="text-base font-semibold text-white">Удалить монстра «{monster.name}»?</h3>
        {tables && (
          <div className="text-xs text-amber-300 space-y-1">
            <p>Монстр используется в таблицах:</p>
            <ul className="list-disc pl-4 text-zinc-300">
              {tables.map((name, i) => (
                <li key={i}>{name}</li>
              ))}
            </ul>
          </div>
        )}
        {error && <ErrorBox message={error} />}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={BTN}>
            Отмена
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={busy}
            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-xs text-white cursor-pointer"
          >
            {busy ? "Удаление..." : tables ? "Всё равно удалить (убрать из таблиц)" : "Удалить"}
          </button>
        </div>
      </div>
    </div>
  );
}
