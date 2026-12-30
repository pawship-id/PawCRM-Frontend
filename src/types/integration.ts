/** Pengaturan › Integrasi — API keys for the customer app (23 Dec 2026). */

export type ApiClientEnvironment = "live" | "test";
export type ApiClientStatus = "active" | "revoked";

export interface ApiClient {
  id: string;
  name: string;
  environment: ApiClientEnvironment;
  /** `bul_live_ab12cd34…` — the prefix only; the secret is never sent again. */
  keyDisplay: string;
  status: ApiClientStatus;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
  rateLimitPerMin: number;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string | null;
  revokedAt: string | null;
  /** A6 — where this key's system is told about changes. Never carries the secret. */
  webhook?: ApiClientWebhook | null;
}

export type WebhookEvent =
  | "booking.status_changed"
  | "booking.rescheduled"
  | "membership.changed"
  | "customer.updated"
  | "customer.removed"
  | "pet.created"
  | "pet.updated"
  | "pet.archived"
  | "pet.unarchived";

export interface ApiClientWebhook {
  url: string;
  events: WebhookEvent[];
  active: boolean;
  secretCreatedAt: string | null;
  updatedAt: string | null;
}

export interface SetWebhookInput {
  url: string;
  events: WebhookEvent[];
  active: boolean;
}

/** `secret` is present only when this call made one — the only copy. */
export interface WebhookSecretResult {
  client: ApiClient;
  secret: string | null;
}

export type WebhookDeliveryStatus = "pending" | "sending" | "delivered" | "failed";

export interface WebhookDelivery {
  id: string;
  apiClientId: string;
  eventId: string;
  type: WebhookEvent | "ping";
  status: WebhookDeliveryStatus;
  attempts: number;
  nextAttemptAt: string | null;
  lastAttemptAt: string | null;
  lastStatus: number | null;
  lastError: string | null;
  lastDurationMs: number | null;
  deliveredAt: string | null;
  createdAt: string | null;
}

export interface WebhookDeliveriesQuery {
  page?: number;
  limit?: number;
  apiClientId?: string;
  status?: WebhookDeliveryStatus;
}

export interface CreatedApiClient {
  client: ApiClient;
  /** The only copy of the key the server will ever hand out. */
  key: string;
}

export type ApiLogOutcome = "ok" | "error";

export interface ApiRequestLog {
  id: string;
  createdAt: string;
  method: string;
  path: string;
  status: number;
  code: string | null;
  durationMs: number | null;
  requestId: string | null;
  ip: string | null;
  idempotentReplay: boolean;
  apiClient: { id: string; name: string; keyDisplay: string } | null;
}

export interface ApiLogsQuery {
  page?: number;
  limit?: number;
  apiClientId?: string;
  outcome?: ApiLogOutcome;
}
