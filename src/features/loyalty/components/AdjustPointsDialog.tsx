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
import { loyaltyService } from "@/services/loyalty.service";
import type { LoyaltySummary } from "@/types/loyalty";

import { formatPoints } from "../labels";

const NOTE_MAX = 300;
const POINTS_MAX = 10_000_000;

type Direction = "add" | "subtract";

/**
 * KOREKSI POIN (B1) — a correction by hand: plus or minus, with a reason that
 * goes on the ledger and the activity log. It never drives the balance below
 * 0; the server refuses that, and so does this form before it asks.
 */
export function AdjustPointsDialog({
  open,
  onOpenChange,
  customerId,
  customerName,
  balance,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName: string;
  balance: number;
  onDone: (summary: LoyaltySummary) => void;
}) {
  const [direction, setDirection] = useState<Direction>("add");
  const [points, setPoints] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ points?: string; note?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const amount = Number(points) || 0;
  const signed = direction === "add" ? amount : -amount;
  const after = balance + signed;

  function reset() {
    setDirection("add");
    setPoints("");
    setNote("");
    setErrors({});
    setFormError(null);
  }

  function handleOpenChange(next: boolean) {
    if (saving) return;
    if (!next) reset();
    onOpenChange(next);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const nextErrors: typeof errors = {};
    if (!Number.isInteger(amount) || amount <= 0 || amount > POINTS_MAX) {
      nextErrors.points = `Isi jumlah poin 1–${formatPoints(POINTS_MAX)}.`;
    } else if (after < 0) {
      nextErrors.points = `Saldo sekarang ${formatPoints(balance)} poin, tidak bisa dikurangi ${formatPoints(amount)}.`;
    }
    if (note.trim().length < 3) nextErrors.note = "Tulis alasan koreksinya, mis. poin belanja kemarin belum masuk.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    setFormError(null);
    try {
      const summary = await loyaltyService.adjust(customerId, { points: signed, note: note.trim() });
      swalToast(`Poin ${customerName} dikoreksi. Saldo sekarang ${formatPoints(summary.balance)} poin`);
      onDone(summary);
      reset();
      onOpenChange(false);
    } catch (error) {
      setFormError(error instanceof ApiError ? (error.reason ?? error.message) : "Terjadi kesalahan. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Koreksi poin</DialogTitle>
            <DialogDescription>
              {customerName} · saldo sekarang <span className="tabular-nums">{formatPoints(balance)}</span> poin.
              Koreksi tercatat di riwayat poin dan log aktivitas.
            </DialogDescription>
          </DialogHeader>

          {formError && <Alert variant="error">{formError}</Alert>}

          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Jenis koreksi"
              value={direction}
              onChange={(value) => setDirection(value as Direction)}
              options={[
                { value: "add", label: "Tambah poin" },
                { value: "subtract", label: "Kurangi poin" },
              ]}
              disabled={saving}
              required
            />
            <TextField
              label="Jumlah poin"
              inputMode="numeric"
              value={points}
              onChange={(e) => {
                setPoints(e.target.value.replace(/[^\d]/g, ""));
                setErrors((current) => ({ ...current, points: undefined }));
              }}
              error={errors.points}
              disabled={saving}
              autoFocus
              required
            />
          </div>

          <TextareaField
            label="Alasan"
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setErrors((current) => ({ ...current, note: undefined }));
            }}
            maxLength={NOTE_MAX}
            rows={3}
            error={errors.note}
            disabled={saving}
            required
          />

          {amount > 0 && (
            <p className="text-sm text-muted">
              Saldo setelah koreksi:{" "}
              <span className={`font-semibold tabular-nums ${after < 0 ? "text-danger" : "text-foreground"}`}>
                {formatPoints(after)} poin
              </span>
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => handleOpenChange(false)} disabled={saving}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Menyimpan…" : "Simpan koreksi"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
