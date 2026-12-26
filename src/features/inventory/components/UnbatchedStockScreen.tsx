"use client";

import { SkuText } from "@/components/SkuText";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRightLeft, RotateCcw } from "lucide-react";

import {
  Alert,
  DataTable,
  DEFAULT_PAGE_SIZE,
  FilterBar,
  FilterSelect,
  ListFooter,
  namedOptions,
  withAll,
  type DataTableColumn,
} from "@/components";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth";
import { usePermissions } from "@/features/permissions";
import { usePersistentState } from "@/hooks/usePersistentState";
import { warehouseService } from "@/services/warehouse.service";
import type { Warehouse } from "@/types/api";
import type { UnbatchedStockRow } from "@/types/inventory";
import { accessibleWarehouses } from "@/utils/accessScope";
import { formatMoney, formatQty, toMinor } from "@/utils/decimal";

import { useUnbatchedStock } from "../hooks/useUnbatchedStock";
import { SettleUnbatchedDialog } from "./SettleUnbatchedDialog";

interface Query {
  warehouseId: string;
  page: number;
  limit: number;
}

const DEFAULT_QUERY: Query = { warehouseId: "", page: 1, limit: DEFAULT_PAGE_SIZE };

/**
 * "STOK TANPA BATCH" (26 Des 2026, BO).
 *
 * A product with expiry keeps every unit in a lot. When the till sells while
 * every lot reads zero, the sale goes out with no lot, and the unbatched
 * balance goes below zero. The shelf TOTAL can be right while the lots are not
 * (Pawship RCBSH:KITTEN400 at Surabaya Timur: lot 270713-2 = 3, tanpa batch =
 * −3, total 0), so Stok minus never shows it. This list does, worst first by
 * value, with "Pindahkan ke batch" on each row.
 *
 * Since 26 Des the system closes most of these itself — any goods arriving in
 * an owned lot pay the debt back — so what remains here is older, or waiting
 * for stock.
 */
export function UnbatchedStockScreen() {
  const { user } = useAuth();
  const { can } = usePermissions();
  const mayMove = can("stockMovements", "create");

  const [query, setQueryState] = usePersistentState<Query>(
    "inventory.unbatchedStock",
    DEFAULT_QUERY,
  );
  const setQuery = (patch: Partial<Query>) =>
    setQueryState((prev) => ({ ...prev, ...patch, page: patch.page ?? 1 }));

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  useEffect(() => {
    let active = true;
    warehouseService
      .list({ limit: 100 })
      .then((result) => {
        if (active) setWarehouses(accessibleWarehouses(user, result.items));
      })
      .catch(() => {
        if (active) setWarehouses([]);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const { items, total, totalPages, loading, error, refetch } = useUnbatchedStock({
    page: query.page,
    limit: query.limit,
    warehouseId: query.warehouseId,
  });

  const [moving, setMoving] = useState<UnbatchedStockRow | null>(null);

  const warehouseName = warehouses.find((w) => w._id === query.warehouseId)?.name;
  const scope = warehouseName ? ` di ${warehouseName}` : "";

  const columns: DataTableColumn<UnbatchedStockRow>[] = [
    {
      id: "name",
      header: "Produk",
      cell: (row) => (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/dashboard/inventory/products/${row.productId}`}
              className="font-medium text-foreground hover:text-primary-hover"
            >
              {row.name}
            </Link>
            {!row.isActive && <Badge variant="outline">Nonaktif</Badge>}
          </div>
          <span className="block tabular-nums text-xs text-muted">
            <SkuText value={row.sku} fallback="—" />
          </span>
        </>
      ),
    },
    { id: "warehouse", header: "Gudang", cell: (row) => row.warehouseName ?? "—" },
    {
      id: "qty",
      header: "Tanpa batch",
      align: "right",
      cellClassName: (row) =>
        (toMinor(row.qty) ?? 0n) < 0n
          ? "font-semibold text-danger tabular-nums"
          : "font-semibold tabular-nums",
      cell: (row) => `${formatQty(row.qty)}${row.unit ? ` ${row.unit}` : ""}`,
    },
    {
      id: "lots",
      header: "Batch berisi stok",
      cell: (row) =>
        row.lots.length === 0 ? (
          <span className="text-sm text-muted">Belum ada</span>
        ) : (
          <span className="text-sm">
            {row.lots
              .slice(0, 2)
              .map((lot) => `${lot.batchCode} (${formatQty(lot.qtyRemaining)})`)
              .join(", ")}
            {row.lots.length > 2 && ` +${row.lots.length - 2} lagi`}
          </span>
        ),
    },
    {
      id: "value",
      header: "Nilai",
      align: "right",
      cellClassName: "tabular-nums text-muted",
      cell: (row) => formatMoney(row.value),
    },
    {
      id: "action",
      header: <span className="sr-only">Aksi</span>,
      align: "right",
      cell: (row) =>
        mayMove ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setMoving(row)}
            aria-label={`Pindahkan stok tanpa batch ${row.name}`}
          >
            <ArrowRightLeft className="size-4" />
            Pindahkan ke batch
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert variant="error">
          <span className="flex flex-wrap items-center gap-3">
            {error}
            <Button variant="secondary" size="sm" onClick={refetch}>
              <RotateCcw className="size-4" />
              Coba lagi
            </Button>
          </span>
        </Alert>
      )}

      <FilterBar>
        {warehouses.length > 0 && (
          <FilterSelect
            label="Gudang"
            ariaLabel="Filter gudang"
            value={query.warehouseId}
            options={withAll(
              namedOptions(warehouses, (warehouse) =>
                warehouse.isActive ? warehouse.name : `${warehouse.name} (nonaktif)`,
              ),
              "Semua gudang",
            )}
            onChange={(warehouseId) => setQuery({ warehouseId })}
          />
        )}
      </FilterBar>

      <p className="text-sm text-muted">
        Produk ber-expired yang tercatat keluar atau masuk tanpa batch —
        biasanya karena terjual saat semua batch tercatat 0 (misalnya transaksi
        dobel yang lalu di-void). Total stok bisa saja benar, tapi stok per
        batch salah. Bereskan dengan <strong>Pindahkan ke batch</strong>, atau
        isi baris <strong>Tanpa batch</strong> saat{" "}
        <Link
          href="/dashboard/inventory/opname"
          className="font-medium text-primary hover:text-primary-hover"
        >
          opname
        </Link>
        .
      </p>

      <DataTable
        columns={columns}
        rows={items}
        rowKey={(row) => `${row.productId}-${row.warehouseId}`}
        loading={loading}
        empty={
          <div className="flex flex-col items-center gap-1 py-10 text-center">
            <p className="font-medium text-foreground">
              Tidak ada stok tanpa batch{scope}
            </p>
            <p className="max-w-md text-sm text-muted">
              Semua stok produk ber-expired sudah tercatat di batchnya.
            </p>
          </div>
        }
      />

      {total > 0 && (
        <ListFooter
          page={query.page}
          pageSize={query.limit}
          totalPages={totalPages}
          total={total}
          unit="baris"
          onPageChange={(page) => setQuery({ page })}
          onPageSizeChange={(limit) => setQuery({ limit, page: 1 })}
        />
      )}

      {moving && (
        <SettleUnbatchedDialog
          row={moving}
          onClose={() => setMoving(null)}
          onSaved={refetch}
        />
      )}
    </div>
  );
}
