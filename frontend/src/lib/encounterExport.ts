import { EntryOut, TableOut } from "@/types/encounters";

const EMPTY_LABEL = "Пусто / Ничего";

const TABLE_TYPE_NAMES: Record<string, string> = {
  hexcrawl_2d6: "Хексберг 2d6",
  region_d100: "Регион d100",
  region_d20: "Регион d20",
  single: "Одиночное столкновение",
};

const DIFFICULTY_NAMES: Record<string, string> = {
  none: "Нет",
  low: "Низкая",
  moderate: "Средняя",
  high: "Высокая",
  beyond_high: "Смертельная",
};

function difficultyName(value: string): string {
  return DIFFICULTY_NAMES[value] ?? value;
}

function profileLabel(table: TableOut): string {
  return `${TABLE_TYPE_NAMES[table.table_type] ?? table.table_type} (${table.dice_formula})`;
}

function biomeText(table: TableOut): string {
  return table.environment ?? "любой";
}

function partyText(table: TableOut): string {
  if (table.tier == null) return `партия ${table.party_size} × ${table.party_level} ур.`;
  const [min, max] = [[1, 4], [5, 10], [11, 16], [17, 20]][table.tier - 1] ?? [0, 0];
  return `партия ${table.party_size} · ${table.tier} тир (${min}–${max} ур.)`;
}

function rollLabel(entry: EntryOut): string {
  return entry.roll_min === entry.roll_max
    ? String(entry.roll_min)
    : `${entry.roll_min}–${entry.roll_max}`;
}

function entryTitle(entry: EntryOut): string {
  return entry.title?.trim() || (entry.is_empty ? EMPTY_LABEL : "Без названия");
}

function isEmptySlot(entry: EntryOut): boolean {
  return entry.is_empty || entry.monsters.length === 0;
}

/** «1d3 × Young Brass Dragon (CR 6), 2 × Kobold (CR 1/8)» */
function composition(entry: EntryOut): string {
  return entry.monsters
    .map((m) => `${m.count_formula} × ${m.monster.name} (CR ${m.monster.cr}${m.in_lair ? ", в логове" : ""})`)
    .join(", ");
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function exportTableToMarkdown(table: TableOut): string {
  const lines: string[] = [
    `# ${table.name}`,
    "",
    `**Профиль:** ${profileLabel(table)} · **Биом:** ${biomeText(table)} · **Режим:** ${partyText(table)}`,
  ];
  if (table.notes?.trim()) lines.push("", table.notes.trim());

  lines.push("", "| Бросок | Столкновение | Состав | Сложность / XP |", "| --- | --- | --- | --- |");
  for (const entry of table.entries) {
    if (isEmptySlot(entry)) {
      lines.push(`| ${rollLabel(entry)} | ${escapeCell(EMPTY_LABEL)} | — | — |`);
      continue;
    }
    const diff = difficultyName(entry.difficulty.avg);
    const range =
      entry.difficulty.min !== entry.difficulty.max
        ? ` (${difficultyName(entry.difficulty.min)}–${difficultyName(entry.difficulty.max)})`
        : "";
    const xp = `XP ${entry.xp.min}–${entry.xp.max} (ср. ${entry.xp.avg})`;
    lines.push(
      `| ${rollLabel(entry)} | ${escapeCell(entryTitle(entry))} | ${escapeCell(composition(entry))} | ${diff}${range}, ${xp} |`,
    );
  }
  return lines.join("\n") + "\n";
}

export function exportTableToFoundryJson(table: TableOut): string {
  const results = table.entries.map((entry) => ({
    type: "text",
    text: isEmptySlot(entry) ? EMPTY_LABEL : `${entryTitle(entry)} — ${composition(entry)}`,
    weight: 1,
    range: [entry.roll_min, entry.roll_max],
    drawn: false,
  }));
  const rollTable = {
    name: table.name,
    // Для «single» формулы-кости нет: единственный слот [1, 1] бросается как 1d1
    formula: table.dice_formula === "single" ? "1d1" : table.dice_formula,
    replacement: true,
    displayRoll: true,
    description: `Биом: ${biomeText(table)}. ${partyText(table)}.`,
    results,
  };
  return JSON.stringify(rollTable, null, 2);
}
