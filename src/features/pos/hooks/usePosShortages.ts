"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { posService } from "@/services/pos.service";
import type { PosTransaction } from "@/types/api";
import type { OrderRequiredData, PosShortage } from "@/types/salesOrder";

import { isLocalId } from "../offline/ids";

/** How long the basket must sit still before the shelf is asked again. */
const DEBOUNCE_MS = 400;

const NONE: PosShortage[] = [];

/**
 * PESANAN (3 December 2026) — which products this basket is short of, against
 * TERSEDIA (fisik − dipesan). Non-empty means Bayar saves a pesanan instead of
 * a sale (BO: the whole basket, always, even where negative stock is allowed).
 *
 * ONLINE ONLY. The offline till has no orders and keeps selling as it did, so
 * a basket on the device (or a till that is offline) is never asked about.
 *
 * KEYED ON THE PRODUCT LINES, not the whole basket: a discount or a note does
 * not change what the shelf must hold, so it should not cost a request.
 */
export function usePosShortages(cart: PosTransaction | null, enabled: boolean) {
  const signature = useMemo(() => {
    if (!enabled || !cart || isLocalId(cart._id)) return null;
    const lines = cart.items
      .filter((item) => item.kind === "product")
      .map((item) => `${item.refId}:${item.qty}`);
    if (lines.length === 0) return null;
    return `${cart._id}|${lines.join(",")}`;
  }, [enabled, cart]);

  const cartId = cart?._id ?? null;
  const [answer, setAnswer] = useState<{
    signature: string;
    shortages: PosShortage[];
  } | null>(null);

  const ask = useCallback(
    async (key: string, id: string, isActive: () => boolean = () => true) => {
      try {
        const result = await posService.shortages(id);
        if (isActive()) setAnswer({ signature: key, shortages: result.shortages });
      } catch {
        /*
          A FAILED ASK IS NOT "NOTHING SHORT" — but neither is it a reason to
          block the till. The server checks again at Bayar and answers 409
          ORDER_REQUIRED, which lands here through `adopt`.
        */
      }
    },
    [],
  );

  useEffect(() => {
    if (!signature || !cartId) return;

    let active = true;
    const timer = setTimeout(() => {
      void ask(signature, cartId, () => active);
    }, DEBOUNCE_MS);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [signature, cartId, ask]);

  /* An answer about another basket (or another set of lines) is no answer. */
  const shortages =
    signature && answer?.signature === signature ? answer.shortages : NONE;

  /** Ask again now — after /order said the shelf is sufficient after all. */
  const refresh = useCallback(() => {
    if (signature && cartId) void ask(signature, cartId);
  }, [signature, cartId, ask]);

  /** Take the shortages a 409 ORDER_REQUIRED from /pay carried. */
  const adopt = useCallback(
    (data: OrderRequiredData) => {
      if (signature) setAnswer({ signature, shortages: data.shortages });
    },
    [signature],
  );

  return { shortages, refresh, adopt };
}

/** The 409 /pay answers when the basket must become a pesanan, or null. */
export function orderRequiredOf(error: unknown): OrderRequiredData | null {
  if (!error || typeof error !== "object") return null;
  const data = (error as { data?: unknown }).data;
  if (
    data &&
    typeof data === "object" &&
    (data as { code?: unknown }).code === "ORDER_REQUIRED"
  ) {
    const typed = data as Partial<OrderRequiredData>;
    return {
      code: "ORDER_REQUIRED",
      shortages: Array.isArray(typed.shortages) ? typed.shortages : [],
      notOrderable: typed.notOrderable ?? null,
    };
  }
  return null;
}

/**
 * Why this basket cannot become a pesanan, as far as the till can tell — the
 * server's own words (`#notOrderable`), so the two never disagree. A bundle is
 * not visible on a basket line; the server refuses that one at Simpan pesanan.
 */
export function notOrderableReason(cart: PosTransaction): string | null {
  if (!cart.customer && !cart.customerId) return "Pesanan wajib ada pelanggan. Pilih pelanggan dulu.";
  const other = cart.items.find((item) => item.kind !== "product");
  if (other) {
    return `'${other.name}' bukan barang. Pesanan hanya untuk barang — selesaikan layanan/paket di transaksi terpisah.`;
  }
  return null;
}
