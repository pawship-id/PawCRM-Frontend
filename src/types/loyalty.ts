/** Loyalti (B1, 25 Dec 2026) — mirrors /api/loyalty. */

export type LoyaltyChannel = "pos" | "invoice";

export interface LoyaltySettings {
  enabled: boolean;
  purchase: {
    pointsPerAmount: number;
    amount: number;
    includeMembershipPackages: boolean;
    channels: LoyaltyChannel[];
  };
  redeem: {
    enabled: boolean;
    pointValue: number;
    minPoints: number;
    maxPercentOfBill: number;
  };
}

export interface LoyaltySummary {
  customerId: string;
  enabled: boolean;
  balance: number;
  /** Rupiah, as a string — what the balance is worth at the till. */
  balanceValue: string;
  pointValue: number;
  earnedLifetime: number;
  earnedThisMonth: number;
  earnedThisYear: number;
  period: { month: string; year: number };
  updatedAt: string | null;
}

export type LoyaltyEntryType = "earn" | "redeem" | "adjust" | "reverse" | "prize";

export interface LoyaltyEntry {
  id: string;
  type: LoyaltyEntryType;
  reason: string;
  label: string;
  points: number;
  occurredAt: string;
  ref: { type: string; id: string | null } | null;
  petId: string | null;
  reversalOf: string | null;
  note: string | null;
  createdBy: { kind: "system" | "user" | "integration"; name: string | null };
}

export type LoyaltyCustomerSort = "balanceDesc" | "balanceAsc" | "nameAsc" | "nameDesc";

export interface LoyaltyCustomerRow {
  customerId: string;
  code: string | null;
  name: string;
  phone: string | null;
  balance: number;
  earnedLifetime: number;
  earnedThisMonth: number;
  earnedThisYear: number;
  updatedAt: string | null;
}

export interface LoyaltyCustomersQuery {
  page: number;
  limit: number;
  search?: string;
  sort: LoyaltyCustomerSort;
}
