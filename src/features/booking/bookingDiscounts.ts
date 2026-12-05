import { isPositive, subtractDecimals, sumDecimals } from "@/utils/decimal";
import type { Booking, BookingAddon, BookingBilledLine } from "@/types/api";

/**
 * ─── WHAT A BOOKING COMES TO AFTER EVERY DISCOUNT (5 December 2026, BO) ───
 *
 * "Ketika sudah terbuat, di tabel view dan di detail tidak muncul sehingga
 * revenue tetap." A booking stores only the discounts typed on it
 * (`netAmount`); a membership benefit and a promo are priced when it is
 * billed. So:
 *
 *   - BILLED   → the bill's own figures (`billedDiscounts`), line by line;
 *   - UNBILLED → `netAmount` less the server's estimate (`plannedDiscounts`),
 *                which asks the same engines the till asks.
 *
 * Shared by the board's Nilai and the detail's price breakdown, so the two
 * never disagree.
 */

/** The bill's line for one booking line — main service or add-on. */
function billedLineOf(
  lines: readonly BookingBilledLine[],
  refId: string,
  parentServiceId: string | null,
): BookingBilledLine | undefined {
  return lines.find(
    (line) =>
      line.refId === refId &&
      (parentServiceId ? Boolean(line.parentServiceId) : !line.parentServiceId),
  );
}

/** A negative figure's size, or "0" — the other half of a signed adjustment. */
export function absNeg(value: string): string {
  return isPositive(value) ? "0" : subtractDecimals("0", value);
}

const unique = (words: (string | null | undefined)[]) => [
  ...new Set(words.filter(Boolean) as string[]),
];

/** The add-ons that are work, and the home-visit fee rows apart. */
export function splitFeeRows(booking: Booking): {
  addons: BookingAddon[];
  feeRows: BookingAddon[];
  feeNet: string;
} {
  const all = booking.service?.addons ?? [];
  const feeRows = all.filter((addon) => addon.visitFee);
  return {
    addons: all.filter((addon) => !addon.visitFee),
    feeRows,
    feeNet: sumDecimals(
      feeRows.map((row) => subtractDecimals(row.price, row.discountAmount ?? "0")),
    ),
  };
}

/**
 * THE BILL'S DISCOUNTS ON THE LINES GIVEN (the visit fee left out by the
 * caller), or null before anything billed the booking.
 *
 * `other` is what the bill took off beyond the booking's own discounts and the
 * card and promo parts — negative when the bill dropped a booking discount.
 * With it, Subtotal − Diskon booking − membership − promo − other is exactly
 * Σ(price − the bill's discount), the Total.
 */
export function billedSummary(booking: Booking, addons: readonly BookingAddon[]) {
  const billed = booking.billedDiscounts;
  const service = booking.service;
  if (!billed || !service) return null;

  const pairs: {
    line: Pick<BookingAddon, "price" | "discountAmount">;
    bill?: BookingBilledLine;
  }[] = [
    {
      line: service,
      bill: billedLineOf(billed.lines, service.serviceId, null),
    },
    ...addons.map((addon) => ({
      line: addon,
      bill: billedLineOf(billed.lines, addon.serviceId, service.serviceId),
    })),
  ];

  const membership = sumDecimals(pairs.map(({ bill }) => bill?.membershipDiscount ?? "0"));
  const promo = sumDecimals(pairs.map(({ bill }) => bill?.promoDiscount ?? "0"));
  const other = sumDecimals(
    pairs.map(({ line, bill }) =>
      bill
        ? subtractDecimals(
            subtractDecimals(
              subtractDecimals(bill.discountAmount ?? "0", bill.membershipDiscount ?? "0"),
              bill.promoDiscount ?? "0",
            ),
            line.discountAmount ?? "0",
          )
        : "0",
    ),
  );
  const total = sumDecimals(
    pairs.map(({ line, bill }) =>
      subtractDecimals(
        line.price,
        bill ? (bill.discountAmount ?? "0") : (line.discountAmount ?? "0"),
      ),
    ),
  );

  const bills = pairs.map(({ bill }) => bill).filter(Boolean) as BookingBilledLine[];

  return {
    where: billed.via === "pos" ? "kasir" : "faktur",
    membership,
    promo,
    other,
    total,
    hasAny:
      isPositive(membership) || isPositive(promo) || isPositive(other) || isPositive(absNeg(other)),
    benefitLabels: unique(
      bills.filter((bill) => bill.membershipDiscount).map((bill) => bill.benefitLabel),
    ),
    promoNames: unique(bills.flatMap((bill) => bill.promos.map((one) => one.name))),
  };
}

/**
 * THE ESTIMATE ON AN UNBILLED BOOKING — null once billed (the bill is the
 * truth then) or when nothing is expected to come off.
 */
export function plannedSummary(booking: Booking) {
  if (booking.billedDiscounts) return null;
  const planned = booking.plannedDiscounts;
  if (!planned) return null;

  const membership = planned.membership ?? "0";
  const promo = planned.promo ?? "0";
  if (!isPositive(membership) && !isPositive(promo)) return null;

  return {
    membership,
    promo,
    total: sumDecimals([membership, promo]),
    membershipLabels: planned.membershipLabels ?? [],
    promoNames: planned.promoNames ?? [],
  };
}

/** `a − b`, never below zero. */
function lessFloored(a: string, b: string): string {
  const left = subtractDecimals(a, b);
  return isPositive(left) ? left : "0";
}

/**
 * THE BOOKING'S VALUE AFTER EVERY DISCOUNT — typed, membership and promo —
 * the visit fee included (as `netAmount` includes it).
 */
export function valueAfterDiscounts(booking: Booking): string {
  const service = booking.service;
  if (!service) return booking.netAmount ?? booking.totalAmount ?? "0";

  const { addons, feeNet } = splitFeeRows(booking);
  const billed = billedSummary(booking, addons);
  if (billed) return sumDecimals([billed.total, feeNet]);

  const stored =
    booking.netAmount ??
    sumDecimals([service.price, ...(service.addons ?? []).map((addon) => addon.price)]);
  const planned = plannedSummary(booking);
  return planned ? lessFloored(stored, planned.total) : stored;
}

/** The same, without the visit fee — what the detail's price card totals. */
export function serviceValueAfterDiscounts(booking: Booking): string {
  const service = booking.service;
  if (!service) return "0";

  const { addons, feeNet } = splitFeeRows(booking);
  const billed = billedSummary(booking, addons);
  if (billed) return billed.total;

  const stored = booking.netAmount ?? booking.totalAmount;
  const before = stored
    ? subtractDecimals(stored, feeNet)
    : sumDecimals([service.price, ...addons.map((addon) => addon.price)]);
  const planned = plannedSummary(booking);
  return planned ? lessFloored(before, planned.total) : before;
}
