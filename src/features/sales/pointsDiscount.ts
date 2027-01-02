import { subtractDecimals } from "@/utils/decimal";
import type { CustomerInvoiceTotals } from "@/types/api";

/**
 * A faktur's basket discount, split for the recap (Loyalti B2):
 * `totals.invoiceDiscount` holds the typed discount AND the points spent —
 * the till's `cartDiscount` does the same — and `totals.pointsDiscount` says
 * how much was points. Older bills have no `pointsDiscount`: all of it typed.
 */
export function splitInvoiceDiscount(totals: Pick<CustomerInvoiceTotals, "invoiceDiscount" | "pointsDiscount">) {
  const points = totals.pointsDiscount && totals.pointsDiscount !== "0" ? totals.pointsDiscount : "0.0000";
  return {
    typed: subtractDecimals(totals.invoiceDiscount, points),
    points,
  };
}

export const isZeroAmount = (value: string) => Number(value) === 0;
