import type { Booking } from "@/types/api";

import { hasCompletedWork } from "./statusFlow";

/**
 * Where one booking's bill stands.
 *
 * NOT `booking.billingState`, which is only billed / unbilled: this tells an
 * invoice from a settled sale from a basket still open, and only calls FINISHED
 * work unbilled.
 *
 * `unbilled` IS NARROWER THAN THE SERVER'S `unbilled` FILTER, on purpose: the
 * question a day sheet asks is "what has been DONE and nobody has charged for",
 * while the list filter also counts an appointment for tomorrow. A dog still on
 * the table is not yet money the shop forgot.
 *
 * ─── IT LIVES IN `features/booking` BECAUSE TWO BOARDS READ IT ─────────────
 *
 * It was the Grooming board's alone (`features/grooming/board.ts`, which still
 * re-exports it so its call sites are unchanged). Hari Ini needs the same five
 * answers, and features/grooming already depends on features/booking — so the
 * shared half moves DOWN the dependency, never sideways (§14).
 */
export type BillingState = "invoiced" | "paid" | "in_cart" | "unbilled" | "not_due";

export function billingOf(
  booking: Pick<
    Booking,
    | "status"
    | "posTransactionId"
    | "pulledToCartAt"
    | "pulledToInvoiceAt"
    | "pickupRequested"
    | "deliveryRequested"
  >,
): BillingState {
  if (booking.pulledToInvoiceAt) return "invoiced";
  /*
    A CLAIM WITH NO SALE BEHIND IT IS A BASKET STILL OPEN. The till marks a
    booking `pulledToCartAt` the moment it is put in the basket, and writes the
    transaction only when somebody pays — so the two fields together tell
    "waiting at the counter" from "paid for".
  */
  if (booking.pulledToCartAt) return booking.posTransactionId ? "paid" : "in_cart";
  if (booking.status === "cancelled") return "not_due";

  return hasCompletedWork(booking) ? "unbilled" : "not_due";
}

/**
 * What each state is CALLED, and its tint — §9's one badge convention.
 *
 * `not_due` IS NULL RATHER THAN A WORD. "Belum ditagih" on a dog booked for
 * Thursday would be a reproach for work nobody has done yet; nothing owed is
 * nothing to say.
 */
export const BILLING_BADGES: Record<
  BillingState,
  { label: string; className: string } | null
> = {
  invoiced: { label: "Difakturkan", className: "bg-tint-success text-success" },
  paid: { label: "Dibayar", className: "bg-tint-success text-success" },
  in_cart: { label: "Di keranjang", className: "bg-tint-info text-info" },
  unbilled: {
    label: "Belum ditagih",
    className: "bg-tint-danger font-semibold text-danger",
  },
  not_due: null,
};

/**
 * Whether "Tagih di kasir" is offered (7 December 2026, Sal: "samain kayak
 * faktur"). WIDER THAN `unbilled`, on purpose: the badge still only calls
 * FINISHED work "Belum ditagih", but the button follows what the till itself
 * accepts — the server's `isPullable` (every status but cancelled and
 * rescheduled, and not a draft another basket raised) — so an Arrived or
 * In Progress booking can be charged up front, the way Faktur already allows.
 * Anything already in a basket or on an invoice is `in_cart` / `paid` /
 * `invoiced` and stays without the button.
 */
export function canBillAtTill(
  booking: Pick<Booking, "status" | "posTransactionId">,
  billing: BillingState,
): boolean {
  if (billing !== "unbilled" && billing !== "not_due") return false;
  if (booking.status === "cancelled" || booking.status === "rescheduled") return false;
  return !(booking.status === "draft" && booking.posTransactionId);
}

/**
 * Where "Tagih di kasir" goes (4 December 2026): the till opens with this
 * booking pulled into the basket, the way a hotel stay's "Bayar di kasir"
 * always did. It used to be a bare link to the till, which left the cashier
 * looking at an empty basket and no hint of what to do next.
 */
export function bookingKasirPath(booking: Pick<Booking, "_id" | "customerId">): string {
  return `/dashboard/pos?booking=${booking._id}&customer=${booking.customerId}`;
}
