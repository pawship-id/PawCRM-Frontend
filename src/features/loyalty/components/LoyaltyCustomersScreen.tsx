"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import {
  Alert,
  Card,
  DataTable,
  DEFAULT_PAGE_SIZE,
  FilterBar,
  FilterSearch,
  ListFooter,
  type DataTableColumn,
  type SortOptions,
} from "@/components";
import { useDebouncedQuery } from "@/hooks/useDebouncedQuery";
import { usePersistentState } from "@/hooks/usePersistentState";
import { ApiError } from "@/services/api-error";
import { loyaltyService } from "@/services/loyalty.service";
import type { PageResult } from "@/types/api";
import type { LoyaltyCustomerRow, LoyaltyCustomerSort } from "@/types/loyalty";

import { formatMonth, formatPoints } from "../labels";

interface Query {
  page: number;
  limit: number;
  search: string;
  sort: LoyaltyCustomerSort;
}

const DEFAULT_QUERY: Query = { page: 1, limit: DEFAULT_PAGE_SIZE, search: "", sort: "balanceDesc" };
const EMPTY_PAGE: PageResult<never>["pagination"] = { page: 1, limit: DEFAULT_PAGE_SIZE, total: 0, totalPages: 0 };

const SORT_OPTIONS: SortOptions<LoyaltyCustomerSort> = {
  name: { asc: "nameAsc", desc: "nameDesc", first: "asc" },
  balance: { asc: "balanceAsc", desc: "balanceDesc", first: "desc" },
};

/**
 * PROMOSI › LOYALTI › POIN PELANGGAN (B1, 25 Dec 2026) — every customer with
 * their points, biggest balance first. A row opens the customer's profile,
 * where the ledger and Koreksi poin live.
 */
export function LoyaltyCustomersScreen() {
  const router = useRouter();
  const [query, setQueryState] = usePersistentState<Query>("loyalty.customers", DEFAULT_QUERY);
  const settled = useDebouncedQuery(query);
  const [rows, setRows] = useState<LoyaltyCustomerRow[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [month, setMonth] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const setQuery = useCallback(
    (patch: Partial<Query>) => setQueryState((current) => ({ ...current, ...patch, page: patch.page ?? 1 })),
    [setQueryState],
  );

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    loyaltyService
      .listCustomers({ ...settled, search: settled.search || undefined })
      .then((result) => {
        if (!active) return;
        setRows(result.items);
        setPagination(result.pagination);
        setMonth(result.period?.month ?? null);
      })
      .catch((err) => {
        if (!active) return;
        setRows([]);
        setError(err instanceof ApiError ? err.fullMessage : "Poin pelanggan tidak bisa dimuat. Coba lagi.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [settled]);

  const monthLabel = month ? formatMonth(month) : "bulan ini";

  const columns: DataTableColumn<LoyaltyCustomerRow>[] = [
    {
      id: "name",
      header: "Pelanggan",
      cell: (row) => (
        <div className="flex flex-col">
          <span className="font-medium text-foreground">{row.name}</span>
          <span className="text-xs text-muted tabular-nums">
            {[row.code, row.phone].filter(Boolean).join(" · ") || "—"}
          </span>
        </div>
      ),
    },
    {
      id: "balance",
      header: "Saldo poin",
      align: "right",
      cellClassName: (row) => `tabular-nums font-semibold ${row.balance < 0 ? "text-danger" : ""}`,
      cell: (row) => formatPoints(row.balance),
    },
    {
      id: "month",
      header: `Didapat ${monthLabel}`,
      align: "right",
      cellClassName: "tabular-nums",
      cell: (row) => formatPoints(row.earnedThisMonth),
    },
    {
      id: "year",
      header: "Didapat tahun ini",
      align: "right",
      cellClassName: "tabular-nums",
      cell: (row) => formatPoints(row.earnedThisYear),
    },
    {
      id: "lifetime",
      header: "Total didapat",
      align: "right",
      cellClassName: "tabular-nums text-muted",
      cell: (row) => formatPoints(row.earnedLifetime),
    },
  ];

  return (
    <Card>
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-bold text-foreground">Poin pelanggan</h2>
        <FilterBar
          searchPlacement="leading"
          search={
            <FilterSearch
              value={query.search}
              onChange={(search) => setQuery({ search })}
              placeholder="Cari kode, nama, atau nomor HP…"
              ariaLabel="Cari pelanggan"
            />
          }
        />

        {error && <Alert variant="error">{error}</Alert>}

        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => row.customerId}
          sort={{ value: query.sort, options: SORT_OPTIONS, onChange: (sort) => setQuery({ sort }) }}
          loading={loading}
          loadingLabel="Memuat poin pelanggan…"
          onRowClick={(row) => router.push(`/dashboard/customers/${row.customerId}`)}
          empty={
            <p className="py-6 text-center text-sm text-muted">
              {query.search
                ? "Tidak ada pelanggan yang cocok dengan pencarian ini."
                : "Belum ada pelanggan. Tambahkan pelanggan dulu di menu Pelanggan."}
            </p>
          }
        />
        <ListFooter
          page={pagination.page}
          pageSize={query.limit}
          totalPages={pagination.totalPages}
          total={pagination.total}
          unit="pelanggan"
          onPageChange={(page) => setQuery({ page })}
          onPageSizeChange={(limit) => setQuery({ limit, page: 1 })}
        />
      </div>
    </Card>
  );
}
