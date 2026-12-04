"use client";

import { useState } from "react";

import { Alert, TextareaField } from "@/components";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { swalToast } from "@/lib/swal";
import { salesOrderService } from "@/services/salesOrder.service";
import type { SalesOrderDetail } from "@/types/salesOrder";
import { formatMoney } from "@/utils/decimal";

import { failureMessage } from "../labels";
import { CashAccountSelect } from "./CashAccountSelect";

/**
 * BATALKAN PESANAN (BO): reason required, the reservation is released and the
 * deposit ALWAYS goes back in full, as a BKK/BBK dated today from the account
 * picked here. A cancelled order is never reopened.
 */
export function CancelOrderDialog({
  order,
  onDone,
  onClose,
}: {
  order: Pick<SalesOrderDetail, "_id" | "orderNumber" | "customerName" | "depositAmount">;
  onDone: (order: SalesOrderDetail) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [accountId, setAccountId] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const hasDeposit = Number(order.depositAmount) > 0;
  const blocked = !reason.trim() || (hasDeposit && !accountId);

  async function submit() {
    setTouched(true);
    if (blocked) return;
    setBusy(true);
    try {
      const result = await salesOrderService.cancel(order._id, {
        reason: reason.trim(),
        accountId: hasDeposit ? accountId : null,
      });
      swalToast(
        hasDeposit
          ? `Pesanan ${order.orderNumber} dibatalkan. Uang muka ${formatMoney(order.depositAmount)} dikembalikan.`
          : `Pesanan ${order.orderNumber} dibatalkan.`,
      );
      onDone(result);
    } catch (error) {
      swalToast(failureMessage(error, "Pesanan gagal dibatalkan"), "error", 6000);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Batalkan pesanan?</DialogTitle>
          <DialogDescription>
            Stok dipesan dilepas; stok fisik tidak berubah. Uang muka selalu dikembalikan penuh.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-xl bg-primary px-4 py-3.5 text-primary-foreground">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm">Uang muka dikembalikan</span>
            <span className="text-xl font-bold tabular-nums">{formatMoney(order.depositAmount)}</span>
          </div>
          <p className="mt-1 text-sm tabular-nums">
            {order.orderNumber} · {order.customerName ?? "—"}
          </p>
        </div>

        <div className="flex flex-col gap-4">
          <TextareaField
            label="Alasan pembatalan"
            required
            value={reason}
            placeholder="Wajib diisi — terlihat di riwayat pesanan"
            onChange={(event) => setReason(event.target.value)}
            error={touched && !reason.trim() ? "Alasan wajib diisi." : undefined}
          />
          {hasDeposit ? (
            <>
              <CashAccountSelect
                label="Dikembalikan dari"
                value={accountId}
                onChange={setAccountId}
                error={touched && !accountId ? "Pilih akun pengembalian." : undefined}
              />
              <Alert variant="warning">
                Uang muka keluar sebagai kas/bank keluar (BKK/BBK) hari ini: Dr 2106 Uang Muka
                Pelanggan / Cr akun yang dipilih. Pesanan yang sudah batal tidak bisa dibuka lagi.
              </Alert>
            </>
          ) : (
            <Alert variant="info">Pesanan ini belum punya uang muka, jadi tidak ada uang yang dikembalikan.</Alert>
          )}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Kembali
          </Button>
          <Button variant="destructive" onClick={submit} disabled={busy}>
            {busy ? "Membatalkan…" : "Batalkan pesanan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
