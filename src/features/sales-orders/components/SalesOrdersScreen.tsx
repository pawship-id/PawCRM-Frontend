"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Ban, FileText, Eye, Pencil, Plus } from "lucide-react";

import {
  Alert,
  DataTable,
  ListFooter,
  RowLinkMenu,
  StatTile,
  type DataTableColumn,
  type SortOptions,
} from "@/components";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { Can, usePermissions } from "@/features/permissions";
import { SalesModuleHeader } from "@/features/sales";
import type { SalesOrder, SalesOrderListQuery, SalesOrderStatus } from "@/types/salesOrder";
import { formatMoney } from "@/utils/decimal";

import { useSalesOrders, DEFAULT_ORDER_QUERY } from "../hooks/useSalesOrders";
import { formatDate, orderHref, ORDERS_HREF } from "../labels";
import { BulkInvoiceDialog } from "./BulkInvoiceDialog";
import { CancelOrderDialog } from "./CancelOrderDialog";
import { SalesOrderStatusBadge } from "./SalesOrderStatusBadge";
import { SalesOrdersToolbar } from "./SalesOrdersToolbar";

type StatusLens = "open" | "completed" | "cancelled" | "all";

function lensOf(status: SalesOrderStatus[] | undefined): StatusLens {
  if (!status || status.length !== 1) return "all";
  return status[0];
}

type OrderSort = NonNullable<SalesOrderListQuery["sort"]>;

const SORTS: SortOptions<OrderSort> = {
  orderNumber: { asc: "orderDateAsc", desc: "orderDateDesc", first: "desc" },
  total: { asc: "totalAsc", desc: "totalDesc", first: "desc" },
};

/**
 * Penjualan › Pesanan (BO, 3 December 2026) — orders taken while the shelf
 * was short. Tiles, the Faktur list's toolbar (search + Filter (n): Status,
 * Cabang, Gudang, Periode), a selection bar that never changes height, and
 * the table.
 */
export function SalesOrdersScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { can } = usePermissions();
  const initialStatus = params.get("status");
  const { orders, pagination, query, setQuery, summary, loading, error, refetch } = useSalesOrders({
    ...DEFAULT_ORDER_QUERY,
    status:
      initialStatus === "all"
        ? undefined
        : initialStatus && ["open", "completed", "cancelled"].includes(initialStatus)
          ? [initialStatus as SalesOrderStatus]
          : DEFAULT_ORDER_QUERY.status,
  });

  const [search, setSearch] = useState(query.search ?? "");
  const [selected, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState<string[] | null>(null);
  const [cancelling, setCancelling] = useState<SalesOrder | null>(null);

  useEffect(() => {
    const handle = setTimeout(() => {
      if ((query.search ?? "") !== search) setQuery({ search });
    }, 300);
    return () => clearTimeout(handle);
  }, [search, query.search, setQuery]);

  // A selection only means something for rows still on screen and still open.
  const selectable = useMemo(
    () => orders.filter((order) => order.status === "open").map((order) => order._id),
    [orders],
  );
  const picked = selected.filter((id) => selectable.includes(id));
  const allPicked = selectable.length > 0 && picked.length === selectable.length;
  const lens = lensOf(query.status);

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }

  const columns: DataTableColumn<SalesOrder>[] = [
    {
      id: "select",
      header: (
        <Checkbox
          aria-label="Pilih semua pesanan Dibuat"
          checked={allPicked}
          disabled={selectable.length === 0}
          onCheckedChange={(value) => setSelected(value ? selectable : [])}
        />
      ),
      headClassName: "w-10",
      cell: (order) =>
        order.status === "open" ? (
          <Checkbox
            aria-label={`Pilih ${order.orderNumber}`}
            checked={picked.includes(order._id)}
            onClick={(event) => event.stopPropagation()}
            onCheckedChange={() => toggle(order._id)}
          />
        ) : null,
    },
    {
      id: "orderNumber",
      header: "Pesanan",
      cell: (order) => (
        <div className="flex flex-col">
          <Link
            href={orderHref(order._id)}
            className="font-semibold tabular-nums text-primary-hover hover:underline"
            onClick={(event) => event.stopPropagation()}
          >
            {order.orderNumber}
          </Link>
          <span className="text-xs text-muted tabular-nums">
            {formatDate(order.orderDate)}
            {order.source === "pos" ? " · Kasir" : ""}
          </span>
        </div>
      ),
    },
    {
      id: "customer",
      header: "Pelanggan",
      cell: (order) => (
        <div className="flex max-w-56 flex-col">
          <span className="truncate font-medium">{order.customerName ?? "—"}</span>
          <span className="truncate text-xs text-muted">
            {order.items.map((item) => `${item.name} × ${Number(item.qty).toLocaleString("id-ID")}`).join(", ")}
          </span>
        </div>
      ),
    },
    {
      id: "total",
      header: "Nilai",
      align: "right",
      cell: (order) => <span className="tabular-nums">{formatMoney(order.total)}</span>,
    },
    {
      id: "deposit",
      header: "Uang muka",
      align: "right",
      cell: (order) => (
        <span
          className={cn(
            "font-semibold tabular-nums",
            order.status === "cancelled" && "font-normal text-muted line-through",
          )}
        >
          {formatMoney(order.depositAmount)}
        </span>
      ),
    },
    {
      id: "invoice",
      header: "Faktur",
      cell: (order) =>
        order.invoiceId ? (
          <Link
            href={`/dashboard/sales/invoice/${order.invoiceId}`}
            className="font-semibold tabular-nums text-primary-hover hover:underline"
            onClick={(event) => event.stopPropagation()}
          >
            {order.invoiceNumber}
          </Link>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      id: "status",
      header: "Status",
      cell: (order) => <SalesOrderStatusBadge status={order.status} />,
    },
    {
      id: "actions",
      header: <span className="sr-only">Aksi</span>,
      align: "right",
      cell: (order) => (
        <RowLinkMenu
          name={order.orderNumber}
          links={[
            { href: orderHref(order._id), label: "Lihat detail", icon: <Eye className="size-4" /> },
            ...(order.status === "open" && can("salesOrders", "update")
              ? [{ href: `${orderHref(order._id)}/edit`, label: "Ubah", icon: <Pencil className="size-4" /> }]
              : []),
          ]}
          actions={
            order.status === "open"
              ? [
                  ...(can("salesOrders", "invoice")
                    ? [
                        {
                          label: "Jadikan faktur",
                          icon: <FileText className="size-4" />,
                          onSelect: () => setBulk([order._id]),
                        },
                      ]
                    : []),
                  ...(can("salesOrders", "cancel")
                    ? [
                        {
                          label: "Batalkan pesanan",
                          icon: <Ban className="size-4" />,
                          destructive: true,
                          onSelect: () => setCancelling(order),
                        },
                      ]
                    : []),
                ]
              : []
          }
        />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <SalesModuleHeader
        action={
          <Can feature="salesOrders" action="create">
            <Button size="lg" asChild>
              <Link href={`${ORDERS_HREF}/new`}>
                <Plus className="size-4" />
                Buat pesanan
              </Link>
            </Button>
          </Can>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Dibuat"
          value={`${summary?.open.count ?? 0} pesanan`}
          caption={formatMoney(summary?.open.total ?? "0")}
          loading={!summary && loading}
          active={lens === "open"}
          onClick={() => setQuery({ status: ["open"] })}
        />
        <StatTile
          label="Selesai"
          value={`${summary?.completed.count ?? 0} pesanan`}
          caption="sudah jadi faktur"
          tone="success"
          loading={!summary && loading}
          active={lens === "completed"}
          onClick={() => setQuery({ status: ["completed"] })}
        />
        <StatTile
          label="Uang muka belum terpakai"
          value={formatMoney(summary?.unusedDeposit ?? "0")}
          caption="akun 2106"
          hint="Uang muka dari pesanan yang masih Dibuat. Ini utang ke pelanggan (2106 Uang Muka Pelanggan) sampai pesanannya dijadikan faktur atau dibatalkan."
          loading={!summary && loading}
        />
        <StatTile
          label="Batal"
          value={`${summary?.cancelled.count ?? 0} pesanan`}
          caption="uang muka dikembalikan"
          tone="danger"
          loading={!summary && loading}
          active={lens === "cancelled"}
          onClick={() => setQuery({ status: ["cancelled"] })}
        />
      </div>

      <SalesOrdersToolbar
        query={query}
        search={search}
        onSearch={setSearch}
        onChange={(patch) => {
          if (patch.status) setSelected([]);
          setQuery(patch);
        }}
      />

      {/* THE SELECTION BAR NEVER CHANGES HEIGHT, so the table does not jump. */}
      <Can feature="salesOrders" action="invoice">
        <div
          className={cn(
            "flex min-h-12 flex-wrap items-center gap-3 rounded-lg border px-4 py-1.5 text-sm",
            picked.length
              ? "border-primary/20 bg-surface-selected"
              : "border-dashed border-border",
          )}
        >
          <b className={cn("tabular-nums", picked.length ? "text-primary" : "text-muted")}>
            {picked.length ? `${picked.length} pesanan dipilih` : "Belum ada pesanan dipilih"}
          </b>
          <span className="text-muted">
            {picked.length
              ? "Stok dicek per pesanan saat dijadikan faktur."
              : "Centang pesanan Dibuat untuk dijadikan faktur sekaligus."}
          </span>
          <div className="ml-auto flex gap-2">
            <Button variant="secondary" size="sm" disabled={!picked.length} onClick={() => setSelected([])}>
              Batal pilih
            </Button>
            <Button size="sm" disabled={!picked.length} onClick={() => setBulk(picked)}>
              <FileText className="size-4" />
              Jadikan faktur
            </Button>
          </div>
        </div>
      </Can>

      {error ? <Alert variant="error">{error}</Alert> : null}

      <DataTable
        columns={columns}
        rows={orders}
        rowKey={(order) => order._id}
        loading={loading}
        onRowClick={(order) => router.push(orderHref(order._id))}
        rowClassName={(order) => (picked.includes(order._id) ? "bg-navy-100" : undefined)}
        sort={{
          value: query.sort ?? "createdNewest",
          options: SORTS,
          onChange: (next) => setQuery({ sort: next }),
        }}
        empty={
          <div className="flex flex-col items-center gap-1 py-6 text-center">
            <p className="font-medium">
              {lens === "open" ? "Belum ada pesanan yang menunggu barang." : "Belum ada pesanan di sini."}
            </p>
            <p className="text-sm text-muted">
              Pesanan dibuat dari kasir saat stok kurang, atau lewat Buat pesanan.
            </p>
          </div>
        }
      />

      <ListFooter
        page={pagination.page}
        pageSize={query.limit ?? pagination.limit}
        total={pagination.total}
        totalPages={pagination.totalPages}
        unit="pesanan"
        onPageChange={(page) => setQuery({ page })}
        onPageSizeChange={(limit) => setQuery({ limit, page: 1 })}
      />

      {bulk ? (
        <BulkInvoiceDialog
          ids={bulk}
          onClose={() => setBulk(null)}
          onDone={() => {
            setBulk(null);
            setSelected([]);
            refetch();
          }}
        />
      ) : null}

      {cancelling ? (
        <CancelOrderDialog
          order={cancelling}
          onClose={() => setCancelling(null)}
          onDone={() => {
            setCancelling(null);
            refetch();
          }}
        />
      ) : null}
    </div>
  );
}
