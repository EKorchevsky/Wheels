"use client";

import React, { useEffect, useRef, useState } from "react";
import { fetchItemsPaginated } from "@/lib/api";
import { CatalogItem } from "@/types";

const PAGE_SIZE = 30;

interface CatalogResultsProps {
  search: string;
  /** Показывать только чёрный список этой лавки */
  blacklistShopId?: number;
  /** Смена значения перезагружает список с первой страницы */
  reloadKey?: string;
  emptyText: string;
  children: (items: CatalogItem[]) => React.ReactNode;
}

interface Result {
  key: string;
  items: CatalogItem[];
  page: number;
  totalPages: number;
  error: string | null;
}

/** Серверный поиск по каталогу с подгрузкой страниц по кнопке. */
export default function CatalogResults({
  search,
  blacklistShopId,
  reloadKey = "",
  emptyText,
  children,
}: CatalogResultsProps) {
  const key = JSON.stringify([search.trim(), blacklistShopId ?? null, reloadKey]);
  const [result, setResult] = useState<Result | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  function fetchPage(page: number) {
    return fetchItemsPaginated({
      page,
      limit: PAGE_SIZE,
      search: search.trim(),
      blacklisted_in_shop: blacklistShopId,
    });
  }

  useEffect(() => {
    let cancelled = false;
    // Пауза, чтобы не слать запрос на каждую букву
    const timer = setTimeout(() => {
      fetchItemsPaginated({
        page: 1,
        limit: PAGE_SIZE,
        search: search.trim(),
        blacklisted_in_shop: blacklistShopId,
      })
        .then((data) => {
          if (cancelled) return;
          setResult({ key, items: data.items, page: 1, totalPages: data.total_pages, error: null });
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          const error = err instanceof Error ? err.message : "Ошибка загрузки каталога";
          setResult({ key, items: [], page: 0, totalPages: 0, error });
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, search, blacklistShopId]);

  async function loadMore() {
    if (!result || result.key !== key || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const nextPage = result.page + 1;
    try {
      const data = await fetchPage(nextPage);
      // Ответ на уже изменённый запрос отбрасываем
      setResult((prev) =>
        prev && prev.key === key
          ? {
              key,
              items: [...prev.items, ...data.items],
              page: nextPage,
              totalPages: data.total_pages,
              error: null,
            }
          : prev,
      );
    } catch (err: unknown) {
      const error = err instanceof Error ? err.message : "Ошибка загрузки каталога";
      setResult((prev) => (prev && prev.key === key ? { ...prev, error } : prev));
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }

  if (!result || result.key !== key) {
    return <div className="text-center text-zinc-500 py-4 text-xs">Загрузка...</div>;
  }

  return (
    <>
      {result.error && <div className="text-red-400 text-xs py-2">{result.error}</div>}
      {!result.error && result.items.length === 0 && (
        <div className="text-center text-zinc-500 py-8 text-xs">{emptyText}</div>
      )}
      {children(result.items)}
      {result.page > 0 && result.page < result.totalPages && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loadingMore}
          className="w-full py-2 text-xs text-zinc-400 hover:text-zinc-200 border border-zinc-800 rounded-lg cursor-pointer disabled:opacity-40"
        >
          {loadingMore ? "Загрузка..." : "Показать ещё"}
        </button>
      )}
    </>
  );
}
