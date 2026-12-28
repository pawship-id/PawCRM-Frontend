"use client";

import { useEffect, useState } from "react";

import { Alert, Spinner } from "@/components";
import { OfflinePendingNotice } from "./OfflinePendingNotice";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { posService } from "@/services/pos.service";
import { formatMoney, isPositive, subtractDecimals } from "@/utils/decimal";
import type { PosXReport } from "@/types/api";

/**
 * The mid-shift read (FR-9).
 *
 * READ-ONLY AND REPEATABLE, which is the whole difference from the Z-Report: an
 * X-Report is a cashier checking their drawer against the system without
 * committing to anything. Nothing here writes, so it can be opened as often as
 * somebody is nervous.
 *
 * THE CASH LINE IS THE ONE THAT MATTERS and it is separated deliberately. A
 * transfer settles into a bank account and a QRIS into a clearing account —
 * counting either toward the drawer would make it look flush and the cashier
 * look short by exactly the amount nobody handed over.
 */
export function PosXReportDialog({
  shiftId,
  onOpenChange,
}: {
  shiftId: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [report, setReport] = useState<PosXReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!shiftId) return;

    let active = true;

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);

    posService
      .xReport(shiftId)
      .then((result) => {
        if (active) setReport(result);
      })
      .catch(() => {
        if (active) setError("Laporan gagal dimuat. Coba lagi.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [shiftId]);

  return (
    <Dialog open={shiftId !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>X-Report</DialogTitle>
          <DialogDescription>
            Ringkasan shift sampai saat ini. Tidak menutup kasir.
          </DialogDescription>
        </DialogHeader>

        {error && <Alert variant="error">{error}</Alert>}

        <OfflinePendingNotice pending={report?.offlinePending} />

        {loading || !report ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
            <Spinner /> Memuat…
          </div>
        ) : (
          <div className="space-y-4">
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Transaksi</dt>
                <dd className="tabular-nums text-foreground">
                  {report.transactionCount}
                </dd>
              </div>
              {/*
                THE WAY A TILL REPORT USUALLY READS: gross, less returns, equals
                net. Gross stays on its own line so a smaller figure can always
                be traced, and the return line is only drawn when there was one.
              */}
              {/*
                UANG MUKA PESANAN IS NOT A SALE (3 December 2026). The server's
                `takings` counts it (it is money through a channel); gross here
                leaves it out so gross − retur still equals `netSales`, and the
                deposit gets its own line below.
              */}
              <div className="flex justify-between">
                <dt className="text-muted">Penjualan kotor</dt>
                <dd className="tabular-nums text-foreground">
                  {formatMoney(
                    subtractDecimals(
                      report.totals.takings,
                      report.orderDeposits?.total ?? "0",
                    ),
                  )}
                </dd>
              </div>
              {Number(report.refunds.total ?? 0) > 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted">
                    Retur ({report.refunds.returnCount ?? 0})
                  </dt>
                  <dd className="tabular-nums text-danger">
                    −{formatMoney(report.refunds.total ?? "0")}
                  </dd>
                </div>
              )}
              <div className="flex justify-between font-semibold">
                <dt className="text-foreground">Penjualan bersih</dt>
                <dd className="tabular-nums text-foreground">
                  {formatMoney(report.totals.netSales ?? report.totals.takings)}
                </dd>
              </div>
              {report.orderDeposits && isPositive(report.orderDeposits.total) && (
                <div className="flex justify-between">
                  <dt className="text-muted">
                    Uang muka pesanan ({report.orderDeposits.count})
                  </dt>
                  <dd className="tabular-nums text-foreground">
                    {formatMoney(report.orderDeposits.total)}
                  </dd>
                </div>
              )}
              {/*
                POIN DIPAKAI (Loyalti B2) — already off the sales above, like
                any discount; named so the points' cost can be read per shift.
              */}
              {report.pointsDiscount && isPositive(report.pointsDiscount.total) && (
                <div className="flex justify-between">
                  <dt className="text-muted">
                    Poin dipakai ({report.pointsDiscount.count})
                  </dt>
                  <dd className="tabular-nums text-foreground">
                    {formatMoney(report.pointsDiscount.total)}
                  </dd>
                </div>
              )}
            </dl>

            <div>
              <span className="mb-1 block text-xs font-medium text-muted">
                Per metode bayar
              </span>
              <dl className="space-y-1 text-sm">
                {report.breakdown.length === 0 ? (
                  <p className="text-sm text-muted">Belum ada pembayaran.</p>
                ) : (
                  report.breakdown.map((row) => (
                    <div
                      key={row.channelId}
                      className="flex justify-between gap-2"
                    >
                      <dt className="truncate text-muted">{row.channelName}</dt>
                      <dd className="shrink-0 text-right tabular-nums text-foreground">
                        {formatMoney(row.netAfterRefunds ?? row.net)}
                        {Number(row.refunded ?? 0) > 0 && (
                          <span className="block text-xs text-muted">
                            {formatMoney(row.net)} − retur{" "}
                            {formatMoney(row.refunded ?? "0")}
                          </span>
                        )}
                      </dd>
                    </div>
                  ))
                )}
              </dl>
            </div>

            <dl className="space-y-1 border-t border-border pt-3 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Saldo awal</dt>
                <dd className="tabular-nums text-foreground">
                  {formatMoney(report.shift.openingCash)}
                </dd>
              </div>
              {/*
                Shown BEFORE the net, and separately, because a cashier reading a
                drawer that holds less than the day's sales needs to see why. A
                netted figure with no line explaining it is one nobody trusts —
                and this is the shape of variance that looks like theft and is
                not.
              */}
              {report.refunds.count > 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted">
                    Retur tunai ({report.refunds.count})
                  </dt>
                  <dd className="tabular-nums text-danger">
                    −{formatMoney(report.refunds.cashRefunds)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-muted">Penjualan tunai bersih</dt>
                <dd className="tabular-nums text-foreground">
                  {formatMoney(report.totals.cashTakings)}
                </dd>
              </div>
              <div className="flex justify-between font-semibold">
                <dt className="text-foreground">Kas seharusnya</dt>
                <dd className="tabular-nums text-foreground">
                  {formatMoney(report.totals.expectedCash)}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
