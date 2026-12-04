import type { Metadata } from "next";

import { RequirePermission } from "@/features/permissions";
import { SalesOrderEditScreen } from "@/features/sales-orders";

export const metadata: Metadata = { title: "Ubah Pesanan · Buloo" };

export default async function EditSalesOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission feature="salesOrders" action="update">
      <SalesOrderEditScreen orderId={id} />
    </RequirePermission>
  );
}
