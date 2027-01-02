"use client";

import { useEffect, useState } from "react";

import {
  Alert,
  DataTable,
  DEFAULT_PAGE_SIZE,
  ListFooter,
  Spinner,
  StatTile,
  type DataTableColumn,
} from "@/components";
import { Button } from "@/components/ui/button";
import { Can } from "@/features/permissions";
import { ApiError } from "@/services/api-error";
import { loyaltyService } from "@/services/loyalty.service";
import type { PageResult } from "@/types/api";
import type { LoyaltyEntry, LoyaltySummary } from "@/types/loyalty";

import {
  CREATED_BY_FALLBACK,
  formatDateTime,
  formatMonth,
  formatPoints,
  formatRupiah,
  formatSignedPoints,
} from "../labels";
import { AdjustPointsDialog } from "./AdjustPointsDialog";

const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const EMPTY_PAGE: PageResult<never>["pagination"] = { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 };

/**
 * POIN, on the customer's profile (Loyalti B1) — the balance, what was earned
 * this month and year, the ledger, and Koreksi poin for whoever may adjust.
 */
export function CustomerLoyaltySection({ customerId, customerName }: { customerId: string; customerName: string }) {
  const [summary, setSummary] = useState<LoyaltySummary | null>(null);
  const [entries, setEntries] = useState<LoyaltyEntry[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    Promise.all([loyaltyService.summary(customerId), loyaltyService.entries(customerId, { page, limit })])
      .then(([nextSummary, entryPage]) => {
        if (!active) return;
        setSummary(nextSummary);
        setEntries(entryPage.items);
        setPagination(entryPage.pagination);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : "Poin pelanggan ini tidak bisa dimuat.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [customerId, page, limit, nonce]);

  if (loading && !summary) {
    return (
      <div className="flex items-center gap-2 py-3 text-sm text-muted">
        <Spinner /> Memuat poin…
      </div>
    );
  }

  if (error || !summary) return <Alert variant="error">{error ?? "Poin pelanggan ini tidak bisa dimuat."}</Alert>;

  const columns: DataTableColumn<LoyaltyEntry>[] = [
    {
      id: "at",
      header: "Waktu",
      cellClassName: "tabular-nums whitespace-nowrap",
      cell: (row) => formatDateTime(row.occurredAt),
    },
    {
      id: "label",
      header: "Keterangan",
      cell: (row) => (
        <div className="flex flex-col">
          <span>{row.label}</span>
          {row.note && <span className="text-xs text-muted">{row.note}</span>}
        </div>
      ),
    },
    {
      id: "by",
      header: "Oleh",
      cellClassName: "text-muted",
      cell: (row) => row.createdBy.name ?? CREATED_BY_FALLBACK[row.createdBy.kind] ?? "—",
    },
    {
      id: "points",
      header: "Poin",
      align: "right",
      cellClassName: (row) => `tabular-nums font-semibold ${row.points < 0 ? "text-danger" : "text-success"}`,
      cell: (row) => formatSignedPoints(row.points),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {!summary.enabled && (
        <Alert variant="info">
          Program loyalti belum aktif. Saldo tetap tersimpan, dan koreksi poin tetap bisa dicatat.
        </Alert>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile
          label="Saldo poin"
          value={formatPoints(summary.balance)}
          caption={summary.balance > 0 ? `Senilai ${formatRupiah(summary.balanceValue)}` : undefined}
          tone={summary.balance < 0 ? "danger" : "plain"}
        />
        <StatTile label={`Didapat ${formatMonth(summary.period.month)}`} value={formatPoints(summary.earnedThisMonth)} />
        <StatTile label={`Didapat ${summary.period.year}`} value={formatPoints(summary.earnedThisYear)} />
      </div>

      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-semibold text-foreground">Riwayat poin</h4>
        <Can feature="loyaltyPoints" action="adjust">
          <Button variant="secondary" size="sm" onClick={() => setAdjusting(true)}>
            Koreksi poin
          </Button>
        </Can>
      </div>

      <DataTable
        columns={columns}
        rows={entries}
        rowKey={(row) => row.id}
        loading={loading}
        loadingLabel="Memuat riwayat…"
        empty={<p className="py-6 text-center text-sm text-muted">Belum ada poin masuk atau keluar.</p>}
      />
      <ListFooter
        page={pagination.page}
        pageSize={limit}
        totalPages={pagination.totalPages}
        total={pagination.total}
        unit="catatan"
        onPageChange={setPage}
        onPageSizeChange={(next) => {
          setLimit(next);
          setPage(1);
        }}
      />

      <AdjustPointsDialog
        open={adjusting}
        onOpenChange={setAdjusting}
        customerId={customerId}
        customerName={customerName}
        balance={summary.balance}
        onDone={(next) => {
          setSummary(next);
          setPage(1);
          setNonce((n) => n + 1);
        }}
      />
    </div>
  );
}
