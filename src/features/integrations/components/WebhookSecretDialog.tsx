"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { Alert } from "@/components";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * The webhook signing secret, shown ONCE — after the first save of a webhook
 * and after "Buat ulang secret". The server never returns it again.
 */
export function WebhookSecretDialog({
  secret,
  clientName,
  onClose,
}: {
  secret: string | null;
  clientName: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Dialog
      open={secret !== null}
      onOpenChange={(open) => {
        if (!open) {
          setCopied(false);
          onClose();
        }
      }}
    >
      <DialogContent>
        <div className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Secret webhook</DialogTitle>
            <DialogDescription>
              Salin sekarang. Setelah jendela ini ditutup, secret ini tidak bisa dilihat lagi — kalau
              hilang, buat ulang secret.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted">{clientName}</span>
            <code className="block rounded-md border border-border bg-background p-3 text-sm break-all tabular-nums select-all">
              {secret}
            </code>
            <Button type="button" variant="secondary" onClick={() => void copy()}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? "Tersalin" : "Salin secret"}
            </Button>
          </div>

          <Alert variant="info">
            Developer memakai secret ini untuk memastikan kiriman benar dari Buloo: setiap kiriman
            membawa header <span className="tabular-nums">X-Buloo-Signature</span> (HMAC-SHA256 dari
            waktu + isi kiriman).
          </Alert>

          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                setCopied(false);
                onClose();
              }}
            >
              Sudah saya simpan
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
