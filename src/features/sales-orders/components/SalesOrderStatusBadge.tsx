import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type {
  SalesOrderReadiness,
  SalesOrderReadinessLine,
  SalesOrderStatus,
} from "@/types/salesOrder";
import { formatQty, isPositive, subtractDecimals, sumDecimals } from "@/utils/decimal";

import { ORDER_STATUS_LABEL, ORDER_STATUS_TONE } from "../labels";

/** Dibuat · Selesai · Batal — always a word, never colour alone. */
export function SalesOrderStatusBadge({ status }: { status: SalesOrderStatus }) {
  return (
    <Badge variant="outline" className={cn("border-transparent", ORDER_STATUS_TONE[status])}>
      {ORDER_STATUS_LABEL[status]}
    </Badge>
  );
}

/** What the shelf can give this order on one line: physical − older orders' share, ≥ 0. */
export function availableForOrder(line: SalesOrderReadinessLine): string {
  const left = subtractDecimals(line.physical, line.ahead);
  return isPositive(left) ? left : "0";
}

/**
 * Is the stock there for this order (oldest first)? "Tersedia n · kurang n",
 * the same words as each line on the order's own page (BO, 4 December 2026);
 * "Tersedia n" alone once nothing is missing. Summed over the order's lines.
 */
export function ReadinessBadge({ readiness }: { readiness: SalesOrderReadiness }) {
  const available = sumDecimals(readiness.lines.map(availableForOrder));
  const text = readiness.ready
    ? `Tersedia ${formatQty(available)}`
    : `Tersedia ${formatQty(available)} · kurang ${formatQty(readiness.missing)}`;
  return (
    <Badge
      variant="outline"
      className={cn(
        "border-transparent tabular-nums",
        readiness.ready ? "bg-tint-success text-success" : "bg-tint-danger text-danger-ink",
      )}
    >
      {text}
    </Badge>
  );
}
