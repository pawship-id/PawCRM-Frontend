import { PROMOSI_HREF } from "@/features/memberships/labels";

export const LOYALTY_HREF = `${PROMOSI_HREF}/loyalty`;
export const LOYALTY_SETTINGS_HREF = `${LOYALTY_HREF}/settings`;

const NUMBER = new Intl.NumberFormat("id-ID");

/** "1.250" — points are whole numbers, read like money without the Rp. */
export function formatPoints(value: number): string {
  return NUMBER.format(value);
}

/** "+1.250" / "−300" — the sign is the point of the column. */
export function formatSignedPoints(value: number): string {
  if (value > 0) return `+${NUMBER.format(value)}`;
  if (value < 0) return `−${NUMBER.format(Math.abs(value))}`;
  return "0";
}

export function formatRupiah(value: number | string): string {
  const n = typeof value === "string" ? Number(value) : value;
  return `Rp ${NUMBER.format(Number.isFinite(n) ? Math.round(n) : 0)}`;
}

/** "Des 2026" for `2026-12`. */
export function formatMonth(month: string): string {
  const [year, m] = month.split("-").map(Number);
  if (!year || !m) return month;
  return new Date(Date.UTC(year, m - 1, 15)).toLocaleDateString("id-ID", { month: "short", year: "numeric" });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const at = new Date(value);
  return Number.isNaN(at.getTime())
    ? "—"
    : at.toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const CREATED_BY_FALLBACK: Record<string, string> = {
  system: "Sistem",
  integration: "App",
  user: "Staf",
};
