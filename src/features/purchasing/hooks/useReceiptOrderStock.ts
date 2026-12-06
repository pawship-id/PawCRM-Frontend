"use client";

import { useEffect, useState } from "react";

import { usePermissions } from "@/features/permissions";
import { salesOrderService } from "@/services/salesOrder.service";
import type { SalesOrderWaiting, StockAvailability } from "@/types/salesOrder";

export type ReceiptStockRow = StockAvailability & { productId: string };

/**
 * WHAT THIS DELIVERY MEANS FOR CUSTOMER ORDERS (Pesanan, 3 December 2026): the
 * open orders waiting for these products at this warehouse, and each product's
 * fisik · dipesan · tersedia now that the goods are in.
 *
 * BEST-EFFORT, like useReceiptReturns: `salesOrders:read` is a separate grant
 * from `goodsReceipts:read`. Without it nothing is asked; a failure resolves to
 * nothing shown, never to an error on the screen.
 */
export function useReceiptOrderStock(
  warehouseId: string | null | undefined,
  productIds: string[],
): { waiting: SalesOrderWaiting | null; stock: ReceiptStockRow[] } {
  const { can } = usePermissions();
  const allowed = can("salesOrders", "read");
  const [waiting, setWaiting] = useState<SalesOrderWaiting | null>(null);
  const [stock, setStock] = useState<ReceiptStockRow[]>([]);

  // A stable key, so a re-render with the same lines does not re-ask.
  const key = [...new Set(productIds)].sort().join(",");

  useEffect(() => {
    if (!allowed || !warehouseId || !key) return;
    const ids = key.split(",");
    let active = true;

    salesOrderService
      .waiting(warehouseId, ids)
      .then((result) => {
        if (active) setWaiting(result);
      })
      .catch(() => undefined);

    salesOrderService
      .availability(warehouseId, ids)
      .then((rows) => {
        if (active) setStock(rows);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [allowed, warehouseId, key]);

  return { waiting, stock };
}
