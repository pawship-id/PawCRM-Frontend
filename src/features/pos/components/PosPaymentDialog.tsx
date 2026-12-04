"use client";

import { useEffect, useMemo, useState } from "react";

import { Alert, Spinner } from "@/components";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { posService } from "@/services/pos.service";
import { ApiError } from "@/services/api-error";
import { formatMoney } from "@/utils/decimal";
import type { PayInput, PaymentChannel, PosTransaction } from "@/types/api";
import type { OrderRequiredData, PosShortage, SalesOrderDetail } from "@/types/salesOrder";

import {
  PaymentChannelPicker,
  type PaymentRoute,
} from "./PaymentChannelPicker";
import { PosCreditPanel, defaultDueDate } from "./PosCreditPanel";
import { PaymentLinesList, type DraftPayment } from "./PaymentLinesList";
import { cachedTillChannels, loadTillChannels } from "../hooks/tillChannels";
import { notOrderableReason, orderRequiredOf } from "../hooks/usePosShortages";
import { orderOnline } from "../offline/devicePay";
import { shortagePhrase } from "../shortageText";

/**
 * What a cashier may TYPE: digits only.
 *
 * "300.000" is three hundred thousand to an Indonesian and 300 to `Number()`,
 * and a till that accepted it would take a thousandth of the bill. This is the
 * INPUT rule and applies to nothing else — see `serverRupiah` below, which is
 * the other half of a distinction worth keeping sharp.
 */
const TYPED_RUPIAH = /^\d+$/;

/**
 * A figure the cashier typed, as an integer.
 *
 * SAFE HERE, AND NOWHERE ELSE. Every figure a cashier types is a whole rupiah —
 * the keypad has no decimal point — so these stay well inside the range a double
 * represents exactly. What crosses the wire is still the STRING that was typed;
 * nothing here is sent as a number, and nothing here decides what is posted. The
 * server prices the sale and checks the remainder again.
 */
function typed(value: string | null | undefined): number {
  const trimmed = (value ?? "").trim();
  return TYPED_RUPIAH.test(trimmed) ? Number(trimmed) : 0;
}

/**
 * A figure the SERVER sent, as an integer.
 *
 * A separate function from `typed`, and the bug that earned it is worth naming:
 * the server sends money at four decimal places — `"300000.0000"` — and reading
 * it with the typed-input rule matched nothing and silently produced a total of
 * zero. The whole dialog then offered the cashier a bill of Rp 0.
 *
 * Two rules that look alike and are not: one guards what a person may type, the
 * other reads a format we control. Conflating them is what broke it.
 */
function serverRupiah(value: string | null | undefined): number {
  const parsed = Number(value ?? "");
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

/**
 * Taking the money (FR-7).
 *
 * THE REMAINDER IS THE WHOLE SCREEN. It is the largest thing on it, it updates
 * on every keystroke, and Selesaikan is disabled until it is exactly zero — not
 * "at least", which is the trap: underpaid is a debt nobody recorded, and
 * overpaid on a non-cash channel is money the books cannot place.
 *
 * CASH IS THE ONE EXCEPTION, and it is not really one. A cashier hands over
 * 350.000 for a 300.000 bill; the excess becomes CHANGE rather than an
 * overpayment, so the remainder still reads zero and the drawer still balances.
 * The change is computed, never typed — a second field to get wrong is a drawer
 * that disagrees with the receipt.
 */
export function PosPaymentDialog({
  cart,
  open,
  onPaid,
  onOpenChange,
  pay,
  offline = false,
  saveOffline,
  orderMode = false,
  shortages = [],
  onOrderRequired,
  onOrdered,
  onOrderStale,
}: {
  cart: PosTransaction;
  /**
   * PESANAN (3 December 2026): the shelf is short, so this basket is saved as
   * an order — every payment line is UANG MUKA (2106), part payment and no
   * payment are fine, piutang is not, and the button posts to /order instead
   * of /pay. Never true offline.
   */
  orderMode?: boolean;
  /** What the shelf is short of, so the notice can say how many (orderMode). */
  shortages?: PosShortage[];
  /** /pay answered 409 ORDER_REQUIRED — the till adopts the shortages. */
  onOrderRequired?: (data: OrderRequiredData) => void;
  /** The pesanan was saved. */
  onOrdered?: (order: SalesOrderDetail) => void;
  /** /order said the shelf is sufficient now — the till asks again. */
  onOrderStale?: () => void;
  open: boolean;
  onPaid: (sale: PosTransaction) => void;
  onOpenChange: (open: boolean) => void;
  /**
   * POS OFFLINE MODE (19 October 2026): who takes the money. Absent, the
   * server's `/pay` as always; the till passes one that adds the device's own
   * number online, or queues the sale on the device offline.
   */
  pay?: (input: PayInput) => Promise<PosTransaction>;
  /** Selling from the device: no piutang, and a word about QRIS/transfer. */
  offline?: boolean;
  /**
   * The way out when the connection drops DURING payment: the same sale,
   * queued on the device under the same number. Absent where the device cannot
   * sell offline, or the basket holds something only the server can price.
   */
  saveOffline?: (input: PayInput) => Promise<PosTransaction>;
}) {
  const [channels, setChannels] = useState<PaymentChannel[]>([]);
  const [activeRoute, setActiveRoute] = useState<PaymentRoute>("cash");
  const [lines, setLines] = useState<DraftPayment[]>([]);
  /**
   * The due date, held even while the Piutang pill is not the active one.
   *
   * A cashier who taps Piutang, sets a date, taps back to Tunai to add a part
   * payment and returns must find their date still there — losing it would be a
   * screen punishing somebody for doing the ordinary thing in a different order.
   */
  const [dueDate, setDueDate] = useState(() => defaultDueDate());
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* The payment that was in flight when the connection dropped — see `saveOffline`. */
  const [lostInput, setLostInput] = useState<PayInput | null>(null);
  /** Why the server said this basket cannot be a pesanan (a bundle, say). */
  const [orderRefusal, setOrderRefusal] = useState<string | null>(null);

  /*
    WHAT THE PAYMENT MUST COVER, which is NOT `net` for every shop.
    
    `net` is what is owed before tax is separated out. For a tax-inclusive shop
    the tax is already inside it and the two are equal — which is why this screen
    read `net` for a year without anybody noticing. For a shop whose prices
    EXCLUDE tax, the server charges `net` plus the tax, and this dialog totalled
    against `net`: it showed Rp 120.000, reported "Sisa Rp 0", and the server
    refused every payment for a remainder of Rp 13.200 that appeared nowhere on
    the screen. The till was unusable and said nothing about why.
    
    THE SERVER COMPUTES IT, with the same function the payment itself uses.
    Adding the tax here would be a second copy of a rule that allocates per line
    with largest-remainder rounding — the two would agree on every basket anybody
    tested and differ by a rupiah on some real one.
    
    FALLS BACK TO `net` when the server sends no `payable`, which is exact for
    the inclusive default and no worse than what this screen did before.
  */
  const payable = cart.runningTotals.payable ?? cart.runningTotals.net;
  const total = serverRupiah(payable);

  useEffect(() => {
    if (!open) return;

    let active = true;

    // Land on a type the shop actually has, so the first tab is never empty.
    const show = (items: PaymentChannel[]) => {
      setChannels(items);
      const first = items.find((channel) => channel.type === "cash");
      setActiveRoute(first?.type ?? items[0]?.type ?? "cash");
    };

    /*
      DRAWN FROM THE TILL'S CACHE when it has one — fetched when the till
      opened (tillChannels.ts) — so the dialog is usable the instant it opens.
      The fetch below still runs and quietly replaces the list, so a channel
      added mid-shift shows up; the spinner only appears when there is nothing
      to show yet.
    */
    const cached = cachedTillChannels(cart.branchId);
    if (cached) {
      show(cached);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    setOrderRefusal(null);

    loadTillChannels(cart.branchId)
      .then((items) => {
        if (!active) return;
        // Only re-pick the tab on the first load: a refresh must not move a
        // cashier who already tapped QRIS back to Tunai.
        if (cached) setChannels(items);
        else show(items);
      })
      .catch(() => {
        if (active && !cached) setError("Metode bayar gagal dimuat. Coba lagi.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, cart.branchId]);

  /**
   * What is still owed, and what goes back.
   *
   * CASH ABSORBS THE EXCESS, and only cash. Everything tendered above the bill
   * on the LAST cash line becomes change; a transfer that overpays stays an
   * overpayment, because the bank has that money and handing over notes for it
   * would empty the till against a receipt saying otherwise.
   */
  const { remaining, overpaid, changeByIndex } = useMemo(() => {
    const tendered = lines.reduce((sum, line) => sum + typed(line.amount), 0);
    const excess = tendered - total;
    const byIndex = new Map<number, string>();

    // What actually settles. It differs from what was tendered only when cash
    // absorbs an excess as change.
    let settled = tendered;

    if (excess > 0) {
      const lastCash = [...lines]
        .map((line, index) => ({ line, index }))
        .reverse()
        .find(({ line }) => line.channel.type === "cash");

      if (lastCash && typed(lastCash.line.amount) >= excess) {
        byIndex.set(lastCash.index, String(excess));
        settled = total;
      }
    }

    return {
      // Never negative. An overpayment is its own state with its own sentence —
      // a "Sisa" of minus fifty thousand is a number nobody can act on.
      remaining: Math.max(0, total - settled),
      overpaid: settled > total,
      changeByIndex: byIndex,
    };
  }, [lines, total]);

  const missingReference = lines.some(
    // A Rp 0 line is never sent (see `submit`), so it needs no reference.
    (line) =>
      line.channel.requiresReference &&
      typed(line.amount) > 0 &&
      !line.reference?.trim(),
  );
  const badAmount = lines.some(
    (line) => !TYPED_RUPIAH.test(line.amount.trim()),
  );

  /**
   * Why a sale cannot be put on account right now — null when it can.
   *
   * ONE RULE, ONE SENTENCE, and it is FR-2's: "Pelanggan wajib untuk Piutang".
   * A debt with no debtor is not a receivable, it is a write-off nobody has
   * approved. The server refuses it too; this is the courtesy that stops a
   * cashier finding out after they have bagged the goods.
   */
  const creditBlockedReason = offline
    ? "Piutang butuh koneksi internet."
    : orderMode
      ? "Pesanan tidak bisa piutang — sisanya ditagih saat faktur dibuat."
      : cart.customer
      ? null
      : "Pilih pelanggan dulu — piutang harus ada yang menanggung.";

  const onCredit = activeRoute === "piutang" && creditBlockedReason === null;

  /*
    THE REMAINDER IS THE RECEIVABLE. It is not typed and not chosen: whatever the
    payment lines did not cover walks out on account, which is FR-7's "satu klik
    menutup seluruh sisa tagihan sebagai AR". A cashier taking 100.000 towards a
    300.000 bill enters that one line and taps Piutang; the 200.000 follows.
  */
  const creditAmount = onCredit ? remaining : 0;

  /* What stops a pesanan — the till's own reading, else the server's. */
  const orderBlocked = orderMode
    ? (notOrderableReason(cart) ?? orderRefusal)
    : null;

  const canSubmit = orderMode
    ? /*
        A PESANAN MAY BE SAVED WITH SISA ABOVE ZERO, or with nothing paid at
        all (BO): what is not paid now is billed when the faktur is raised.
        Overpaying is still refused — change only comes from cash.
      */
      orderBlocked === null && !overpaid && !missingReference && !badAmount
    : onCredit
    ? // Nothing left to put on account is a refusal, not a sale: it would raise
      // an invoice for zero that sits in the collection list for ever.
      creditAmount > 0 &&
      dueDate !== "" &&
      !overpaid &&
      !missingReference &&
      !badAmount
    : /*
        A FREE SALE NEEDS NO PAYMENT LINE (24 Nov 2026): a basket discounted to
        Rp 0 — an item given away as a bonus — is finished as it is. The server
        takes `payments: []` and raises a faktur born lunas for Rp 0.
      */
      (lines.length > 0 || total === 0) &&
      remaining === 0 &&
      !overpaid &&
      !missingReference &&
      !badAmount;

  function addLine(channel: PaymentChannel) {
    setLines((current) => [
      ...current,
      {
        channelId: channel._id,
        // The first line offers the whole bill, which is what most sales are.
        amount:
          current.length === 0
            ? String(total)
            : String(
                Math.max(
                  0,
                  total - current.reduce((s, l) => s + typed(l.amount), 0),
                ),
              ),
        reference: "",
        channel,
      },
    ]);
  }

  /**
   * WHAT THE SERVER ACTUALLY SAID, in the order it is most useful.
   *
   * THIS USED TO SHOW `reason` OR NOTHING, and "nothing" was every refusal that
   * does not carry one: a validation 400 puts its answer in `details`, and an
   * unexpected 500 has only `message`. Both collapsed to "Pembayaran gagal. Coba
   * lagi." — a sentence that is true of every failure and useful for none, and
   * which left a cashier and whoever they call with nothing to go on.
   *
   * `reason` FIRST because it is written for the person reading it ("Reload the
   * sale and try again"); `details` next because a validation failure names the
   * field; `message` last because it is the server's own words and may be
   * English, but English that says something beats Indonesian that does not.
   */
  function refusalText(err: unknown): string {
    if (!(err instanceof ApiError)) return "Pembayaran gagal. Coba lagi.";

    if (err.reason) return err.reason;

    const detail = err.details?.[0];
    if (detail?.message) {
      return detail.field
        ? `${detail.message} (${detail.field})`
        : detail.message;
    }

    return err.message || "Pembayaran gagal. Coba lagi.";
  }

  async function submit() {
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    setLostInput(null);

    const input: PayInput = {
      // Sent only when the sale is actually going on account — an empty
      // object here would be the server's cue to raise a receivable.
      ...(onCredit ? { credit: { dueDate } } : {}),
      /*
        A Rp 0 LINE IS DROPPED, not sent: the server refuses a payment of zero,
        and on a free sale the line the channel picker pre-filled with the whole
        bill is exactly that ("must be more than zero (payments[0].amount)").
      */
      payments: lines
        .map((line, index) => ({
          channelId: line.channelId,
          amount: line.amount.trim(),
          ...(changeByIndex.has(index)
            ? { change: changeByIndex.get(index) }
            : {}),
          ...(line.channel.requiresReference
            ? { reference: line.reference?.trim() }
            : {}),
        }))
        .filter((line) => typed(line.amount) > 0),
    };

    if (orderMode) {
      try {
        const order = await orderOnline(cart, { payments: input.payments });
        onOrdered?.(order);
      } catch (err) {
        if (err instanceof ApiError && (err.isNetworkError || err.isTimeout)) {
          setError(
            "Koneksi terputus saat menyimpan pesanan. Cek koneksi, lalu lihat daftar pesanan sebelum mengulang.",
          );
        } else {
          // 409: the shelf is sufficient now — back to an ordinary sale.
          if (err instanceof ApiError && err.status === 409) onOrderStale?.();
          setError(refusalText(err));
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    try {
      const sale = pay ? await pay(input) : await posService.pay(cart._id, input);

      onPaid(sale);
    } catch (err) {
      /*
        THE SHELF IS SHORT (Pesanan): the server refuses the sale and says the
        basket must become an order. The till adopts the shortages, which turns
        this dialog into order mode with the lines the cashier already typed.
      */
      const required = err instanceof ApiError && err.status === 409 ? orderRequiredOf(err) : null;
      if (required) {
        setOrderRefusal(required.notOrderable);
        // A pesanan cannot go on account — off the Piutang pill, if on it.
        if (activeRoute === "piutang") {
          setActiveRoute(
            channels.find((channel) => channel.type === "cash")?.type ??
              channels[0]?.type ??
              "cash",
          );
        }
        onOrderRequired?.(required);
        setError(null);
        return;
      }
      /*
        NO ANSWER IS NOT A REFUSAL (POS offline mode). The payment may or may
        not have reached the server; sending it again is safe — the till's own
        id for the sale makes a repeat find the first — and so is finishing it
        offline under the same number. Both are offered; neither is guessed.
      */
      if (err instanceof ApiError && (err.isNetworkError || err.isTimeout)) {
        setLostInput(input);
        setError(
          saveOffline && !onCredit
            ? "Koneksi terputus saat membayar. Kirim ulang, atau simpan sebagai transaksi offline — nomornya tetap sama dan tidak akan tercatat dua kali."
            : "Koneksi terputus saat membayar. Cek koneksi lalu kirim ulang — transaksi tidak akan tercatat dua kali.",
        );
      } else {
        setError(refusalText(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function finishOffline() {
    if (!lostInput || !saveOffline) return;
    setSubmitting(true);
    try {
      onPaid(await saveOffline(lostInput));
    } catch (err) {
      setError(refusalText(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{orderMode ? "Simpan pesanan" : "Pembayaran"}</DialogTitle>
          <DialogDescription>
            Total {formatMoney(payable)}
            {/*
              SPELLED OUT WHEN THE TAX IS ON TOP, because the total then differs
              from every price the cashier just read off the catalogue — and a
              figure that is bigger than expected with no explanation is one
              somebody argues with the customer about.
              
              ONE TEMPLATE STRING, not JSX interpolation: the latter splits this
              into three text nodes and a test looking for the sentence finds
              nothing.
            */}
            {cart.runningTotals.taxAdded && cart.runningTotals.tax && (
              <span className="mt-1 block text-xs text-muted">
                {`Termasuk PPN ${cart.runningTotals.taxRate ?? 0}% sebesar ${formatMoney(cart.runningTotals.tax)}`}
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        {orderMode && (
          <Alert variant="warning">
            <strong className="font-semibold">
              {`${shortagePhrase(shortages)} — disimpan sebagai pesanan, faktur belum dibuat.`}
            </strong>{" "}
            Uang yang masuk dicatat sebagai{" "}
            <strong className="font-semibold">uang muka</strong> (2106), bukan
            penjualan. Boleh bayar sebagian; sisanya ditagih saat faktur dibuat.
          </Alert>
        )}

        {orderBlocked && <Alert variant="error">{orderBlocked}</Alert>}

        {error && <Alert variant="error">{error}</Alert>}

        {lostInput && saveOffline && !onCredit && !orderMode && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => void finishOffline()}
              disabled={submitting}
            >
              Simpan sebagai transaksi offline
            </Button>
          </div>
        )}

        {offline && (
          <Alert variant="info">
            Mode offline: QRIS dan transfer dicatat manual. Pastikan dananya
            sudah masuk sebelum menekan Selesaikan.
          </Alert>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
            <Spinner /> Memuat metode bayar…
          </div>
        ) : (
          <div className="space-y-4">
            <PaymentChannelPicker
              channels={channels}
              activeRoute={activeRoute}
              onRouteChange={setActiveRoute}
              onPick={addLine}
              creditBlockedReason={creditBlockedReason}
              disabled={submitting}
            />

            {onCredit && cart.customer && (
              <PosCreditPanel
                customerId={cart.customer._id}
                customerName={cart.customer.name}
                amount={creditAmount}
                dueDate={dueDate}
                disabled={submitting}
                onDueDateChange={setDueDate}
              />
            )}

            <PaymentLinesList
              lines={lines.map((line, index) => ({
                ...line,
                change: changeByIndex.get(index),
              }))}
              disabled={submitting}
              onChange={(index, patch) =>
                setLines((current) =>
                  current.map((line, i) =>
                    i === index ? { ...line, ...patch } : line,
                  ),
                )
              }
              onRemove={(index) =>
                setLines((current) => current.filter((_, i) => i !== index))
              }
            />

            {missingReference && (
              <p className="text-sm text-danger">
                Isi nomor referensinya dulu — tanpa itu pembayarannya tidak bisa
                dicocokkan nanti.
              </p>
            )}

            {overpaid && (
              <p className="text-sm text-danger">
                Kelebihan bayar. Kembalian cuma bisa dari pembayaran tunai.
              </p>
            )}

            {/*
              The number the cashier reads while typing.

              IT MEANS TWO DIFFERENT THINGS and says which. On a cash sale a
              remainder above zero is something still to collect, and green at
              zero is the signal to press Selesaikan. On a credit sale the same
              figure is what the customer will owe — so it is not a shortfall,
              green would be a lie, and calling it "Sisa" would invite a cashier
              to keep typing until it went away.
            */}
            <div className="flex items-baseline justify-between border-t border-border pt-3">
              <span className="text-sm font-semibold text-foreground">
                {onCredit
                  ? "Sisa jadi piutang"
                  : orderMode
                    ? "Sisa · ditagih saat faktur dibuat"
                    : "Sisa"}
              </span>
              <span
                className={
                  remaining === 0 && !onCredit
                    ? "text-xl font-semibold tabular-nums text-success"
                    : "text-xl font-semibold tabular-nums text-foreground"
                }
              >
                {formatMoney(String(remaining))}
              </span>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Batal
          </Button>
          <Button
            type="button"
            size="lg"
            onClick={submit}
            disabled={submitting || !canSubmit}
          >
            {submitting && <Spinner />}
            {orderMode ? "Simpan pesanan" : "Selesaikan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
