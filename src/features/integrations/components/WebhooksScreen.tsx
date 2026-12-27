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
import { usePermissions } from "@/features/permissions";
import { SettingsPageHeader } from "@/features/settings/components/SettingsHeader";
import { swalToast } from "@/lib/swal";
import { ApiError } from "@/services/api-error";
import { apiClientService } from "@/services/apiClient.service";
import type { PageResult } from "@/types/api";
import type { ApiClient, WebhookDelivery, WebhookDeliveryStatus } from "@/types/integration";

import { DELIVERY_STATUS, formatDateTime, webhookEventLabel } from "../labels";
import { IntegrationTabs } from "./IntegrationTabs";
import { WebhookCard } from "./WebhookCard";

interface DeliveriesQuery {
  page: number;
  limit: number;
  apiClientId: string;
  status: WebhookDeliveryStatus | "";
}

const DEFAULT_QUERY: DeliveriesQuery = { page: 1, limit: DEFAULT_PAGE_SIZE, apiClientId: "", status: "" };
const EMPTY_PAGE: PageResult<WebhookDelivery>["pagination"] = {
  page: 1,
  limit: DEFAULT_PAGE_SIZE,
  total: 0,
  totalPages: 0,
};

const STATUS_OPTIONS = withAll<WebhookDeliveryStatus | "">(
  (Object.keys(DELIVERY_STATUS) as WebhookDeliveryStatus[]).map((status) => ({
    value: status,
    label: DELIVERY_STATUS[status].label,
  })),
  "Semua status",
);

/**
 * PENGATURAN › INTEGRASI › WEBHOOK (A6, 24 Dec 2026) — where Buloo tells a
 * connected system that something changed, so the Pawship app can show
 * "Confirmed ✓" without asking every minute.
 *
 * One webhook per active key, then every delivery of the last 30 days with its
 * outcome. A failed post is retried 1 m, 5 m, 30 m, 2 h and 12 h later;
 * "Kirim ulang" sends the same event again at once.
 */
export function WebhooksScreen() {
  const { can } = usePermissions();
  const mayManage = can("apiClients", "manage");
  const [clients, setClients] = useState<ApiClient[] | null>(null);
  const [clientsError, setClientsError] = useState<string | null>(null);
  const [query, setQueryState] = useState<DeliveriesQuery>(DEFAULT_QUERY);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [pagination, setPagination] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [resending, setResending] = useState<string | null>(null);

  const setQuery = useCallback((patch: Partial<DeliveriesQuery>) => {
    setQueryState((current) => ({ ...current, ...patch, page: patch.page ?? 1 }));
  }, []);

  useEffect(() => {
    apiClientService.list().then(
      (rows) => setClients(rows),
      () => setClientsError("Daftar API key tidak bisa dimuat. Coba lagi."),
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    apiClientService
      .webhookDeliveries({
        page: query.page,
        limit: query.limit,
        apiClientId: query.apiClientId || undefined,
        status: query.status || undefined,
      })
      .then(
        (result) => {
          if (cancelled) return;
          setDeliveries(result.items);
          setPagination(result.pagination);
        },
        () => {
          if (!cancelled) setError("Riwayat pengiriman tidak bisa dimuat. Coba lagi.");
        },
      )
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query, nonce]);

  const active = (clients ?? []).filter((client) => client.status === "active");
  const nameOf = (id: string) => clients?.find((client) => client.id === id)?.name ?? "Key dicabut";

  function replaceClient(next: ApiClient) {
    setClients((current) => (current ?? []).map((client) => (client.id === next.id ? next : client)));
    setNonce((n) => n + 1);
  }

  async function resend(delivery: WebhookDelivery) {
    setResending(delivery.id);
    try {
      const result = await apiClientService.redeliverWebhook(delivery.id);
      if (result.status === "delivered") swalToast("Terkirim ulang");
      else swalToast(`Masih gagal: ${result.lastError ?? "tidak ada jawaban"}`, "error", 6000);
      setNonce((n) => n + 1);
    } catch (err) {
      swalToast(
        `Tidak bisa dikirim ulang. ${err instanceof ApiError ? (err.reason ?? err.message) : "Coba lagi."}`,
        "error",
        6000,
      );
    } finally {
      setResending(null);
    }
  }

  const columns: DataTableColumn<WebhookDelivery>[] = [
    {
      id: "time",
      header: "Waktu",
      cellClassName: "tabular-nums whitespace-nowrap",
      cell: (row) => formatDateTime(row.createdAt),
    },
    {
      id: "event",
      header: "Event",
      cell: (row) => (
        <div className="flex flex-col">
          <span>{webhookEventLabel(row.type)}</span>
          <span className="text-xs text-muted tabular-nums break-all">{row.eventId}</span>
        </div>
      ),
    },
    {
      id: "client",
      header: "API key",
      cell: (row) => nameOf(row.apiClientId),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <div className="flex flex-col items-start gap-1">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${DELIVERY_STATUS[row.status].className}`}>
            {DELIVERY_STATUS[row.status].label}
            {row.lastStatus !== null && <span className="tabular-nums"> · {row.lastStatus}</span>}
          </span>
          {row.status !== "delivered" && row.lastError && (
            <span className="text-xs text-muted">{row.lastError}</span>
          )}
          {row.nextAttemptAt && (
            <span className="text-xs text-muted tabular-nums">Coba lagi {formatDateTime(row.nextAttemptAt)}</span>
          )}
        </div>
      ),
    },
    {
      id: "attempts",
      header: "Percobaan",
      align: "right",
      cellClassName: "tabular-nums",
      cell: (row) => row.attempts,
    },
  ];

  if (mayManage) {
    columns.push({
      id: "actions",
      header: "",
      align: "right",
      cell: (row) =>
        row.status === "delivered" || row.status === "failed" || row.status === "pending" ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={resending !== null}
            onClick={() => void resend(row)}
          >
            {resending === row.id ? "Mengirim…" : "Kirim ulang"}
          </Button>
        ) : null,
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <SettingsPageHeader
        tab="sistem"
        title="Integrasi"
        description="Webhook memberi tahu sistem yang tersambung saat booking atau membership berubah, mis. supaya app customer langsung menampilkan Confirmed."
      />

      <IntegrationTabs />

      {clientsError && <Alert variant="error">{clientsError}</Alert>}
      {clients !== null && active.length === 0 && (
        <Alert variant="info">Belum ada API key aktif. Buat API key dulu di tab API key, lalu atur webhook-nya di sini.</Alert>
      )}
      {active.map((client) => (
        <WebhookCard key={client.id} client={client} mayManage={mayManage} onChanged={replaceClient} />
      ))}

      <section className="flex flex-col gap-4" aria-labelledby="webhook-deliveries-heading">
        <h2 id="webhook-deliveries-heading" className="text-lg font-bold">
          Riwayat pengiriman
        </h2>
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
              (clients ?? []).map((client) => ({ value: client.id, label: client.name })),
              "Semua key",
            )}
            onChange={(apiClientId) => setQuery({ apiClientId })}
          />
          <FilterSelect
            label="Status"
            value={query.status}
            options={STATUS_OPTIONS}
            onChange={(status) => setQuery({ status })}
          />
        </FilterBar>

        {error && <Alert variant="error">{error}</Alert>}

        <DataTable
          columns={columns}
          rows={deliveries}
          rowKey={(row) => row.id}
          loading={loading}
          loadingLabel="Memuat riwayat…"
          empty={
            <p className="py-6 text-center text-sm text-muted">
              Belum ada kiriman. Atur webhook di atas lalu tekan Kirim tes.
            </p>
          }
        />
        <ListFooter
          page={pagination.page}
          pageSize={query.limit}
          totalPages={pagination.totalPages}
          total={pagination.total}
          unit="kiriman"
          onPageChange={(page) => setQuery({ page })}
          onPageSizeChange={(limit) => setQuery({ limit, page: 1 })}
        />
      </section>
    </div>
  );
}
