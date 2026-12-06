import { formatQty } from "@/utils/decimal";
import type { PosShortage } from "@/types/salesOrder";

/**
 * "Stok tersedia kurang 2." — HOW MANY, not just "kurang" (BO, 4 December
 * 2026): the customer at the counter asks how many are missing. One short
 * product says the number alone (its cart line is already marked); several
 * name each one. Shared by the cart's notice and the payment dialog so the two
 * never say it differently.
 */
export function shortageHeadline(shortages: PosShortage[]): string {
  return `${shortagePhrase(shortages)}.`;
}

/** The same words without the full stop, for a sentence that carries on. */
export function shortagePhrase(shortages: PosShortage[]): string {
  if (shortages.length === 0) return "Stok tersedia kurang";
  if (shortages.length === 1) {
    return `Stok tersedia kurang ${formatQty(shortages[0].missing)}`;
  }
  return `Stok tersedia kurang: ${shortages
    .map((row) => `${row.name ?? "Barang"} ${formatQty(row.missing)}`)
    .join(", ")}`;
}
