"use client";

import { formatMoney, formatQty } from "@/utils/decimal";
import type { ReceiptSize } from "@/features/pos/deviceSettings";
import type {
  CustomerInvoiceItem,
  CustomerInvoicePayment,
  CustomerInvoiceStatus,
  CustomerInvoiceTotals,
  InvoicePrintHeader,
  Tenant,
  TenantSettings,
} from "@/types/api";

import { variantSummary } from "../variantLine";
import { isZeroAmount, splitInvoiceDiscount } from "../pointsDiscount";

/**
 * WHAT THE SHEET READS, and nothing more.
 *
 * NARROWER THAN `CustomerInvoiceDetail` so two readers print through this one
 * component: the shop's own detail read (Cetak Faktur) and the customer's public
 * copy (`PublicCustomerInvoice`, /invoice/:token), which carries no ids at all.
 * A second sheet for the public page would be two documents for one bill.
 */
export interface InvoiceSheetInvoice {
  invoiceNumber: string;
  status: CustomerInvoiceStatus;
  invoiceDate: string;
  dueDate: string;
  customerName: string | null;
  branchName: string | null;
  /**
   * The branch's header settings — logo, header line, which names print. Absent
   * (an older API) prints the sheet as it always was.
   */
  printHeader?: InvoicePrintHeader;
  items?: Array<
    Pick<
      CustomerInvoiceItem,
      | "name"
      | "sku"
      | "petName"
      | "qty"
      | "unitPrice"
      | "lineTotal"
      | "variantChoices"
      | "zone"
    >
  >;
  totals: Pick<
    CustomerInvoiceTotals,
    "subtotal" | "itemDiscount" | "invoiceDiscount" | "tax"
  > | null;
  otherCharges?: Array<{ label: string; amount: string }>;
  total: string;
  outstandingAmount: string;
  /** `isVoided` absent means the payment counts — the public copy sends only those. */
  payments?: Array<
    Pick<CustomerInvoicePayment, "at" | "amount" | "channelName"> & {
      isVoided?: boolean;
    }
  >;
  notes: string | null;
  voidReason: string | null;
}

/** The shop, as far as the sheet needs it: its name and its footer note. */
export type InvoiceSheetTenant = Pick<Tenant, "name" | "legalName" | "taxId"> & {
  settings?: Pick<TenantSettings, "invoiceFooterNote">;
};

/**
 * WHO THE INVOICE IS ISSUED BY — the legal name where there is one, the trading
 * name otherwise (22 September 2026).
 *
 * The fallback is the point: a sole trader has no second name to give, and a
 * header that went blank rather than falling back would produce an invoice
 * issued by nobody.
 */
function issuerName(tenant: InvoiceSheetTenant | null): string {
  return tenant?.legalName || tenant?.name || "—";
}

/**
 * THE TOP OF THE SHEET AS THE BRANCH SET IT (20 Oktober 2026: "faktur ikuti
 * setting header di cabang") — the same switches and words its struk follows.
 *
 * The tenant line keeps the faktur's own fallback: the branch's override when
 * it typed one, otherwise the legal name, otherwise the trading name. Hidden
 * means null — the sheet prints no issuer line rather than a "—".
 */
function headerOf(invoice: InvoiceSheetInvoice, tenant: InvoiceSheetTenant | null) {
  const header = invoice.printHeader;

  if (!header) {
    return {
      issuer: issuerName(tenant),
      branchName: invoice.branchName ?? "",
      logoUrl: "",
      headerText: "",
      footerNote: tenant?.settings?.invoiceFooterNote ?? "",
    };
  }

  return {
    issuer: header.showTenantName ? header.tenantName || issuerName(tenant) : null,
    branchName: header.branchName,
    logoUrl: header.logoUrl,
    headerText: header.headerText,
    /*
      THE BRANCH'S NOTE since 22 Oktober 2026 (BO: "pindah per cabang"). The
      tenant's old one is read only when an older API sent no `footerNote`.
    */
    footerNote: header.footerNote ?? tenant?.settings?.invoiceFooterNote ?? "",
  };
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";

  return new Date(iso).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

/**
 * The same date, short — for the payment lines inside the totals block.
 *
 * THE COLUMN IS 288px WIDE and the label shares it with an amount. "30 Agustus
 * 2026 (Mandiri)" plus a figure does not fit, and what wrapped was the AMOUNT:
 * "−Rp" on one line and "45.250" on the next, which is not a number anybody can
 * read down a column. The header dates keep the long form — they have a column
 * to themselves.
 */
function formatDateShort(iso: string | null): string {
  if (!iso) return "—";

  return new Date(iso).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * WHAT THE CUSTOMER IS OWED AN ANSWER ABOUT — the invoice itself, on A4.
 *
 * A DIFFERENT DOCUMENT FROM THE KWITANSI, not a variant of it. A kwitansi says
 * "we received this money on this day", about one payment. This says "here is
 * what you bought and what you owe", about the whole bill. Printing one for the
 * other is the mistake `PaymentReceipt` warns about from its side: a customer
 * who paid a third of a bill would get a sheet headlining the whole of it.
 *
 * EVERY FIGURE IS READ, NEVER COMPUTED. `totals` is what the server FROZE at
 * issue, and this sheet is the one document a customer may hold against the
 * shop months later. Re-deriving a subtotal here would eventually print a
 * different number from the one in the ledger — with nothing to say which was
 * right, and a customer holding the paper.
 *
 * IT DEGRADES RATHER THAN BREAKS on an older invoice. Everything raised before
 * PCR-030 has `totals: null` and no `items`, because those documents were born
 * at the till and store a total and nothing else. The sheet then prints the
 * header, the total and the balance — which is all that document HAS. Refusing
 * to print it would deny a customer a copy of a bill that genuinely exists.
 *
 * A4 ONLY. The till's thermal struk already exists and serves the counter; an
 * invoice is filed, posted, or emailed to somebody's finance desk.
 *
 * NO BANK DETAILS YET. The mockup carries a "pembayaran ditujukan ke" line, and
 * inventing an account number on a customer-facing document is not a placeholder
 * anybody should ship. It belongs to the tenant's settings, which have no field
 * for it — see the note in Sales-Invoice-Progress.md.
 */
export function InvoiceSheet({
  invoice,
  tenant,
  showPayments = true,
  showSignature = true,
  size = "a4",
}: {
  invoice: InvoiceSheetInvoice;
  /** Null while the tenant read is in flight or failed — the header degrades. */
  tenant: InvoiceSheetTenant | null;
  /**
   * The print screen's two switches, defaulted ON so every other caller — and
   * the sheet's own tests — get the complete document without asking for it.
   *
   * WHAT IS DELIBERATELY NOT SWITCHABLE: the outstanding balance. Hiding what a
   * customer owes on the document that bills them is not a formatting choice.
   */
  showPayments?: boolean;
  showSignature?: boolean;
  /**
   * WHICH PAPER THIS IS FOR, and it changes the LAYOUT, not just a width.
   *
   * A4 lays the lines out as a table with five columns; 48 mm of printable roll
   * has room for about thirty characters. Squeezing the table would clip the
   * right-hand column, which is where every amount is — the exact failure
   * `print/receipt.css` warns about for the till's own struk.
   *
   * ONE COMPONENT, TWO LAYOUTS, rather than two components. What goes ON an
   * invoice — which payments count, what a voided one says, which totals exist —
   * is decided once above the branch. Two components would eventually disagree
   * about that, and the disagreement would be a customer holding a piece of
   * paper that says something the screen does not.
   *
   * `ReceiptSize` IS THE TILL'S OWN TYPE, reused so the three papers are named
   * once. The till's stored PREFERENCE is deliberately not reused — a shop often
   * has a thermal printer at the counter and an A4 printer in the office, and
   * changing what a receipt prints on must not silently change what an invoice
   * prints on.
   */
  size?: ReceiptSize;
}) {
  const totals = invoice.totals;
  const items = invoice.items ?? [];
  const voided = invoice.status === "void";
  const header = headerOf(invoice, tenant);

  /*
    THE PAYMENTS THAT STILL COUNT. A cancelled one has posted its own reversal
    and taken its money back out; listing it on a customer's copy would show a
    credit they do not have. The same "active only" rule `paidAmount` follows.
  */
  const paid = (invoice.payments ?? []).filter((payment) => !payment.isVoided);

  /*
    THE CONTENT RULES ARE DECIDED ABOVE THIS LINE, once, for both papers. Only
    the LAYOUT branches below — see the `size` prop for why that split and not
    two components.
  */
  if (size !== "a4") {
    return (
      <ThermalSheet
        invoice={invoice}
        tenant={tenant}
        size={size}
        items={items}
        totals={totals}
        paid={showPayments ? paid : []}
        voided={voided}
      />
    );
  }

  return (
    <div
      data-receipt-sheet="a4"
      className="mx-auto w-full bg-surface p-4 text-sm wrap-anywhere text-foreground sm:p-8"
    >
      {/*
        NOTHING WIDER THAN THE PAPER (17 November 2026). Text may break anywhere
        (`wrap-anywhere` on the sheet), amounts never do, and the header stacks
        on a phone rather than pushing the FAKTUR block off the side.
      */}
      <header className="flex flex-col gap-4 border-b-2 border-primary pb-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="flex min-w-0 items-start gap-4">
          {header.logoUrl && (
            // A plain img — the storage host is chosen per deployment.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={header.logoUrl}
              alt={header.issuer ? `Logo ${header.issuer}` : "Logo toko"}
              className="max-h-16 w-auto shrink-0 object-contain"
            />
          )}
          <div className="min-w-0">
            {header.issuer && (
              <p className="text-lg font-bold text-primary">{header.issuer}</p>
            )}
            {/* Kept whatever the name switch says — it is the tax identity. */}
            {tenant?.taxId && (
              <p className="mt-0.5 text-xs tabular-nums text-muted">
                NPWP {tenant.taxId}
              </p>
            )}
            {header.branchName && (
              <p className="mt-1 text-sm text-muted">{header.branchName}</p>
            )}
            {header.headerText && (
              <p className="mt-1 text-xs whitespace-pre-line text-muted">
                {header.headerText}
              </p>
            )}
          </div>
        </div>
        <div className="sm:max-w-[50%] sm:shrink-0 sm:text-right">
          <p className="text-2xl font-extrabold text-primary">FAKTUR</p>
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,auto)] gap-x-4 gap-y-1 text-xs sm:justify-end">
            <Meta label="No. Faktur">{invoice.invoiceNumber}</Meta>
            <Meta label="Tanggal">{formatDate(invoice.invoiceDate)}</Meta>
            <Meta label="Jatuh Tempo">{formatDate(invoice.dueDate)}</Meta>
          </dl>
        </div>
      </header>

      {/*
        SAID FIRST AND UNMISSABLY. A voided invoice that looks like a valid one
        is a document somebody can be asked to pay against — the single worst
        thing this sheet could produce.
      */}
      {voided && (
        <p className="mt-4 rounded-md border border-danger/40 bg-danger/5 px-4 py-3 text-sm font-semibold text-danger-ink">
          FAKTUR INI DIBATALKAN
          {invoice.voidReason ? ` — ${invoice.voidReason}` : ""}. Tidak ada yang
          perlu dibayar.
        </p>
      )}

      <section className="mt-6">
        <p className="text-xs text-muted">Ditagihkan kepada</p>
        <p className="mt-0.5 font-semibold">
          {invoice.customerName ?? "Pelanggan terhapus"}
        </p>
      </section>

      {items.length > 0 && (
        <table className="mt-6 w-full border-collapse">
          <thead>
            <tr className="bg-navy-100 text-xs font-semibold text-primary">
              <th className="w-8 px-1.5 py-2 text-left sm:p-2.5">#</th>
              <th className="px-1.5 py-2 text-left sm:p-2.5">Deskripsi</th>
              {/*
                QTY AND HARGA FOLD INTO THE DESCRIPTION ON A PHONE. Five columns
                in 340px left "Deskripsi" a few letters wide; below `sm` the two
                become one sub-line under the name instead. Paper is always
                wider than `sm`, so the printed faktur keeps every column.
              */}
              <th className="hidden px-1.5 py-2 text-right sm:table-cell sm:p-2.5">Qty</th>
              <th className="hidden px-1.5 py-2 text-right sm:table-cell sm:p-2.5">Harga</th>
              <th className="px-1.5 py-2 text-right sm:p-2.5">Jumlah</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              <tr key={`${item.name}-${index}`} className="border-b border-border">
                <td className="px-1.5 py-2 tabular-nums sm:p-2.5">{index + 1}</td>
                <td className="px-1.5 py-2 sm:p-2.5">
                  <span className="font-medium">{item.name}</span>
                  {/*
                    THE ANIMAL ON A SERVICE LINE, the same rule the on-screen
                    table follows: a bill for three cats has to say which three.
                    Falls back to the SKU for a product.
                  */}
                  <span className="block text-xs text-muted">
                    {item.petName ?? item.sku ?? "Jasa"}
                  </span>
                  {/* What the line was priced on beyond the pet, from its
                      snapshot — "Lokasi: Di Rumah · Zona A". */}
                  {variantSummary(item) && (
                    <span className="block text-xs text-muted">
                      {variantSummary(item)}
                    </span>
                  )}
                  <span className="block text-xs whitespace-nowrap text-muted tabular-nums sm:hidden">
                    {formatQty(item.qty)} × {formatMoney(item.unitPrice)}
                  </span>
                </td>
                {/* Figures never break mid-number; the description gives way. */}
                <td className="hidden px-1.5 py-2 text-right whitespace-nowrap tabular-nums sm:table-cell sm:p-2.5">
                  {formatQty(item.qty)}
                </td>
                <td className="hidden px-1.5 py-2 text-right whitespace-nowrap tabular-nums sm:table-cell sm:p-2.5">
                  {formatMoney(item.unitPrice)}
                </td>
                <td className="px-1.5 py-2 text-right whitespace-nowrap tabular-nums sm:p-2.5">
                  {formatMoney(item.lineTotal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/*
        WIDER THAN THE MOCKUP'S 288px, because its payment line read "Dibayar 17
        Agu (BCA)" while a real one carries a full channel name — "Kas Toko
        C.Selatan". A long label may still wrap onto a second line; the figure
        beside it may not.
      */}
      <div className="mt-6 ml-auto w-80 max-w-full text-sm tabular-nums">
        {totals && (
          <>
            <Line label="Subtotal">{formatMoney(totals.subtotal)}</Line>
            {totals.itemDiscount !== "0.0000" && (
              <Line label="Diskon baris">
                −{formatMoney(totals.itemDiscount)}
              </Line>
            )}
            {!isZeroAmount(splitInvoiceDiscount(totals).typed) && (
              <Line label="Diskon faktur">
                −{formatMoney(splitInvoiceDiscount(totals).typed)}
              </Line>
            )}
            {!isZeroAmount(splitInvoiceDiscount(totals).points) && (
              <Line label="Potongan poin">
                −{formatMoney(splitInvoiceDiscount(totals).points)}
              </Line>
            )}
            {/*
              ONGKIR AND THE LIKE — a till sale can carry them and a hand-raised
              invoice has no such field, so the line appears only where there is
              one. It cannot be left off the paper: it is part of what the
              customer paid, and without it the figure below is one the lines
              above do not add up to.
            */}
            {(invoice.otherCharges ?? []).map((charge, index) => (
              <Line key={`${charge.label}-${index}`} label={charge.label}>
                {formatMoney(charge.amount)}
              </Line>
            ))}
            <Line label="PPN">{formatMoney(totals.tax)}</Line>
          </>
        )}

        <div className="mt-1.5 flex items-baseline justify-between gap-3 border-t-2 border-primary pt-2.5 text-base font-bold">
          <span className="min-w-0">Nilai Transaksi</span>
          <span className="shrink-0 whitespace-nowrap">
            {formatMoney(invoice.total)}
          </span>
        </div>

        {/*
          EACH PAYMENT ON ITS OWN LINE rather than one "Dibayar" figure. A
          customer reconciling a bill against their bank statement is matching
          individual transfers, and a single sum sends them back to ask which
          ones it covered.
        */}
        {showPayments &&
          paid.map((payment, index) => (
          <div
            key={`${payment.at}-${index}`}
            className="flex items-baseline justify-between gap-3 py-1"
          >
            {/*
              THE LABEL GIVES WAY, NEVER THE FIGURE. `min-w-0` lets this wrap
              when a long channel name needs it; the amount beside it is
              `shrink-0 whitespace-nowrap` so it stays on one line and stays
              aligned with every other figure in the column.
            */}
            <span className="min-w-0">
              Dibayar {formatDateShort(payment.at)}
              {payment.channelName ? ` · ${payment.channelName}` : ""}
            </span>
            <span className="shrink-0 whitespace-nowrap">
              −{formatMoney(payment.amount)}
            </span>
          </div>
        ))}

        {!voided && (
          <div className="flex items-baseline justify-between gap-3 pt-1 text-base font-bold text-danger-ink">
            <span className="min-w-0">SISA TAGIHAN</span>
            <span className="shrink-0 whitespace-nowrap">
              {formatMoney(invoice.outstandingAmount)}
            </span>
          </div>
        )}
      </div>

      {invoice.notes && (
        <p className="mt-8 text-xs text-muted">
          <span className="font-semibold text-foreground">Catatan: </span>
          {invoice.notes}
        </p>
      )}

      {/*
        WHAT THE SHOP WROTE FOR ITSELF — usually where to send the money.

        ABOVE THE SIGNATURE BLOCK and below the totals, which is where the mockup
        puts "Pembayaran ditujukan ke: …": somebody who has just read what they
        owe reads how to pay it next.

        `whitespace-pre-line` IS LOAD-BEARING. Bank details run to two or three
        lines, and collapsing them turns a usable footer into a run-on sentence.

        NOTHING AT ALL WHEN EMPTY — no heading, no blank block. A shop that takes
        every payment at the counter has nothing to put here, and a stray label
        on a customer's copy is worse than a shorter page.

        NOT SHOWN ON A VOIDED INVOICE: "pembayaran ditujukan ke" on a bill that
        has been cancelled invites exactly the payment the void exists to stop.
      */}
      {!voided && header.footerNote && (
        <p className="mt-8 whitespace-pre-line border-t border-border pt-4 text-xs text-muted">
          {header.footerNote}
        </p>
      )}

      <footer className="mt-10 flex flex-wrap justify-between gap-5 text-xs text-muted">
        <p className="max-w-60 leading-relaxed">
          Dokumen ini dihasilkan sistem dan sah tanpa tanda tangan basah.
        </p>
        {showSignature && (
          <div className="w-56 text-center">
            <div className="h-16" />
            <div className="border-t border-border pt-2">
              Hormat kami,
              <br />
              <span className="font-semibold text-foreground">
                {issuerName(tenant)}
              </span>
            </div>
          </div>
        )}
      </footer>
    </div>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="whitespace-nowrap text-muted">{label}</dt>
      <dd className="text-right font-semibold tabular-nums">{children}</dd>
    </>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="min-w-0">{label}</span>
      {/* Never breaks mid-figure — see the payment rows for what that looked like. */}
      <span className="shrink-0 whitespace-nowrap">{children}</span>
    </div>
  );
}

/**
 * THE SAME INVOICE ON A THERMAL ROLL — 48 mm or 72 mm of printable width.
 *
 * WHY A DIFFERENT LAYOUT AND NOT A NARROWER TABLE. Thirty-odd characters is not
 * a table. Every line here stacks: the item's name on its own row, then
 * `qty × price` and the line total beneath it — which is how the till's struk
 * already reads, and how the mockup draws it.
 *
 * IT CARRIES THE SAME FACTS, in the same order, decided by the caller above. The
 * two papers must never disagree about what is owed; only about how much room
 * there is to say it.
 *
 * NO SIGNATURE BLOCK, and the print screen disables that switch here rather than
 * letting it do nothing: nobody signs a thermal slip, and a ruled line across
 * 48 mm is wasted roll.
 *
 * DASHED SEPARATORS, not borders on every row. A thermal head prints a solid
 * rule as a heavy black band that eats through the roll; a dashed line is what
 * every receipt in the trade uses, and the till's own struk already does.
 */
function ThermalSheet({
  invoice,
  tenant,
  size,
  items,
  totals,
  paid,
  voided,
}: {
  invoice: InvoiceSheetInvoice;
  tenant: InvoiceSheetTenant | null;
  size: "58" | "80";
  items: NonNullable<InvoiceSheetInvoice["items"]>;
  totals: InvoiceSheetInvoice["totals"];
  paid: NonNullable<InvoiceSheetInvoice["payments"]>;
  voided: boolean;
}) {
  const header = headerOf(invoice, tenant);

  return (
    <div
      data-receipt-sheet={size}
      className="mx-auto w-full max-w-full overflow-hidden bg-surface p-4 text-sm wrap-anywhere text-foreground"
    >
      <div className="text-center">
        {header.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={header.logoUrl}
            alt={header.issuer ? `Logo ${header.issuer}` : "Logo toko"}
            className="mx-auto mb-2 max-h-16 w-auto object-contain"
          />
        )}
        {header.issuer && <p className="font-semibold">{header.issuer}</p>}
        {/* The NPWP is left OFF the narrow paper: a thermal invoice is read at a
            counter, and the line that matters there is what is owed. */}
        {header.branchName && <p className="text-xs">{header.branchName}</p>}
        {header.headerText && (
          <p className="text-xs whitespace-pre-line">{header.headerText}</p>
        )}
      </div>

      <Rule />

      <p className="text-center font-semibold">FAKTUR</p>

      {/*
        SAID FIRST AND UNMISSABLY, exactly as on A4. A voided invoice that looks
        like a valid one is a document somebody can be asked to pay against — the
        single worst thing either paper could produce.
      */}
      {voided && (
        <p className="mt-2 text-center text-xs font-bold">
          *** FAKTUR INI DIBATALKAN ***
          {invoice.voidReason ? ` ${invoice.voidReason}` : ""}
        </p>
      )}

      <div className="mt-2 text-xs tabular-nums">
        <TRow label="No." text>
          <span className="font-semibold">{invoice.invoiceNumber}</span>
        </TRow>
        <TRow label="Tanggal">{formatDateShort(invoice.invoiceDate)}</TRow>
        <TRow label="Jatuh tempo">{formatDateShort(invoice.dueDate)}</TRow>
        <TRow label="Pelanggan" text>
          {invoice.customerName ?? "Pelanggan terhapus"}
        </TRow>
      </div>

      {items.length > 0 && (
        <>
          <Rule />
          <div className="text-xs tabular-nums">
            {items.map((item, index) => (
              <div key={`${item.name}-${index}`} className="mt-1 first:mt-0">
                <p>{item.name}</p>
                {/* The animal on a service line — a bill for three cats has to
                    say which three, on any paper. */}
                {item.petName && (
                  <p className="text-muted">{item.petName}</p>
                )}
                {variantSummary(item) && (
                  <p className="text-muted">{variantSummary(item)}</p>
                )}
                {/*
                  WRAPS RATHER THAN SQUEEZES: on 58 mm "120 × Rp 1.875.000"
                  and its line total do not fit side by side, so the total
                  drops to its own line, still right-aligned, and neither
                  figure is broken mid-number.
                */}
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="whitespace-nowrap">
                    {`${formatQty(item.qty)} × ${formatMoney(item.unitPrice)}`}
                  </span>
                  <span className="ml-auto whitespace-nowrap">
                    {formatMoney(item.lineTotal)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <Rule />

      <div className="text-xs tabular-nums">
        {totals && (
          <>
            <TRow label="Subtotal">{formatMoney(totals.subtotal)}</TRow>
            {totals.itemDiscount !== "0.0000" && (
              <TRow label="Diskon baris">
                −{formatMoney(totals.itemDiscount)}
              </TRow>
            )}
            {!isZeroAmount(splitInvoiceDiscount(totals).typed) && (
              <TRow label="Diskon faktur">
                −{formatMoney(splitInvoiceDiscount(totals).typed)}
              </TRow>
            )}
            {!isZeroAmount(splitInvoiceDiscount(totals).points) && (
              <TRow label="Potongan poin">
                −{formatMoney(splitInvoiceDiscount(totals).points)}
              </TRow>
            )}
            <TRow label="PPN">{formatMoney(totals.tax)}</TRow>
          </>
        )}

        <div className="mt-1 font-bold">
          <TRow label="TOTAL">{formatMoney(invoice.total)}</TRow>
        </div>

        {paid.map((payment, index) => (
          <TRow
            key={`${payment.at}-${index}`}
            label={`Dibayar ${formatDateShort(payment.at)}`}
          >
            −{formatMoney(payment.amount)}
          </TRow>
        ))}

        {!voided && (
          <div className="font-bold">
            <TRow label="SISA">{formatMoney(invoice.outstandingAmount)}</TRow>
          </div>
        )}
      </div>

      {!voided && header.footerNote && (
        <>
          <Rule />
          {/* Newlines survive here for the same reason they do on A4: bank
              details run to two or three lines. */}
          <p className="whitespace-pre-line text-center text-xs">
            {header.footerNote}
          </p>
        </>
      )}
    </div>
  );
}

/**
 * A dashed rule, the receipt trade's separator.
 *
 * `border-dashed` rather than a row of hyphens: a character rule depends on the
 * font's advance width and comes out short or wrapped on a narrower roll.
 */
function Rule() {
  return <div className="my-2 border-t border-dashed border-border" />;
}

/**
 * One `label … value` line, the only row shape a thermal sheet has.
 *
 * AN AMOUNT NEVER BREAKS; TEXT DOES (17 November 2026, struk reported cut off).
 * By default the value is an amount and stays whole while the label wraps. With
 * `text` it is the other way round — a customer name or invoice number can be
 * longer than 48 mm, and kept on one line it ran straight off the roll.
 */
function TRow({
  label,
  children,
  text = false,
}: {
  label: string;
  children: React.ReactNode;
  text?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      {text ? (
        <>
          <span className="shrink-0 whitespace-nowrap">{label}</span>
          <span className="min-w-0 text-right">{children}</span>
        </>
      ) : (
        <>
          <span className="min-w-0">{label}</span>
          <span className="shrink-0 whitespace-nowrap">{children}</span>
        </>
      )}
    </div>
  );
}
