import { divideRound, toMinor, toDecimalString } from "@/utils/decimal";
import type { TypedDiscountInput } from "@/types/api";

/**
 * WHAT THE INVOICE WILL COME TO — computed in the browser, so the form can show a
 * total before anything is saved.
 *
 * THE SERVER IS THE AUTHORITY, always. `utils/invoicePricing.js` is what actually
 * prices an issued invoice; this mirrors its ORDER so the number on screen is the
 * number that gets billed. It exists because a form that asks somebody to approve
 * a bill without showing them the bill is not a form.
 *
 * THE SAME ARITHMETIC, NOT AN APPROXIMATION. Integers throughout, via the same
 * `divideRound` half-up rule the server uses — `Number` would drift on a 7,5%
 * discount and the screen would disagree with the invoice by a rupiah, which is
 * exactly the kind of difference nobody can explain to a customer.
 *
 * EACH LINE'S SLICE OF THE TAX IS COMPUTED, for the form's Pajak column, the
 * way the server freezes it per line: tax on the WHOLE document, then allocated
 * back down by each line's net after both discounts, largest remainder first.
 * The document's DPP itself is still not shown before saving — it appears on
 * the issued invoice.
 *
 * DRIFT IS THE RISK and it is worth naming: two implementations of one rule can
 * diverge. What keeps them together is that the ORDER is the specification (line
 * discount → invoice discount → tax), it is stated in both files, and the server
 * refuses anything it disagrees with rather than silently accepting the client's
 * number — nothing here is ever sent as a total.
 */
export interface PreviewLine {
  qty: string;
  unitPrice: string;
  discount?: TypedDiscountInput | null;
  /**
   * WHAT A MEMBERSHIP BENEFIT TAKES OFF THIS LINE (30 September 2026), as a
   * decimal string — quoted by the server, never computed here.
   *
   * IT COMES OFF BEFORE THE TYPED DISCOUNT, mirroring `utils/invoicePricing.js`
   * exactly: the cashier's 10% runs on what is left, not on the list price. The
   * whole reason this preview exists is that the form shows a total before
   * anything is saved, and a preview that applied the two in the other order
   * would show the customer a different number from the one they are charged.
   */
  benefit?: string | null;
  /**
   * PROMO V1 — what a promo takes off this line, as the server quoted it.
   * AFTER the benefit and BEFORE the typed discount — `utils/invoicePricing.js`'s
   * order — capped at what the benefit left.
   */
  promo?: string | null;
}

export interface InvoicePreview {
  /** Per line, in the order given — `qty × unitPrice` before its own discount. */
  lineTotals: string[];
  /** What each line's own discount takes off, after the cap. */
  lineDiscounts: string[];
  /**
   * Each line's slice of the invoice's PPN, in the order given — ON TOP of the
   * line on exclusive pricing, INSIDE it on inclusive. The parts sum to exactly
   * the document's tax, as the server's do.
   */
  lineTaxes: string[];
  subtotal: string;
  itemDiscount: string;
  /** The TYPED invoice discount — the points are `pointsDiscount`. */
  invoiceDiscount: string;
  /**
   * Pakai poin (Loyalti B2): what the points take off, after the typed
   * invoice discount and folded into it for the tax, as the server does.
   * Capped at what the lines can carry.
   */
  pointsDiscount: string;
  /**
   * The bill BEFORE the points — every other discount off, charges in. What
   * `maks. … untuk tagihan ini` is measured against (`quote`'s `billMinor`).
   */
  billBeforePoints: string;
  /** Σ of the other charges — added after both discounts, inside the taxed base. */
  otherCharges: string;
  /**
   * The tax ADDED ON TOP, and zero whenever prices already include it.
   *
   * NOT "the tax on this invoice" — on inclusive pricing there is tax, it is
   * simply already inside `subtotal`, and the server unwinds it at posting. A
   * row reading "PPN Rp 0" on an inclusive invoice would be a lie about a tax
   * that was charged.
   *
   * It exists because the recap must ADD UP. Without it the list ran Subtotal
   * Rp 100.000 → Total Rp 111.000 with nothing between them to explain the jump.
   */
  taxAdded: string;
  /** What the customer owes. Tax included when prices include tax. */
  grandTotal: string;
}

const ZERO = 0n;
const ONE = toMinor("1") as bigint;
const HUNDRED = toMinor("100") as bigint;

/** A client value to minor units, treating anything unparseable as zero. */
const parse = (value: string | null | undefined): bigint => toMinor(value ?? "") ?? ZERO;

/**
 * What a discount takes off a basis — the same three rules the server applies.
 *
 * A percent above 100 and a negative value both resolve to something harmless
 * here rather than throwing: this is a live preview of a half-typed form, and a
 * field mid-edit is not an error yet. The SERVER refuses them, which is where a
 * refusal belongs.
 */
function resolveDiscount(
  basis: bigint,
  discount: TypedDiscountInput | null | undefined,
): bigint {
  if (!discount) return ZERO;

  const value = parse(discount.value);
  if (value <= ZERO) return ZERO;

  const resolved =
    discount.mode === "percent"
      ? divideRound(basis * (value > HUNDRED ? HUNDRED : value), HUNDRED)
      : value;

  // Capped at the basis: a nominal discount larger than the line is a typo, and
  // the alternative is a line that pays the customer.
  return resolved > basis ? basis : resolved;
}

/** The base inside a tax-inclusive amount — `tax.baseFromGross` on the server. */
const baseFromGross = (gross: bigint, rate: bigint): bigint =>
  divideRound(gross * HUNDRED, HUNDRED + rate);

/**
 * Splits `total` across `weights` in proportion, the parts summing to EXACTLY
 * the total — `tax.allocate` on the server, rule for rule: floor shares, the
 * leftover units to the largest discarded fractions, ties to the earlier index,
 * and everything on the first part when no line carries any weight.
 */
function allocate(total: bigint, weights: bigint[]): bigint[] {
  if (weights.length === 0) return [];

  const weightTotal = weights.reduce((sum, weight) => sum + weight, ZERO);
  if (weightTotal === ZERO) {
    return weights.map((_, index) => (index === 0 ? total : ZERO));
  }

  const parts = weights.map((weight) => (total * weight) / weightTotal);
  let leftover = total - parts.reduce((sum, part) => sum + part, ZERO);

  const ranked = weights
    .map((weight, index) => ({ index, remainder: (total * weight) % weightTotal }))
    .sort((a, b) =>
      a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
    );

  for (let rank = 0; leftover > ZERO && rank < ranked.length; rank += 1) {
    parts[ranked[rank].index] += 1n;
    leftover -= 1n;
  }

  return parts;
}

/** `qty × unitPrice` for one line, as the server rounds it — before any discount. */
export function lineTotalOf(qty: string, unitPrice: string): string {
  return toDecimalString(divideRound(parse(qty) * parse(unitPrice), ONE));
}

export function previewInvoice(
  lines: PreviewLine[],
  invoiceDiscount: TypedDiscountInput | null = null,
  {
    priceIncludesTax = true,
    taxRate = 0,
    otherCharges = [],
    points = null,
  }: {
    priceIncludesTax?: boolean;
    taxRate?: number;
    /** Pakai poin — the rupiah the points take off (`pointsRedeemed.amount`). */
    points?: string | null;
    /**
     * Ongkir and the like — ADDED after both discounts and TAXED like a line,
     * the server's step 5. Only the amounts matter here.
     */
    otherCharges?: { amount: string }[];
  } = {},
): InvoicePreview {
  const lineTotals: bigint[] = [];
  const lineDiscounts: bigint[] = [];

  lines.forEach((line) => {
    // Both operands carry the scale, so their product carries it twice.
    const total = divideRound(parse(line.qty) * parse(line.unitPrice), ONE);
    lineTotals.push(total);

    /*
      THE BENEFIT FIRST, CAPPED AT THE LINE — the server's order and the
      server's cap. A Rp 50.000 benefit against a Rp 30.000 line takes 30.000
      and does not pay the customer.
    */
    const quoted = line.benefit ? parse(line.benefit) : ZERO;
    const benefit = quoted > total ? total : quoted < ZERO ? ZERO : quoted;

    /* The promo next, capped at what the benefit left. */
    const room = total - benefit;
    const quotedPromo = line.promo ? parse(line.promo) : ZERO;
    const promo = quotedPromo > room ? room : quotedPromo < ZERO ? ZERO : quotedPromo;

    // The typed discount is measured against what is LEFT after both.
    lineDiscounts.push(benefit + promo + resolveDiscount(total - benefit - promo, line.discount));
  });

  const subtotal = lineTotals.reduce((sum, value) => sum + value, ZERO);
  const itemDiscount = lineDiscounts.reduce((sum, value) => sum + value, ZERO);

  // MEASURED AFTER THE LINE DISCOUNTS, which changes the answer: 10% of what is
  // left after a Rp 100.000 line discount is not 10% of the gross.
  const afterItems = subtotal - itemDiscount;
  const typedDocumentDiscount = resolveDiscount(afterItems, invoiceDiscount);
  /* Pakai poin — after the typed discount, part of it from here on. */
  const room = afterItems - typedDocumentDiscount;
  const askedPoints = points ? parse(points) : ZERO;
  const pointsDiscount = askedPoints <= ZERO ? ZERO : askedPoints > room ? room : askedPoints;
  const documentDiscount = typedDocumentDiscount + pointsDiscount;

  /*
    OTHER CHARGES ARE ADDED AFTER BOTH DISCOUNTS and are part of the taxed gross —
    the server's step 5, which is the till's rule. A half-typed amount counts as
    nothing rather than throwing.
  */
  const charges = otherCharges.map((charge) => {
    const amount = parse(charge.amount);
    return amount > ZERO ? amount : ZERO;
  });
  const chargesTotal = charges.reduce((sum, value) => sum + value, ZERO);

  const net = afterItems - documentDiscount + chargesTotal;
  const rate = toMinor(String(taxRate)) ?? ZERO;

  /*
    WITH INCLUSIVE PRICES THE TOTAL NEEDS NO TAX RATE — the tax is already inside
    the shelf price and is merely unwound server-side. With exclusive prices it is
    added on top, and getting this branch wrong understates a bill by the whole
    tax.
  */
  const taxAdded = priceIncludesTax ? ZERO : divideRound(net * rate, HUNDRED);

  /*
    THE DOCUMENT'S TAX, as `tax.applyDiscountThenTax` derives it. Inclusive: the
    gross and the discounts are unwound SEPARATELY and the tax is what is left
    between the net and its base — not `baseFromGross(net)`, which rounds once
    instead of twice and can miss the server by a minor unit.
  */
  const documentTax = priceIncludesTax
    ? net -
      (baseFromGross(subtotal + chargesTotal, rate) -
        baseFromGross(itemDiscount + documentDiscount, rate))
    : taxAdded;

  // PRORATED BY NET LINE VALUE — the invoice discount first, then the tax by
  // what each line is worth after both discounts.
  const documentDiscountShares = allocate(
    documentDiscount,
    lineTotals.map((total, index) => total - lineDiscounts[index]),
  );
  /*
    THE CHARGES TAKE PART IN THE TAX ALLOCATION, weighted by their amounts after
    the lines — the server allocates both in one pass. Their slices are dropped
    here: the form has a Pajak column for lines only.
  */
  const lineTaxes = allocate(documentTax, [
    ...lineTotals.map(
      (total, index) => total - lineDiscounts[index] - documentDiscountShares[index],
    ),
    ...charges,
  ]).slice(0, lineTotals.length);

  const grandTotal = net + taxAdded;

  return {
    lineTotals: lineTotals.map(toDecimalString),
    lineDiscounts: lineDiscounts.map(toDecimalString),
    lineTaxes: lineTaxes.map(toDecimalString),
    subtotal: toDecimalString(subtotal),
    itemDiscount: toDecimalString(itemDiscount),
    invoiceDiscount: toDecimalString(typedDocumentDiscount),
    pointsDiscount: toDecimalString(pointsDiscount),
    billBeforePoints: toDecimalString(net + pointsDiscount),
    otherCharges: toDecimalString(chargesTotal),
    taxAdded: toDecimalString(taxAdded),
    grandTotal: toDecimalString(grandTotal),
  };
}
