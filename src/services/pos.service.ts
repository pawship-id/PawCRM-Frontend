import { apiClient } from "./api-client";
import type {
  CloseShiftInput,
  OpenShiftInput,
  PageResult,
  PosAddonHost,
  PosCatalogItem,
  PosCatalogQuery,
  PosLots,
  PosReceipt,
  PublicReceipt,
  PosReturn,
  PosReturnable,
  PosTransactionListQuery,
  PosShift,
  PosShiftListItem,
  PosShiftStatus,
  PosTransaction,
  PosXReport,
  PayInput,
  CustomerCreditStatus,
  VoidSaleInput,
  CreateReturnInput,
  UpdateCartInput,
} from "@/types/api";
import type { PosShortage, SalesOrderDetail } from "@/types/salesOrder";

/**
 * The till's calls against /api/pos.
 *
 * TAKING MONEY IS NOT HERE. Payment, the journal entry and the stock movements
 * are Fase 7; everything below happens before the customer has paid, which is
 * why nothing in it is irreversible.
 *
 * MONEY CROSSES THE WIRE AS STRINGS in both directions, and nothing in this file
 * parses one. A component that needs to show an amount formats the string; one
 * that needs arithmetic on it has a bug worth noticing rather than papering over.
 */
export const posService = {
  /* ----------------------------------------------------------- shifts */

  /**
   * POST /pos/shifts — Buka Kasir.
   *
   * `cashierUserId` is not sent and would be ignored: the cashier is the acting
   * user, because a shift opened in somebody else's name is a cash variance
   * assigned to somebody else.
   */
  openShift: (input: OpenShiftInput) =>
    apiClient.post<PosShift>("/pos/shifts", input),

  /**
   * GET /pos/shifts/current — the caller's own open shift, or `null`.
   *
   * NULL IS A 200, not a 404. Not having opened the till is the ordinary state
   * of every morning, and this is what the screen asks on load to decide whether
   * to show the gate.
   */
  currentShift: () => apiClient.get<PosShift | null>("/pos/shifts/current"),

  /**
   * GET /pos/shifts — every shift in the scope, newest first. Beranda counts
   * the day's shifts and how many are still open; Pengaturan › Shift kasir
   * lists them, with branch and cashier names; `posShifts:read`.
   */
  listShifts: (
    query: {
      page?: number;
      limit?: number;
      branchId?: string;
      status?: PosShiftStatus;
      openedFrom?: string;
      openedTo?: string;
    } = {},
  ) => apiClient.get<PageResult<PosShiftListItem>>("/pos/shifts", { query }),

  /** GET /pos/shifts/:id/x-report — read-only, and safe to run repeatedly. */
  xReport: (shiftId: string) =>
    apiClient.get<PosXReport>(`/pos/shifts/${shiftId}/x-report`),

  /**
   * POST /pos/shifts/:id/close — Tutup Kasir.
   *
   * Requires `posShifts:close`, which a cashier may not hold: counting the
   * drawer is often a supervisor's job (FR-9). A large variance does NOT block
   * the close — it is marked, not refused.
   */
  closeShift: (shiftId: string, input: CloseShiftInput) =>
    apiClient.post<PosShift>(`/pos/shifts/${shiftId}/close`, input),

  /**
   * GET /pos/shifts/:id/unfinished-carts — this shift's baskets that would be
   * stranded if it closed now: active or parked, not synced, not empty
   * (4 December 2026). Tutup Kasir is refused while any is left.
   */
  unfinishedCarts: (shiftId: string) =>
    apiClient.get<PosTransaction[]>(`/pos/shifts/${shiftId}/unfinished-carts`),

  /* -------------------------------------------------------- catalogue */

  /**
   * GET /pos/catalog — products and services in one paginated grid.
   *
   * The warehouse is NOT a parameter: it comes from the shift, because the stock
   * badge answers "can I sell this right now" and that is a question about one
   * shelf.
   */
  catalog: (query: PosCatalogQuery = {}) =>
    apiClient.get<PageResult<PosCatalogItem>>("/pos/catalog", {
      query: {
        page: query.page,
        limit: query.limit,
        search: query.search,
        categoryId: query.categoryId,
        parentId: query.parentId,
        // An array becomes repeated params — see buildUrl in api-client.ts.
        kinds: query.kinds,
        scan: query.scan,
      },
    }),

  /** GET /pos/catalog/:productId/lots — the shift warehouse's lots, soonest expiry first. */
  lots: (productId: string) =>
    apiClient.get<PosLots>(`/pos/catalog/${productId}/lots`),

  /* ------------------------------------------------------------- cart */

  /** POST /pos/transactions — an empty cart bound to the shift. */
  createCart: (
    input: { customerId?: string | null; heldLabel?: string | null } = {},
  ) => apiClient.post<PosTransaction>("/pos/transactions", input),

  /** GET /pos/transactions/:id */
  getCart: (id: string) =>
    apiClient.get<PosTransaction>(`/pos/transactions/${id}`),

  /**
   * PATCH /pos/transactions/:id — prices the WHOLE basket.
   *
   * Not a per-line verb, and that is the server's design rather than this
   * client's convenience: a cart discount is measured against the
   * post-item-discount subtotal, so changing one line changes what every other
   * figure means.
   *
   * A discount past the cashier's 10% limit comes back as a `409` until an
   * `approvedBy` is supplied.
   */
  updateCart: (id: string, patch: UpdateCartInput) =>
    apiClient.patch<PosTransaction>(`/pos/transactions/${id}`, patch),

  /**
   * GET /pos/transactions/held — the shift's parked baskets (FR-6).
   *
   * A bare array, not a page: a till with more parked carts than fit on a screen
   * has a workflow problem a pager would hide rather than solve.
   */
  heldCarts: () => apiClient.get<PosTransaction[]>("/pos/transactions/held"),

  /**
   * DELETE /pos/transactions/:id — discards a PARKED cart.
   *
   * Refuses anything paid with a `409`: a paid sale is voided, never deleted.
   */
  discardCart: (id: string) =>
    apiClient.delete<PosTransaction>(`/pos/transactions/${id}`),

  /**
   * GET /pos/transactions — settled sales, for the Void list.
   *
   * Paginated, unlike `heldCarts`: a busy Saturday is hundreds of sales, and the
   * list is browsed rather than glanced at.
   */
  listTransactions: (query: PosTransactionListQuery = {}) =>
    apiClient.get<PageResult<PosTransaction>>("/pos/transactions", {
      query: {
        page: query.page,
        limit: query.limit,
        shiftId: query.shiftId,
        branchId: query.branchId,
        customerId: query.customerId,
        createdBy: query.createdBy,
        status: query.status,
        paidFrom: query.paidFrom,
        paidTo: query.paidTo,
      },
    }),

  /* --------------------------------------------------------- settlement */

  /**
   * POST /pos/transactions/:id/pay — take the money.
   *
   * THE ONE IRREVERSIBLE CALL IN THIS FILE. It allocates a number, moves stock
   * and posts two ledger entries; nothing after it can be undone by editing, and
   * a wrong sale is voided rather than corrected.
   *
   * The remainder must be EXACTLY zero. The till disables Selesaikan until it
   * is, and the server checks again — a client-side check is a suggestion.
   */
  /**
   * POST /pos/transactions/:id/pull-bookings — FR-3's bridge.
   *
   * IDS AND NOTHING ELSE. The lines are built on the server from the bookings
   * themselves, at the price each was QUOTED — a booking is a quote, and a
   * client that could name a price could charge whatever it liked while the sale
   * looked perfectly ordinary.
   *
   * ONE CALL DOES THREE WRITES: the lines land in the basket, the basket records
   * which bookings they came from, and the bookings are marked as pulled so the
   * bridge never offers them twice.
   */
  /**
   * GET /pos/transactions/active — the basket this cashier left open, or null.
   *
   * WHAT MAKES A RELOAD COST NOTHING. The cart lives on the server and the till
   * holds only a reference; without this, a refreshed browser would strand the
   * basket — invisible in Keranjang Tersimpan, which lists only what was PARKED
   * — and the next line would quietly open a second one beside it.
   */
  activeCart: () =>
    apiClient.get<PosTransaction | null>("/pos/transactions/active"),

  pullBookings: (id: string, bookingIds: string[]) =>
    apiClient.post<PosTransaction>(`/pos/transactions/${id}/pull-bookings`, {
      bookingIds,
    }),

  /**
   * GET /pos/transactions/:id/addon-hosts — where an add-on picked alone may go
   * for this animal: its grooming lines already in the basket, then its
   * unfinished, unbilled grooming bookings in the diary (21 October 2026).
   * With `addonId`, each host says whether it already carries that add-on
   * (`hasAddon`).
   */
  addonHosts: (id: string, petId: string, addonId?: string) =>
    apiClient.get<PosAddonHost[]>(`/pos/transactions/${id}/addon-hosts`, {
      query: addonId ? { petId, addonId } : { petId },
    }),

  /*
    `options.headers` carries a registered till's X-Pos-Device-* pair, and the
    input its own number and sale id (POS offline mode, 19 October 2026).
  */
  pay: (
    id: string,
    input: PayInput & { transactionNumber?: string; clientTxnId?: string },
    options: { headers?: Record<string, string> } = {},
  ) => apiClient.post<PosTransaction>(`/pos/transactions/${id}/pay`, input, options),

  /**
   * GET /pos/transactions/:id/shortages — the products this basket is short
   * of at the shift's warehouse, against TERSEDIA (fisik − dipesan). Empty
   * means it can be sold normally; anything else makes it a pesanan (Pesanan,
   * 3 December 2026). Asked online only — the offline till has no orders.
   */
  shortages: (id: string) =>
    apiClient.get<{ shortages: PosShortage[] }>(
      `/pos/transactions/${id}/shortages`,
    ),

  /**
   * POST /pos/transactions/:id/order — Simpan pesanan: the whole basket
   * becomes a Pesanan. Every payment line is a DEPOSIT (uang muka, 2106), part
   * payment and none at all are fine, piutang is not. No stock moves and no
   * faktur is raised. 400 without a customer or with a non-product line; 409
   * when the shelf is now sufficient ("bayar sebagai penjualan biasa").
   */
  order: (
    id: string,
    input: Pick<PayInput, "payments"> & { transactionNumber?: string; clientTxnId?: string },
    options: { headers?: Record<string, string> } = {},
  ) => apiClient.post<SalesOrderDetail>(`/pos/transactions/${id}/order`, input, options),

  /**
   * GET /pos/customers/:id/credit — how much this customer may still owe (FR-7).
   *
   * ASKED BEFORE THE SALE, NOT DURING IT. The plafon is enforced when the payment
   * is taken, and a cashier who finds out there is what has already told the
   * customer the sale went through.
   *
   * ON THE POS SURFACE, gated by the till's own permission: a cashier who can
   * ring up a sale can see whether this customer may have one on account,
   * without being handed the receivables ledger.
   */
  creditStatus: (customerId: string) =>
    apiClient.get<CustomerCreditStatus>(`/pos/customers/${customerId}/credit`),

  /**
   * GET /pos/transactions/:id/receipt — the printable payload (FR-8).
   *
   * Assembled on the SERVER, which is what makes a reprint mean anything: every
   * figure comes from the stored sale, so a receipt printed today for last
   * Tuesday's sale says what it said on Tuesday.
   */
  receipt: (id: string) =>
    apiClient.get<PosReceipt>(`/pos/transactions/${id}/receipt`),

  /**
   * GET /public/receipts/:token — the receipt a CUSTOMER opens (FR-8).
   *
   * NO SESSION. This is what the link copied by "Salin Link WA" resolves to, and
   * the person following it out of a chat app has no account here. The token in
   * the URL is what identifies the sale and what authorises reading it.
   *
   * `credentials: "omit"` rather than the client's usual `include`, and it is
   * deliberate rather than tidiness: a shop's own laptop opening a customer's
   * link would otherwise send the cashier's session cookie to a route that has
   * no use for it. Sending a credential where none is needed is how one ends up
   * somewhere it should not be.
   */
  publicReceipt: (token: string) =>
    apiClient.get<PublicReceipt>(`/public/receipts/${token}`, {
      credentials: "omit",
    }),

  /* ------------------------------------------------------ undoing a sale */

  /**
   * POST /pos/transactions/:id/void — cancel a sale in full (FR-11).
   *
   * Requires `posTransactions:void`, which a cashier may not hold: a void
   * reverses money already taken.
   *
   * REFUSED WITH A `409` once the sale's shift is closed, pointing at Retur.
   * Once the drawer has been counted and the variance declared, that figure is
   * what the cashier was measured against.
   */
  voidSale: (id: string, input: VoidSaleInput) =>
    apiClient.post<PosTransaction>(`/pos/transactions/${id}/void`, input),

  /**
   * GET /pos/transactions/:id/returnable — what is still returnable.
   *
   * The Retur form's source of truth. It calls the SAME rule the write enforces,
   * so the form can only ever offer what the server would accept.
   */
  returnable: (id: string) =>
    apiClient.get<PosReturnable>(`/pos/transactions/${id}/returnable`),

  /**
   * POST /pos/returns — take goods back, in part (FR-11).
   *
   * Requires `posTransactions:refund`. Partial by nature, and the refund is
   * computed by the server from what was actually PAID — never from the shelf
   * label, and never from a figure this client sends.
   */
  createReturn: (input: CreateReturnInput) =>
    apiClient.post<PosReturn>("/pos/returns", input),
};
