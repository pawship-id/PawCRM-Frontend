"use client";

import { useCallback, useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";

import {
  Alert,
  DataTable,
  DEFAULT_PAGE_SIZE,
  FilterBar,
  FilterSelect,
  ListFooter,
  withAll,
  type DataTableColumn,
} from "@/components";
import { Button } from "@/components/ui/button";
import { SettingsPageHeader } from "@/features/settings/components/SettingsHeader";
import { apiClientService } from "@/services/apiClient.service";
import type { PageResult } from "@/types/api";
import type { ApiClient, ApiLogOutcome, ApiRequestLog } from "@/types/integration";

import { codeLabel, formatDateTime } from "../labels";
import { IntegrationTabs } from "./IntegrationTabs";

interface LogsQuery {
  page: number;
  limit: number;
  apiClientId: string;
  outcome: ApiLogOutcome | "";
}

const DEFAULT_QUERY: LogsQuery = { page: 1, limit: DEFAULT_PAGE_SIZE, apiClientId: "", outcome: "" };
const EMPTY_PAGE: PageResult<ApiRequestLog>["pagination"] = {
  page: 1,
  limit: DEFAULT_PAGE_SIZE,
  total: 0,
  totalPages: 0,
};

const OUTCOME_OPTIONS = withAll<ApiLogOutcome | "">(
  [
    { value: "ok", label: "Berhasil" },
    { value: "error", label: "Gagal" },
  ],
  "Semua hasil",
);

/**
 * PENGATURAN › INTEGRASI › LOG PERMINTAAN — every call the connected systems
 * made in the last 30 days (the server deletes older rows). No request body is
 * ever stored, so this answers "did the app reach Buloo, and what did Buloo
 * say", nothing more. The Request ID is what a developer quotes back.
 */
export function ApiLogsScreen() {
  const [query, setQueryState] = useState<LogsQuery>(DEFAULT_QUERY);
  const [logs, setLogs] = useState<ApiRequestLog[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [clients, setClients] = useState<ApiClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const setQuery = useCallback((patch: Partial<LogsQuery>) => {
    setQueryState((current) => ({ ...current, ...patch, page: patch.page ?? 1 }));
  }, []);

  useEffect(() => {
    apiClientService.list().then(setClients, () => setClients([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    apiClientService
      .logs({
        page: query.page,
        limit: query.limit,
        apiClientId: query.apiClientId || undefined,
        outcome: query.outcome || undefined,
      })
      .then(
        (result) => {
          if (cancelled) return;
          setLogs(result.items);
          setPagination(result.pagination);
        },
        () => {
          if (!cancelled) setError("Log tidak bisa dimuat. Coba lagi.");
        },
      )
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query, nonce]);

  const columns: DataTableColumn<ApiRequestLog>[] = [
    {
      id: "time",
      header: "Waktu",
      cellClassName: "tabular-nums whitespace-nowrap",
      cell: (log) => formatDateTime(log.createdAt),
    },
    {
      id: "client",
      header: "API key",
      cell: (log) =>
        log.apiClient ? (
          <div className="flex flex-col">
            <span>{log.apiClient.name}</span>
            <span className="text-xs text-muted tabular-nums">{log.apiClient.keyDisplay}</span>
          </div>
        ) : (
          <span className="text-muted">Tidak dikenal</span>
        ),
    },
    {
      id: "endpoint",
      header: "Permintaan",
      cell: (log) => (
        <span className="tabular-nums break-all">
          <span className="font-semibold">{log.method}</span> {log.path}
        </span>
      ),
    },
    {
      id: "status",
      header: "Hasil",
      cell: (log) => {
        const ok = log.status < 400;
        return (
          <div className="flex flex-col items-start gap-1">
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
                ok ? "bg-tint-success text-success" : "bg-tint-danger text-danger"
              }`}
            >
              {ok ? "Berhasil" : "Gagal"} · {log.status}
            </span>
            {codeLabel(log.code) && <span className="text-xs text-muted">{codeLabel(log.code)}</span>}
            {log.idempotentReplay && <span className="text-xs text-muted">Jawaban ulang (dobel kirim)</span>}
          </div>
        );
      },
    },
    {
      id: "duration",
      header: "Durasi",
      align: "right",
      cellClassName: "tabular-nums",
      cell: (log) => (log.durationMs == null ? "—" : `${log.durationMs} ms`),
    },
    {
      id: "requestId",
      header: "Request ID",
      cellClassName: "text-xs text-muted tabular-nums break-all",
      cell: (log) => log.requestId ?? "—",
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <SettingsPageHeader
        tab="sistem"
        title="Integrasi"
        description="Permintaan dari sistem yang tersambung selama 30 hari terakhir. Isi data tidak disimpan di sini."
      />

      <IntegrationTabs />

      <FilterBar
        actions={
          <Button variant="secondary" onClick={() => setNonce((n) => n + 1)}>
            <RotateCcw className="size-4" />
            Muat ulang
          </Button>
        }
      >
        <FilterSelect
          label="API key"
          value={query.apiClientId}
          options={withAll(
            clients.map((client) => ({ value: client.id, label: client.name })),
            "Semua key",
          )}
          onChange={(apiClientId) => setQuery({ apiClientId })}
        />
        <FilterSelect
          label="Hasil"
          value={query.outcome}
          options={OUTCOME_OPTIONS}
          onChange={(outcome) => setQuery({ outcome })}
        />
      </FilterBar>

      {error && <Alert variant="error">{error}</Alert>}

      <DataTable
        columns={columns}
        rows={logs}
        rowKey={(log) => log.id}
        loading={loading}
        loadingLabel="Memuat log…"
        empty={
          <p className="py-6 text-center text-sm text-muted">
            Belum ada permintaan masuk. Setelah developer mencoba GET /ping, catatannya muncul di sini.
          </p>
        }
      />
      <ListFooter
        page={pagination.page}
        pageSize={query.limit}
        totalPages={pagination.totalPages}
        total={pagination.total}
        unit="permintaan"
        onPageChange={(page) => setQuery({ page })}
        onPageSizeChange={(limit) => setQuery({ limit, page: 1 })}
      />
    </div>
  );
}
