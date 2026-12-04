import { cn } from "@/lib/utils";
import { formatQty, toMinor } from "@/utils/decimal";

import type { StockSplit } from "../utils/catalogue";

/**
 * THE STOK CELL WHEN CUSTOMER ORDERS HOLD SOME OF IT (Pesanan, 3 December 2026):
 * the cell's big number is TERSEDIA, and this line under it says what that is
 * made of — "tersedia · fisik 8 · dipesan 3". Drawn only when something is
 * reserved; otherwise tersedia and fisik are the same number and the cell reads
 * as it always did.
 *
 * A NEGATIVE TERSEDIA (sold ahead of the shelf) carries its minus sign and the
 * word "kurang" — never colour alone.
 */
export function StockSplitLine({ split }: { split: StockSplit }) {
  if (!split.hasReserved) return null;
  const short = (toMinor(split.available) ?? 0n) < 0n;
  return (
    <p className="mt-0.5 text-xs text-muted">
      <span className={cn(short && "font-semibold text-danger-ink")}>
        {short ? "tersedia kurang" : "tersedia"}
      </span>{" "}
      · fisik <span className="tabular-nums">{formatQty(split.physical)}</span> ·
      dipesan <span className="tabular-nums">{formatQty(split.reserved)}</span>
    </p>
  );
}
