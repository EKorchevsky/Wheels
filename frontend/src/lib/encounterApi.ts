import { API_BASE, request } from "@/lib/api";
import {
  AutofillResult,
  EntryCreate,
  EntryMonsterCreate,
  EntryMonsterUpdate,
  EntryOut,
  EntryUpdate,
  GenerationParams,
  ImportResult,
  LootGenerateRequest,
  LootGenerateResponse,
  MonsterFilters,
  MonsterFull,
  MonsterCreate,
  MonsterPage,
  MonsterQuery,
  PoolPreviewResponse,
  RerollResult,
  RollParams,
  RollResult,
  TableCreate,
  TableOut,
  TableSummary,
  TableUpdate,
} from "@/types/encounters";

type Deleted = { status: string; deleted_id: number };

function send<T>(method: string, path: string, body: unknown, fallback: string): Promise<T> {
  return request<T>(
    path,
    body === undefined
      ? { method }
      : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    fallback,
  );
}

function get<T>(path: string, fallback: string): Promise<T> {
  return request<T>(path, { cache: "no-store" }, fallback);
}

// Монстры

export function importMonsters(files: File[]): Promise<ImportResult> {
  const form = new FormData();
  files.forEach((file) => form.append("files", file, file.name));
  // Content-Type выставит браузер вместе с boundary
  return request<ImportResult>(
    "/monsters/import",
    { method: "POST", body: form },
    "Ошибка импорта монстров",
  );
}

export function createMonster(payload: MonsterCreate): Promise<MonsterFull> {
  return send("POST", "/monsters/", payload, "Не удалось создать монстра");
}

/** Возвращает null после удаления или названия таблиц, из-за которых сервер отказал (409). */
export async function deleteMonster(id: number, force = false): Promise<string[] | null> {
  const res = await fetch(`${API_BASE}/monsters/${id}${force ? "?force=true" : ""}`, {
    method: "DELETE",
  });
  if (res.ok) return null;
  const data = await res.json().catch(() => null);
  if (res.status === 409 && Array.isArray(data?.detail?.tables)) return data.detail.tables;
  throw new Error(typeof data?.detail === "string" ? data.detail : "Не удалось удалить монстра");
}

export function fetchMonsters(params: MonsterQuery): Promise<MonsterPage> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    // Массивы — повторяющиеся параметры (?sizes=L&sizes=H), как ждёт FastAPI
    if (Array.isArray(value)) value.forEach((v) => query.append(key, String(v)));
    else query.set(key, String(value));
  }
  return get(`/monsters/?${query.toString()}`, "Ошибка загрузки бестиария");
}

export function fetchMonsterFilters(): Promise<MonsterFilters> {
  return get("/monsters/filters", "Ошибка загрузки фильтров");
}

export function fetchMonster(id: number): Promise<MonsterFull> {
  return get(`/monsters/${id}`, "Монстр не найден");
}

// Таблицы

export function fetchTables(): Promise<TableSummary[]> {
  return get("/encounters/tables", "Не удалось загрузить список таблиц");
}

export function fetchTable(id: number): Promise<TableOut> {
  return get(`/encounters/tables/${id}`, "Не удалось загрузить таблицу");
}

export function createTable(payload: TableCreate): Promise<TableOut> {
  return send("POST", "/encounters/tables", payload, "Ошибка создания таблицы");
}

export function updateTable(id: number, payload: TableUpdate): Promise<TableOut> {
  return send("PATCH", `/encounters/tables/${id}`, payload, "Ошибка сохранения таблицы");
}

export function deleteTable(id: number): Promise<Deleted> {
  return send("DELETE", `/encounters/tables/${id}`, undefined, "Ошибка удаления таблицы");
}

// Строки и монстры в строках

export function createEntry(tableId: number, payload: EntryCreate): Promise<EntryOut> {
  return send("POST", `/encounters/tables/${tableId}/entries`, payload, "Ошибка добавления строки");
}

export function updateEntry(entryId: number, payload: EntryUpdate): Promise<EntryOut> {
  return send("PATCH", `/encounters/entries/${entryId}`, payload, "Ошибка сохранения строки");
}

export function deleteEntry(entryId: number): Promise<Deleted> {
  return send("DELETE", `/encounters/entries/${entryId}`, undefined, "Ошибка удаления строки");
}

export function addEntryMonster(entryId: number, payload: EntryMonsterCreate): Promise<EntryOut> {
  return send("POST", `/encounters/entries/${entryId}/monsters`, payload, "Ошибка добавления монстра");
}

export function updateEntryMonster(linkId: number, payload: EntryMonsterUpdate): Promise<EntryOut> {
  return send("PATCH", `/encounters/entry-monsters/${linkId}`, payload, "Ошибка изменения монстра");
}

export function deleteEntryMonster(linkId: number): Promise<EntryOut> {
  return send("DELETE", `/encounters/entry-monsters/${linkId}`, undefined, "Ошибка удаления монстра");
}

// Генерация, бросок, оценка

export function autofillTable(tableId: number, params: GenerationParams): Promise<AutofillResult> {
  return send("POST", `/encounters/tables/${tableId}/autofill`, params, "Ошибка автозаполнения");
}

export function fetchPoolPreview(
  tableId: number,
  params: GenerationParams,
): Promise<PoolPreviewResponse> {
  return send("POST", `/encounters/tables/${tableId}/pool-preview`, params, "Ошибка подсчёта пула");
}

export function rerollEntry(entryId: number, params: GenerationParams): Promise<RerollResult> {
  return send("POST", `/encounters/entries/${entryId}/reroll`, params, "Ошибка переброса строки");
}

export function rollTable(tableId: number, params: RollParams): Promise<RollResult> {
  return send("POST", `/encounters/tables/${tableId}/roll`, params, "Ошибка броска по таблице");
}

export function generateLoot(payload: LootGenerateRequest): Promise<LootGenerateResponse> {
  return send("POST", "/encounters/loot/generate", payload, "Ошибка генерации добычи");
}
