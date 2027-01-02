"use client";

import { useEffect, useState } from "react";

import { customerInvoiceService } from "@/services/customerInvoice.service";
import type { PosLoyaltyInfo, PosPointsRedeemed } from "@/types/api";

/** How long the bill has to sit still before the cap is asked for again. */
const DEBOUNCE_MS = 300;

type Chosen = { forCustomer: string | null; points: number; pointValue: number };
type Cap = { forCustomer: string; info: PosLoyaltyInfo | null };

/**
 * PAKAI POIN ON FAKTUR BARU AND UBAH FAKTUR (Loyalti B2, 28 December 2026).
 *
 * TWO HOOKS, because the points feed the preview and the preview's bill feeds
 * the cap: `useInvoicePoints` holds the choice and is read BEFORE the preview,
 * `useInvoicePointsCap` asks the server for the balance and the most the bill
 * may take (`GET /customer-invoices/points-info`) AFTER it. The cap keeps the
 * choice inside it — the till's carried-over rule: a bill that shrinks shrinks
 * the points with it, rather than leaving a figure the save would refuse. The
 * save re-quotes on the server either way.
 *
 * Both answers are keyed to the customer they were made for, so another
 * customer's points or balance are never shown — no reset effect needed.
 *
 *   invoiceId — on an edit, so what this faktur already holds counts.
 *   initial   — the faktur's stored `pointsRedeemed`, on an edit.
 *   enabled   — false hides the whole thing (a till faktur: its points are the sale's).
 */
export function useInvoicePoints({
  customerId,
  invoiceId,
  initial = null,
  enabled = true,
}: {
  customerId: string | null | undefined;
  invoiceId?: string;
  initial?: PosPointsRedeemed | null;
  enabled?: boolean;
}) {
  const customer = customerId || null;
  const [chosen, setChosen] = useState<Chosen>({
    forCustomer: customer,
    points: initial?.points ?? 0,
    pointValue: initial?.pointValue ?? 1,
  });
  const [cap, setCap] = useState<Cap | null>(null);

  const points = chosen.forCustomer === customer ? chosen.points : 0;
  const info = enabled && customer && cap?.forCustomer === customer ? cap.info : null;

  const value: PosPointsRedeemed | null =
    enabled && points > 0
      ? { points, pointValue: chosen.pointValue, amount: String(points * chosen.pointValue) }
      : null;

  return {
    customerId: customer,
    invoiceId,
    enabled,
    info,
    value,
    /** Rupiah for the preview — null when no points are used. */
    amount: value ? value.amount : null,
    setPoints: (next: number) =>
      setChosen((current) => ({ ...current, forCustomer: customer, points: next })),
    /** For `useInvoicePointsCap` only. */
    setCap,
    setChosen,
  };
}

/** The balance and this bill's cap, and the choice kept inside it — see above. */
export function useInvoicePointsCap(state: ReturnType<typeof useInvoicePoints>, bill: string) {
  const { customerId, invoiceId, enabled, setCap, setChosen } = state;

  useEffect(() => {
    if (!enabled || !customerId) return;
    let active = true;
    const timer = setTimeout(() => {
      Promise.resolve()
        .then(() => customerInvoiceService.pointsInfo(customerId, bill, invoiceId))
        .then((result) => {
          if (!active) return;
          setCap({ forCustomer: customerId, info: result });
          setChosen((current) => {
            if (current.forCustomer !== customerId) return current;
            // Program or Pakai poin off: the save would drop them too.
            if (!result) return { ...current, points: 0 };
            const points =
              current.points <= result.maxPoints
                ? current.points
                : result.maxPoints >= result.minPoints
                  ? result.maxPoints
                  : 0;
            return { ...current, points, pointValue: result.pointValue };
          });
        })
        .catch(() => {
          // A failed read hides the row; it never changes what was chosen.
          if (active) setCap({ forCustomer: customerId, info: null });
        });
    }, DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [enabled, customerId, bill, invoiceId, setCap, setChosen]);
}
