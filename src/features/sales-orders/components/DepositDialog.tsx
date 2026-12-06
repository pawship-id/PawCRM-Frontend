"use client";

import { useState } from "react";

import { TextField } from "@/components";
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
import { formatMoney, isDecimal, toMinor } from "@/utils/decimal";

import { failureMessage } from "../labels";
import { CashAccountSelect } from "./CashAccountSelect";

function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** TERIMA UANG MUKA — a further deposit from the back office (Cr 2106). */
export function DepositDialog({
  order,
  onDone,
  onClose,
}: {
  order: SalesOrderDetail;
  onDone: (order: SalesOrderDetail) => void;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);

  const max = toMinor(order.remainingAmount) ?? 0n;
  const typed = isDecimal(amount) ? toMinor(amount) : null;
  const amountError =
    amount === ""
      ? undefined
      : typed === null || typed <= 0n
        ? "Isi jumlah lebih dari 0."
        : typed > max
          ? `Maksimal ${formatMoney(order.remainingAmount)}.`
          : undefined;
  const blocked = !amount || Boolean(amountError) || !accountId;

  async function submit() {
    if (blocked) return;
    setBusy(true);
    try {
      const result = await salesOrderService.addDeposit(order._id, {
        amount,
        accountId,
        at: date,
      });
      swalToast(`Uang muka ${formatMoney(amount)} tercatat.`);
      onDone(result);
    } catch (error) {
      swalToast(failureMessage(error, "Uang muka gagal dicatat"), "error", 6000);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Terima uang muka</DialogTitle>
          <DialogDescription>
            {order.orderNumber} · sisa yang belum dibayar {formatMoney(order.remainingAmount)}. Dicatat
            sebagai uang muka (2106), dipakai otomatis saat pesanan dijadikan faktur.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <TextField
            label="Jumlah"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))}
            error={amountError}
            className="tabular-nums"
          />
          <CashAccountSelect label="Masuk ke" value={accountId} onChange={setAccountId} />
          <TextField
            label="Tanggal uang berpindah"
            type="date"
            value={date}
            max={today()}
            onChange={(event) => setDate(event.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button onClick={submit} disabled={busy || blocked}>
            {busy ? "Menyimpan…" : "Simpan uang muka"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
