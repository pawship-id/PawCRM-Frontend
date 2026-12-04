"use client";

import { useCallback, useEffect, useState } from "react";

import { DEFAULT_PAGE_SIZE } from "@/components";
import { salesOrderService } from "@/services/salesOrder.service";
import type { PageResult } from "@/types/api";
import type { SalesOrder, SalesOrderListQuery, SalesOrderSummary } from "@/types/salesOrder";

export const DEFAULT_ORDER_QUERY: SalesOrderListQuery = {
  page: 1,
  limit: DEFAULT_PAGE_SIZE,
  sort: "createdNewest",
  status: ["open"],
};

/** Penjualan › Pesanan: the page of orders and the four tiles. */
export function useSalesOrders(initial: SalesOrderListQuery = DEFAULT_ORDER_QUERY) {
  const [query, setQueryState] = useState<SalesOrderListQuery>(initial);
  const [result, setResult] = useState<PageResult<SalesOrder> | null>(null);
  const [summary, setSummary] = useState<SalesOrderSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const setQuery = useCallback(
    (patch: Partial<SalesOrderListQuery>) =>
      setQueryState((current) => ({ ...current, page: 1, ...patch })),
    [],
  );
  const refetch = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);

    Promise.all([
      salesOrderService.list(query),
      salesOrderService
        .summary({
          branchIds: query.branchIds,
          warehouseId: query.warehouseId,
          warehouseIds: query.warehouseIds,
          period: query.period,
          dateFrom: query.dateFrom,
          dateTo: query.dateTo,
        })
        .catch(() => null),
    ])
      .then(([page, tiles]) => {
        if (!active) return;
        setResult(page);
        setSummary(tiles);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Gagal memuat pesanan");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query, nonce]);

  return {
    query,
    setQuery,
    orders: result?.items ?? [],
    pagination: result?.pagination ?? { page: 1, limit: query.limit ?? DEFAULT_PAGE_SIZE, total: 0, totalPages: 1 },
    summary,
    loading,
    error,
    refetch,
  };
}
