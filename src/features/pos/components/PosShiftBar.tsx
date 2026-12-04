"use client";

import {
  Bookmark,
  EllipsisVertical,
  History,
  LogOut,
  Receipt,
  Settings,
  Store,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Can } from "@/features/permissions";
import { formatMoney } from "@/utils/decimal";
import type { PosShift } from "@/types/api";

import type { ShiftTotals } from "../hooks/useShiftTotals";

/**
 * When the till was opened, as a person reads it.
 *
 * THE DATE AS WELL AS THE CLOCK (decided 27 Agt). A shift opened before midnight
 * and closed after it is ordinary in a shop that trades late, and a bar showing
 * only "23.40" leaves a cashier guessing which day they are still counting.
 */
function openedAtLabel(openedAt: string): string {
  const at = new Date(openedAt);
  if (Number.isNaN(at.getTime())) return "—";

  return at.toLocaleString("id-ID", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * One labelled number on the bar.
 *
 * ZERO RATHER THAN A DASH for a figure that has not arrived yet — asked for on
 * 27 Agt, and the reasoning is that a till which has sold nothing genuinely
 * holds Rp 0, which is what almost every dash would have meant.
 *
 * THE COST, stated rather than hidden: the bar can no longer tell "nothing sold
 * yet" apart from "the figure could not be read". Both print Rp 0. The X-Report
 * says so plainly when it fails, and it is the thing to open before counting a
 * drawer — see `PosXReportDialog`.
 */
function Figure({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    // A description list, so a screen reader reads each number WITH its label
    // rather than as four loose values.
    <div>
      <dt className="text-xs opacity-80">{label}</dt>
      {/* tabular-nums so figures do not jitter as they update — ui-rules §5. */}
      <dd className="text-sm font-semibold whitespace-nowrap tabular-nums">{children}</dd>
    </div>
  );
}

/**
 * The status strip across the top of the till (FR-9).
 *
 * ALWAYS VISIBLE WHILE A SHIFT IS OPEN, which the PRD requires and which is the
 * point: a cashier should never have to go looking for what time they started or
 * what the drawer is supposed to hold. It is the one navy band on the screen —
 * ui-rules §4 puts navy at about a quarter of a screen, and this is where the
 * POS spends it.
 *
 * THE FIGURES COME FROM THE SHIFT, not from a running tally kept here. A number
 * this bar computed itself would drift from the X-Report the moment anything was
 * voided, and the two are read side by side at closing time.
 */
export function PosShiftBar({
  shift,
  totals,
  heldCount,
  onOpenHeld,
  onOpenToday,
  onXReport,
  onSettings,
  onCloseShift,
  offline = false,
  statusSlot,
  branchName = null,
  deviceLabel = null,
}: {
  /**
   * WHICH TILL THIS IS (4 Des 2026, on request): the branch the shift is booked
   * to and, when this browser is a registered till, its name/code — so a cashier
   * never has to guess which shop's drawer is open.
   */
  branchName?: string | null;
  deviceLabel?: string | null;
  /**
   * POS OFFLINE MODE (19 October 2026): selling from the device. X-Report and
   * Tutup Kasir read the server, so they wait; the day's list opens on the
   * device's own unsent sales.
   */
  offline?: boolean;
  /** The Online/Offline chip — see `PosOfflineStatus`. */
  statusSlot?: React.ReactNode;
  shift: PosShift;
  /** This shift's running figures, or null until they have been read. */
  totals: ShiftTotals | null;
  heldCount: number;
  onOpenHeld: () => void;
  onOpenToday: () => void;
  onXReport: () => void;
  onSettings: () => void;
  onCloseShift: () => void;
}) {
  return (
    /*
      THREE BANDS (4 Des 2026, on request — the old two-sided bar wrapped Tutup
      Kasir onto a line of its own and squeezed the date onto two):
      1. which till this is, with what can be DONE to it beside it;
      2. a rule;
      3. what the shift IS and HOLDS, four figures in a row (two on a phone).
      On anything narrower than a wide desktop the buttons drop under the title
      instead of fighting it for one line.
    */
    <div className="flex flex-col gap-3 rounded-xl bg-primary px-4 py-3 text-primary-foreground sm:px-5 sm:py-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        {/*
          THE TITLE NEVER GIVES WAY TO THE BUTTONS. An extra chip ("Perlu
          dicek") once squeezed the branch down to "Bulo…"; now the button group
          takes what is left and wraps inside it instead.
        */}
        <p className="flex min-w-0 items-center gap-2 xl:shrink-0">
          <Store className="size-5 shrink-0" aria-hidden />
          <span className="min-w-0 truncate text-lg font-bold">
            {branchName ?? "Kasir"}
          </span>
          {deviceLabel && (
            <span className="shrink-0 rounded-full bg-primary-foreground/15 px-2.5 py-0.5 text-sm font-semibold">
              {deviceLabel}
            </span>
          )}
        </p>

        {/*
          WRAPPING, NOT SCROLLING, should a phone still run out of room — a
          horizontally scrolling strip hides whichever button falls off the end.
        */}
        <div className="flex flex-wrap items-center gap-2 xl:min-w-0 xl:flex-1 xl:justify-end">
          {statusSlot}

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onOpenHeld}
          >
            <Bookmark className="size-4" />
            Keranjang tersimpan
            {/* The count is a word beside a number, not a bare dot — §1.3. */}
            {heldCount > 0 && ` (${heldCount})`}
          </Button>

          {/*
            Where a void or a return starts (FR-11). On the bar rather than behind
            a menu, because it is also how a cashier reprints a receipt somebody
            lost — which is the most common reason to reach for it.
          */}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onOpenToday}
          >
            <History className="size-4" />
            Transaksi hari ini
          </Button>

          {/*
            THE ⋮ MENU (4 Des 2026, on request — the bar ran too long once
            "Perlu dicek" joined it). What a cashier reaches for while serving
            stays on the bar; what is opened once or twice a shift — X-Report,
            Pengaturan Kasir, Tutup Kasir — lives here.

            Pengaturan Kasir is UNGATED: it changes only this browser. Tutup
            Kasir is gated on its own: counting the drawer is often a
            supervisor's job, and a cashier who cannot do it should not be shown
            an item that will refuse them. X-Report and Tutup Kasir read the
            server, so they wait while offline.
          */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="size-9 p-0"
                aria-label="Menu kasir lainnya"
              >
                <EllipsisVertical className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuItem onSelect={onXReport} disabled={offline}>
                <Receipt className="size-4" />
                X-Report
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onSettings}>
                <Settings className="size-4" />
                Pengaturan Kasir
              </DropdownMenuItem>
              <Can feature="posShifts" action="close">
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onCloseShift} disabled={offline}>
                  <LogOut className="size-4" />
                  Tutup Kasir
                </DropdownMenuItem>
              </Can>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-primary-foreground/20 pt-3 md:grid-cols-4">
        <Figure label="Shift">{shift.shiftNumber}</Figure>
        <Figure label="Tanggal &amp; Jam Buka">
          {openedAtLabel(shift.openedAt)}
        </Figure>
        <Figure label="Saldo awal">{formatMoney(shift.openingCash)}</Figure>

        {/*
          THREE FIGURES, NOT FIVE (decided 27 Agt). FR-9 lists total penjualan and
          jumlah transaksi here too, and both were built — but the X-Report dialog
          already showed the pair. The bar keeps what a cashier needs WITHOUT
          stopping: what is in the drawer.

          READ FROM THE X-REPORT so the bar and Tutup Kasir cannot disagree. Cash
          only, net of change given and of this shift's cash refunds.
        */}
        <Figure label="Kas masuk">
          {formatMoney(totals?.cashTakings ?? "0")}
        </Figure>
      </dl>
    </div>
  );
}
