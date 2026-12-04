"use client";

import { useEffect, useState } from "react";

import { Alert, Spinner } from "@/components";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { swalToast } from "@/lib/swal";
import { salesOrderService } from "@/services/salesOrder.service";
import type { SalesOrderInvoicePreviewRow } from "@/types/salesOrder";

import { failureMessage, formatDate } from "../labels";
import { ReadinessBadge, SalesOrderStatusBadge } from "./SalesOrderStatusBadge";

/**
 * JADIKAN FAKTUR, MANY AT ONCE (BO): processed oldest first; an order whose
 * stock is still short is skipped and stays Dibuat.
 */
export function BulkInvoiceDialog({
  ids,
  onDone,
  onClose,
}: {
  ids: string[];
  onDone: () => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<SalesOrderInvoicePreviewRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    salesOrderService
      .previewInvoice(ids)
      .then((result) => active && setRows(result))
      .catch((err) => active && setError(failureMessage(err, "Gagal memeriksa stok pesanan")));
    return () => {
      active = false;
    };
  }, [ids]);

  const open = (rows ?? []).filter((row) => row.status === "open");
  const ready = open.filter((row) => row.readiness?.ready).length;
  const skipped = (rows?.length ?? 0) - ready;

  async function submit() {
    setBusy(true);
    try {
      const result = await salesOrderService.invoiceMany(ids);
      const done = result.done.length;
      const left = result.skipped.length;
      swalToast(
        left > 0
          ? `${done} pesanan dijadikan faktur → Selesai. ${left} dilewati${result.skipped[0]?.reason ? ` (${result.skipped[0].reason})` : ""}.`
          : `${done} pesanan dijadikan faktur → Selesai.`,
        done > 0 ? "success" : "error",
        left > 0 ? 6000 : 3000,
      );
      onDone();
    } catch (err) {
      swalToast(failureMessage(err, "Gagal menjadikan faktur"), "error", 6000);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(value) => !value && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Jadikan {ids.length} pesanan faktur?</DialogTitle>
          <DialogDescription>
            {rows ? `${ready} siap · ${skipped} akan dilewati.` : "Memeriksa stok…"}
          </DialogDescription>
        </DialogHeader>

        {error ? <Alert variant="error">{error}</Alert> : null}
        {!rows && !error ? (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        ) : null}
        {rows ? (
          <div className="flex flex-col gap-3">
            <div className="max-h-80 overflow-y-auto rounded-xl border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Pesanan</TableHead>
                    <TableHead>Pelanggan</TableHead>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Stok</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row._id}>
                      <TableCell className="font-semibold tabular-nums">{row.orderNumber}</TableCell>
                      <TableCell>{row.customerName ?? "—"}</TableCell>
                      <TableCell className="tabular-nums">{formatDate(row.orderDate)}</TableCell>
                      <TableCell>
                        {row.status !== "open" ? (
                          <SalesOrderStatusBadge status={row.status} />
                        ) : row.readiness ? (
                          <ReadinessBadge readiness={row.readiness} />
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Alert variant="info">
              Diproses dari pesanan paling lama. Per pesanan: faktur terbit hari ini, stok fisik
              dipotong, HPP dicatat, uang muka dicatat sebagai pembayaran, dan status jadi Selesai.
              Pesanan yang stoknya masih kurang dilewati dan tetap Dibuat.
            </Alert>
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button onClick={submit} disabled={busy || !rows || ready === 0}>
            {busy ? "Memproses…" : "Jadikan faktur"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
