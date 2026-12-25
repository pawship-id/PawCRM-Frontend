import { apiClient } from "./api-client";
import type { PageResult } from "@/types/api";
import type {
  LoyaltyCustomerRow,
  LoyaltyCustomersQuery,
  LoyaltyEntry,
  LoyaltySettings,
  LoyaltySummary,
} from "@/types/loyalty";

/**
 * /api/loyalty — Promosi › Loyalti (B1). Gated server-side by `loyaltyPoints`
 * / `loyaltySettings` and the tenant's `loyalti` module.
 */
export const loyaltyService = {
  getSettings: () => apiClient.get<LoyaltySettings>("/loyalty/settings"),

  /** Sent whole — the server refuses a partial one. */
  updateSettings: (settings: LoyaltySettings) =>
    apiClient.put<LoyaltySettings>("/loyalty/settings", settings),

  listCustomers: (query: LoyaltyCustomersQuery) =>
    apiClient.get<PageResult<LoyaltyCustomerRow> & { period: { month: string; year: number } }>(
      "/loyalty/customers",
      { query: { page: query.page, limit: query.limit, search: query.search, sort: query.sort } },
    ),

  summary: (customerId: string) => apiClient.get<LoyaltySummary>(`/loyalty/customers/${customerId}`),

  entries: (customerId: string, query: { page: number; limit: number }) =>
    apiClient.get<PageResult<LoyaltyEntry>>(`/loyalty/customers/${customerId}/entries`, {
      query: { page: query.page, limit: query.limit },
    }),

  adjust: (customerId: string, input: { points: number; note: string }) =>
    apiClient.post<LoyaltySummary>(`/loyalty/customers/${customerId}/adjustments`, input),
};
