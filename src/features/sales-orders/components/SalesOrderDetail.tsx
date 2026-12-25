"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Ban, FileText, Pencil, Printer, Wallet } from "lucide-react";

import { Alert, Card, JournalLink, Spinner } from "@/components";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { swalToast } from "@/lib/swal";
import { usePermissions } from "@/features/permissions";
import { PageHeading } from "@/features/purchasing";
import { salesOrderService } from "@/services/salesOrder.service";
import type { SalesOrderDetail as Order } from "@/types/salesOrder";
import { formatMoney, formatQty, toMinor } from "@/utils/decimal";

import { useSalesOrder } from "../hooks/useSalesOrder";
import { failureMessage, formatDate, formatDateTime, ORDERS_CRUMBS, ORDERS_HREF } from "../labels";
import { CancelOrderDialog } from "./CancelOrderDialog";
import { DepositDialog } from "./DepositDialog";
import { availableForOrder, SalesOrderStatusBadge } from "./SalesOrderStatusBadge";

const ACTION_LABEL: Record<string, string> = {
  sales_order_create: "Pesanan dibuat",
  sales_order_update: "Pesanan diubah",
  sales_order_deposit: "Uang muka diterima",
  sales_order_invoice: "Dijadikan faktur",
  sales_order_reopen: "Faktur dibatalkan — pesanan dibuka lagi",
  sales_order_cancel: "Pesanan dibatalkan",
};

function percentPaid(order: Order): number {
  const total = toMinor(order.total) ?? 0n;
  if (total <= 0n) return 100;
  const paid = toMinor(order.depositAmount) ?? 0n;
  return Number((paid * 100n) / total);
}

function Dl({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="mt-0.5 font-medium break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        "flex justify-between gap-4 text-sm",
        strong && "border-t-[1.5px] border-primary pt-2.5 text-base font-bold",
      )}
    >
      <dt className={strong ? undefined : "text-muted"}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** Penjualan › Pesanan › one order. */
export function SalesOrderDetail({ orderId }: { orderId: string }) {
  const router = useRouter();
  const { can } = usePermissions();
  const { order, loading, error, notFound, applyOrder, refetch } = useSalesOrder(orderId);
  const [dialog, setDialog] = useState<"cancel" | "deposit" | null>(null);
  const [invoicing, setInvoicing] = useState(false);
  const [activity, setActivity] = useState<
    { _id: string; action: string; createdAt: string; metadata: Record<string, unknown> }[]
  >([]);

  useEffect(() => {
    if (!order) return;
    let active = true;
    salesOrderService
      .activity(order._id)
      .then((rows) => active && setActivity(rows))
      .catch(() => active && setActivity([]));
    return () => {
      active = false;
    };
  }, [order]);

  if (loading && !order) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (notFound) {
    return (
      <Alert variant="error">
        Pesanan tidak ditemukan. <Link href={ORDERS_HREF} className="underline">Kembali ke daftar pesanan</Link>
      </Alert>
    );
  }
  if (error || !order) return <Alert variant="error">{error ?? "Gagal memuat pesanan"}</Alert>;

  const open = order.status === "open";
  const ready = order.readiness?.ready ?? false;
  const remaining = toMinor(order.remainingAmount) ?? 0n;
  const missingBy = new Map((order.readiness?.lines ?? []).map((line) => [line.productId, line]));

  async function invoice() {
    if (!order) return;
    setInvoicing(true);
    try {
      const result = await salesOrderService.invoice(order._id);
      swalToast(`Faktur ${result.invoice.invoiceNumber} dibuat. Pesanan ${order.orderNumber} Selesai.`);
      applyOrder(result.order);
    } catch (err) {
      swalToast(failureMessage(err, "Gagal menjadikan faktur"), "error", 6000);
      refetch();
    } finally {
      setInvoicing(false);
    }
  }

  const depositDocs = order.cashDocuments.filter((doc) => doc.kind === "order_deposit");
  const refundDoc = order.cashDocuments.find((doc) => doc.kind === "order_deposit_refund");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeading
          crumbs={[...ORDERS_CRUMBS, { label: order.orderNumber }]}
          title={order.orderNumber}
          aside={<SalesOrderStatusBadge status={order.status} />}
        >
          {order.customerName ?? "—"} · {order.branchName ?? "—"}
        </PageHeading>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => (window.history.length > 1 ? router.back() : router.push(ORDERS_HREF))}
          >
            <ArrowLeft className="size-4" />
            Kembali
          </Button>
          {/* Cetak Pesanan — a page, like Cetak Faktur; any status prints. */}
          <Button variant="secondary" size="sm" asChild>
            <Link href={`${ORDERS_HREF}/${order._id}/print`}>
              <Printer className="size-4" />
              Cetak
            </Link>
          </Button>
          {open && can("salesOrders", "update") ? (
            <>
              <Button variant="secondary" size="sm" asChild>
                <Link href={`${ORDERS_HREF}/${order._id}/edit`}>
                  <Pencil className="size-4" />
                  Ubah
                </Link>
              </Button>
              {remaining > 0n ? (
                <Button variant="secondary" size="sm" onClick={() => setDialog("deposit")}>
                  <Wallet className="size-4" />
                  Terima uang muka
                </Button>
              ) : null}
            </>
          ) : null}
          {open && can("salesOrders", "cancel") ? (
            <Button variant="secondary" size="sm" onClick={() => setDialog("cancel")}>
              <Ban className="size-4" />
              Batalkan
            </Button>
          ) : null}
          {open && can("salesOrders", "invoice") ? (
            <Button size="sm" onClick={invoice} disabled={!ready || invoicing}>
              <FileText className="size-4" />
              {invoicing ? "Memproses…" : "Jadikan faktur"}
            </Button>
          ) : null}
        </div>
      </div>

      {open && !ready ? (
        <Alert variant="warning">
          Stok fisik belum cukup untuk pesanan ini. Stok dibagi ke pesanan paling lama dulu — tombol
          Jadikan faktur aktif begitu barangnya masuk.
        </Alert>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <Card
            title="Rincian pesanan"
            description={
              order.status === "cancelled"
                ? "Pesanan dibatalkan — tidak ada stok dipotong, tidak ada HPP."
                : order.status === "completed"
                  ? "Sudah dijadikan faktur: stok fisik dipotong dan HPP dicatat di faktur."
                  : "Faktur belum dibuat. Barang di pesanan ini menahan stok (dipesan). Stok fisik dipotong, HPP dihitung, dan status jadi Selesai saat dijadikan faktur."
            }
          >
            <div className="flex flex-col gap-5">
              <Dl
                items={[
                  ["Pelanggan", order.customerName ?? "—"],
                  ["Cabang", order.branchName ?? "—"],
                  ["Gudang", order.warehouseName ?? "—"],
                  ["Tanggal pesanan", <span key="d" className="tabular-nums">{formatDate(order.orderDate)}</span>],
                  ["Dibuat dari", order.source === "pos" ? `Kasir${order.posTransactionNumber ? ` · ${order.posTransactionNumber}` : ""}` : "Back office"],
                  [
                    "Faktur",
                    order.invoiceId ? (
                      <Link key="f" href={`/dashboard/sales/invoice/${order.invoiceId}`} className="tabular-nums text-primary-hover hover:underline">
                        {order.invoiceNumber}
                      </Link>
                    ) : (
                      "—"
                    ),
                  ],
                ]}
              />

              <div className="overflow-x-auto border-t border-border pt-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Harga</TableHead>
                      <TableHead className="text-right">Jumlah</TableHead>
                      <TableHead className="text-right">Diskon</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {order.items.map((item) => {
                      const line = missingBy.get(item.productId);
                      const short = line && Number(line.missing) > 0;
                      return (
                        <TableRow key={item._id}>
                          <TableCell>
                            <span className="font-medium">{item.name}</span>
                            <span className="block text-xs text-muted tabular-nums">{item.sku ?? ""}</span>
                            {/*
                              "Tersedia n · kurang n", as the mockup draws it (BO,
                              4 December 2026). TERSEDIA here is what THIS order
                              can take — the shelf less what older orders hold
                              (`physical − ahead`, never below 0) — not the
                              warehouse's fisik − dipesan, which already counts
                              this order and read as a confusing −2.
                            */}
                            {open && line ? (
                              <span className={cn("block text-xs tabular-nums", short ? "font-medium text-danger" : "text-muted")}>
                                {`Tersedia ${formatQty(availableForOrder(line))}`}
                                {short ? ` · kurang ${formatQty(line.missing)}` : ""}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{formatMoney(item.unitPrice)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatQty(item.qty)}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {item.discount ? `−${formatMoney(item.discount.resolvedAmount)}` : "—"}
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">{formatMoney(item.lineTotal)}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <dl className="flex w-full flex-col gap-2 self-end sm:w-80">
                <Row label="Subtotal" value={formatMoney(order.totals.subtotal)} />
                <Row label="Diskon item" value={`−${formatMoney(order.totals.itemDiscount)}`} />
                {Number(order.totals.invoiceDiscount) > 0 ? (
                  <Row label="Diskon pesanan" value={`−${formatMoney(order.totals.invoiceDiscount)}`} />
                ) : null}
                {order.otherCharges.map((charge) => (
                  <Row key={charge.label} label={charge.label} value={formatMoney(charge.amount)} />
                ))}
                {Number(order.totals.tax) > 0 ? <Row label="PPN" value={formatMoney(order.totals.tax)} /> : null}
                <Row label="Total pesanan" value={formatMoney(order.total)} strong />
              </dl>

              {order.notes ? (
                <div className="border-t border-border pt-4">
                  <p className="text-xs text-muted">Catatan</p>
                  <p className="mt-1 text-sm whitespace-pre-wrap">{order.notes}</p>
                </div>
              ) : null}
            </div>
          </Card>
        </div>

        <div className="flex flex-col gap-5">
          <Card title="Uang muka">
            <div className="flex flex-col gap-3">
              <div className="rounded-xl bg-primary px-4 py-3.5 text-primary-foreground">
                <div className="flex justify-between gap-3 text-sm">
                  <span>Total pesanan</span>
                  <span className="tabular-nums">{formatMoney(order.total)}</span>
                </div>
                <div className="mt-1 flex justify-between gap-3 text-sm">
                  <span>{order.status === "cancelled" ? "Uang muka diterima" : "Uang muka"}</span>
                  <span className="tabular-nums">{formatMoney(order.depositAmount)}</span>
                </div>
                <div className="mt-2.5 flex items-baseline justify-between gap-3 text-lg font-bold">
                  <span>{order.status === "cancelled" ? "Dikembalikan" : order.status === "completed" ? "Sisa di faktur" : "Sisa ditagih nanti"}</span>
                  <span className="tabular-nums">
                    {order.status === "cancelled"
                      ? formatMoney(order.refund?.amount ?? "0")
                      : formatMoney(order.remainingAmount)}
                  </span>
                </div>
              </div>
              {order.status !== "cancelled" ? (
                <>
                  <div className="h-2 overflow-hidden rounded-full bg-surface-hover" aria-hidden="true">
                    <div className="h-full rounded-full bg-success-fill" style={{ width: `${percentPaid(order)}%` }} />
                  </div>
                  <p className="text-xs text-muted tabular-nums">
                    {percentPaid(order)}% dibayar · dipakai otomatis saat dijadikan faktur
                  </p>
                </>
              ) : null}
            </div>
          </Card>

          <Card title="Riwayat uang muka">
            {depositDocs.length === 0 && !refundDoc ? (
              <p className="text-sm text-muted">Belum ada uang muka.</p>
            ) : (
              <ul className="flex flex-col gap-3 text-sm">
                {depositDocs.map((doc) => (
                  <li key={doc._id}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-medium tabular-nums">{doc.number}</span>
                      <span className="font-semibold tabular-nums">{formatMoney(doc.amount)}</span>
                    </div>
                    <p className="text-xs text-muted">
                      {formatDate(doc.at)} · {doc.channelName ?? doc.cashAccountName ?? "—"}
                      {doc.journalEntryId ? (
                        <>
                          {" · jurnal "}
                          <JournalLink id={doc.journalEntryId} number={doc.journalEntryNumber} linked={can("journalEntries", "read")} />
                        </>
                      ) : null}
                    </p>
                  </li>
                ))}
                {refundDoc ? (
                  <li className="border-t border-border pt-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-medium tabular-nums">{refundDoc.number}</span>
                      <span className="font-semibold tabular-nums text-danger-ink">−{formatMoney(refundDoc.amount)}</span>
                    </div>
                    <p className="text-xs text-muted">
                      {formatDate(refundDoc.at)} · dikembalikan dari {refundDoc.cashAccountName ?? "—"} · Dr 2106 / Cr kas
                    </p>
                  </li>
                ) : null}
              </ul>
            )}
          </Card>

          {order.status === "cancelled" ? (
            <Card title="Alasan pembatalan">
              <p className="text-sm">{order.cancelReason}</p>
              <p className="mt-2 text-xs text-muted tabular-nums">{formatDateTime(order.cancelledAt)}</p>
            </Card>
          ) : null}

        </div>
      </div>

      <Card title="Riwayat aktivitas">
        {activity.length === 0 ? (
          <p className="text-sm text-muted">Belum ada catatan.</p>
        ) : (
          <ol className="flex flex-col">
            {activity.map((row) => (
              <li key={row._id} className="flex flex-wrap items-start gap-x-4 gap-y-1 border-b border-border py-2.5 last:border-b-0">
                <span className="w-40 shrink-0 text-xs text-muted tabular-nums">{formatDateTime(row.createdAt)}</span>
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-semibold">{ACTION_LABEL[row.action] ?? row.action}</p>
                  <p className="text-muted">
                    {[
                      row.metadata.invoiceNumber ? `Faktur ${String(row.metadata.invoiceNumber)}` : null,
                      row.metadata.deposit && row.metadata.deposit !== "0" ? `uang muka ${formatMoney(String(row.metadata.deposit))}` : null,
                      row.metadata.amount ? `${formatMoney(String(row.metadata.amount))}` : null,
                      row.metadata.refunded && row.metadata.refunded !== "0" ? `dikembalikan ${formatMoney(String(row.metadata.refunded))}` : null,
                      row.metadata.reason ? String(row.metadata.reason) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>

      {dialog === "cancel" ? (
        <CancelOrderDialog
          order={order}
          onClose={() => setDialog(null)}
          onDone={(next) => {
            setDialog(null);
            applyOrder(next);
          }}
        />
      ) : null}
      {dialog === "deposit" ? (
        <DepositDialog
          order={order}
          onClose={() => setDialog(null)}
          onDone={(next) => {
            setDialog(null);
            applyOrder(next);
          }}
        />
      ) : null}
    </div>
  );
}
