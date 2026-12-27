"use client";

import { useCallback, useEffect, useState } from "react";

import { DEFAULT_PAGE_SIZE } from "@/components";
import { ApiError } from "@/services/api-error";
import { productService } from "@/services/product.service";
import type { UnbatchedStockRow } from "@/types/inventory";

export interface UnbatchedStockQuery {
  page?: number;
  limit?: number;
  warehouseId?: string;
  warehouseIds?: string[];
  branchIds?: string[];
  productId?: string;
}

export interface UseUnbatchedStockResult {
  items: UnbatchedStockRow[];
  total: number;
  totalPages: number;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

/**
 * "Stok tanpa batch" (26 Des 2026, BO) — shelves of products with expiry whose
 * unbatched balance is not zero. Serves the screen, the Inventori hub card and
 * the adjustment form's per-line notice; `enabled: false` asks nothing.
 */
export function useUnbatchedStock(
  query: UnbatchedStockQuery,
  enabled = true,
): UseUnbatchedStockResult {
  const [items, setItems] = useState<UnbatchedStockRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  /** The request the state above answers — loading is "not this one yet". */
  const [answered, setAnswered] = useState<string | null>(null);

  const refetch = useCallback(() => setNonce((n) => n + 1), []);

  // Keyed as strings so a new array of the same ids is no reason to re-ask.
  const warehouseKey = (query.warehouseIds ?? []).join(",");
  const branchKey = (query.branchIds ?? []).join(",");
  const { page = 1, limit = DEFAULT_PAGE_SIZE, warehouseId, productId } = query;
  const requestKey = [page, limit, warehouseId, productId, warehouseKey, branchKey, nonce].join("|");

  useEffect(() => {
    if (!enabled) return;

    let active = true;

    productService
      .unbatchedStock({
        page,
        limit,
        warehouseId: warehouseId || undefined,
        productId: productId || undefined,
        warehouseIds: warehouseKey ? warehouseKey.split(",") : undefined,
        branchIds: branchKey ? branchKey.split(",") : undefined,
      })
      .then((result) => {
        if (!active) return;
        setItems(result.items);
        setTotal(result.pagination.total);
        setTotalPages(result.pagination.totalPages);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setItems([]);
        setTotal(0);
        setError(
          err instanceof ApiError
            ? err.message
            : "Daftar stok tanpa batch gagal dimuat.",
        );
      })
      .finally(() => {
        if (active) setAnswered(requestKey);
      });

    return () => {
      active = false;
    };
  }, [enabled, page, limit, warehouseId, productId, warehouseKey, branchKey, requestKey]);

  // Disabled reads as empty, without a stale answer from when it was on.
  return enabled
    ? { items, total, totalPages, loading: answered !== requestKey, error, refetch }
    : { items: [], total: 0, totalPages: 0, loading: false, error: null, refetch };
}
