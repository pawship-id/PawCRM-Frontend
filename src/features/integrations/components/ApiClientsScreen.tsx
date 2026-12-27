"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";

import { Alert, Card, ConfirmDialog, DataTable, type DataTableColumn } from "@/components";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/features/permissions";
import { SettingsPageHeader } from "@/features/settings/components/SettingsHeader";
import { swalToast } from "@/lib/swal";
import { ApiError } from "@/services/api-error";
import { apiClientService } from "@/services/apiClient.service";
import type { ApiClient } from "@/types/integration";

import { ENVIRONMENT_LABEL, formatDateTime, integrationBaseUrl } from "../labels";
import { AppBookingSettingsCard } from "./AppBookingSettingsCard";
import { CreateApiKeyDialog } from "./CreateApiKeyDialog";
import { IntegrationTabs } from "./IntegrationTabs";

/**
 * PENGATURAN › INTEGRASI (A2, 23 Dec 2026) — the tenant's API keys.
 *
 * A key lets another system (the Pawship customer app) read and write this
 * shop's customers, pets and bookings server-to-server. It is shown once, at
 * creation; here it is only ever its prefix. Revoking is immediate and final —
 * a revoked key stays listed so the log can still name it.
 */
export function ApiClientsScreen() {
  const { can } = usePermissions();
  const mayManage = can("apiClients", "manage");
  const [clients, setClients] = useState<ApiClient[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiClient | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setClients(await apiClientService.list());
    } catch {
      setError("Daftar API key tidak bisa dimuat. Coba lagi.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function revoke(client: ApiClient) {
    setBusy(true);
    try {
      await apiClientService.revoke(client.id);
      setRevoking(null);
      swalToast(`API key ${client.name} dicabut.`);
      await load();
    } catch (err) {
      swalToast(err instanceof ApiError ? err.message : "Gagal mencabut. Coba lagi.", "error", 6000);
    } finally {
      setBusy(false);
    }
  }

  const columns: DataTableColumn<ApiClient>[] = [
    {
      id: "name",
      header: "Nama",
      cell: (client) => (
        <div className="flex flex-col">
          <span className="font-semibold text-foreground">{client.name}</span>
          <span className="text-xs text-muted tabular-nums">{client.keyDisplay}</span>
        </div>
      ),
    },
    {
      id: "environment",
      header: "Lingkungan",
      cell: (client) => (
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            client.environment === "live" ? "bg-tint-info text-info" : "bg-tint-neutral text-muted"
          }`}
        >
          {ENVIRONMENT_LABEL[client.environment]}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (client) => (
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            client.status === "active" ? "bg-tint-success text-success" : "bg-tint-danger text-danger"
          }`}
        >
          {client.status === "active" ? "Aktif" : "Dicabut"}
        </span>
      ),
    },
    {
      id: "created",
      header: "Dibuat",
      cell: (client) => (
        <div className="flex flex-col">
          <span className="tabular-nums">{formatDateTime(client.createdAt)}</span>
          {client.createdByName && <span className="text-xs text-muted">oleh {client.createdByName}</span>}
        </div>
      ),
    },
    {
      id: "lastUsed",
      header: "Terakhir dipakai",
      cell: (client) =>
        client.lastUsedAt ? (
          <div className="flex flex-col">
            <span className="tabular-nums">{formatDateTime(client.lastUsedAt)}</span>
            {client.lastUsedIp && <span className="text-xs text-muted tabular-nums">{client.lastUsedIp}</span>}
          </div>
        ) : (
          <span className="text-muted">Belum pernah</span>
        ),
    },
  ];

  if (mayManage) {
    columns.push({
      id: "actions",
      header: "",
      align: "right",
      cell: (client) =>
        client.status === "active" ? (
          <Button type="button" variant="secondary" size="sm" onClick={() => setRevoking(client)}>
            Cabut
          </Button>
        ) : (
          <span className="text-xs text-muted tabular-nums">{formatDateTime(client.revokedAt)}</span>
        ),
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <SettingsPageHeader
        tab="sistem"
        title="Integrasi"
        description="API key untuk sistem lain yang tersambung ke Buloo, mis. app customer. Sistem itu bisa membaca dan membuat data pelanggan, hewan, dan booking toko ini."
        action={
          mayManage ? (
            <Button type="button" onClick={() => setCreating(true)}>
              <Plus className="size-4" />
              Buat API key
            </Button>
          ) : undefined
        }
      />

      <IntegrationTabs />

      <Card title="Alamat API" description="Berikan ke developer bersama key-nya.">
        <code className="block rounded-md border border-border bg-background p-3 text-sm break-all tabular-nums select-all">
          {integrationBaseUrl()}
        </code>
        <p className="mt-2 text-sm text-muted">
          Key dikirim di header <span className="tabular-nums">Authorization: Bearer &lt;key&gt;</span>, dan hanya
          dari server — permintaan dari browser ditolak. Tes koneksi: <span className="tabular-nums">GET /ping</span>.
        </p>
      </Card>

      {error && <Alert variant="error">{error}</Alert>}

      <DataTable
        columns={columns}
        rows={clients ?? []}
        rowKey={(client) => client.id}
        loading={clients === null && !error}
        loadingLabel="Memuat API key…"
        rowClassName={(client) => client.status === "revoked" && "opacity-60"}
        empty={
          <p className="py-6 text-center text-sm text-muted">
            Belum ada API key.{mayManage ? " Buat yang pertama →" : ""}
          </p>
        }
      />

      <AppBookingSettingsCard />

      <CreateApiKeyDialog open={creating} onOpenChange={setCreating} onCreated={() => void load()} />

      {revoking && (
        <ConfirmDialog
          title="Cabut API key"
          confirmLabel="Cabut API key"
          destructive
          busy={busy}
          onConfirm={() => void revoke(revoking)}
          onCancel={() => setRevoking(null)}
        >
          Cabut <strong>{revoking.name}</strong> ({revoking.keyDisplay})? Sistem yang
          memakainya langsung tidak bisa tersambung lagi. Ini tidak bisa dibatalkan —
          kalau masih dibutuhkan, buat key baru dan kirim ke developer.
        </ConfirmDialog>
      )}
    </div>
  );
}
