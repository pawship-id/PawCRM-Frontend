/**
 * Pesanan (sales order) — goods sold before they are on the shelf
 * (BO, 3 December 2026). Mirrors PawCRM-Backend `salesOrder.service.js`.
 *
 * Money and quantities are decimal STRINGS, as everywhere in this API.
 */

import type { InvoicePrintHeader } from "./api";

export type SalesOrderStatus = "open" | "completed" | "cancelled";

export const SALES_ORDER_STATUS_LABEL: Record<SalesOrderStatus, string> = {
  open: "Dibuat",
  completed: "Selesai",
  cancelled: "Batal",
};

export interface SalesOrderDiscount {
  mode: "percent" | "amount";
  value: string;
  resolvedAmount: string;
}

/** Fisik · dipesan · tersedia of one product at one warehouse. */
export interface StockAvailability {
  physical: string;
  reserved: string;
  available: string;
}

export interface SalesOrderItem {
  _id: string;
  productId: string;
  name: string;
  sku: string | null;
  qty: string;
  unitPrice: string;
  listPrice: string | null;
  discount: SalesOrderDiscount | null;
  lineTotal: string;
  /** Only on an open order's detail. */
  stock?: StockAvailability | null;
}

export interface SalesOrderDeposit {
  cashTransactionId: string;
  number: string | null;
  amount: string;
  at: string;
  via: string | null;
  recordedVia: "pos" | "backoffice";
  status: "posted" | "refunded";
}

export interface SalesOrderReadinessLine {
  productId: string;
  wanted: string;
  physical: string;
  /** Held by orders queued before this one. */
  ahead: string;
  missing: string;
}

export interface SalesOrderReadiness {
  ready: boolean;
  missing: string;
  lines: SalesOrderReadinessLine[];
}

export interface SalesOrderTotals {
  subtotal: string;
  itemDiscount: string;
  invoiceDiscount: string;
  otherCharges: string;
  dpp: string;
  tax: string;
  grandTotal: string;
}

export interface SalesOrder {
  _id: string;
  orderNumber: string;
  orderDate: string;
  status: SalesOrderStatus;
  statusLabel: string;
  source: "pos" | "backoffice";
  branchId: string;
  branchName: string | null;
  warehouseId: string;
  warehouseName: string | null;
  customerId: string;
  customerName: string | null;
  customerPhone: string | null;
  posTransactionId: string | null;
  /** "POS-STR002-K2-261204-0007" — the kasir transaction's number. */
  posTransactionNumber?: string | null;
  posCartLabel: string | null;
  items: SalesOrderItem[];
  invoiceDiscount: SalesOrderDiscount | null;
  otherCharges: { label: string; amount: string }[];
  totals: SalesOrderTotals;
  total: string;
  depositAmount: string;
  remainingAmount: string;
  deposits: SalesOrderDeposit[];
  invoiceId: string | null;
  invoiceNumber: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  refund: {
    cashTransactionId: string | null;
    number: string | null;
    amount: string;
    at: string;
    accountName: string | null;
  } | null;
  notes: string | null;
  readiness: SalesOrderReadiness | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrderCashDocument {
  _id: string;
  number: string;
  kind: "order_deposit" | "order_deposit_refund";
  at: string;
  amount: string;
  mdrAmount: string;
  cashAccountName: string | null;
  channelName: string | null;
  journalEntryId: string | null;
  /** "JU/2612/0004" — what the link reads. */
  journalEntryNumber: string | null;
  status: "posted" | "void";
}

export interface SalesOrderDetail extends SalesOrder {
  cashDocuments: SalesOrderCashDocument[];
  /** The branch's faktur header settings, for Cetak Pesanan. Absent: older API. */
  printHeader?: InvoicePrintHeader;
  invoice?: {
    _id: string;
    invoiceNumber: string;
    status: string;
    total: string;
    paidAmount: string;
  } | null;
}

/** The Periode field — a named period the server resolves, or picked dates. */
export type OrderPeriodChoice = "all" | "today" | "week" | "month" | "custom";

export interface SalesOrderListQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: SalesOrderStatus[];
  branchIds?: string[];
  warehouseId?: string;
  warehouseIds?: string[];
  period?: OrderPeriodChoice;
  customerId?: string;
  productId?: string;
  dateFrom?: string;
  dateTo?: string;
  sort?: "createdNewest" | "orderDateDesc" | "orderDateAsc" | "totalDesc" | "totalAsc";
}

export interface SalesOrderSummaryBucket {
  count: number;
  total: string;
  deposit: string;
}

export interface SalesOrderSummary {
  open: SalesOrderSummaryBucket;
  completed: SalesOrderSummaryBucket;
  cancelled: SalesOrderSummaryBucket;
  /** 2106 still owed — every open order's deposit. */
  unusedDeposit: string;
}

export interface SalesOrderLineInput {
  _id?: string;
  productId: string;
  qty: string;
  unitPrice?: string | null;
  discount?: { mode: "percent" | "amount"; value: string } | null;
}

export interface SalesOrderLinesInput {
  items: SalesOrderLineInput[];
  invoiceDiscount?: { mode: "percent" | "amount"; value: string } | null;
  otherCharges?: { label: string; amount: string }[];
  notes?: string | null;
}

export interface CreateSalesOrderInput extends SalesOrderLinesInput {
  customerId: string;
  branchId: string;
  warehouseId: string;
  orderDate?: string;
  deposit?: { amount: string; accountId: string; at?: string; ref?: string | null } | null;
}

export interface SalesOrderDepositInput {
  amount: string;
  accountId: string;
  at?: string;
  ref?: string | null;
}

export interface SalesOrderInvoicePreviewRow {
  _id: string;
  orderNumber: string;
  orderDate: string;
  status: SalesOrderStatus;
  customerName: string | null;
  readiness: SalesOrderReadiness | null;
}

export interface SalesOrderBulkInvoiceResult {
  done: { _id: string; orderNumber: string; invoiceId: string; invoiceNumber: string }[];
  skipped: {
    _id: string;
    orderNumber: string | null;
    reason: string;
    details?: { field: string; message: string }[] | null;
  }[];
}

export interface SalesOrderWaiting {
  count: number;
  readyCount: number;
  orders: { _id: string; orderNumber: string; orderDate: string; ready: boolean }[];
}

/** One product the till basket is short of — GET /pos/transactions/:id/shortages. */
export interface PosShortage {
  productId: string;
  name: string | null;
  wanted: string;
  physical: string;
  reserved: string;
  available: string;
  missing: string;
}

/** The 409 the till's Bayar answers with when the basket must become an order. */
export interface OrderRequiredData {
  code: "ORDER_REQUIRED";
  shortages: PosShortage[];
  /** Why this basket cannot be an order (no customer, a service line…), or null. */
  notOrderable: string | null;
}
