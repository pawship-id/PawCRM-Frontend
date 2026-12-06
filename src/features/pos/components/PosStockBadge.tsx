"use client";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { PosStockState } from "@/types/api";

/**
 * Whether a thing can be sold right now (FR-1).
 *
 * NAMED TINT + SATURATED INK + TRANSPARENT BORDER, the one badge convention —
 * ui-rules §9. The tints are the `bg-tint-*` tokens rather than opacity
 * arithmetic, which goes muddy composited over a hovered row.
 *
 * ORANGE IS THE LOW ONE, and this is the one place the POS spends it: §4 gives
 * orange the meaning "a human must act", and a shelf about to run out is exactly
 * that. It is `text-warning`, not `text-secondary` — §1.2, orange is a fill and
 * never a text colour. `out` is red because the tile is unusable, not urgent.
 *
 * EVERY BADGE CARRIES A WORD — §1.3 — so "Tersedia 0" is legible to somebody who
 * cannot tell the tints apart.
 *
 * ITS OWN COMPONENT because two things draw it: the grid tile and the variant
 * picker. Two copies of a colour rule is how one of them ends up calling a
 * near-empty shelf green.
 */
const STOCK_STYLES: Record<PosStockState, string> = {
  ok: "bg-tint-success text-success",
  low: "bg-tint-warning text-warning",
  out: "bg-tint-danger text-danger",
};

/*
  TERSEDIA, NOT FISIK (Pesanan, 3 December 2026): `qty` is the shelf less what
  open orders already hold, and may be negative. Nothing tersedia is red
  whatever `state` says — selling it makes the basket a pesanan.
*/
function wholeUnits(qty: string | undefined): number {
  // Whole units: nobody sells a third of a sack at a till. `trunc`, not
  // `floor`, so −2,5 reads −2 rather than −3; `+ 0` turns −0 into 0.
  return Math.trunc(Number(qty ?? "0")) + 0;
}

/*
  "Tersedia n · kurang n", the same words as Penjualan › Pesanan (BO, 4
  December 2026). Tersedia never reads below 0: a negative balance is said as
  what the open orders are still short of — "Tersedia 0 · kurang 2" rather than
  "Tersedia -2". The old "Fisik 5 · dipesan 3" line under the badge is gone.
*/
function label(qty: string): string {
  const units = wholeUnits(qty);
  return units < 0 ? `Tersedia 0 · kurang ${-units}` : `Tersedia ${units}`;
}

export function PosStockBadge({
  stock,
  className,
}: {
  /**
   * Null on a service, a parent and a bundle — and null is NOT the same as
   * `ok`. A badge saying "in stock" on a grooming invites the question of how
   * many are left.
   */
  stock: { qty: string; state: PosStockState } | null;
  className?: string;
}) {
  if (!stock) {
    return null;
  }

  return (
    <Badge
      variant="outline"
      className={cn(
        "shrink-0 border-transparent tabular-nums",
        Number(stock.qty) <= 0 ? STOCK_STYLES.out : STOCK_STYLES[stock.state],
        className,
      )}
    >
      {label(stock.qty)}
    </Badge>
  );
}
