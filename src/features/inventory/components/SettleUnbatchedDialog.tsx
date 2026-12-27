"use client";

import { useState } from "react";

import { Alert, SelectField, TextareaField, TextField } from "@/components";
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
import { ApiError } from "@/services/api-error";
import { stockMovementService } from "@/services/stockMovement.service";
import type { UnbatchedStockRow } from "@/types/inventory";
import { formatQty, toMinor, trimQty } from "@/utils/decimal";

function formatExpiry(value: string | null | undefined): string | null {
  return value
    ? new Date(value).toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : null;
}

/**
 * "PINDAHKAN STOK TANPA BATCH KE BATCH X" (26 Des 2026, BO).
 *
 * Pawship RCBSH:KITTEN400 at Surabaya Timur: lot 270713-2 = 3 beside "tanpa
 * batch" = −3 — the till sold unbatched while the lot was at zero, then a void
 * put the goods back into the lot. Nothing else could reach the −3.
 *
 * ONE PAIR, NO JOURNAL. Negative unbatched: the lot gives the quantity to
 * "tanpa batch". Positive (stock from before the product tracked expiry): the
 * goods go INTO the lot. The shelf total and its value do not move, so there is
 * nothing to post to the books — the dialog says so, since "stok" next to "Rp"
 * makes people expect a journal.
 */
export function SettleUnbatchedDialog({
  row,
  onClose,
  onSaved,
}: {
  row: UnbatchedStockRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const negative = (toMinor(row.qty) ?? 0n) < 0n;
  const outstanding = row.qty.replace(/^-/, "");
  const unit = row.unit ? ` ${row.unit}` : "";

  // A negative balance can only be closed from a lot that holds enough.
  const lots = row.lots.filter(
    (lot) => !negative || (toMinor(lot.qtyRemaining) ?? 0n) > 0n,
  );
  const [batchId, setBatchId] = useState(lots[0]?._id ?? "");
  const [qty, setQty] = useState(trimQty(outstanding));
  const [notes, setNotes] = useState("");
  const [qtyError, setQtyError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const chosen = lots.find((lot) => lot._id === batchId);

  function validQty(): string | null {
    const text = qty.trim().replace(",", ".");
    const minor = toMinor(text);
    const max = toMinor(outstanding) ?? 0n;
    if (minor === null || minor <= 0n) {
      setQtyError("Isi jumlah lebih dari 0.");
      return null;
    }
    if (minor > max) {
      setQtyError(`Paling banyak ${formatQty(outstanding)}${unit}.`);
      return null;
    }
    if (negative && chosen && minor > (toMinor(chosen.qtyRemaining) ?? 0n)) {
      setQtyError(
        `Batch ${chosen.batchCode} hanya berisi ${formatQty(chosen.qtyRemaining)}${unit}.`,
      );
      return null;
    }
    setQtyError(undefined);
    return text;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const amount = validQty();
    if (!amount || !batchId) return;

    setBusy(true);
    setFormError(null);
    try {
      await stockMovementService.settleUnbatched({
        warehouseId: row.warehouseId,
        productId: row.productId,
        batchId,
        qty: amount,
        notes: notes.trim() || undefined,
      });
      swalToast(
        `${formatQty(amount)}${unit} ${negative ? "ditutup dari" : "dipindahkan ke"} batch ${chosen?.batchCode ?? ""}.`,
      );
      onSaved();
      onClose();
    } catch (error) {
      setFormError(
        error instanceof ApiError ? error.fullMessage : "Terjadi kesalahan. Coba lagi.",
      );
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent showCloseButton={!busy}>
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Pindahkan stok tanpa batch</DialogTitle>
            <DialogDescription>
              {row.name}
              {row.warehouseName ? ` · ${row.warehouseName}` : ""} — stok tanpa
              batch{" "}
              <strong className="tabular-nums">
                {formatQty(row.qty)}
                {unit}
              </strong>
              .{" "}
              {negative
                ? "Barang ini terjual tanpa batch, jadi batch yang dipilih dikurangi sebanyak itu."
                : "Stok ini belum punya batch, jadi dimasukkan ke batch yang dipilih."}{" "}
              Total stok dan nilai persediaan tidak berubah, jadi tidak ada
              jurnal.
            </DialogDescription>
          </DialogHeader>

          {formError && <Alert variant="error">{formError}</Alert>}

          {lots.length === 0 ? (
            <Alert variant="warning">
              {negative
                ? "Belum ada batch berisi stok di gudang ini. Stok tanpa batch akan tertutup otomatis saat ada barang masuk ke batch, atau betulkan lewat opname."
                : "Belum ada batch di gudang ini. Catat lewat opname sebagai batch baru."}
            </Alert>
          ) : (
            <>
              <SelectField
                label="Batch"
                value={batchId}
                onChange={setBatchId}
                required
                disabled={busy}
                options={lots.map((lot) => {
                  const expiry = formatExpiry(lot.expiryDate);
                  return {
                    value: lot._id,
                    label: [
                      lot.batchCode,
                      expiry && `exp ${expiry}`,
                      `sisa ${formatQty(lot.qtyRemaining)}${unit}`,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  };
                })}
              />
              <TextField
                label="Jumlah"
                name="qty"
                inputMode="decimal"
                value={qty}
                onChange={(event) => {
                  setQty(event.target.value);
                  setQtyError(undefined);
                }}
                error={qtyError}
                hint={`Paling banyak ${formatQty(outstanding)}${unit}.`}
                className="tabular-nums"
                disabled={busy}
                required
              />
              <TextareaField
                label="Keterangan"
                name="notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="mis. Penjualan dobel 26/11 yang di-void"
                disabled={busy}
              />
            </>
          )}

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
              Batal
            </Button>
            {lots.length > 0 && (
              <Button type="submit" disabled={busy || !batchId}>
                {busy ? "Menyimpan…" : "Pindahkan stok"}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
