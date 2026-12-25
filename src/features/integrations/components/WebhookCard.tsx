"use client";

import { useState } from "react";
import { KeyRound, Send, Trash2 } from "lucide-react";

import { Card, CheckRow, CheckRowGroup, ConfirmDialog, TextField } from "@/components";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { swalToast } from "@/lib/swal";
import { ApiError } from "@/services/api-error";
import { apiClientService } from "@/services/apiClient.service";
import type { ApiClient, WebhookEvent } from "@/types/integration";

import { formatDateTime, WEBHOOK_EVENTS } from "../labels";
import { WebhookSecretDialog } from "./WebhookSecretDialog";

interface Draft {
  url: string;
  events: WebhookEvent[];
  active: boolean;
}

const ALL_EVENTS = WEBHOOK_EVENTS.map((event) => event.value);

function draftOf(client: ApiClient): Draft {
  return client.webhook
    ? { url: client.webhook.url, events: client.webhook.events, active: client.webhook.active }
    : { url: "", events: ALL_EVENTS, active: true };
}

const sameEvents = (a: WebhookEvent[], b: WebhookEvent[]) =>
  a.length === b.length && a.every((event) => b.includes(event));

/** The first problem with the draft, per field. Empty when it can be saved. */
export function webhookDraftErrors(draft: Draft): Partial<Record<"url" | "events", string>> {
  const errors: Partial<Record<"url" | "events", string>> = {};
  const url = draft.url.trim();
  if (!url) errors.url = "Isi URL yang menerima kiriman.";
  else if (!/^https?:\/\/\S+$/i.test(url)) errors.url = "URL harus diawali https://";
  if (draft.events.length === 0) errors.events = "Pilih minimal satu event.";
  return errors;
}

function failure(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    const field = error.details?.[0]?.message;
    return field ?? error.reason ?? error.message;
  }
  return fallback;
}

/**
 * ONE KEY'S WEBHOOK (A6): where Buloo posts when a booking or a membership
 * changes. The secret is made on the first save and shown once.
 */
export function WebhookCard({
  client,
  mayManage,
  onChanged,
}: {
  client: ApiClient;
  mayManage: boolean;
  onChanged: (client: ApiClient) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(client));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"rotate" | "remove" | null>(null);
  const [touched, setTouched] = useState(false);

  const saved = draftOf(client);
  const errors = webhookDraftErrors(draft);
  const invalid = Object.keys(errors).length > 0;
  const dirty =
    draft.url.trim() !== saved.url || draft.active !== saved.active || !sameEvents(draft.events, saved.events);
  const configured = Boolean(client.webhook);
  const busy = saving || testing;

  async function save() {
    setTouched(true);
    if (invalid || busy) return;
    setSaving(true);
    try {
      const result = await apiClientService.setWebhook(client.id, {
        url: draft.url.trim(),
        events: draft.events,
        active: draft.active,
      });
      onChanged(result.client);
      setDraft(draftOf(result.client));
      if (result.secret) setSecret(result.secret);
      else swalToast("Webhook tersimpan");
    } catch (error) {
      swalToast(`Belum tersimpan. ${failure(error, "Coba lagi.")}`, "error", 6000);
    } finally {
      setSaving(false);
    }
  }

  async function sendTest() {
    setTesting(true);
    try {
      const result = await apiClientService.testWebhook(client.id);
      if (result.status === "delivered") {
        swalToast(`Tes terkirim — server tujuan menjawab ${result.lastStatus}`);
      } else {
        swalToast(`Tes gagal: ${result.lastError ?? "tidak ada jawaban"}`, "error", 6000);
      }
    } catch (error) {
      swalToast(`Tes tidak bisa dikirim. ${failure(error, "Coba lagi.")}`, "error", 6000);
    } finally {
      setTesting(false);
    }
  }

  async function rotate() {
    setSaving(true);
    try {
      const result = await apiClientService.rotateWebhookSecret(client.id);
      onChanged(result.client);
      setConfirming(null);
      setSecret(result.secret);
    } catch (error) {
      swalToast(`Secret belum dibuat ulang. ${failure(error, "Coba lagi.")}`, "error", 6000);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setSaving(true);
    try {
      const next = await apiClientService.removeWebhook(client.id);
      onChanged(next);
      setDraft(draftOf(next));
      setConfirming(null);
      swalToast("Webhook dihapus");
    } catch (error) {
      swalToast(`Webhook belum dihapus. ${failure(error, "Coba lagi.")}`, "error", 6000);
    } finally {
      setSaving(false);
    }
  }

  function toggleEvent(event: WebhookEvent, on: boolean) {
    setDraft({
      ...draft,
      events: on ? [...draft.events, event] : draft.events.filter((one) => one !== event),
    });
  }

  return (
    <Card
      title={client.name}
      description={
        configured
          ? `${client.keyDisplay} · secret dibuat ${formatDateTime(client.webhook?.secretCreatedAt)}`
          : `${client.keyDisplay} · webhook belum diatur`
      }
      action={
        mayManage && configured ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void sendTest()} disabled={busy || dirty}>
              <Send className="size-4" />
              {testing ? "Mengirim…" : "Kirim tes"}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setConfirming("rotate")} disabled={busy}>
              <KeyRound className="size-4" />
              Buat ulang secret
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming("remove")} disabled={busy}>
              <Trash2 className="size-4" />
              Hapus
            </Button>
          </div>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        <TextField
          label="URL penerima"
          inputMode="url"
          placeholder="https://api.pawship.id/webhooks/buloo"
          value={draft.url}
          disabled={!mayManage || busy}
          onChange={(event) => setDraft({ ...draft, url: event.target.value })}
          onBlur={() => setTouched(true)}
          error={touched ? errors.url : undefined}
          hint="Buloo mengirim POST berisi JSON ke alamat ini setiap kali ada perubahan."
        />

        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-foreground">Event yang dikirim</span>
          <CheckRowGroup>
            {WEBHOOK_EVENTS.map((event) => (
              <CheckRow
                key={event.value}
                label={event.label}
                description={event.description}
                checked={draft.events.includes(event.value)}
                disabled={!mayManage || busy}
                onCheckedChange={(on) => toggleEvent(event.value, on)}
              />
            ))}
          </CheckRowGroup>
          {touched && errors.events && <p className="text-sm font-semibold text-danger">{errors.events}</p>}
        </div>

        <label className="flex items-center justify-between gap-4">
          <span className="flex flex-col">
            <span className="text-sm font-medium text-foreground">Kirim webhook</span>
            <span className="text-sm text-muted">Matikan sementara tanpa menghapus URL dan secret.</span>
          </span>
          <Switch
            checked={draft.active}
            disabled={!mayManage || busy}
            onCheckedChange={(active) => setDraft({ ...draft, active })}
            aria-label="Kirim webhook"
          />
        </label>

        {mayManage && (dirty || !configured) && (
          <div className="flex justify-end gap-2">
            {configured && (
              <Button variant="secondary" onClick={() => setDraft(saved)} disabled={busy}>
                Batalkan
              </Button>
            )}
            <Button onClick={() => void save()} disabled={busy || (touched && invalid)}>
              {saving ? "Menyimpan…" : "Simpan webhook"}
            </Button>
          </div>
        )}
      </div>

      <WebhookSecretDialog
        secret={secret}
        clientName={client.name}
        onClose={() => setSecret(null)}
      />

      {confirming === "rotate" && (
        <ConfirmDialog
          title="Buat ulang secret"
          confirmLabel="Buat ulang secret"
          busy={saving}
          onConfirm={() => void rotate()}
          onCancel={() => setConfirming(null)}
        >
          Secret lama langsung tidak berlaku. Kiriman berikutnya ditandatangani dengan secret baru, jadi
          developer harus segera memasang secret baru di server penerima.
        </ConfirmDialog>
      )}
      {confirming === "remove" && (
        <ConfirmDialog
          title="Hapus webhook"
          confirmLabel="Hapus webhook"
          destructive
          busy={saving}
          onConfirm={() => void remove()}
          onCancel={() => setConfirming(null)}
        >
          Buloo berhenti mengirim ke <strong className="break-all">{client.webhook?.url}</strong>, dan
          secret-nya ikut dihapus. Kiriman yang masih menunggu akan gagal.
        </ConfirmDialog>
      )}
    </Card>
  );
}
