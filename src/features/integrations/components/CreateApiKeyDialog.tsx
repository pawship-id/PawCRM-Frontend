"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { Alert, SelectField, TextField } from "@/components";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError } from "@/services/api-error";
import { apiClientService } from "@/services/apiClient.service";
import type { ApiClientEnvironment, CreatedApiClient } from "@/types/integration";

import { ENVIRONMENT_OPTIONS } from "../labels";

const NAME_MAX_LENGTH = 80;

/**
 * Buat API key. Two steps in one dialog: the form, then the key — shown ONCE,
 * with a copy button. Closing the second step is the last chance to copy it;
 * the server keeps only a hash.
 */
export function CreateApiKeyDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [environment, setEnvironment] = useState<ApiClientEnvironment>("live");
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<CreatedApiClient | null>(null);
  const [copied, setCopied] = useState(false);

  function reset() {
    setName("");
    setEnvironment("live");
    setNameError(null);
    setFormError(null);
    setCreated(null);
    setCopied(false);
  }

  function handleOpenChange(next: boolean) {
    if (saving) return;
    if (!next) reset();
    onOpenChange(next);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError("Nama key wajib diisi, mis. App customer Pawship.");
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const result = await apiClientService.create({ name: trimmed, environment });
      setCreated(result);
      onCreated();
    } catch (error) {
      setFormError(
        error instanceof ApiError ? (error.reason ?? error.message) : "Terjadi kesalahan. Coba lagi.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function copyKey() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.key);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        {created ? (
          <div className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>API key sudah dibuat</DialogTitle>
              <DialogDescription>
                Salin sekarang. Setelah jendela ini ditutup, key ini tidak bisa
                dilihat lagi — kalau hilang, cabut lalu buat yang baru.
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-muted">{created.client.name}</span>
              <code className="block rounded-md border border-border bg-background p-3 text-sm break-all tabular-nums select-all">
                {created.key}
              </code>
              <Button type="button" variant="secondary" onClick={() => void copyKey()}>
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? "Tersalin" : "Salin key"}
              </Button>
            </div>

            <Alert variant="warning">
              Kirim key ini ke developer lewat jalur yang aman (bukan grup chat).
              Siapa pun yang memegangnya bisa membaca dan membuat data pelanggan,
              hewan, dan booking toko ini.
            </Alert>

            <DialogFooter>
              <Button type="button" onClick={() => handleOpenChange(false)}>
                Sudah saya simpan
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Buat API key</DialogTitle>
              <DialogDescription>
                Satu key untuk satu sistem yang tersambung, mis. app customer.
              </DialogDescription>
            </DialogHeader>

            {formError && <Alert variant="error">{formError}</Alert>}

            <TextField
              label="Nama key"
              name="api-key-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameError(null);
              }}
              error={nameError ?? undefined}
              placeholder="mis. App customer Pawship"
              maxLength={NAME_MAX_LENGTH}
              autoFocus
              disabled={saving}
              required
            />

            <SelectField
              label="Lingkungan"
              value={environment}
              onChange={(value) => setEnvironment(value as ApiClientEnvironment)}
              options={ENVIRONMENT_OPTIONS}
              disabled={saving}
              hint="Pakai Test selama developer masih mencoba; buat key Live saat app sudah siap dipakai pelanggan."
            />

            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => handleOpenChange(false)} disabled={saving}>
                Batal
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Membuat…" : "Buat API key"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
