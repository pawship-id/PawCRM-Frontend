import type { Metadata } from "next";

import { RequirePermission } from "@/features/permissions";
import { SalesOrderDetail } from "@/features/sales-orders";

export const metadata: Metadata = { title: "Detail Pesanan · Buloo" };

/** `params` is a Promise in this version of Next — see AGENTS.md. */
export default async function SalesOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission feature="salesOrders" action="read">
      <SalesOrderDetail orderId={id} />
    </RequirePermission>
  );
}
