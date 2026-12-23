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
