"use client";

import { useState } from "react";
import { createPortal, flushSync } from "react-dom";
import Link from "next/link";
import { Printer } from "lucide-react";

import { Alert, Card, CheckRow, SelectField, Spinner } from "@/components";
import { Button } from "@/components/ui/button";
import { PageHeading } from "@/features/purchasing";
import { useTenant } from "@/features/tenant";
import {
  RECEIPT_SIZES,
  RECEIPT_SIZE_LABELS,
  type ReceiptSize,
} from "@/features/pos/deviceSettings";

import { useSalesOrder } from "../hooks/useSalesOrder";
import { ORDERS_CRUMBS, ORDERS_HREF } from "../labels";
import { SalesOrderSheet } from "./SalesOrderSheet";
// The page-isolation mechanics, shared with the struk, kwitansi and faktur.
import "@/features/pos/print/receipt.css";

/**
 * CETAK PESANAN (25 Des 2026) — a page, like Cetak Faktur
 * (`features/sales/components/InvoicePrintScreen`), and built the same way:
 * the sheet is portalled to `body` for the print (receipt.css keeps only
 * `[data-print-root]`), `flushSync` so it is in the DOM when `window.print()`
 * runs, and the document title becomes the order number so "Save as PDF"
 * proposes it as the filename.
 */
export function SalesOrderPrintScreen({ orderId }: { orderId: string }) {
  const { order, loading, error, notFound } = useSalesOrder(orderId);
  const { tenant } = useTenant();

  const [printing, setPrinting] = useState(false);
  const [showDeposits, setShowDeposits] = useState(true);
  const [showSignature, setShowSignature] = useState(true);
  const [size, setSize] = useState<ReceiptSize>("a4");

  function print() {
    if (!order) return;

    const previousTitle = document.title;

    flushSync(() => setPrinting(true));
    document.title = `Pesanan ${order.orderNumber}`;

    window.addEventListener(
      "afterprint",
      () => {
        document.title = previousTitle;
        setPrinting(false);
      },
      { once: true },
    );

    window.print();
  }

  if (loading && !order) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
        <Spinner /> Memuat pesanan…
      </div>
    );
  }

  if (notFound || !order) {
    return (
      <div className="flex flex-col gap-4">
        <Alert variant="error">{error ?? "Pesanan ini tidak ada, atau bukan milik toko Anda."}</Alert>
        <Button variant="secondary" asChild className="self-start">
          <Link href={ORDERS_HREF}>Kembali ke daftar pesanan</Link>
        </Button>
      </div>
    );
  }

  const sheet = (
    <SalesOrderSheet
      order={order}
      tenant={tenant}
      showDeposits={showDeposits}
      showSignature={showSignature}
      size={size}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeading
          crumbs={[
            ...ORDERS_CRUMBS,
            { label: order.orderNumber, href: `${ORDERS_HREF}/${orderId}` },
            { label: "Cetak" },
          ]}
          title="Cetak Pesanan"
        >
          {`${order.orderNumber} · ${order.customerName ?? "Pelanggan terhapus"}`}
        </PageHeading>

        <Button type="button" onClick={print}>
          <Printer className="size-4" />
          Cetak
        </Button>
      </div>

      {error && <Alert variant="warning">{error}</Alert>}

      <div className="grid gap-5 lg:grid-cols-[1fr_320px] lg:items-start">
        <div className="rounded-xl border border-border bg-surface-hover p-4">
          <div
            className="mx-auto max-w-full rounded-md bg-surface shadow-md"
            style={size === "a4" ? undefined : { width: size === "58" ? 260 : 340 }}
          >
            {sheet}
          </div>
        </div>

        <div className="flex flex-col gap-4 lg:sticky lg:top-20">
          <Card title="Opsi cetak">
            <div className="flex flex-col gap-4">
              <SelectField
                label="Format"
                value={size}
                onChange={(value) => setSize(value as ReceiptSize)}
                options={RECEIPT_SIZES.map((value) => ({
                  value,
                  label: value === "a4" ? "A4 — bukti pesanan" : `Thermal ${RECEIPT_SIZE_LABELS[value]}`,
                }))}
                hint={
                  size === "a4"
                    ? "Lembar penuh dengan tabel barang — untuk dikirim ke pelanggan."
                    : "Struk gulungan. Barisnya ditumpuk karena tabel tidak muat selebar ini."
                }
              />

              <div className="flex flex-col gap-2">
                <CheckRow
                  label="Riwayat uang muka"
                  description="Setiap uang muka yang sudah diterima, satu baris masing-masing."
                  checked={showDeposits}
                  onCheckedChange={setShowDeposits}
                />
                <CheckRow
                  label="Kolom tanda tangan"
                  description={
                    size === "a4"
                      ? "Ruang tanda tangan dan stempel di kaki lembar."
                      : "Hanya untuk A4 — struk gulungan tidak ditandatangani."
                  }
                  checked={size === "a4" && showSignature}
                  onCheckedChange={setShowSignature}
                  disabled={size !== "a4"}
                />
              </div>

              <Button type="button" onClick={print} className="w-full">
                <Printer className="size-4" />
                Cetak
              </Button>

              <p className="text-xs text-muted">
                Untuk PDF, pilih <strong>Save as PDF</strong> di dialog cetak browser. Nama
                berkasnya sudah diisi nomor pesanan ini.
              </p>
            </div>
          </Card>

          <Alert variant="info">
            Sisa pembayaran dicetak dari nilai <strong>terkini</strong> — total pesanan dikurangi
            uang muka yang sudah diterima hari ini.
          </Alert>
        </div>
      </div>

      {printing
        ? createPortal(
            <div data-print-root className="hidden print:block">
              {sheet}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
