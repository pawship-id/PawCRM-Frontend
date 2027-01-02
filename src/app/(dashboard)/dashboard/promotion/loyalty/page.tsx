import type { Metadata } from "next";

import { RequirePermission } from "@/features/permissions";
import { LoyaltyCustomersScreen, LoyaltyTabs, LOYALTY_TABS } from "@/features/loyalty";
import { PromosiModuleHeader } from "@/features/promosi";

export const metadata: Metadata = {
  title: "Poin pelanggan · Loyalti · Promosi · Buloo",
};

/** Promosi › Loyalti › Poin pelanggan (B1). */
export default function LoyaltyCustomersPage() {
  return (
    <RequirePermission feature="loyaltyPoints" redirectTo={LOYALTY_TABS}>
      <div className="flex flex-col gap-6">
        <PromosiModuleHeader />
        <LoyaltyTabs />
        <LoyaltyCustomersScreen />
      </div>
    </RequirePermission>
  );
}
