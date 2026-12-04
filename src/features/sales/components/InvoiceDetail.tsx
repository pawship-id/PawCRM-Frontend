"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  EllipsisVertical,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
} from "lucide-react";

import { Alert, Card, Spinner } from "@/components";
// The shadcn button rather than the project wrapper: several buttons here are
// links (`asChild`) or use a shadcn-only variant, which the wrapper's
// three-variant API does not expose.
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Can, usePermissions } from "@/features/permissions";
import { PageHeading } from "@/features/purchasing";
import { formatMoney, toMinor } from "@/utils/decimal";
import { daysUntil } from "@/utils/date";
import { cn } from "@/lib/utils";

import { SALES_CRUMBS } from "../crumbs";
import { useCustomerInvoice } from "../hooks/useCustomerInvoice";
import { useTillCorrection } from "../hooks/useTillCorrection";
import { InvoiceActivityCard } from "./InvoiceActivityCard";
import { InvoiceItemsTable } from "./InvoiceItemsTable";
import { InvoiceJournalDialog } from "./InvoiceJournalDialog";
import { InvoicePaymentTimeline } from "./InvoicePaymentTimeline";
import { InvoiceSourceBadge, InvoiceStatusBadge } from "./InvoiceStatusBadge";
import { RecordPaymentDialog } from "./RecordPaymentDialog";
import { PaymentStatusCard } from "@/features/cash-transactions/components/PaymentStatusCard";
import { VoidInvoiceDialog } from "./VoidInvoiceDialog";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Whose invoice this is — and the two different nulls, told apart by the ID.
 *
 * NO CUSTOMER AT ALL IS A WALK-IN. Since every till sale raises a faktur, most
 * cash invoices have nobody attached; "Pelanggan terhapus" there would accuse the
 * shop of losing a record it never had. AN ID WITH NO NAME is a customer somebody
 * deleted since — and that debt still stands.
 */
function customerLabel(invoice: {
  customerId: string | null;
  customerName: string | null;
}): string {
  if (invoice.customerName) return invoice.customerName;
  return invoice.customerId ? "Pelanggan terhapus" : "Pelanggan umum";
}

/**
 * ONE INVOICE — laid out after `buloo-invoice-detail-v5`.
 *
 * LEFT IS THE DOCUMENT: the Rincian card (header, lines, recap — editable while
 * nothing is paid). RIGHT IS ITS STATE: what is left to collect and what has
 * arrived, then what the customer owes altogether. The activity log closes
 * the page, folded.
 *
 * TWO COLUMNS WRITTEN OUT, not a grid the cards flow into: a card that does not
 * render would otherwise shift everything after it into the other column, and
 * the screen would read differently for every bill.
 *
 * EVERY WRITE ANSWERS WITH THE INVOICE, and `applyWrite` takes it as it comes —
 * the exact document the write produced, one round trip instead of two — and
 * bumps the activity log so an open log shows the row for what was just done.
 *
 * WHAT MOVED FROM THE OLD LAYOUT, and why none of it went away:
 *   the journal card → the ⋮ on the Rincian card ("Lihat jurnal");
 *   per-payment Kwitansi / Batalkan → each payment's own page, one click from
 *     the timeline;
 *   Batalkan faktur → the ⋮ beside Cetak, where the mockup puts it.
 */
export function InvoiceDetail({ invoiceId }: { invoiceId: string }) {
  const { invoice, loading, error, notFound, applyInvoice, refetch } =
    useCustomerInvoice(invoiceId);
  const router = useRouter();

  const [payOpen, setPayOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [activityVersion, setActivityVersion] = useState(0);

  const { can } = usePermissions();

  /*
    A TILL-BORN FAKTUR ASKS THE SERVER whether it can be edited or cancelled
    (17 November 2026) — returns, packages and older sales say no, and only the
    server knows. Re-read after every write.
  */
  const isTillInvoice = Boolean(
    invoice && (invoice.source === "pos_bridge" || invoice.posTransactionId),
  );
  const { status: tillStatus } = useTillCorrection(
    invoiceId,
    isTillInvoice,
    activityVersion,
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
        <Spinner /> Memuat detail faktur…
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-surface px-6 py-16 text-center">
        <p className="font-medium text-foreground">Faktur tidak ditemukan.</p>
        <p className="max-w-sm text-sm text-muted">
          Nomor ini tidak ada, atau bukan milik tenant Anda.
        </p>
        <Button variant="secondary" asChild>
          <Link href="/dashboard/sales/invoice">← Semua faktur penjualan</Link>
        </Button>
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div className="flex flex-col gap-3">
        <Alert variant="error">
          {error ?? "Gagal memuat detail faktur. Coba lagi."}
        </Alert>
        <div>
          <Button variant="secondary" onClick={refetch}>
            Coba lagi
          </Button>
        </div>
      </div>
    );
  }

  const applyWrite = (next: typeof invoice) => {
    applyInvoice(next);
    setActivityVersion((version) => version + 1);
  };

  const settled = invoice.status === "paid";
  const voided = invoice.status === "void";
  const payments = invoice.payments ?? [];

  // How far along the bill is: PaymentStatusCard, from the server's own
  // `paidAmount` (active payments only).
  /*
    ACTIVE ONLY — a cancelled payment has posted its own reversal and must not
    block anything. The same definition the server uses.
  */
  const hasActivePayment = payments.some((payment) => !payment.isVoided);
  const lateBy = Math.abs(daysUntil(invoice.dueDate));
  const tillBorn =
    invoice.source === "pos_bridge" || !!invoice.posTransactionId;
  // Penjualan › E-commerce: lines locked, paid only by a payout import.
  const shopeeBorn = invoice.source === "shopee_import" || invoice.source === "tiktok_import";
  const marketplaceName = invoice.source === "tiktok_import" ? "TikTok" : "Shopee";
  const orderChannel =
    invoice.marketplace?.channel ?? invoice.externalRef?.channel ?? null;
  const channelName =
    orderChannel === "tokopedia" ? "Tokopedia" : orderChannel === "tiktok_shop" ? "TikTok Shop" : orderChannel;

  /*
    EDITABLE EXACTLY WHEN THE SERVER WILL ACCEPT AN EDIT: raised here, nothing
    paid, not cancelled — and `update` held. A button that 409s is a button that
    should not have been drawn. The edit page (`/edit`) re-checks the same
    rule on load, so a link opened after a payment lands on the reason.
  */
  const till = tillStatus && tillStatus.tillBorn ? tillStatus : null;
  /*
    A TILL-BORN FAKTUR (BO, 18 November 2026) follows the same rule — nothing
    paid on it — plus whatever else the server says (a return, a package…).
  */
  /*
    A FAKTUR THAT SELLS A PACKAGE IS NOT EDITED (19 November 2026) — its cards
    were issued with it; the server refuses the edit, so the button is not drawn.
  */
  const sellsPackage = (invoice.items ?? []).some((item) => item.kind === "membership");
  const editable = tillBorn
    ? !voided && Boolean(till?.canEdit)
    : !shopeeBorn && !sellsPackage && invoice.status === "unpaid" && !hasActivePayment;
  const mayEdit = editable && can("customerInvoices", "update");

  const lockNote = voided
    ? "Faktur ini sudah dibatalkan."
    : shopeeBorn
      ? invoice.source === "tiktok_import"
        ? "Dari impor pesanan TikTok — baris dikunci. Lunas lewat Catat pembayaran atau impor laporan pencairan TikTok."
        : "Dari impor pesanan Shopee — baris dikunci. Lunas lewat Catat pembayaran atau impor Laporan Penghasilan Shopee."
      : tillBorn
      ? till?.canEdit
        ? `Dari transaksi kasir ${till.transactionNumber ?? ""}. Belum ada pembayaran — bisa diubah atau dibatalkan, dan transaksi kasirnya ikut diperbarui.`
        : till?.editBlockedReason
          ? `Dari transaksi kasir — tidak bisa diubah: ${till.editBlockedReason}`
          : "Dari transaksi kasir."
      : sellsPackage
        ? "Berisi paket membership — tidak bisa diubah. Kartunya sudah dibuat bersama faktur dan aktif setelah faktur lunas; untuk mengganti, batalkan faktur lalu buat faktur baru."
      : editable
        ? "Belum ada pembayaran — faktur masih bisa diubah. Terkunci otomatis begitu pembayaran pertama tercatat."
        : "Terkunci sejak ada pembayaran tercatat — batalkan pembayarannya dulu untuk mengubah.";

  /*
    THE WHATSAPP MESSAGE, in the shop's voice and with the figures the customer
    will be asked about. The number is the server's `wa.me` form — derived by the
    one module that decides what a WhatsApp number looks like.

    WITH A LINK TO THE FAKTUR ITSELF — /invoice/:token, the customer's own copy,
    opened with no account: the invoice's counterpart of the till's /struk link.
    Built from `window.location.origin` for the reason `ReceiptDialog` gives: the
    dashboard and the public page are one app, so whatever host the shop is on is
    the host the customer must be sent to.

    AN INVOICE WITH NO TOKEN YET — raised before links existed, until the backend
    backfill runs — sends the figures without a link, rather than a link that
    leads nowhere.
  */
  const outstanding = toMinor(invoice.outstandingAmount) ?? BigInt(0);
  const invoiceLink =
    invoice.publicToken && typeof window !== "undefined"
      ? `${window.location.origin}/invoice/${invoice.publicToken}`
      : null;
  const whatsappText = [
    `Halo ${invoice.customerName ?? "Kak"}, berikut faktur ${invoice.invoiceNumber} sebesar ${formatMoney(invoice.total)}`,
    outstanding > BigInt(0)
      ? `, sisa tagihan ${formatMoney(invoice.outstandingAmount)} dengan jatuh tempo ${formatDate(invoice.dueDate)}.`
      : ", sudah lunas.",
    invoiceLink
      ? `\n\nLihat fakturnya di sini:\n${invoiceLink}\n\nTerima kasih.`
      : " Terima kasih.",
  ].join("");
  const whatsappHref = invoice.customerWhatsApp
    ? `https://wa.me/${invoice.customerWhatsApp}?text=${encodeURIComponent(whatsappText)}`
    : null;

  return (
    <div className="flex flex-col gap-6">
      {!voided && invoice.marketplace?.needsAction === "cancelled_after_invoice" ? (
        <Alert variant="warning">
          {settled
            ? `Pesanan ini Batal di ${marketplaceName}, padahal fakturnya sudah lunas. Batalkan dulu pembayarannya di Riwayat pembayaran, lalu batalkan fakturnya.`
            : `Pesanan ini Batal di ${marketplaceName}. Batalkan faktur ini lewat menu ⋮ di samping Cetak.`}
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeading
          crumbs={[...SALES_CRUMBS, { label: invoice.invoiceNumber }]}
          title={invoice.invoiceNumber}
          // The status on the title line, beside the number it describes.
          aside={<InvoiceStatusBadge status={invoice.status} />}
        >
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              {customerLabel(invoice)} · {invoice.branchName ?? "—"} ·
            </span>
            <InvoiceSourceBadge source={invoice.source} />
            {/* Made from a Pesanan by "Jadikan faktur" (3 December 2026). */}
            {invoice.salesOrderId && invoice.salesOrderNumber ? (
              <Link
                href={`/dashboard/sales/orders/${invoice.salesOrderId}`}
                className="inline-flex min-h-6 items-center rounded-full bg-tint-info px-2 py-0.5 text-xs font-medium text-info underline-offset-2 transition hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                Dari pesanan{" "}
                <span className="ml-1 tabular-nums">{invoice.salesOrderNumber}</span>
              </Link>
            ) : null}
          </span>
        </PageHeading>

        <div className="flex items-center gap-2">
          {/*
            KEMBALI (19 November 2026) — to wherever the faktur was opened from
            (the list keeps its filters, a customer's page, a payment), and to
            the list when the page was opened straight from a link.
          */}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (window.history.length > 1) router.back();
              else router.push("/dashboard/sales/invoice");
            }}
          >
            <ArrowLeft className="size-4" />
            Kembali
          </Button>

          {/*
            A LINK, NOT A DIALOG — printing is a task people come back to, and a
            dialog cannot be linked to or opened in a second tab. A cancelled
            invoice still prints, stamped as such.
          */}
          <Button variant="secondary" size="sm" asChild>
            <Link href={`/dashboard/sales/invoice/${invoiceId}/print`}>
              <Printer className="size-4" />
              Cetak
            </Link>
          </Button>

          {/* Beside Cetak rather than in the Rincian card's ⋮ (BO, 22 Okt 2026). */}
          {mayEdit && (
            <Button variant="secondary" size="sm" asChild>
              <Link href={`/dashboard/sales/invoice/${invoiceId}/edit`}>
                <Pencil className="size-4" />
                Ubah
              </Link>
            </Button>
          )}

          {/*
            NOT OFFERED ON A CANCELLED INVOICE — sending a customer a bill that no
            longer stands is the one message this button must not make easy.
            Disabled rather than hidden when there is no number, so the reason can
            be read.
          */}
          {!voided &&
            (whatsappHref ? (
              <Button variant="secondary" size="sm" asChild>
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle className="size-4" />
                  WhatsApp
                </a>
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                disabled
                title="Pelanggan ini belum punya nomor WhatsApp."
              >
                <MessageCircle className="size-4" />
                WhatsApp
              </Button>
            ))}

          {/*
            BATALKAN FAKTUR, behind the ⋮ — the mockup's place, and the right one
            for an act done rarely and deliberately.

            ALWAYS CLICKABLE, even while a payment still counts. It used to be
            drawn disabled then, which read as a broken menu: a pale row that did
            nothing, on exactly the invoice somebody was trying to cancel. The
            server still refuses (409) while money is on it, so the dialog opens
            on the way forward instead — which payments to cancel first, each a
            link to the page where that is done. See VoidInvoiceDialog.
          */}
          {!voided && can("customerInvoices", "void") && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label="Aksi lain untuk faktur ini"
                >
                  <EllipsisVertical className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => setVoidOpen(true)}
                  className="font-semibold"
                >
                  Batalkan faktur
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/*
        THE OVERDUE BANNER IS THE SERVER'S VERDICT, not a date comparison done
        here. `isOverdue` already folds in "not settled and not void".
      */}
      {invoice.isOverdue && (
        <div className="rounded-xl border border-danger/40 bg-danger/5 px-4 py-3 text-sm">
          <b className="text-danger">Lewat jatuh tempo {lateBy} hari</b> — sisa{" "}
          {formatMoney(invoice.outstandingAmount)} belum tertagih.
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        {/* ─── THE DOCUMENT ─────────────────────────────────────────────── */}
        <div className="flex min-w-0 flex-col gap-5">
          <Card
            title="Rincian faktur"
            description={lockNote}
            action={
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Aksi rincian faktur"
                  >
                    <EllipsisVertical className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setJournalOpen(true)}>
                    <BookOpen className="size-4" />
                    Lihat jurnal
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            }
          >
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
              <Field label="Pelanggan">{customerLabel(invoice)}</Field>
              <Field label="Cabang">{invoice.branchName ?? "—"}</Field>
              <Field label="Dibuat oleh">
                {/* Null on a till-born invoice: the sale recorded who rang it
                    up; the receivable it raised stamped no separate author. */}
                {invoice.createdByName ?? "Otomatis dari kasir"}
              </Field>
              <Field label="Tanggal faktur">
                <span className="tabular-nums">
                  {formatDate(invoice.invoiceDate)}
                </span>
              </Field>
              <Field label="Jatuh tempo">
                <span
                  className={cn(
                    "tabular-nums",
                    invoice.isOverdue && "font-semibold text-danger-ink",
                  )}
                >
                  {formatDate(invoice.dueDate)}
                </span>
              </Field>
              <Field label="Sumber">
                {shopeeBorn
                  ? [marketplaceName, invoice.marketplace?.storeName ?? "toko", channelName]
                      .filter(Boolean)
                      .join(" · ")
                  : tillBorn
                    ? "Kasir"
                    : "Manual"}
              </Field>
              {invoice.salesOrderId && invoice.salesOrderNumber ? (
                <Field label="Pesanan">
                  <Link
                    href={`/dashboard/sales/orders/${invoice.salesOrderId}`}
                    className="tabular-nums text-primary underline"
                  >
                    {invoice.salesOrderNumber}
                  </Link>
                </Field>
              ) : null}
              {invoice.externalRef?.orderNo ? (
                <Field label="No. referensi">
                  <span className="tabular-nums">{invoice.externalRef.orderNo}</span>
                </Field>
              ) : null}
              {invoice.marketplace?.settlementNumber ? (
                <Field label="Pencairan">
                  {invoice.marketplace.settlementId ? (
                    <Link
                      href={`/dashboard/ecommerce-sync/settlements/${invoice.marketplace.settlementId}`}
                      className="tabular-nums text-primary underline"
                    >
                      {invoice.marketplace.settlementNumber}
                    </Link>
                  ) : (
                    <span className="tabular-nums">{invoice.marketplace.settlementNumber}</span>
                  )}
                </Field>
              ) : null}
            </dl>

            <div className="mt-5 border-t border-border pt-4">
              <InvoiceItemsTable
                invoice={invoice}
                canOpenBookings={can("bookings", "read")}
              />
            </div>

            {invoice.notes && (
              <p className="mt-4 border-t border-border pt-4 text-sm whitespace-pre-wrap">
                {invoice.notes}
              </p>
            )}
          </Card>
        </div>

        {/* ─── ITS STATE ─────────────────────────────────────────────────── */}
        <div className="flex flex-col gap-5 lg:sticky lg:top-20">
          <PaymentStatusCard
            total={invoice.total}
            paid={invoice.paidAmount}
            outstanding={invoice.outstandingAmount}
            dueDate={invoice.dueDate}
            settled={settled}
            voided={voided}
            voidedNote={
              <p className="text-sm text-muted">
                Tidak ada yang bisa ditagih. Nomornya tetap tercatat dan tidak
                akan dipakai ulang.
                {invoice.voidReason && (
                  <span className="mt-1 block italic">
                    Alasan: {invoice.voidReason}
                  </span>
                )}
              </p>
            }
          >
            {!voided && !settled && (
              <Can
                feature="customerInvoices"
                action="pay"
                fallback={
                  <p className="text-xs text-muted">
                    Anda tidak punya izin mencatat pembayaran. Hubungi pemegang
                    hak{" "}
                    <span className="tabular-nums">customerInvoices:pay</span>.
                  </p>
                }
              >
                <Button className="w-full" onClick={() => setPayOpen(true)}>
                  <Plus className="size-4" />
                  Catat pembayaran
                </Button>
              </Can>
            )}
          </PaymentStatusCard>

          {/*
            HIDDEN ON A SETTLED TILL SALE WITH NO PAYMENT ROWS: "belum ada
            pembayaran" beside a status reading Lunas would contradict it. Since
            "POS hanya channel" a till sale settled at the counter HAS rows
            (`recordedVia: "pos"`), so this only still bites on sales settled
            before then, whose counter money never became rows.
          */}
          {!(invoice.posSettlement && payments.length === 0 && settled) && (
            <InvoicePaymentTimeline
              invoiceId={invoiceId}
              payments={payments}
              depositApplied={invoice.depositApplied}
              salesOrderId={invoice.salesOrderId}
              salesOrderNumber={invoice.salesOrderNumber}
            />
          )}

          {/*
            WHAT THIS CUSTOMER OWES ALTOGETHER — the number a decision about the
            next sale is made against. NO CEILING IS NOT ZERO LEFT.
          */}
          {invoice.credit && (
            <Card
              title="Piutang pelanggan"
              description={invoice.customerName ?? undefined}
            >
              <div className="flex flex-col gap-2 text-sm tabular-nums">
                <Row
                  label="Piutang berjalan"
                  value={formatMoney(invoice.credit.outstanding)}
                  strong
                />
                <Row
                  label="Plafon kredit"
                  value={
                    invoice.credit.creditLimit === null
                      ? "Tanpa plafon"
                      : formatMoney(invoice.credit.creditLimit)
                  }
                  muted
                />
                {invoice.credit.remaining !== null && (
                  <Row
                    label="Sisa plafon"
                    value={formatMoney(invoice.credit.remaining)}
                    muted
                  />
                )}
              </div>
            </Card>
          )}
        </div>
      </div>

      <InvoiceActivityCard invoice={invoice} version={activityVersion} />

      <RecordPaymentDialog
        invoice={invoice}
        open={payOpen}
        onOpenChange={setPayOpen}
        onPaid={applyWrite}
      />

      <VoidInvoiceDialog
        invoice={invoice}
        till={till}
        open={voidOpen}
        onOpenChange={setVoidOpen}
        onVoided={applyWrite}
      />

      <InvoiceJournalDialog
        invoice={invoice}
        open={journalOpen}
        onOpenChange={setJournalOpen}
      />
    </div>
  );
}

/** One label/value pair in the header grid. */
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  );
}

/** One line of a money summary. */
function Row({
  label,
  value,
  muted = false,
  strong = false,
}: {
  label: string;
  value: string;
  muted?: boolean;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className={cn("text-sm", muted ? "text-muted" : "text-foreground")}>
        {label}
      </span>
      <span
        className={cn(
          "tabular-nums",
          strong ? "text-base font-semibold" : "text-sm",
          muted && "text-muted",
        )}
      >
        {value}
      </span>
    </div>
  );
}
