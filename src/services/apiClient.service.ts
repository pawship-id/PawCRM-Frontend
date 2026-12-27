import { apiClient } from "./api-client";
import type { PageResult } from "@/types/api";
import type {
  ApiClient,
  ApiClientEnvironment,
  ApiLogsQuery,
  ApiRequestLog,
  CreatedApiClient,
  SetWebhookInput,
  WebhookDeliveriesQuery,
  WebhookDelivery,
  WebhookSecretResult,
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

  /* ── webhook (A6) ── */
  setWebhook: (id: string, input: SetWebhookInput) =>
    apiClient.put<WebhookSecretResult>(`/api-clients/${id}/webhook`, input),

  removeWebhook: (id: string) => apiClient.delete<ApiClient>(`/api-clients/${id}/webhook`),

  rotateWebhookSecret: (id: string) =>
    apiClient.post<WebhookSecretResult>(`/api-clients/${id}/webhook/rotate-secret`),

  testWebhook: (id: string) => apiClient.post<WebhookDelivery>(`/api-clients/${id}/webhook/test`),

  webhookDeliveries: (query: WebhookDeliveriesQuery = {}) =>
    apiClient.get<PageResult<WebhookDelivery>>("/api-clients/webhook-deliveries", {
      query: {
        page: query.page,
        limit: query.limit,
        apiClientId: query.apiClientId,
        status: query.status,
      },
    }),

  redeliverWebhook: (deliveryId: string) =>
    apiClient.post<WebhookDelivery>(`/api-clients/webhook-deliveries/${deliveryId}/redeliver`),
};
