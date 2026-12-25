import type { Metadata } from "next";

import { RequirePermission } from "@/features/permissions";
import { SalesOrderPrintScreen } from "@/features/sales-orders";

export const metadata: Metadata = { title: "Cetak Pesanan · Buloo" };

/**
 * Cetak Pesanan — a page of its own, like Cetak Faktur, so it can be reopened
 * or linked. Gated on `read`: the sheet shows nothing the detail does not.
 * `params` is a Promise in this version of Next — see AGENTS.md.
 */
export default async function SalesOrderPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <RequirePermission feature="salesOrders" action="read">
      <SalesOrderPrintScreen orderId={id} />
    </RequirePermission>
  );
}
