import type { Metadata } from "next";

import { RequirePermission } from "@/features/permissions";
import { LoyaltySettingsScreen, LoyaltyTabs, LOYALTY_TABS } from "@/features/loyalty";
import { PromosiModuleHeader } from "@/features/promosi";

export const metadata: Metadata = {
  title: "Pengaturan · Loyalti · Promosi · Buloo",
};

/** Promosi › Loyalti › Pengaturan (B1). */
export default function LoyaltySettingsPage() {
  return (
    <RequirePermission feature="loyaltySettings" redirectTo={LOYALTY_TABS}>
      <div className="flex flex-col gap-6">
        <PromosiModuleHeader />
        <LoyaltyTabs />
        <LoyaltySettingsScreen />
      </div>
    </RequirePermission>
  );
}
