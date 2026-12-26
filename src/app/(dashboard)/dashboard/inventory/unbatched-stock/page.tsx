import type { Metadata } from "next";

import { Breadcrumb } from "@/components";
import { UnbatchedStockScreen } from "@/features/inventory";
import { RequirePermission } from "@/features/permissions";

export const metadata: Metadata = { title: "Stok tanpa batch · Buloo" };

/**
 * Shelves of products with expiry whose unbatched balance is not zero (26 Des
 * 2026, BO). Reached from the Inventori hub's card, like Stok minus, and gated
 * on the same `products:read` grant as its endpoint.
 */
export default function UnbatchedStockPage() {
  return (
    <RequirePermission feature="products" action="read">
      <div className="flex flex-col gap-6">
        <div>
          <Breadcrumb
            items={[
              { label: "Inventori", href: "/dashboard/inventory" },
              { label: "Stok tanpa batch" },
            ]}
          />
          <h1 className="mt-1 text-2xl font-extrabold text-foreground">
            Stok tanpa batch
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Stok produk ber-expired yang tidak tercatat di batch mana pun.
            Selama belum dibereskan, laporan per batch dan FEFO ikut salah.
          </p>
        </div>

        <UnbatchedStockScreen />
      </div>
    </RequirePermission>
  );
}
