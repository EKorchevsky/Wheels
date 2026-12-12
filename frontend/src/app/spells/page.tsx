"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Download, Edit3, ExternalLink, Plus, Search, Sparkles, Trash2, Upload, X } from "lucide-react";
import { Spell, SpellPayload } from "@/types";
import { deleteSpell, deleteSpells, fetchSpells, importSpells, saveSpell } from "@/lib/api";
import { downloadJson } from "@/lib/download";
import { SPELL_SCHOOLS as SCHOOLS } from "@/lib/spellSchools";
import {
  ChipGroup,
  FiltersToggle,
  GroupSelect,
  ViewMode,
  ViewModeSelect,
  isViewMode,
  toggleIn,
  usePersistedFlag,
} from "@/components/catalog/FilterUi";
import SpellViews from "@/components/catalog/SpellViews";
import { ctrlClickOpen, groupBy } from "@/components/catalog/grouping";

const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
// «Все сразу» — заведомо больше размера справочника
const PAGE_LIMITS: { value: number; label: string }[] = [
  { value: 100000, label: "Все сразу" },
  { value: 300, label: "по 300" },
  { value: 100, label: "по 100" },
  { value: 50, label: "по 50" },
];
const PAGE_LIMIT_KEY = "spells.pageLimit";

type SpellGrouping = "none" | "level" | "school";
const GROUP_OPTIONS: { key: SpellGrouping; label: string }[] = [
  { key: "none", label: "без группировки" },
  { key: "level", label: "круг" },
  { key: "school", label: "школа" },
];
const GROUPING_KEY = "spells.grouping";
const VIEW_MODE_KEY = "spells.viewMode";

type SpellSort = "level" | "name" | "school";
const SORT_OPTIONS: { key: SpellSort; label: string }[] = [
  { key: "level", label: "Круг" },
  { key: "name", label: "Название" },
  { key: "school", label: "Школа" },
];

const EMPTY_SPELL: SpellPayload = {
  name: "",
  level: 0,
  school: null,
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
  const [filterLevels, setFilterLevels] = useState<string[]>([]);
  const [filterSchools, setFilterSchools] = useState<string[]>([]);
  const [sortKey, setSortKey] = useState<SpellSort>("level");
  const [sortAsc, setSortAsc] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>("table");
  const [showFilters, setShowFilters] = usePersistedFlag("spells.showFilters", true);
  const [grouping, setGrouping] = useState<SpellGrouping>("none");
  const [pageLimit, setPageLimit] = useState(100000);
  const [page, setPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  // id === null — новое заклинание
  const [editor, setEditor] = useState<{ id: number | null; data: SpellPayload } | null>(null);
  const [importText, setImportText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem(VIEW_MODE_KEY);
    if (isViewMode(saved)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setViewMode(saved);
    }
  }, []);

  useEffect(() => {
    const saved = window.localStorage.getItem(GROUPING_KEY);
    const option = GROUP_OPTIONS.find((o) => o.key === saved);
    if (option) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setGrouping(option.key);
    }
  }, []);

  useEffect(() => {
    const saved = Number(window.localStorage.getItem(PAGE_LIMIT_KEY));
    if (PAGE_LIMITS.some((o) => o.value === saved)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPageLimit(saved);
    }
  }, []);

  function changePageLimit(next: number) {
    setPageLimit(next);
    setPage(1);
    window.localStorage.setItem(PAGE_LIMIT_KEY, String(next));
  }

  function changeGrouping(next: SpellGrouping) {
    setGrouping(next);
    window.localStorage.setItem(GROUPING_KEY, next);
  }

  function changeViewMode(mode: ViewMode) {
    setViewMode(mode);
    setPage(1);
    window.localStorage.setItem(VIEW_MODE_KEY, mode);
  }

  // Круг и школу фильтруем на клиенте (мультивыбор); на сервер уходит только поиск
  useEffect(() => {
    let cancelled = false;
    fetchSpells({ search })
      .then((data) => {
        if (!cancelled) setSpells(data);
      })
      .catch((err) => console.error("Ошибка загрузки заклинаний:", err));
    return () => {
      cancelled = true;
    };
  }, [search, refreshTick]);

  const reload = useCallback(() => setRefreshTick((t) => t + 1), []);

  const levelLabels = LEVELS.map(levelLabel);
  const selectedLevels = filterLevels.map((label) => levelLabels.indexOf(label));
  const filtered = spells.filter(
    (spell) =>
      (selectedLevels.length === 0 || selectedLevels.includes(spell.level)) &&
      (filterSchools.length === 0 || (spell.school !== null && filterSchools.includes(spell.school))),
  );
  const sorted = [...filtered].sort((a, b) => {
    const byName = a.name.localeCompare(b.name, "ru");
    let diff = 0;
    if (sortKey === "level") diff = a.level - b.level || byName;
    else if (sortKey === "school") diff = (a.school ?? "").localeCompare(b.school ?? "", "ru") || a.level - b.level || byName;
    else diff = byName;
    return sortAsc ? diff : -diff;
  });

  const pageSize = pageLimit;
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visible = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const spellGroups = groupBy(
    visible,
    grouping === "none"
      ? null
      : grouping === "level"
        ? (spell) => String(spell.level)
        : (spell) => spell.school || "Без школы",
    grouping === "level" ? LEVELS.map(String) : SCHOOLS,
    grouping === "level" ? (key) => (key === "0" ? "Заговоры" : `${key} круг`) : undefined,
  );
  const hasFilters = Boolean(search.trim()) || filterLevels.length > 0 || filterSchools.length > 0;
  // Массовое удаление на сервере понимает один круг и одну школу
  const bulkDeletable = filterLevels.length <= 1 && filterSchools.length <= 1;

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
    if (!confirm(`Удалить ${what} (${sorted.length})?\nОтменить это нельзя.`)) return;
    try {
      await deleteSpells({
        search,
        level: selectedLevels.length === 1 ? String(selectedLevels[0]) : "Все",
        school: filterSchools.length === 1 ? filterSchools[0] : "Все",
      });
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
            disabled={sorted.length === 0 || !bulkDeletable}
            title={bulkDeletable ? undefined : "Массовое удаление работает с одним кругом и одной школой"}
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
        <FiltersToggle shown={showFilters} onToggle={() => setShowFilters(!showFilters)} />
        {showFilters && (
          <>
        <select
          value={sortKey}
          onChange={(e) => {
            setSortKey(e.target.value as SpellSort);
            setPage(1);
          }}
          className={SELECT_CLASS}
          aria-label="Сортировать по"
        >
          {SORT_OPTIONS.map((o) => (
            <option key={o.key} value={o.key}>
              Сортировка: {o.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            setSortAsc((prev) => !prev);
            setPage(1);
          }}
          className={SECONDARY_BUTTON}
          title="Направление сортировки"
        >
          {sortAsc ? "↑ по возрастанию" : "↓ по убыванию"}
        </button>
        <GroupSelect value={grouping} options={GROUP_OPTIONS} onChange={changeGrouping} />
          </>
        )}
        <ViewModeSelect value={viewMode} onChange={changeViewMode} />
        <select
          value={pageLimit}
          onChange={(e) => changePageLimit(Number(e.target.value))}
          className={SELECT_CLASS}
          aria-label="Размер страницы"
        >
          {PAGE_LIMITS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      {showFilters && (
      <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
        <ChipGroup
          title="Круг"
          options={levelLabels}
          selected={filterLevels}
          onToggle={(v) => {
            setFilterLevels((cur) => toggleIn(cur, v));
            setPage(1);
          }}
        />
        <ChipGroup
          title="Школа"
          options={SCHOOLS}
          selected={filterSchools}
          onToggle={(v) => {
            setFilterSchools((cur) => toggleIn(cur, v));
            setPage(1);
          }}
        />
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setFilterLevels([]);
              setFilterSchools([]);
              setPage(1);
            }}
            className="text-[11px] text-amber-400 hover:underline cursor-pointer"
          >
            Сбросить всё
          </button>
        )}
      </div>
      )}

      <div className="border border-zinc-800 rounded-xl overflow-hidden bg-zinc-900/40">
        <div className="overflow-x-auto">
          {viewMode !== "table" ? (
            <SpellViews
              groups={spellGroups}
              mode={viewMode}
              levelLabel={levelLabel}
              onEdit={openEditor}
              onDelete={handleDelete}
            />
          ) : (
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
              {spellGroups.map((group) => (
                <React.Fragment key={group.key}>
                  {group.label && (
                    <tr className="bg-zinc-900/80">
                      <td colSpan={4} className="px-3 py-1.5 text-xs font-medium text-zinc-200">
                        {group.label} <span className="text-zinc-500 font-normal">· {group.items.length}</span>
                      </td>
                    </tr>
                  )}
                  {group.items.map((spell) => (
                <tr
                  key={spell.id}
                  onClickCapture={ctrlClickOpen(spell.source_url)}
                  className="hover:bg-zinc-900/60 transition"
                >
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
                </React.Fragment>
              ))}
            </tbody>
          </table>
          )}
        </div>

        <div className="flex items-center justify-between p-3 border-t border-zinc-800 bg-zinc-900/60 text-xs text-zinc-400">
          <span>
            Всего заклинаний: <strong className="text-zinc-200">{sorted.length}</strong>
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
