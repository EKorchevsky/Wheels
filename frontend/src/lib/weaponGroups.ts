/**
 * Классификация оружия по правилам D&D 5e (PHB/DMG) для быстрого выбора подтипов шаблона.
 * Названия должны совпадать с подтипами категории «Оружие» (ITEM_TAXONOMY в backend/schemas.py);
 * подтип, которого здесь нет, группами просто не выбирается.
 */

const SIMPLE = new Set([
  "Булава", "Дубинка", "Палица", "Кинжал", "Копье", "Метательное копьё", "Дротик",
  "Вязанка дротиков", "Легкий арбалет", "Короткий лук", "Праща", "Серп", "Боевой посох",
]);

const MARTIAL = new Set([
  "Алебарда", "Боевая кирка", "Боевой молот", "Боевой топор", "Глефа", "Двуручный меч",
  "Длинный лук", "Длинный меч", "Кнут", "Короткий меч", "Молот", "Моргенштерн", "Мушкет",
  "Пика", "Пистоль", "Полуторный меч", "Рапира", "Секира", "Скимитар", "Трезубец",
  "Тяжёлый арбалет", "Цеп",
]);

const RANGED = new Set([
  "Дротик", "Вязанка дротиков", "Легкий арбалет", "Короткий лук", "Праща",
  "Длинный лук", "Тяжёлый арбалет", "Пистоль", "Мушкет",
]);

export type WeaponFilter = "simple" | "martial" | "melee" | "ranged";

export const WEAPON_FILTERS: { key: WeaponFilter; label: string }[] = [
  { key: "simple", label: "Простое" },
  { key: "martial", label: "Воинское" },
  { key: "melee", label: "Рукопашное" },
  { key: "ranged", label: "Дальнобойное" },
];

function matches(sub: string, filter: WeaponFilter): boolean {
  switch (filter) {
    case "simple":
      return SIMPLE.has(sub);
    case "martial":
      return MARTIAL.has(sub);
    case "ranged":
      return RANGED.has(sub);
    case "melee":
      return (SIMPLE.has(sub) || MARTIAL.has(sub)) && !RANGED.has(sub);
  }
}

/**
 * Подтипы под выбранные фильтры: внутри пары «Простое/Воинское» — ИЛИ, внутри пары
 * «Рукопашное/Дальнобойное» — ИЛИ, между парами — И. Пустой набор фильтров → пустой список.
 */
export function weaponsByFilters(options: string[], active: Set<WeaponFilter>): string[] {
  if (active.size === 0) return [];
  const kinds = (["simple", "martial"] as WeaponFilter[]).filter((f) => active.has(f));
  const ranges = (["melee", "ranged"] as WeaponFilter[]).filter((f) => active.has(f));
  return options.filter(
    (sub) =>
      (kinds.length === 0 || kinds.some((f) => matches(sub, f))) &&
      (ranges.length === 0 || ranges.some((f) => matches(sub, f))) &&
      (SIMPLE.has(sub) || MARTIAL.has(sub)),
  );
}
