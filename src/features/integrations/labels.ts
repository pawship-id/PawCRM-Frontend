import { env } from "@/utils/env";
import type { ApiClientEnvironment } from "@/types/integration";

export const ENVIRONMENT_LABEL: Record<ApiClientEnvironment, string> = {
  live: "Live",
  test: "Test",
};

export const ENVIRONMENT_OPTIONS: { value: ApiClientEnvironment; label: string }[] = [
  { value: "live", label: "Live — data asli toko" },
  { value: "test", label: "Test — untuk uji coba developer" },
];

/** What a developer puts in BULOO_API_URL. */
export function integrationBaseUrl(): string {
  const base = env.apiBaseUrl.startsWith("/")
    ? `${typeof window === "undefined" ? "" : window.location.origin}${env.apiBaseUrl}`
    : env.apiBaseUrl;
  return `${base}/integrations/v1`;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const at = new Date(value);
  return Number.isNaN(at.getTime())
    ? "—"
    : at.toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

/** The error codes the integration API answers with, said plainly. */
const CODE_LABEL: Record<string, string> = {
  invalid_api_key: "Key salah atau sudah dicabut",
  browser_not_allowed: "Dipanggil dari browser",
  module_off: "Modul Integrasi mati",
  rate_limited: "Terlalu banyak permintaan",
  forbidden: "Tidak punya izin",
  not_found: "Tidak ditemukan",
  conflict: "Bentrok",
  validation_failed: "Isian tidak valid",
  idempotency_key_required: "Idempotency-Key belum dikirim",
  idempotency_key_reused: "Idempotency-Key dipakai ulang",
  idempotency_in_progress: "Permintaan sama masih diproses",
  internal: "Error di server Buloo",
};

export function codeLabel(code: string | null): string | null {
  if (!code) return null;
  return CODE_LABEL[code] ?? code;
}
