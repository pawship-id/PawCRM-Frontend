import Link from "next/link";

import { JournalLink } from "@/components";
import { PaymentTimeline } from "@/features/cash-transactions/components/PaymentTimeline";
import { usePermissions } from "@/features/permissions";
import { cn } from "@/lib/utils";
import type { CustomerInvoiceDepositApplied, CustomerInvoicePayment } from "@/types/api";
import { formatMoney } from "@/utils/decimal";

import { paymentChannelLabel } from "../paymentLabels";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * RIWAYAT PEMBAYARAN of a receivable — the shared timeline (moved to
 * cash-transactions on 15 October 2026 when Pembelian adopted it). Each row
 * opens the payment's own page, where Kwitansi and Batalkan live.
 *
 * A PESANAN'S DEPOSIT (3 December 2026) leads the list when the faktur was made
 * from an order: it is part of `paidAmount` but not a payment row — the cash was
 * counted when the deposit was taken, and "Jadikan faktur" only moved it from
 * 2106 to the receivable. It links the order and its journal entry. Struck through
 * once reversed (the faktur was cancelled), like a cancelled payment.
 */
export function InvoicePaymentTimeline({
  invoiceId,
  payments,
  depositApplied,
  salesOrderId,
  salesOrderNumber,
}: {
  invoiceId: string;
  payments: CustomerInvoicePayment[];
  depositApplied?: CustomerInvoiceDepositApplied | null;
  salesOrderId?: string | null;
  salesOrderNumber?: string | null;
}) {
  const leading = depositApplied ? (
    <DepositAppliedRow
      deposit={depositApplied}
      salesOrderId={salesOrderId ?? null}
      salesOrderNumber={salesOrderNumber ?? null}
    />
  ) : undefined;

  return (
    <PaymentTimeline
      payments={payments}
      hrefFor={(payment) =>
        `/dashboard/sales/invoice/${invoiceId}/payments/${payment.paymentId}`
      }
      labelFor={paymentChannelLabel}
      leading={leading}
    />
  );
}

function DepositAppliedRow({
  deposit,
  salesOrderId,
  salesOrderNumber,
}: {
  deposit: CustomerInvoiceDepositApplied;
  salesOrderId: string | null;
  salesOrderNumber: string | null;
}) {
  const { can } = usePermissions();
  const reversed = Boolean(deposit.reversedAt);
  const linkClass =
    "rounded-md tabular-nums text-primary-hover underline-offset-2 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

  /*
    NOT ONE BIG LINK any more (4 December 2026): the row names two documents —
    the pesanan and the journal entry, by its NUMBER — and each is its own link.
    A link inside a link is invalid HTML.
  */
  return (
    <li className="flex min-h-11 items-start gap-3 border-b border-border px-2 py-2.5 last:border-b-0">
      <span
        aria-hidden
        className={cn(
          "mt-1.5 size-2 shrink-0 rounded-full",
          reversed ? "bg-muted" : "bg-success-fill",
        )}
      />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block text-sm font-semibold",
            reversed && "text-muted line-through",
          )}
        >
          Uang muka dipakai{" "}
          <span className="tabular-nums">{formatMoney(deposit.amount)}</span>
        </span>
        <span className="block text-xs text-muted">
          <span className="tabular-nums">{formatDate(deposit.at)}</span>
          {salesOrderNumber ? (
            <>
              {" "}· dari{" "}
              {salesOrderId ? (
                <Link href={`/dashboard/sales/orders/${salesOrderId}`} className={linkClass}>
                  {salesOrderNumber}
                </Link>
              ) : (
                <span className="tabular-nums">{salesOrderNumber}</span>
              )}
            </>
          ) : null}
          {deposit.journalEntryId ? (
            <>
              {" "}· jurnal{" "}
              <JournalLink
                id={deposit.journalEntryId}
                number={deposit.journalEntryNumber ?? null}
                linked={can("journalEntries", "read")}
              />
            </>
          ) : null}{" "}
          · <span className="tabular-nums">2106 → 1103</span>
        </span>
      </span>
      {reversed && (
        <span className="shrink-0 rounded-full bg-tint-neutral px-2 py-0.5 text-xs font-medium text-muted">
          dibatalkan
        </span>
      )}
    </li>
  );
}
