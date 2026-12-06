import type { Metadata } from "next";
import { Suspense } from "react";

import { RequirePermission } from "@/features/permissions";
import { SalesOrdersScreen } from "@/features/sales-orders";

export const metadata: Metadata = { title: "Pesanan · Penjualan · Buloo" };

/** Penjualan › Pesanan (3 December 2026). */
export default function SalesOrdersPage() {
  return (
    <RequirePermission feature="salesOrders" action="read">
      {/* useSearchParams (the ?status= lens) needs a Suspense boundary. */}
      <Suspense>
        <SalesOrdersScreen />
      </Suspense>
    </RequirePermission>
  );
}
