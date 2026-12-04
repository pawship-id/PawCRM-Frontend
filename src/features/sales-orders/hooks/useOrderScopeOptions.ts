"use client";

import { useEffect, useState } from "react";

import type { ScopeWarehouseOption } from "@/components";
import { useAuth } from "@/features/auth";
import { branchService } from "@/services/branch.service";
import { warehouseService } from "@/services/warehouse.service";
import { accessibleBranches, accessibleWarehouses } from "@/utils/accessScope";

/**
 * The Cabang and Gudang a Pesanan list may be filtered by — the user's own,
 * read from the master lists (the Faktur list's filter-options endpoint needs
 * `customerInvoices:read`, which a pesanan reader may not hold).
 *
 * A gudang with no cabang of its own is a central one: offered under every
 * cabang (`branchIds: "all"`), as the Faktur panel does.
 */
export function useOrderScopeOptions() {
  const { user } = useAuth();
  const [branches, setBranches] = useState<Array<{ _id: string; name: string }>>([]);
  const [warehouses, setWarehouses] = useState<ScopeWarehouseOption[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([branchService.list({ limit: 100 }), warehouseService.list({ isActive: true })])
      .then(([branchPage, warehousePage]) => {
        if (!active) return;
        setBranches(accessibleBranches(user, branchPage.items));
        setWarehouses(
          accessibleWarehouses(user, warehousePage.items).map((warehouse) => ({
            _id: warehouse._id,
            name: warehouse.name,
            branchIds: warehouse.defaultBranchId ? [warehouse.defaultBranchId] : "all",
            homeBranchId: warehouse.defaultBranchId ?? null,
          })),
        );
      })
      // Best effort: without them the panel offers Status and Periode only.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user]);

  return { branches, warehouses };
}
