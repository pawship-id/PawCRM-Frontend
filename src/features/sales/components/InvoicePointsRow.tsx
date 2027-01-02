"use client";

import { PointsPopover } from "@/components";
import type { PosLoyaltyInfo, PosPointsRedeemed } from "@/types/api";
import { formatMoney } from "@/utils/decimal";

/**
 * PAKAI POIN, one row of a faktur's recap (Loyalti B2) — under Diskon faktur,
 * because the points come off after it, exactly as the till's row sits under
 * Diskon keranjang. Drawn only when the program runs for this customer, or
 * when the faktur already spent some (so they can still be taken off).
 */
export function InvoicePointsRow({
  info,
  value,
  discount,
  onApply,
  disabled = false,
}: {
  info: PosLoyaltyInfo | null;
  value: PosPointsRedeemed | null;
  /** What the points take off, from the preview (`pointsDiscount`). */
  discount: string;
  onApply: (points: number) => void;
  disabled?: boolean;
}) {
  if (!info && !value) return null;

  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="flex items-center gap-1 text-muted">
        Pakai poin
        {info && (
          <PointsPopover info={info} value={value} disabled={disabled} onApply={onApply} />
        )}
      </dt>
      <dd className="tabular-nums text-success">
        {value && discount !== "0.0000" ? `−${formatMoney(discount)}` : "—"}
      </dd>
    </div>
  );
}
