"use client";

import { useState } from "react";
import { Send, Trash2 } from "lucide-react";

import { Alert, Spinner } from "@/components";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/services/api-error";
import { posService } from "@/services/pos.service";
import { formatMoney } from "@/utils/decimal";
import type { PosTransaction } from "@/types/api";

/**
 * ─── KERANJANG BELUM SELESAI, IN TUTUP KASIR (4 December 2026) ──────────────
 *
 * A basket left behind by a closed shift showed in nobody's Keranjang
 * Tersimpan, and any booking it had pulled stayed "di keranjang" with nobody
 * able to say where. The server now refuses to close a shift while one is
 * left; this lists them and settles each in place:
 *
 *   · Titipkan ke cabang — parked and synced, so the next shift at this branch
 *     finds it in Keranjang Tersimpan and can carry on
 *   · Buang — thrown away; drafts it raised go with it, pulled bookings are
 *     released
 *
 * Paying one is done at the till: close this dialog, open the basket, pay.
 */
export function PosUnfinishedCarts({
  carts,
  onSettled,
  readOnly = false,
}: {
  carts: PosTransaction[];
  /** One basket is no longer stranded — the caller drops it from the list. */
  onSettled: (cartId: string) => void;
  /**
   * Closing from Pengaturan › Shift kasir (20 December 2026): the server only
   * lets a basket be parked or thrown away by a caller with an open shift at
   * that branch, so there the list only says which baskets are in the way.
   */
  readOnly?: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(cartId: string, act: () => Promise<unknown>, fallback: string) {
    setBusy(cartId);
    setError(null);

    try {
      await act();
      setDiscarding(null);
      onSettled(cartId);
    } catch (err) {
      setError(err instanceof ApiError ? err.fullMessage : fallback);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      aria-labelledby="unfinished-carts-title"
      className="space-y-3 rounded-lg border border-border bg-tint-warning p-3"
    >
      <div>
        <h3 id="unfinished-carts-title" className="text-base font-bold text-foreground">
          {carts.length} keranjang belum selesai
        </h3>
        <p className="mt-1 text-sm text-foreground">
          {readOnly
            ? "Shift belum bisa ditutup. Keranjang ini harus dibayar, dititipkan ke cabang, atau dibuang dulu dari layar kasir oleh kasir pemilik shift."
            : "Kasir belum bisa ditutup. Bayar keranjangnya dulu, atau pilih salah satu di bawah. Kalau ditinggal, keranjang ini tidak bisa dibuka shift berikutnya dan booking di dalamnya tertahan."}
        </p>
      </div>

      <ul className="space-y-2">
        {carts.map((cart) => {
          const label = cart.cartNumber ? `Keranjang ${cart.cartNumber}` : "Keranjang";
          const who = cart.heldLabel ?? cart.customer?.name ?? null;
          const working = busy === cart._id;

          return (
            <li key={cart._id} className="rounded-lg border border-border bg-surface p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <p className="font-semibold tabular-nums">
                  {label}
                  {who && who !== label ? ` · ${who}` : ""}
                </p>
                <p className="tabular-nums">{formatMoney(cart.runningTotals.net)}</p>
              </div>
              <p className="mt-0.5 text-sm text-muted">
                {cart.status === "active" ? "Sedang dibuka di layar" : "Disimpan"} ·{" "}
                {cart.items.length} baris
                {cart.items.some((item) => item.bookingId) ? " · ada booking" : ""}
              </p>

              {readOnly ? null : discarding === cart._id ? (
                <div className="mt-2 space-y-2">
                  <p className="text-sm text-foreground">
                    Buang {label}? Isinya hilang dan booking di dalamnya dilepas.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={working}
                      onClick={() => setDiscarding(null)}
                    >
                      Batal
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={working}
                      onClick={() =>
                        void run(
                          cart._id,
                          () => posService.discardCart(cart._id),
                          "Keranjang gagal dibuang. Coba lagi.",
                        )
                      }
                    >
                      {working && <Spinner />}
                      Buang keranjang
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy !== null}
                    onClick={() =>
                      void run(
                        cart._id,
                        () =>
                          posService.updateCart(cart._id, { status: "held", syncOnline: true }),
                        "Keranjang gagal dititipkan. Coba lagi.",
                      )
                    }
                  >
                    {working ? <Spinner /> : <Send className="size-4" aria-hidden />}
                    Titipkan ke cabang
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() => setDiscarding(cart._id)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                    Buang
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {error && <Alert variant="error">{error}</Alert>}
    </section>
  );
}
