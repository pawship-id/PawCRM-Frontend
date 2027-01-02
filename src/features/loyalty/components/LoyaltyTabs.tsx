"use client";

import { PageTabs } from "@/components";
import { usePermissions, visibleTabs, type GatedTab } from "@/features/permissions";

import { LOYALTY_HREF, LOYALTY_SETTINGS_HREF } from "../labels";

/**
 * Loyalti's own sub-tabs (B1). Ringkasan, Klaim review and Leaderboard join
 * this row with the stages that fill them (B4–B6), so there is never a tab
 * that opens on nothing.
 */
export const LOYALTY_TABS: GatedTab[] = [
  { label: "Poin pelanggan", href: LOYALTY_HREF, exact: true, anyOf: [{ feature: "loyaltyPoints" }] },
  { label: "Pengaturan", href: LOYALTY_SETTINGS_HREF, anyOf: [{ feature: "loyaltySettings" }] },
];

export function LoyaltyTabs() {
  const { can } = usePermissions();
  return <PageTabs tabs={visibleTabs(LOYALTY_TABS, can)} ariaLabel="Bagian loyalti" />;
}
