"use client";

import { useState } from "react";
import { ListFilter } from "lucide-react";

import {
  FilterBar,
  FilterCheckMenu,
  FilterDateRange,
  FilterField,
  FilterPanel,
  FilterPills,
  FilterSearch,
  FilterTrigger,
  branchesAfterWarehouses,
  namedOptions,
  warehousesAfterBranches,
  warehousesOffered,
  type FilterOption,
} from "@/components";
import { PERIODS } from "@/features/sales/components/ReceivablesToolbar";
import type { OrderPeriodChoice, SalesOrderListQuery, SalesOrderStatus } from "@/types/salesOrder";

import { DEFAULT_ORDER_QUERY } from "../hooks/useSalesOrders";
import { useOrderScopeOptions } from "../hooks/useOrderScopeOptions";

const STATUS_OPTIONS: FilterOption<SalesOrderStatus>[] = [
  { value: "open", label: "Dibuat" },
  { value: "completed", label: "Selesai" },
  { value: "cancelled", label: "Batal" },
];

const DEFAULT_STATUS = DEFAULT_ORDER_QUERY.status ?? [];

const sameSet = <T,>(a: T[], b: T[]) => a.length === b.length && a.every((value) => b.includes(value));

/** What the panel's Reset puts back: the screen's own default view. */
export const CLEARED_ORDER_FILTERS: Partial<SalesOrderListQuery> = {
  status: DEFAULT_STATUS,
  branchIds: [],
  warehouseIds: [],
  period: "all",
  dateFrom: undefined,
  dateTo: undefined,
};

/**
 * `Filter (n)` — every field the panel holds that is off its default. Status
 * counts only when it is not the screen's default "Dibuat".
 */
export function countOrderFilters(query: SalesOrderListQuery): number {
  return (
    (sameSet(query.status ?? [], DEFAULT_STATUS) ? 0 : 1) +
    ((query.branchIds?.length ?? 0) > 0 ? 1 : 0) +
    ((query.warehouseIds?.length ?? 0) > 0 ? 1 : 0) +
    ((query.period ?? "all") === "all" ? 0 : 1)
  );
}

interface Draft {
  status: SalesOrderStatus[];
  branchIds: string[];
  warehouseIds: string[];
  period: OrderPeriodChoice;
  dateFrom: string;
  dateTo: string;
}

/**
 * Penjualan › Pesanan's toolbar — THE FAKTUR LIST'S SHAPE (BO, 4 December
 * 2026): search filling the row, and one `Filter (n)` button holding Status,
 * Cabang, Gudang and Periode. Fields wait for Terapkan; Reset applies at once.
 * The table's headers sort, so there is no Urutkan.
 */
export function SalesOrdersToolbar({
  query,
  search,
  onSearch,
  onChange,
}: {
  query: SalesOrderListQuery;
  search: string;
  onSearch: (value: string) => void;
  onChange: (patch: Partial<SalesOrderListQuery>) => void;
}) {
  return (
    <FilterBar
      searchPlacement="leading"
      searchClassName="min-w-[12rem] flex-1"
      search={
        <FilterSearch
          value={search}
          onChange={onSearch}
          placeholder="Cari nomor pesanan, pelanggan, SKU, atau catatan…"
          ariaLabel="Cari pesanan"
          fill
        />
      }
    >
      <SalesOrdersFilterPanel query={query} onChange={onChange} />
    </FilterBar>
  );
}

function SalesOrdersFilterPanel({
  query,
  onChange,
}: {
  query: SalesOrderListQuery;
  onChange: (patch: Partial<SalesOrderListQuery>) => void;
}) {
  const { branches, warehouses } = useOrderScopeOptions();

  const seed = (): Draft => ({
    status: query.status ?? [],
    branchIds: query.branchIds ?? [],
    warehouseIds: query.warehouseIds ?? [],
    period: query.period ?? "all",
    dateFrom: query.dateFrom ?? "",
    dateTo: query.dateTo ?? "",
  });

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(seed);
  const count = countOrderFilters(query);

  // A ticked gudang stays offered even when the cabang beside it do not cover it.
  const visibleWarehouses = warehousesOffered(warehouses, draft.branchIds, draft.warehouseIds);

  function patch(change: Partial<Draft>) {
    setDraft((prev) => ({ ...prev, ...change }));
  }

  function onOpenChange(next: boolean) {
    if (next) setDraft(seed());
    setOpen(next);
  }

  function apply() {
    const change: Partial<SalesOrderListQuery> = {};
    const dateFrom = draft.period === "custom" ? draft.dateFrom || undefined : undefined;
    const dateTo = draft.period === "custom" ? draft.dateTo || undefined : undefined;

    if (!sameSet(draft.status, query.status ?? [])) change.status = draft.status;
    if (!sameSet(draft.branchIds, query.branchIds ?? [])) change.branchIds = draft.branchIds;
    if (!sameSet(draft.warehouseIds, query.warehouseIds ?? [])) change.warehouseIds = draft.warehouseIds;
    if (draft.period !== (query.period ?? "all")) change.period = draft.period;
    if (dateFrom !== query.dateFrom) change.dateFrom = dateFrom;
    if (dateTo !== query.dateTo) change.dateTo = dateTo;

    if (Object.keys(change).length > 0) onChange(change);
    setOpen(false);
  }

  function reset() {
    onChange(CLEARED_ORDER_FILTERS);
    setOpen(false);
  }

  return (
    <>
      <FilterTrigger
        label={count === 0 ? "Filter" : `Filter (${count})`}
        active={count > 0}
        icon={<ListFilter className="size-4" />}
        aria-label="Filter"
        onClick={() => onOpenChange(true)}
      />

      <FilterPanel open={open} onOpenChange={onOpenChange} onReset={reset} onApply={apply}>
        <FilterCheckMenu
          label="Status"
          allLabel="Semua status"
          unit="status"
          options={STATUS_OPTIONS}
          selected={draft.status}
          onChange={(status) => patch({ status: status as SalesOrderStatus[] })}
        />
        <FilterCheckMenu
          label="Cabang"
          allLabel="Semua cabang"
          unit="cabang"
          options={namedOptions(branches)}
          selected={draft.branchIds}
          onChange={(branchIds) =>
            patch({
              branchIds,
              warehouseIds: warehousesAfterBranches(warehouses, branchIds, draft.warehouseIds),
            })
          }
        />
        <FilterCheckMenu
          label="Gudang"
          allLabel="Semua gudang"
          unit="gudang"
          options={namedOptions(visibleWarehouses)}
          selected={draft.warehouseIds}
          onChange={(warehouseIds) =>
            patch({
              warehouseIds,
              branchIds: branchesAfterWarehouses(warehouses, draft.branchIds, draft.warehouseIds, warehouseIds),
            })
          }
        />
        <FilterField label="Periode" className="sm:col-span-2">
          <FilterPills
            ariaLabel="Filter periode"
            value={draft.period}
            options={PERIODS}
            onChange={(period) => patch({ period })}
          />
        </FilterField>
        {draft.period === "custom" && (
          <div className="sm:col-span-2">
            <FilterDateRange
              layout="field"
              label="Tanggal pesanan"
              from={draft.dateFrom}
              to={draft.dateTo}
              presets={[]}
              onApply={({ from, to }) => patch({ dateFrom: from, dateTo: to })}
            />
          </div>
        )}
      </FilterPanel>
    </>
  );
}
