"use client";

import { useCallback, useEffect, useState } from "react";

import { ApiError } from "@/services/api-error";
import { salesOrderService } from "@/services/salesOrder.service";
import type { SalesOrderDetail } from "@/types/salesOrder";

/** One order, for the detail and the edit screen. 404 is its own state. */
export function useSalesOrder(id: string) {
  const [order, setOrder] = useState<SalesOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [nonce, setNonce] = useState(0);

  const refetch = useCallback(() => setNonce((n) => n + 1), []);
  const applyOrder = useCallback((next: SalesOrderDetail) => setOrder(next), []);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    setNotFound(false);

    salesOrderService
      .getById(id)
      .then((result) => {
        if (active) setOrder(result);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 404) setNotFound(true);
        else setError(err instanceof Error ? err.message : "Gagal memuat pesanan");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, nonce]);

  return { order, loading, error, notFound, refetch, applyOrder };
}
