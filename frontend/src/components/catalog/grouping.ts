import type React from "react";

export interface Group<T> {
  key: string;
  /** Пустая подпись — «без группировки» (одна безымянная группа). */
  label: string;
  items: T[];
}

/**
 * Делит список на группы. Порядок групп — как в `order`, остальные добавляются по алфавиту;
 * внутри группы сохраняется исходный порядок (то есть выбранная сортировка).
 */
export function groupBy<T>(
  items: T[],
  keyOf: ((item: T) => string) | null,
  order: string[] = [],
  labelOf: (key: string) => string = (key) => key,
): Group<T>[] {
  if (!keyOf) return [{ key: "", label: "", items }];
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  const known = order.filter((key) => map.has(key));
  const rest = [...map.keys()].filter((key) => !order.includes(key)).sort((a, b) => a.localeCompare(b, "ru"));
  return [...known, ...rest].map((key) => ({ key, label: labelOf(key), items: map.get(key) ?? [] }));
}

/**
 * Ctrl + левая кнопка мыши открывает ссылку на источник в новой вкладке.
 * Вешать на onClickCapture: тогда обычное действие элемента (например, редактирование) не срабатывает.
 */
export function ctrlClickOpen(url: string | null | undefined) {
  if (!url) return undefined;
  return (event: React.MouseEvent) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    event.stopPropagation();
    window.open(url, "_blank", "noopener,noreferrer");
  };
}
