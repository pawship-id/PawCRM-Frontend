import { env } from "@/utils/env";
import type { ApiClientEnvironment, WebhookDeliveryStatus, WebhookEvent } from "@/types/integration";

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

/* ── webhook (A6) ── */

export const WEBHOOK_EVENTS: { value: WebhookEvent; label: string; description: string }[] = [
  {
    value: "booking.status_changed",
    label: "Status booking berubah",
    description: "Mis. Requested → Confirmed, Arrived, Completed, Cancelled.",
  },
  {
    value: "booking.rescheduled",
    label: "Booking dijadwalkan ulang",
    description: "Tanggal atau jam booking diganti.",
  },
  {
    value: "membership.changed",
    label: "Membership berubah",
    description: "Kartu terbit, aktif setelah lunas, dijeda, dibatalkan, tanggal/jatah dikoreksi, dipindah.",
  },
  /* Customer & pet (27 Dec 2026) — so the website re-reads only what changed. */
  {
    value: "customer.updated",
    label: "Data pelanggan berubah",
    description: "Nama, email, nomor HP, alamat, titik lokasi, atau izin notifikasi.",
  },
  {
    value: "customer.removed",
    label: "Pelanggan dihapus",
    description: "Pelanggan dihapus dari Buloo.",
  },
  { value: "pet.created", label: "Hewan baru", description: "Hewan baru didaftarkan, dari mana saja." },
  {
    value: "pet.updated",
    label: "Data hewan berubah",
    description: "Profil, medis, preferensi, foto, profil app, atau slug share.",
  },
  { value: "pet.archived", label: "Hewan diarsipkan", description: "Hewan dinonaktifkan (mis. dihapus dari app)." },
  { value: "pet.unarchived", label: "Hewan diaktifkan lagi", description: "Hewan yang diarsipkan dibuka lagi." },
];

export function webhookEventLabel(type: string): string {
  if (type === "ping") return "Tes webhook";
  return WEBHOOK_EVENTS.find((event) => event.value === type)?.label ?? type;
}

export const DELIVERY_STATUS: Record<WebhookDeliveryStatus, { label: string; className: string }> = {
  pending: { label: "Menunggu coba lagi", className: "bg-tint-warning text-warning" },
  sending: { label: "Sedang dikirim", className: "bg-tint-info text-info" },
  delivered: { label: "Terkirim", className: "bg-tint-success text-success" },
  failed: { label: "Gagal", className: "bg-tint-danger text-danger" },
};
