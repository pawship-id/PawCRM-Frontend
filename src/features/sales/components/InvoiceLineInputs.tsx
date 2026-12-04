"use client";

import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { InvoiceDiscountMode } from "@/types/api";

/**
 * A ROW'S JUMLAH AND DISKON INPUTS — the Faktur baru row's own controls,
 * shared with Penjualan › Pesanan (BO, 4 December 2026: "pakai component yang
 * sama"), so a pesanan's rows look and behave exactly like a faktur's. The
 * price beside them is `PosLinePrice` in both, `stacked`.
 */
export function InvoiceLineQty({
  name,
  value,
  disabled = false,
  onChange,
}: {
  name: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      aria-label={`Jumlah ${name}`}
      className="min-w-20 tabular-nums"
      value={value}
      inputMode="decimal"
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
    />
  );
}

/** `%` / `Rp` and the figure — one discount per row. */
export function InvoiceLineDiscount({
  name,
  mode,
  value,
  disabled = false,
  onModeChange,
  onValueChange,
}: {
  name: string;
  mode: InvoiceDiscountMode;
  value: string;
  disabled?: boolean;
  onModeChange: (mode: InvoiceDiscountMode) => void;
  onValueChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-52 gap-1">
      <select
        aria-label={`Jenis diskon ${name}`}
        className="h-9 w-20 shrink-0 rounded-md border border-border bg-surface px-2 text-sm"
        value={mode}
        onChange={(event) => onModeChange(event.target.value as InvoiceDiscountMode)}
        disabled={disabled}
      >
        <option value="percent">%</option>
        <option value="amount">Rp</option>
      </select>
      <Input
        aria-label={`Diskon ${name}`}
        // WIDE ENOUGH FOR "1.500.000" (4 December 2026): the table scrolls
        // sideways rather than squeezing the figure out of sight.
        className="min-w-32 tabular-nums"
        value={value}
        inputMode="decimal"
        placeholder="0"
        onChange={(event) => onValueChange(event.target.value)}
        disabled={disabled}
      />
    </div>
  );
}

/**
 * ONE "BIAYA LAIN" ROW of a recap — name, nominal, hapus — as Faktur baru draws
 * it, shared with Pesanan (BO, 4 December 2026). Renders a `dt`/`dd` pair, so
 * it sits inside the recap's `<dl>`.
 *
 * DIGITS ONLY in the nominal: in Indonesian "10.000" is ten thousand; kept as
 * typed it would be read as ten.
 */
export function InvoiceChargeRow({
  index,
  label,
  amount,
  disabled = false,
  onLabelChange,
  onAmountChange,
  onRemove,
}: {
  index: number;
  label: string;
  amount: string;
  disabled?: boolean;
  onLabelChange: (label: string) => void;
  onAmountChange: (amount: string) => void;
  onRemove: () => void;
}) {
  return (
    <div>
      <dt className="sr-only">{`Biaya lain ${index + 1}`}</dt>
      <dd className="flex items-center gap-1">
        <Input
          aria-label={`Nama biaya ${index + 1}`}
          placeholder="Ongkos kirim"
          className="h-9 flex-1"
          value={label}
          onChange={(event) => onLabelChange(event.target.value)}
          disabled={disabled}
        />
        <Input
          aria-label={`Nominal biaya ${index + 1}`}
          placeholder="10000"
          inputMode="numeric"
          className="h-9 w-28 text-right tabular-nums"
          value={amount}
          onChange={(event) => onAmountChange(event.target.value.replace(/\D/g, ""))}
          disabled={disabled}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Hapus biaya lain ${index + 1}`}
          onClick={onRemove}
          disabled={disabled}
        >
          <Trash2 className="size-4 text-danger" />
        </Button>
      </dd>
    </div>
  );
}

/** "+ Tambah biaya lain", right-aligned under the rows — a `dt`/`dd` pair too. */
export function InvoiceChargeAdd({
  disabled = false,
  onAdd,
}: {
  disabled?: boolean;
  onAdd: () => void;
}) {
  return (
    <div className="flex justify-end">
      <dt className="sr-only">Biaya lain</dt>
      <dd>
        <Button type="button" variant="ghost" size="sm" onClick={onAdd} disabled={disabled}>
          + Tambah biaya lain
        </Button>
      </dd>
    </div>
  );
}
