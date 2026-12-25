"use client";

import type { ReceiptSize } from "@/features/pos/deviceSettings";
import type { Tenant, TenantSettings } from "@/types/api";
import type { SalesOrderDetail } from "@/types/salesOrder";
import { formatMoney, formatQty, toMinor } from "@/utils/decimal";

/**
 * CETAK PESANAN (25 Des 2026) — the order as a sheet for the customer: what
 * they ordered, the uang muka already received, and what is left to pay.
 *
 * THE SAME SHAPE AS THE FAKTUR (`features/sales/components/InvoiceSheet`) —
 * same header from the branch's faktur settings, same A4 table, same thermal
 * stacking — so the order and the invoice it becomes look like one shop's
 * papers. A separate component rather than a mode of InvoiceSheet because
 * the facts differ: no jatuh tempo, deposits instead of payments, and a
 * cancelled order speaks about a refund, not a void.
 *
 * EVERY FIGURE IS READ, NEVER COMPUTED — `totals`, `depositAmount` and
 * `remainingAmount` are the server's.
 */

export type SalesOrderSheetTenant = Pick<Tenant, "name" | "legalName" | "taxId"> & {
  settings?: Pick<TenantSettings, "invoiceFooterNote">;
};

export type SalesOrderSheetOrder = SalesOrderDetail;

function issuerName(tenant: SalesOrderSheetTenant | null): string {
  return tenant?.legalName || tenant?.name || "—";
}

function headerOf(order: SalesOrderSheetOrder, tenant: SalesOrderSheetTenant | null) {
  const header = order.printHeader;

  if (!header) {
    return {
      issuer: issuerName(tenant),
      branchName: order.branchName ?? "",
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

function formatDateShort(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function nonZero(value: string | null | undefined): boolean {
  const minor = toMinor(value ?? "");
  return minor !== null && minor !== 0n;
}

/** Discount label of one line — "10%" or "Rp 5.000", null when none. */
function lineDiscount(item: SalesOrderDetail["items"][number]): string | null {
  if (!item.discount || !nonZero(item.discount.resolvedAmount)) return null;
  return item.discount.mode === "percent"
    ? `Diskon ${formatQty(item.discount.value)}%`
    : `Diskon ${formatMoney(item.discount.resolvedAmount)}`;
}

export function SalesOrderSheet({
  order,
  tenant,
  showDeposits = true,
  showSignature = true,
  size = "a4",
}: {
  order: SalesOrderSheetOrder;
  tenant: SalesOrderSheetTenant | null;
  showDeposits?: boolean;
  showSignature?: boolean;
  size?: ReceiptSize;
}) {
  const header = headerOf(order, tenant);
  const cancelled = order.status === "cancelled";
  const completed = order.status === "completed";
  /*
    THE UANG MUKA THAT STILL COUNTS. A refunded one went back to the customer;
    listing it would show a credit they no longer have.
  */
  const deposits = showDeposits
    ? (order.deposits ?? []).filter((deposit) => deposit.status === "posted")
    : [];
  const totals = order.totals;

  /* Said first and unmissably — a cancelled order must not look payable. */
  const banner = cancelled
    ? `PESANAN INI DIBATALKAN${order.cancelReason ? ` — ${order.cancelReason}` : ""}.`
    : completed && order.invoiceNumber
      ? `Pesanan ini sudah dijadikan faktur ${order.invoiceNumber}.`
      : null;

  if (size !== "a4") {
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
          {header.branchName && <p className="text-xs">{header.branchName}</p>}
          {header.headerText && (
            <p className="text-xs whitespace-pre-line">{header.headerText}</p>
          )}
        </div>

        <Rule />
        <p className="text-center font-semibold">PESANAN</p>
        {banner && <p className="mt-2 text-center text-xs font-bold">*** {banner} ***</p>}

        <div className="mt-2 text-xs tabular-nums">
          <TRow label="No." text>
            <span className="font-semibold">{order.orderNumber}</span>
          </TRow>
          <TRow label="Tanggal">{formatDateShort(order.orderDate)}</TRow>
          <TRow label="Pelanggan" text>
            {order.customerName ?? "Pelanggan terhapus"}
          </TRow>
          {order.customerPhone && (
            <TRow label="No. HP" text>
              {order.customerPhone}
            </TRow>
          )}
        </div>

        {order.items.length > 0 && (
          <>
            <Rule />
            <div className="text-xs tabular-nums">
              {order.items.map((item, index) => (
                <div key={item._id ?? index} className="mt-1 first:mt-0">
                  <p>{item.name}</p>
                  {lineDiscount(item) && <p className="text-muted">{lineDiscount(item)}</p>}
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
          <TRow label="Subtotal">{formatMoney(totals.subtotal)}</TRow>
          {nonZero(totals.itemDiscount) && (
            <TRow label="Diskon baris">−{formatMoney(totals.itemDiscount)}</TRow>
          )}
          {nonZero(totals.invoiceDiscount) && (
            <TRow label="Diskon pesanan">−{formatMoney(totals.invoiceDiscount)}</TRow>
          )}
          {(order.otherCharges ?? []).map((charge, index) => (
            <TRow key={`${charge.label}-${index}`} label={charge.label}>
              {formatMoney(charge.amount)}
            </TRow>
          ))}
          {nonZero(totals.tax) && <TRow label="PPN">{formatMoney(totals.tax)}</TRow>}

          <div className="mt-1 font-bold">
            <TRow label="TOTAL">{formatMoney(order.total)}</TRow>
          </div>

          {deposits.map((deposit, index) => (
            <TRow
              key={`${deposit.cashTransactionId}-${index}`}
              label={`Uang muka ${formatDateShort(deposit.at)}`}
            >
              −{formatMoney(deposit.amount)}
            </TRow>
          ))}

          {!cancelled && (
            <div className="font-bold">
              <TRow label="SISA">{formatMoney(order.remainingAmount)}</TRow>
            </div>
          )}
        </div>

        {order.notes && (
          <>
            <Rule />
            <p className="text-xs">Catatan: {order.notes}</p>
          </>
        )}

        {!cancelled && header.footerNote && (
          <>
            <Rule />
            <p className="whitespace-pre-line text-center text-xs">{header.footerNote}</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      data-receipt-sheet="a4"
      className="mx-auto w-full bg-surface p-4 text-sm wrap-anywhere text-foreground sm:p-8"
    >
      <header className="flex flex-col gap-4 border-b-2 border-primary pb-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="flex min-w-0 items-start gap-4">
          {header.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={header.logoUrl}
              alt={header.issuer ? `Logo ${header.issuer}` : "Logo toko"}
              className="max-h-16 w-auto shrink-0 object-contain"
            />
          )}
          <div className="min-w-0">
            {header.issuer && <p className="text-lg font-bold text-primary">{header.issuer}</p>}
            {tenant?.taxId && (
              <p className="mt-0.5 text-xs tabular-nums text-muted">NPWP {tenant.taxId}</p>
            )}
            {header.branchName && <p className="mt-1 text-sm text-muted">{header.branchName}</p>}
            {header.headerText && (
              <p className="mt-1 text-xs whitespace-pre-line text-muted">{header.headerText}</p>
            )}
          </div>
        </div>
        <div className="sm:max-w-[50%] sm:shrink-0 sm:text-right">
          <p className="text-2xl font-extrabold text-primary">PESANAN</p>
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,auto)] gap-x-4 gap-y-1 text-xs sm:justify-end">
            <Meta label="No. Pesanan">{order.orderNumber}</Meta>
            <Meta label="Tanggal">{formatDate(order.orderDate)}</Meta>
          </dl>
        </div>
      </header>

      {banner && (
        <p
          className={
            cancelled
              ? "mt-4 rounded-md border border-danger/40 bg-danger/5 px-4 py-3 text-sm font-semibold text-danger-ink"
              : "mt-4 rounded-md border border-border bg-surface-hover px-4 py-3 text-sm font-semibold"
          }
        >
          {banner}
        </p>
      )}

      <section className="mt-6">
        <p className="text-xs text-muted">Pemesan</p>
        <p className="mt-0.5 font-semibold">{order.customerName ?? "Pelanggan terhapus"}</p>
        {order.customerPhone && (
          <p className="text-xs tabular-nums text-muted">{order.customerPhone}</p>
        )}
      </section>

      {order.items.length > 0 && (
        <table className="mt-6 w-full border-collapse">
          <thead>
            <tr className="bg-navy-100 text-xs font-semibold text-primary">
              <th className="w-8 px-1.5 py-2 text-left sm:p-2.5">#</th>
              <th className="px-1.5 py-2 text-left sm:p-2.5">Deskripsi</th>
              <th className="hidden px-1.5 py-2 text-right sm:table-cell sm:p-2.5">Qty</th>
              <th className="hidden px-1.5 py-2 text-right sm:table-cell sm:p-2.5">Harga</th>
              <th className="px-1.5 py-2 text-right sm:p-2.5">Jumlah</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item, index) => (
              <tr key={item._id ?? index} className="border-b border-border">
                <td className="px-1.5 py-2 tabular-nums sm:p-2.5">{index + 1}</td>
                <td className="px-1.5 py-2 sm:p-2.5">
                  <span className="font-medium">{item.name}</span>
                  {item.sku && <span className="block text-xs text-muted">{item.sku}</span>}
                  {lineDiscount(item) && (
                    <span className="block text-xs text-muted">{lineDiscount(item)}</span>
                  )}
                  <span className="block text-xs whitespace-nowrap text-muted tabular-nums sm:hidden">
                    {formatQty(item.qty)} × {formatMoney(item.unitPrice)}
                  </span>
                </td>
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

      <div className="mt-6 ml-auto w-80 max-w-full text-sm tabular-nums">
        <Line label="Subtotal">{formatMoney(totals.subtotal)}</Line>
        {nonZero(totals.itemDiscount) && (
          <Line label="Diskon baris">−{formatMoney(totals.itemDiscount)}</Line>
        )}
        {nonZero(totals.invoiceDiscount) && (
          <Line label="Diskon pesanan">−{formatMoney(totals.invoiceDiscount)}</Line>
        )}
        {(order.otherCharges ?? []).map((charge, index) => (
          <Line key={`${charge.label}-${index}`} label={charge.label}>
            {formatMoney(charge.amount)}
          </Line>
        ))}
        <Line label="PPN">{formatMoney(totals.tax)}</Line>

        <div className="mt-1.5 flex items-baseline justify-between gap-3 border-t-2 border-primary pt-2.5 text-base font-bold">
          <span className="min-w-0">Total Pesanan</span>
          <span className="shrink-0 whitespace-nowrap">{formatMoney(order.total)}</span>
        </div>

        {deposits.map((deposit, index) => (
          <div
            key={`${deposit.cashTransactionId}-${index}`}
            className="flex items-baseline justify-between gap-3 py-1"
          >
            <span className="min-w-0">
              Uang muka {formatDateShort(deposit.at)}
              {deposit.via ? ` · ${deposit.via}` : ""}
            </span>
            <span className="shrink-0 whitespace-nowrap">−{formatMoney(deposit.amount)}</span>
          </div>
        ))}

        {!cancelled && (
          <div className="flex items-baseline justify-between gap-3 pt-1 text-base font-bold text-danger-ink">
            <span className="min-w-0">SISA PEMBAYARAN</span>
            <span className="shrink-0 whitespace-nowrap">{formatMoney(order.remainingAmount)}</span>
          </div>
        )}
      </div>

      {order.notes && (
        <p className="mt-8 text-xs text-muted">
          <span className="font-semibold text-foreground">Catatan: </span>
          {order.notes}
        </p>
      )}

      {!cancelled && header.footerNote && (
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
              <span className="font-semibold text-foreground">{issuerName(tenant)}</span>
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
      <span className="shrink-0 whitespace-nowrap">{children}</span>
    </div>
  );
}

function Rule() {
  return <div className="my-2 border-t border-dashed border-border" />;
}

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
