"use client";

import { useState } from "react";
import { ShoppingCart, Unlink } from "lucide-react";

import { Card, ConfirmDialog } from "@/components";
import { Button } from "@/components/ui/button";
import { Can } from "@/features/permissions";
import { swalToast } from "@/lib/swal";
import { ApiError } from "@/services/api-error";
import { bookingService } from "@/services/booking.service";
import type { Booking, BookingCartHolderCart } from "@/types/api";

/**
 * ─── "TERTAHAN DI KERANJANG MANA?" (4 December 2026) ────────────────────────
 *
 * A booking pulled into a till basket used to say only "Ada di keranjang". When
 * that basket was another cashier's, a closed shift's, or still open on some
 * screen, nobody could find it — Keranjang Tersimpan shows only one's own shift
 * — and the booking could be neither pulled nor invoiced.
 *
 * This card names the basket (number, label, cashier, shift, branch) and, for a
 * role holding `bookings:releaseCart`, offers "Lepas dari keranjang": the
 * booking's lines leave that basket and it can be billed again.
 */
export function BookingCartHolderCard({
  booking,
  onChanged,
}: {
  booking: Booking;
  onChanged: (next: Booking) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const holder = booking.cartHolder;
  if (!holder) return null;

  const orphan = holder.state === "orphan";
  const name = booking.bookingNumber ?? "Booking ini";

  async function release() {
    setBusy(true);
    setError(null);

    try {
      onChanged(await bookingService.releaseCart(booking._id));
      setAsking(false);
      try {
        swalToast(`${name} sudah dilepas dari keranjang. Sekarang bisa ditagih lagi.`);
      } catch {
        /* The page already shows it. */
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.fullMessage : "Belum bisa melepas booking. Coba lagi.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start gap-3">
        <ShoppingCart className="mt-0.5 size-5 text-info" aria-hidden />
        <div className="min-w-60 flex-1">
          <h2 className="text-base font-bold text-foreground">
            {orphan ? "Tertahan di keranjang" : "Ada di keranjang kasir"}
          </h2>
          {orphan ? (
            <p className="mt-1 text-sm text-muted">
              Booking ini masih ditandai &quot;di keranjang&quot;, tapi keranjangnya sudah tidak
              ada. Lepaskan supaya bisa ditarik ke kasir atau dibuatkan faktur.
            </p>
          ) : (
            <ul className="mt-1 flex flex-col gap-1.5">
              {holder.carts.map((cart) => (
                <li key={cart._id} className="text-sm text-foreground">
                  <CartLine cart={cart} />
                </li>
              ))}
            </ul>
          )}
          {!orphan && (
            <p className="mt-2 text-sm text-muted">
              Selesaikan di keranjang itu. Kalau keranjangnya tidak bisa dibuka (shift sudah
              ditutup atau milik kasir lain), lepaskan booking-nya dari sini.
            </p>
          )}
        </div>

        <Can feature="bookings" action="releaseCart">
          <Button variant="secondary" size="sm" onClick={() => setAsking(true)}>
            <Unlink className="size-4" aria-hidden />
            Lepas dari keranjang
          </Button>
        </Can>
      </div>

      {asking && (
        <ConfirmDialog
          title={`Lepas ${name} dari keranjang?`}
          confirmLabel="Lepas dari keranjang"
          busy={busy}
          error={error}
          onConfirm={release}
          onCancel={() => {
            setAsking(false);
            setError(null);
          }}
        >
          <div className="flex flex-col gap-2 text-sm">
            {!orphan && (
              <p>
                Baris booking ini (dan biaya antar-jemputnya, kalau ada) dikeluarkan dari{" "}
                <strong>{holder.carts.map((cart) => cart.label).join(", ")}</strong>. Barang dan
                layanan lain di keranjang itu tetap ada, tapi diskon keranjangnya dihapus — kasir
                perlu mengisinya lagi.
              </p>
            )}
            <p>
              Setelah dilepas, booking bisa ditarik ke kasir atau dibuatkan faktur lagi. Tindakan
              ini dicatat di log aktivitas.
            </p>
          </div>
        </ConfirmDialog>
      )}
    </Card>
  );
}

/** "Keranjang 3 (Bu Rina) · kasir Budi · shift SH-0123 (sudah ditutup) · cabang Klampis". */
function CartLine({ cart }: { cart: BookingCartHolderCart }) {
  const parts = [
    cart.cashierName ? `kasir ${cart.cashierName}` : null,
    cart.shiftNumber
      ? `shift ${cart.shiftNumber}${cart.shiftClosed ? " (sudah ditutup)" : ""}`
      : null,
    cart.branchName ? `cabang ${cart.branchName}` : null,
    cart.statusLabel,
    cart.updatedAt
      ? `terakhir diubah ${new Date(cart.updatedAt).toLocaleString("id-ID", {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        })}`
      : null,
  ].filter(Boolean);

  return (
    <>
      <span className="font-semibold tabular-nums">{cart.label}</span>
      {parts.length > 0 && <span className="tabular-nums text-muted"> · {parts.join(" · ")}</span>}
    </>
  );
}
