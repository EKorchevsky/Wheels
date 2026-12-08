"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Download, Edit3, ExternalLink, Plus, Search, Sparkles, Trash2, Upload, X } from "lucide-react";
import { Spell, SpellPayload } from "@/types";
import { deleteSpell, deleteSpells, fetchSpells, importSpells, saveSpell } from "@/lib/api";
import { downloadJson } from "@/lib/download";
import { SPELL_SCHOOLS as SCHOOLS } from "@/lib/spellSchools";

const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const PAGE_SIZE = 50;

const EMPTY_SPELL: SpellPayload = {
  name: "",
  level: 0,
  school: null,
  casting_time: null,
  range: null,
  components: null,
  duration: null,
  description: null,
  source_url: null,
};

const INPUT_CLASS =
  "w-full bg-zinc-950 border border-zinc-800 rounded px-3 py-2 outline-none focus:border-zinc-600 text-white";
const SELECT_CLASS =
  "bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs outline-none text-zinc-300 cursor-pointer";
const SECONDARY_BUTTON =
  "bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-200 px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2 transition cursor-pointer disabled:opacity-40 disabled:pointer-events-none";
const PRIMARY_BUTTON =
  "bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold px-4 py-2 rounded-lg text-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50";
const PAGE_BUTTON =
  "px-3 py-1 bg-zinc-950 border border-zinc-800 rounded hover:bg-zinc-800 text-zinc-300 disabled:opacity-30 disabled:pointer-events-none cursor-pointer transition";

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Неизвестная ошибка";
}

function levelLabel(level: number): string {
  return level === 0 ? "Заговор" : `${level} круг`;
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-lg max-h-full overflow-y-auto p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-500 hover:text-zinc-300 cursor-pointer"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function SpellsPage() {
  const [spells, setSpells] = useState<Spell[]>([]);
  const [search, setSearch] = useState("");
  const [filterLevel, setFilterLevel] = useState("Все");
  const [filterSchool, setFilterSchool] = useState("Все");
  const [page, setPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  // id === null — новое заклинание
  const [editor, setEditor] = useState<{ id: number | null; data: SpellPayload } | null>(null);
  const [importText, setImportText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchSpells({ search, level: filterLevel, school: filterSchool })
      .then((data) => {
        if (!cancelled) setSpells(data);
      })
      .catch((err) => console.error("Ошибка загрузки заклинаний:", err));
    return () => {
      cancelled = true;
    };
  }, [search, filterLevel, filterSchool, refreshTick]);

  const reload = useCallback(() => setRefreshTick((t) => t + 1), []);

  const totalPages = Math.max(1, Math.ceil(spells.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visible = spells.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const hasFilters = Boolean(search.trim()) || filterLevel !== "Все" || filterSchool !== "Все";

  function patchEditor(patch: Partial<SpellPayload>) {
    setEditor((prev) => (prev ? { ...prev, data: { ...prev.data, ...patch } } : prev));
  }

  function openEditor(spell: Spell) {
    const { id, ...data } = spell;
    setEditor({ id, data });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editor) return;
    setBusy(true);
    try {
      await saveSpell(editor.data, editor.id ?? undefined);
      setEditor(null);
      reload();
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    if (importText === null) return;
    try {
      JSON.parse(importText);
    } catch (err: unknown) {
      alert(`Некорректный JSON:\n${getErrorMessage(err)}`);
      return;
    }
    setBusy(true);
    try {
      const res = await importSpells(importText);
      const errors = res.errors.length ? `\n\n${res.errors.join("\n")}` : "";
      alert(
        `Импорт завершён!\nДобавлено: ${res.created}\nОбновлено: ${res.updated}\nПропущено: ${res.skipped}${errors}`,
      );
      setImportText(null);
      setPage(1);
      reload();
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      // BOM ломает JSON.parse
      setImportText((await file.text()).replace(/^﻿/, ""));
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    }
  }

  async function handleDelete(spell: Spell) {
    if (!confirm(`Удалить заклинание "${spell.name}"?`)) return;
    try {
      await deleteSpell(spell.id);
      reload();
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    }
  }

  async function handleExport() {
    try {
      // Формат совпадает с тем, что принимает импорт
      const all = await fetchSpells({});
      downloadJson(
        "spells",
        all.map((spell) => ({ ...spell, id: undefined })),
      );
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    }
  }

  async function handleBulkDelete() {
    const what = hasFilters ? "все найденные по фильтрам заклинания" : "ВСЕ заклинания";
    if (!confirm(`Удалить ${what} (${spells.length})?\nОтменить это нельзя.`)) return;
    try {
      await deleteSpells({ search, level: filterLevel, school: filterSchool });
      setPage(1);
      reload();
    } catch (err: unknown) {
      alert(getErrorMessage(err));
    }
  }

  return (
    <main className="p-8 max-w-7xl mx-auto space-y-6 font-sans">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3">
            <Sparkles className="w-7 h-7 text-zinc-400" />
            Заклинания
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Справочник заклинаний для заговорённых предметов в лавках.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setEditor({ id: null, data: EMPTY_SPELL })}
            className={PRIMARY_BUTTON}
          >
            <Plus className="w-4 h-4" />
            Добавить
          </button>
          <button type="button" onClick={() => setImportText("")} className={SECONDARY_BUTTON}>
            <Upload className="w-4 h-4 text-zinc-400" />
            Импорт JSON
          </button>
          <button type="button" onClick={handleExport} className={SECONDARY_BUTTON}>
            <Download className="w-4 h-4 text-zinc-400" />
            Экспорт JSON
          </button>
          <button
            type="button"
            onClick={handleBulkDelete}
            disabled={spells.length === 0}
            className={SECONDARY_BUTTON}
          >
            <Trash2 className="w-4 h-4 text-red-400" />
            {hasFilters ? "Удалить найденные" : "Очистить всё"}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Поиск по названию..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-9 pr-3 py-2 text-xs outline-none text-white"
          />
        </div>
        <select
          value={filterLevel}
          onChange={(e) => {
            setFilterLevel(e.target.value);
            setPage(1);
          }}
          className={SELECT_CLASS}
        >
          <option value="Все">Все круги</option>
          {LEVELS.map((level) => (
            <option key={level} value={String(level)}>
              {level === 0 ? "Заговор (0)" : level}
            </option>
          ))}
        </select>
        <select
          value={filterSchool}
          onChange={(e) => {
            setFilterSchool(e.target.value);
            setPage(1);
          }}
          className={SELECT_CLASS}
        >
          <option value="Все">Все школы</option>
          {SCHOOLS.map((school) => (
            <option key={school} value={school}>
              {school}
            </option>
          ))}
        </select>
      </div>

      <div className="border border-zinc-800 rounded-xl overflow-hidden bg-zinc-900/40">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-zinc-300">
            <thead className="bg-zinc-900 border-b border-zinc-800 text-zinc-400 uppercase font-mono text-[10px]">
              <tr>
                <th className="p-3">Название</th>
                <th className="p-3">Круг</th>
                <th className="p-3">Школа</th>
                <th className="p-3 text-right">Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {visible.map((spell) => (
                <tr key={spell.id} className="hover:bg-zinc-900/60 transition">
                  <td className="p-3 font-medium text-white">
                    <div className="flex items-center gap-1.5">
                      <span>{spell.name}</span>
                      {spell.source_url && (
                        <a
                          href={spell.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-zinc-500 hover:text-amber-400 transition"
                          title="Открыть внешнюю страницу"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    {spell.description && (
                      <span
                        className="text-zinc-500 font-normal text-[11px] line-clamp-1 max-w-xl"
                        title={spell.description}
                      >
                        {spell.description}
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-amber-400 font-mono">{levelLabel(spell.level)}</td>
                  <td className="p-3 text-zinc-400">{spell.school || "—"}</td>
                  <td className="p-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditor(spell)}
                      className="text-zinc-400 hover:text-white transition p-1 cursor-pointer"
                      title="Редактировать"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(spell)}
                      className="text-zinc-500 hover:text-red-400 transition p-1 cursor-pointer"
                      title="Удалить заклинание"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between p-3 border-t border-zinc-800 bg-zinc-900/60 text-xs text-zinc-400">
          <span>
            Всего заклинаний: <strong className="text-zinc-200">{spells.length}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
              className={PAGE_BUTTON}
            >
              Назад
            </button>
            <span className="font-mono text-zinc-300 px-2">
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(currentPage + 1)}
              className={PAGE_BUTTON}
            >
              Вперед
            </button>
          </div>
        </div>
      </div>

      {editor && (
        <Modal
          title={editor.id === null ? "Новое заклинание" : "Редактировать заклинание"}
          onClose={() => setEditor(null)}
        >
          <form onSubmit={handleSave} className="space-y-3 text-xs">
            <div>
              <label className="block text-zinc-400 mb-1">Название</label>
              <input
                type="text"
                required
                autoFocus
                maxLength={200}
                value={editor.data.name}
                onChange={(e) => patchEditor({ name: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Ссылка на источник (URL)</label>
              <input
                type="url"
                value={editor.data.source_url ?? ""}
                onChange={(e) => patchEditor({ source_url: e.target.value || null })}
                placeholder="https://tt-g.club/spells/..."
                className={INPUT_CLASS}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-zinc-400 mb-1">Круг</label>
                <select
                  value={editor.data.level}
                  onChange={(e) => patchEditor({ level: Number(e.target.value) })}
                  className={INPUT_CLASS}
                >
                  {LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level === 0 ? "Заговор (0)" : level}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Школа</label>
                <select
                  value={editor.data.school ?? ""}
                  onChange={(e) => patchEditor({ school: e.target.value || null })}
                  className={INPUT_CLASS}
                >
                  <option value="">Не указана</option>
                  {/* Нестандартная школа из импорта не должна теряться при сохранении */}
                  {editor.data.school && !SCHOOLS.includes(editor.data.school) && (
                    <option value={editor.data.school}>{editor.data.school}</option>
                  )}
                  {SCHOOLS.map((school) => (
                    <option key={school} value={school}>
                      {school}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Описание</label>
              <textarea
                rows={5}
                value={editor.data.description ?? ""}
                onChange={(e) => patchEditor({ description: e.target.value || null })}
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-zinc-800">
              <button type="button" onClick={() => setEditor(null)} className={SECONDARY_BUTTON}>
                Отмена
              </button>
              <button type="submit" disabled={busy} className={PRIMARY_BUTTON}>
                <Check className="w-4 h-4" />
                {busy ? "Сохранение..." : "Сохранить"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {importText !== null && (
        <Modal title="Импорт заклинаний из JSON" onClose={() => setImportText(null)}>
          <form onSubmit={handleImport} className="space-y-3 text-xs">
            <p className="text-zinc-500">
              Массив объектов или формат 5e.tools. Заклинания с тем же названием обновляются.
            </p>
            <input
              type="file"
              accept=".json"
              onChange={handleFile}
              className="block w-full text-zinc-400 file:mr-3 file:rounded file:border-0 file:bg-zinc-800 file:px-3 file:py-1.5 file:text-zinc-200 file:cursor-pointer"
            />
            <textarea
              rows={10}
              required
              // Большие файлы не рендерим целиком в поле ввода
              value={importText.length > 100_000 ? `${importText.slice(0, 2000)}\n…` : importText}
              readOnly={importText.length > 100_000}
              onChange={(e) => setImportText(e.target.value)}
              placeholder='[{"name": "Огненный шар", "level": 3, "school": "Воплощение"}]'
              className={`${INPUT_CLASS} font-mono`}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-zinc-800">
              <button type="button" onClick={() => setImportText(null)} className={SECONDARY_BUTTON}>
                Отмена
              </button>
              <button type="submit" disabled={busy || !importText.trim()} className={PRIMARY_BUTTON}>
                <Upload className="w-4 h-4" />
                {busy ? "Импорт..." : "Импортировать"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </main>
  );
}
