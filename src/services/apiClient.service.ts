import { apiClient } from "./api-client";
import type { PageResult } from "@/types/api";
import type {
  ApiClient,
  ApiClientEnvironment,
  ApiLogsQuery,
  ApiRequestLog,
  CreatedApiClient,
} from "@/types/integration";

/**
 * /api/api-clients — Pengaturan › Integrasi. Gated server-side by
 * `apiClients:read` / `apiClients:manage` and the tenant's `integrasi` module.
 */
export const apiClientService = {
  list: () => apiClient.get<ApiClient[]>("/api-clients"),

  create: (input: { name: string; environment: ApiClientEnvironment }) =>
    apiClient.post<CreatedApiClient>("/api-clients", input),

  revoke: (id: string) => apiClient.post<ApiClient>(`/api-clients/${id}/revoke`),

  logs: (query: ApiLogsQuery = {}) =>
    apiClient.get<PageResult<ApiRequestLog>>("/api-clients/logs", {
      query: {
        page: query.page,
        limit: query.limit,
        apiClientId: query.apiClientId,
        outcome: query.outcome,
      },
    }),
};
