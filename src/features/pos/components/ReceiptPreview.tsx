"use client";

import {
  formatMoney,
  formatQty,
  isPositive,
  subtractDecimals,
  sumDecimals,
} from "@/utils/decimal";
import type { PosReceiptItem, PublicReceipt } from "@/types/api";

import type { ReceiptSize } from "../deviceSettings";
import { variantDetailOf } from "../variantDetail";

/**
 * What a membership card paid for, across every line AND every add-on under
 * it — the total the receipt's "Potongan membership" row prints.
 *
 * FLATTENED, because an add-on's own giveaway is nested one level under its
 * service (`#nestAddons` on the server) and would otherwise be missed.
 */
function membershipDiscountOf(items: PosReceiptItem[]): string {
  return sumDecimals(
    items.flatMap((item) => [
      item.membershipDiscount ?? "0.0000",
      ...item.addons.map((addon) => addon.membershipDiscount ?? "0.0000"),
    ]),
  );
}

/** Promo V1 — what promos paid for, the same flattening as above. */
function promoDiscountOf(items: PosReceiptItem[]): string {
  return sumDecimals(
    items.flatMap((item) => [
      item.promoDiscount ?? "0.0000",
      ...item.addons.map((addon) => addon.promoDiscount ?? "0.0000"),
    ]),
  );
}

/** The promo names on the receipt, each once — "Flash Sale, Senin Hemat". */
function promoNamesOf(items: PosReceiptItem[]): string {
  const names = new Set<string>();
  for (const item of items.flatMap((line) => [line, ...line.addons])) {
    if (!item.promoLabel || !item.promoDiscount) continue;
    for (const name of item.promoLabel.split(" + ")) if (name.trim()) names.add(name.trim());
  }
  return [...names].join(", ");
}

function paidAtLabel(paidAt: string | null): string {
  if (!paidAt) return "";

  const at = new Date(paidAt);
  if (Number.isNaN(at.getTime())) return "";

  return at.toLocaleString("id-ID", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * A due date, with no time on it.
 *
 * DELIBERATELY NOT `paidAtLabel`. A payment happened at a moment and the minute
 * is part of the record; a due date is a DAY, and printing "24/09/2026 17.00"
 * would invite a customer to read a deadline into the hour.
 */
function dueDateLabel(dueDate: string): string {
  const at = new Date(dueDate);
  if (Number.isNaN(at.getTime())) return "";

  return at.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/*
  NOTHING ON THE SLIP MAY BE WIDER THAN THE ROLL (17 November 2026 — a shop
  reported struk cut off at the right edge). Two rules do it:

  - Every AMOUNT is one unbreakable piece that never shrinks. "Rp" alone on one
    line and "1.250.000" on the next, or an amount squeezed to nothing beside a
    long name, is what a 48 mm column did to them before.
  - Every LABEL takes what is left and may break ANYWHERE (`wrap-anywhere` on the
    sheet), so a product name, payment reference or link with no space in it
    wraps instead of running off the paper — on 58 mm that was where the
    amounts went.
*/
const AMOUNT = "shrink-0 whitespace-nowrap text-right tabular-nums";
const LABEL = "min-w-0 flex-1";

/**
 * The receipt itself (FR-8).
 *
 * WHAT IS ON SCREEN IS WHAT PRINTS. There is no separate print template — the
 * stylesheet hides everything else on the page and sizes this one node. Two
 * templates would mean a receipt that looked right in the preview and wrong on
 * the roll, discovered by a customer.
 *
 * `tabular-nums`, NOT `font-mono` (ui-rules §5). There are two typefaces in this
 * product and mono is not one of them; Inter's tabular figures align a column of
 * amounts exactly as well, which is the only thing mono was doing here.
 *
 * A FIELD THE SHOP NEVER FILLED IN IS AN ABSENT LINE, not an empty one and never
 * the word "undefined". The server sends "" for those, and this renders nothing
 * rather than a blank row that looks like a printing fault.
 */
export function ReceiptPreview({
  receipt,
  size,
}: {
  /*
    THE PUBLIC SHAPE, which a `PosReceipt` also satisfies — it is the same
    receipt plus the cashier's user id, and nothing drawn below reads that.
    Typing it this way is what lets one component serve both the till and the
    customer's own page, rather than two that can drift.
  */
  receipt: PublicReceipt;
  size: ReceiptSize;
}) {
  const { header, totals } = receipt;

  return (
    <div
      data-receipt-sheet={size}
      className="mx-auto w-full max-w-full overflow-hidden bg-surface p-4 text-sm wrap-anywhere text-foreground"
    >
      <div className="text-center">
        {/*
          THE BRANCH'S OWN TOP (logo, names, header line). Every piece is
          optional and the server has already applied the branch's toggles and
          overrides — "" is a line the shop chose not to print.

          A plain img for the reason ImageField gives: the storage host is chosen
          per deployment. The print copy loads the same URL the preview already
          has, so it comes from cache by the time `window.print()` runs.
        */}
        {header.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={header.logoUrl}
            alt={header.tenantName ? `Logo ${header.tenantName}` : "Logo toko"}
            className="mx-auto mb-2 max-h-16 w-auto object-contain"
          />
        )}
        {header.tenantName && (
          <p className="font-semibold">{header.tenantName}</p>
        )}
        {header.branchName && <p>{header.branchName}</p>}
        {header.headerText && (
          <p className="text-xs whitespace-pre-line">{header.headerText}</p>
        )}
        {header.address && <p className="text-xs">{header.address}</p>}
        {header.phone && <p className="text-xs tabular-nums">{header.phone}</p>}
      </div>

      <div className="mt-3 border-t border-dashed border-border pt-2 text-xs tabular-nums">
        <div className="flex flex-wrap justify-between gap-x-2">
          <span className="min-w-0">{receipt.transactionNumber}</span>
          <span className="whitespace-nowrap">
            {paidAtLabel(receipt.paidAt)}
          </span>
        </div>
        {/*
          WHO SERVED THEM (FR-8). "Siapa yang melayani" is the first question
          asked when somebody comes back unhappy, and until now the slip could
          not answer it — the id was in the payload and never on the paper.

          BELOW THE NUMBER AND THE TIME, above the customer: the top block is
          about the transaction, and who took the money is part of that.
        */}
        {receipt.cashierName && (
          <div className="mt-0.5">Kasir: {receipt.cashierName}</div>
        )}
        {receipt.customerName && (
          <div className="mt-0.5">{receipt.customerName}</div>
        )}
      </div>

      {/*
        A voided sale still prints — the void leaves both the sale and its
        reversal visible (FR-11), and somebody holding the original needs to be
        able to reprint it. Saying so on the paper is the point: a reprint that
        looked identical to a live sale would be a refund waiting to happen.
      */}
      {receipt.status === "void" && (
        <p className="mt-2 text-center font-semibold text-danger">
          — TRANSAKSI DIBATALKAN —
        </p>
      )}

      <ul className="mt-2 space-y-1 border-t border-dashed border-border pt-2">
        {receipt.items.map((item, index) => (
          <li key={`${item.name}-${index}`}>
            <div className="flex justify-between gap-2">
              {/*
                THE ANIMAL IN THE TITLE — "Cici - Basic Grooming".

                It was a sub-line of its own beneath the price, which on a
                two-dog visit put the two things a customer pairs up — whose
                grooming, and how much — two rows apart, with the quantity line
                between them. Named here, one row answers both.

                A RETAIL LINE HAS NO ANIMAL and simply keeps its own name; a bag
                of feed belongs to nobody in particular.
              */}
              <span className="min-w-0 flex-1">
                {item.petName ? `${item.petName} - ${item.name}` : item.name}
              </span>
              <span className={AMOUNT}>
                {/*
                  ITS OWN PRICE, NOT THE PAIR'S. The add-on prints on a row of
                  its own directly beneath with its own figure, so adding it in
                  here would show the customer the same 20.000 twice — once
                  inside this number and once under it.

                  THE BASKET SUMS AND THIS DOES NOT, on purpose: there the
                  add-on is detail INSIDE the service's line, here it is a row.
                  Both add up to the same subtotal.
                */}
                {formatMoney(item.lineTotal)}
              </span>
            </div>
            {/* What it was priced on beyond the pet — "Lokasi: Di Rumah · Zona A". */}
            {variantDetailOf(item) && (
              <p className="text-xs text-muted">{variantDetailOf(item)}</p>
            )}
            {/*
              WRAPS RATHER THAN SQUEEZES: on 58 mm "12 × Rp 1.875.000" and
              "−Rp 2.250.000" do not fit side by side, so the discount drops to
              its own line, still right-aligned.
            */}
            <div className="flex flex-wrap justify-between gap-x-2 text-xs text-muted">
              <span className="whitespace-nowrap tabular-nums">
                {formatQty(item.qty)} × {formatMoney(item.unitPrice)}
              </span>
              {item.discount && (
                <span className={`ml-auto ${AMOUNT}`}>
                  −{formatMoney(item.discount.resolvedAmount)}
                </span>
              )}
            </div>
            {/*
              THE ADD-ONS, INDENTED UNDER THEIR SERVICE. A row of its own, with
              its own price — but pushed in, under the bath it was done to,
              rather than standing level with it. "Extra Handling" read as a
              third thing bought when it sat flush with the services.

              NO ANIMAL AND NO GROOMER ON IT. An add-on inherits both from its
              parent by construction, and the title above already names the
              animal; the groomer is off the printed sheet entirely — FR-8 asks
              for "hewan + groomer" and the shop asked for the groomer back off
              it, since who held the clippers is a rostering fact on a slip that
              travels to whoever the customer forwards it to. The name is still
              snapshotted on the sale and still shown in the basket.
            */}
            {item.addons.map((addon, addonIndex) => (
              <div
                key={`${addon.name}-${addonIndex}`}
                className="flex justify-between gap-2 pl-3 text-xs text-muted"
              >
                <span className={LABEL}>{`+ ${addon.name}`}</span>
                {/*
                  PRICE OVER ITS DISCOUNT, stacked — two amounts side by side
                  next to the name left the name no room at all on 58 mm.
                */}
                <span className="flex shrink-0 flex-col items-end">
                  <span className={AMOUNT}>{formatMoney(addon.lineTotal)}</span>
                  {addon.discount && (
                    <span className={AMOUNT}>
                      −{formatMoney(addon.discount.resolvedAmount)}
                    </span>
                  )}
                </span>
              </div>
            ))}
          </li>
        ))}
      </ul>

      {receipt.otherCharges.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-xs">
          {receipt.otherCharges.map((charge, index) => (
            <li
              key={`${charge.label}-${index}`}
              className="flex justify-between gap-2"
            >
              <span className={LABEL}>{charge.label}</span>
              <span className={AMOUNT}>{formatMoney(charge.amount)}</span>
            </li>
          ))}
        </ul>
      )}

      {totals && (
        <dl className="mt-2 space-y-0.5 border-t border-dashed border-border pt-2 text-xs">
          <div className="flex justify-between gap-2">
            <dt className={LABEL}>Subtotal</dt>
            <dd className={AMOUNT}>{formatMoney(totals.subtotal)}</dd>
          </div>
          {/*
            SPLIT FROM "DISKON ITEM" (1 October 2026, on request) — a card's
            giveaway is not the same fact as a discount the cashier typed, and
            `totals.itemDiscount` is frozen as their sum. The membership part is
            worked out here, from what each line's own `membershipDiscount`
            says, and subtracted back off for the cashier-typed figure — the
            same split the till's own basket panel shows before payment.
          */}
          {(() => {
            const membershipShare = membershipDiscountOf(receipt.items);
            const promoShare = promoDiscountOf(receipt.items);
            const own = subtractDecimals(
              subtractDecimals(totals.itemDiscount, membershipShare),
              promoShare,
            );

            return (
              <>
                {isPositive(own) && (
                  <div className="flex justify-between gap-2">
                    <dt className={LABEL}>Diskon item</dt>
                    <dd className={AMOUNT}>−{formatMoney(own)}</dd>
                  </div>
                )}
                {isPositive(membershipShare) && (
                  <div className="flex justify-between gap-2">
                    <dt className={LABEL}>Potongan membership</dt>
                    <dd className={AMOUNT}>
                      −{formatMoney(membershipShare)}
                    </dd>
                  </div>
                )}
                {isPositive(promoShare) && (
                  <div className="flex justify-between gap-2">
                    <dt className={LABEL}>
                      {promoNamesOf(receipt.items)
                        ? `Potongan promo · ${promoNamesOf(receipt.items)}`
                        : "Potongan promo"}
                    </dt>
                    <dd className={AMOUNT}>−{formatMoney(promoShare)}</dd>
                  </div>
                )}
              </>
            );
          })()}
          {(() => {
            /* Loyalti B2 — the points' share of the basket discount, on its own row. */
            const points = totals.pointsDiscount ?? "0.0000";
            const typed = subtractDecimals(totals.cartDiscount, points);
            return (
              <>
                {isPositive(typed) && (
                  <div className="flex justify-between gap-2">
                    <dt className={LABEL}>Diskon</dt>
                    <dd className={AMOUNT}>−{formatMoney(typed)}</dd>
                  </div>
                )}
                {isPositive(points) && (
                  <div className="flex justify-between gap-2">
                    <dt className={LABEL}>Potongan poin</dt>
                    <dd className={AMOUNT}>−{formatMoney(points)}</dd>
                  </div>
                )}
              </>
            );
          })()}
          <div className="flex justify-between gap-2">
            <dt className={LABEL}>DPP</dt>
            <dd className={AMOUNT}>{formatMoney(totals.dpp)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className={LABEL}>PPN</dt>
            <dd className={AMOUNT}>{formatMoney(totals.tax)}</dd>
          </div>
          <div className="mt-1 flex justify-between gap-2 border-t border-border pt-1 text-sm font-semibold">
            <dt className={LABEL}>Total</dt>
            <dd className={AMOUNT}>{formatMoney(totals.grandTotal)}</dd>
          </div>
        </dl>
      )}

      <ul className="mt-2 space-y-0.5 border-t border-dashed border-border pt-2 text-xs">
        {receipt.payments.map((payment, index) => (
          <li key={`${payment.channelName}-${index}`}>
            <div className="flex justify-between gap-2">
              <span className={LABEL}>{payment.channelName}</span>
              <span className={AMOUNT}>
                {formatMoney(payment.amount)}
              </span>
            </div>
            {payment.change && payment.change !== "0.0000" && (
              <div className="flex justify-between gap-2 text-muted">
                <span className={LABEL}>Kembalian</span>
                <span className={AMOUNT}>
                  {formatMoney(payment.change)}
                </span>
              </div>
            )}
            {payment.reference && (
              <div className="text-muted tabular-nums">
                Ref: {payment.reference}
              </div>
            )}
          </li>
        ))}
      </ul>

      {/*
        WHAT IS STILL OWED, AND WHEN (FR-7).

        THE MOST IMPORTANT THING ON A CREDIT SLIP, so it is not folded in with
        the payment lines above — those say what money arrived, and this says
        what did not. The invoice number is here because it is what the customer
        quotes when they come back to pay; the date is what makes "overdue" mean
        anything to them.

        NOT PRINTED AT ALL on a cash sale, which is almost every sale. A line
        reading "Sisa piutang Rp 0" on an ordinary receipt would invite the
        question of what debt it is talking about.
      */}
      {/*
        ONLY WHILE SOMETHING IS STILL OWED (17 November 2026, BO's rule). No
        credit, or one already paid down to zero, prints no "Sisa piutang" and
        no due date. The server stopped sending the block for those; this guard
        covers a server not yet deployed — every till sale has an invoice since
        Transaksi Keuangan, so the block's presence alone proves nothing.
      */}
      {/* Loyalti B2 — what this sale did to the customer's points. */}
      {receipt.loyalty && (
        <dl className="mt-2 space-y-0.5 border-t border-dashed border-border pt-2 text-xs">
          {receipt.loyalty.redeemed > 0 && (
            <div className="flex justify-between gap-2">
              <dt className={LABEL}>Poin dipakai</dt>
              <dd className={AMOUNT}>{receipt.loyalty.redeemed.toLocaleString("id-ID")}</dd>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <dt className={LABEL}>Poin didapat</dt>
            <dd className={AMOUNT}>{receipt.loyalty.earned.toLocaleString("id-ID")}</dd>
          </div>
          <div className="flex justify-between gap-2 font-semibold">
            <dt className={LABEL}>Saldo poin</dt>
            <dd className={AMOUNT}>{receipt.loyalty.balance.toLocaleString("id-ID")}</dd>
          </div>
        </dl>
      )}

      {receipt.credit && isPositive(receipt.credit.outstandingAmount) && (
        <dl className="mt-2 space-y-0.5 border-t border-dashed border-border pt-2 text-xs">
          <div className="flex justify-between gap-2 font-semibold">
            <dt className={LABEL}>Sisa piutang</dt>
            <dd className={AMOUNT}>
              {formatMoney(receipt.credit.outstandingAmount)}
            </dd>
          </div>
          <div className="flex justify-between gap-2 text-muted">
            <dt className={LABEL}>Jatuh tempo</dt>
            <dd className={AMOUNT}>
              {dueDateLabel(receipt.credit.dueDate)}
            </dd>
          </div>
          <div className="flex justify-between gap-2 text-muted">
            <dt className="shrink-0 whitespace-nowrap">No. faktur</dt>
            <dd className="min-w-0 text-right tabular-nums">
              {receipt.credit.invoiceNumber}
            </dd>
          </div>
        </dl>
      )}

      {/*
        CORRECTED FROM ITS FAKTUR (17 November 2026) — the total above is the
        corrected one and the payments are what was paid that day, so the slip
        says so.
      */}
      {receipt.correction && (
        <dl className="mt-2 space-y-0.5 border-t border-dashed border-border pt-2 text-xs">
          <div className="flex justify-between gap-2 font-semibold">
            <dt className={LABEL}>Dikoreksi</dt>
            <dd className={AMOUNT}>
              {receipt.correction.at
                ? new Date(receipt.correction.at).toLocaleDateString("id-ID", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })
                : ""}
            </dd>
          </div>
          {receipt.correction.invoiceNumber && (
            <div className="flex justify-between gap-2 text-muted">
              <dt className="shrink-0 whitespace-nowrap">No. faktur</dt>
              <dd className="min-w-0 text-right tabular-nums">
                {receipt.correction.invoiceNumber}
              </dd>
            </div>
          )}
        </dl>
      )}

      {/*
        LABELLED "Catatan:", which FR-5 asks for by name.
        
        Without it the note is one unmarked paragraph between the payment lines
        and "Terima kasih" — and a customer reading their slip has no way to
        tell an instruction the cashier typed from part of the shop's own
        boilerplate.
      */}
      {receipt.note && (
        <p className="mt-2 border-t border-dashed border-border pt-2 text-xs">
          <span className="font-medium">Catatan:</span>{" "}
          <span className="whitespace-pre-wrap">{receipt.note}</span>
        </p>
      )}

      {/*
        THE SHOP'S OWN CLOSING LINE (FR-8), from the branch profile — it used to
        be typed here, which meant a shop wanting "Barang yang sudah dibeli tidak
        dapat ditukar" had no way to say so.

        THE FALLBACK IS THE SERVER'S, not this component's: the printed slip and
        the text copied for WhatsApp must close the same way, and a default
        written into each of them is two places that can drift apart. What
        arrives here is already the shop's words or the standard ones.

        The guard stays anyway — an empty paragraph is not something to draw.
      */}
      {receipt.header.receiptFooter && (
        <p className="mt-3 text-center text-xs whitespace-pre-wrap text-muted">
          {receipt.header.receiptFooter}
        </p>
      )}
    </div>
  );
}
