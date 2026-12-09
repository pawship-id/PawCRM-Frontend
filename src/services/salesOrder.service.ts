import { apiClient } from "./api-client";
import type { PageResult } from "@/types/api";
import type {
  CreateSalesOrderInput,
  SalesOrder,
  SalesOrderBulkInvoiceResult,
  SalesOrderDepositInput,
  SalesOrderDetail,
  SalesOrderInvoicePreviewRow,
  SalesOrderLinesInput,
  SalesOrderListQuery,
  SalesOrderSummary,
  SalesOrderWaiting,
  StockAvailability,
} from "@/types/salesOrder";

/**
 * Periode on the wire: a named period by name (the server resolves it in the
 * shop's timezone), picked dates only for "custom", nothing for "all". A
 * caller with no `period` sends its dates as they are.
 */
function periodParams(query: Pick<SalesOrderListQuery, "period" | "dateFrom" | "dateTo">) {
  if (!query.period) return { dateFrom: query.dateFrom, dateTo: query.dateTo };
  if (query.period === "all") return {};
  if (query.period === "custom") return { dateFrom: query.dateFrom, dateTo: query.dateTo };
  return { period: query.period };
}

/** Penjualan › Pesanan — PawCRM-Backend /api/sales-orders (3 December 2026). */
export const salesOrderService = {
  list: (query: SalesOrderListQuery = {}) =>
    apiClient.get<PageResult<SalesOrder>>("/sales-orders", {
      query: {
        page: query.page,
        limit: query.limit,
        search: query.search || undefined,
        status: query.status,
        branchIds: query.branchIds,
        warehouseId: query.warehouseId,
        warehouseIds: query.warehouseIds,
        customerId: query.customerId,
        productId: query.productId,
        ...periodParams(query),
        sort: query.sort,
      },
    }),

  summary: (
    query: Pick<
      SalesOrderListQuery,
      "branchIds" | "warehouseId" | "warehouseIds" | "period" | "dateFrom" | "dateTo"
    > = {},
  ) =>
    apiClient.get<SalesOrderSummary>("/sales-orders/summary", {
      query: {
        branchIds: query.branchIds,
        warehouseId: query.warehouseId,
        warehouseIds: query.warehouseIds,
        ...periodParams(query),
      },
    }),

  getById: (id: string) => apiClient.get<SalesOrderDetail>(`/sales-orders/${id}`),

  create: (input: CreateSalesOrderInput) =>
    apiClient.post<SalesOrderDetail>("/sales-orders", input),

  update: (id: string, input: SalesOrderLinesInput) =>
    apiClient.patch<SalesOrderDetail>(`/sales-orders/${id}`, input),

  addDeposit: (id: string, input: SalesOrderDepositInput) =>
    apiClient.post<SalesOrderDetail>(`/sales-orders/${id}/deposits`, input),

  invoice: (id: string, input: { invoiceDate?: string } = {}) =>
    apiClient.post<{ order: SalesOrderDetail; invoice: { _id: string; invoiceNumber: string } }>(
      `/sales-orders/${id}/invoice`,
      input,
    ),

  invoiceMany: (ids: string[], invoiceDate?: string) =>
    apiClient.post<SalesOrderBulkInvoiceResult>("/sales-orders/invoice", { ids, invoiceDate }),

  previewInvoice: (ids: string[]) =>
    apiClient.post<SalesOrderInvoicePreviewRow[]>("/sales-orders/invoice-preview", { ids }),

  cancel: (id: string, input: { reason: string; accountId?: string | null }) =>
    apiClient.post<SalesOrderDetail>(`/sales-orders/${id}/cancel`, input),

  activity: (id: string) =>
    apiClient.get<
      {
        _id: string;
        action: string;
        createdAt: string;
        userId: string | null;
        userName?: string | null;
        metadata: Record<string, unknown>;
      }[]
    >(`/sales-orders/${id}/activity`),

  /**
   * Fisik · dipesan · tersedia for products at one warehouse. With `orderId`
   * (Ubah pesanan), tersedia is what THAT order can take — fisik less the
   * older orders — as its own page reads.
   */
  availability: (warehouseId: string, productIds: string[], orderId?: string) =>
    apiClient.get<(StockAvailability & { productId: string })[]>("/sales-orders/availability", {
      query: { warehouseId, productIds, ...(orderId ? { orderId } : {}) },
    }),

  /** Goods-receipt banner: open orders waiting for these products. */
  waiting: (warehouseId: string, productIds: string[]) =>
    apiClient.get<SalesOrderWaiting>("/sales-orders/waiting", {
      query: { warehouseId, productIds },
    }),
};
