"use client";

import { useId, useState } from "react";
import { Coins } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { PosLoyaltyInfo, PosPointsRedeemed } from "@/types/api";

const WHOLE = /^\d+$/;
const formatPoints = (value: number) => value.toLocaleString("id-ID");

/**
 * PAKAI POIN (Loyalti B2) — the points a bill spends, taken off after every
 * other discount. The server owns the rule (saldo, maksimal % tagihan, minimal
 * poin) and re-caps the figure on every write; this panel shows the limit so
 * nobody is refused for a number the screen already knew.
 *
 * Promoted out of `features/pos` (28 December 2026) when Faktur baru and Ubah
 * faktur needed the same control — one panel, so the till and the faktur
 * cannot drift apart on what "maks." means.
 */
export function PointsPopover({
  info,
  value,
  onApply,
  disabled = false,
}: {
  info: PosLoyaltyInfo;
  value: PosPointsRedeemed | null;
  onApply: (points: number) => void;
  disabled?: boolean;
}) {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(value ? String(value.points) : "");

  const trimmed = amount.trim();
  const points = WHOLE.test(trimmed) ? Number(trimmed) : NaN;
  const belowMin = points > 0 && points < info.minPoints;
  const valid = Number.isInteger(points) && points >= 0 && points <= info.maxPoints && !belowMin;

  function apply(next = points) {
    if (!Number.isInteger(next) || next < 0) return;
    onApply(next);
    setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setAmount(value ? String(value.points) : "");
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={value ? "default" : "secondary"}
          size="sm"
          disabled={disabled}
          aria-label="Pakai poin"
        >
          <Coins className="size-4" />
          {value && formatPoints(value.points)}
        </Button>
      </PopoverTrigger>

      <PopoverContent align="end" collisionPadding={12} className="w-72 p-0">
        <div className="space-y-3 p-3.5">
          <div className="space-y-0.5">
            <Label htmlFor={inputId} className="text-sm font-semibold text-foreground">
              Pakai poin
            </Label>
            <p className="text-xs text-muted">
              Saldo <span className="tabular-nums">{formatPoints(info.balance)}</span> poin ·
              maks. <span className="tabular-nums">{formatPoints(info.maxPoints)}</span> untuk
              tagihan ini
            </p>
          </div>

          <Input
            id={inputId}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (valid) apply();
              }
            }}
            inputMode="numeric"
            placeholder="0"
            className="tabular-nums"
          />

          {trimmed !== "" && !valid && (
            <p role="alert" className="text-xs font-semibold text-danger">
              {belowMin
                ? `Minimal ${formatPoints(info.minPoints)} poin sekali pakai`
                : `Isi 0–${formatPoints(info.maxPoints)} poin`}
            </p>
          )}

          {info.pointValue !== 1 && valid && points > 0 && (
            <p className="text-xs text-muted">
              Potongan Rp{" "}
              <span className="tabular-nums">{(points * info.pointValue).toLocaleString("id-ID")}</span>
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border p-3.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!value}
            onClick={() => apply(0)}
          >
            Hapus
          </Button>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={info.maxPoints === 0}
              onClick={() => apply(info.maxPoints)}
            >
              Pakai maks.
            </Button>
            <Button type="button" size="sm" disabled={!valid || trimmed === ""} onClick={() => apply()}>
              Terapkan
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
