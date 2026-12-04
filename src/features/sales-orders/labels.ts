import type { Crumb } from "@/components";
import type { SalesOrderStatus } from "@/types/salesOrder";

export const ORDER_STATUS_LABEL: Record<SalesOrderStatus, string> = {
  open: "Dibuat",
  completed: "Selesai",
  cancelled: "Batal",
};

/** Badge tints — pale named tint + saturated ink (ui-rules §9). */
export const ORDER_STATUS_TONE: Record<SalesOrderStatus, string> = {
  open: "bg-tint-info text-info",
  completed: "bg-tint-success text-success",
  cancelled: "bg-tint-danger text-danger-ink",
};

export const ORDERS_CRUMBS: Crumb[] = [
  { label: "Penjualan", href: "/dashboard/sales" },
  { label: "Pesanan", href: "/dashboard/sales/orders" },
];

export const ORDERS_HREF = "/dashboard/sales/orders";

export function orderHref(id: string): string {
  return `${ORDERS_HREF}/${id}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** An error from the API, as one sentence a person can act on. */
export function failureMessage(error: unknown, fallback: string): string {
  const candidate = error as { message?: string; details?: { message: string }[]; reason?: string };
  const details = candidate?.details?.map((detail) => detail.message).filter(Boolean) ?? [];
  if (details.length === 1) return `${candidate.message ?? fallback}: ${details[0]}`;
  if (details.length > 1) return `${candidate.message ?? fallback}: ${details.join("; ")}`;
  if (candidate?.reason) return `${candidate.message ?? fallback}. ${candidate.reason}`;
  return candidate?.message || fallback;
}
