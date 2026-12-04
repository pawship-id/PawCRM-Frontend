import type { Metadata } from "next";

import { RequirePermission } from "@/features/permissions";
import { SalesOrderForm } from "@/features/sales-orders";

export const metadata: Metadata = { title: "Buat pesanan · Buloo" };

export default function NewSalesOrderPage() {
  return (
    <RequirePermission feature="salesOrders" action="create">
      <SalesOrderForm />
    </RequirePermission>
  );
}
