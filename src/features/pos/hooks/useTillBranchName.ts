"use client";

import { useEffect, useState } from "react";

import { branchService } from "@/services/branch.service";

const STORAGE_PREFIX = "buloo.pos.branchName.";

function remembered(branchId: string): string | null {
  try {
    return window.localStorage.getItem(STORAGE_PREFIX + branchId);
  } catch {
    return null;
  }
}

/**
 * The name of the branch this till is selling at, for the shift bar (4 Des 2026:
 * a cashier should see at a glance which shop's drawer is open).
 *
 * REMEMBERED ON THE DEVICE so the name still shows when the till goes offline —
 * the shift bar stays up while selling offline, and a blank where the branch
 * was would read as "no branch".
 */
export function useTillBranchName(branchId: string | null | undefined): string | null {
  const [fetched, setFetched] = useState<{ branchId: string; name: string } | null>(null);

  useEffect(() => {
    if (!branchId) return;

    let active = true;
    // Wrapped so a branch service that throws synchronously still lands in catch.
    Promise.resolve()
      .then(() => branchService.getById(branchId))
      .then((branch) => {
        if (!active || !branch?.name) return;
        setFetched({ branchId, name: branch.name });
        try {
          window.localStorage.setItem(STORAGE_PREFIX + branchId, branch.name);
        } catch {
          /* Storage full or blocked — the name just will not survive offline. */
        }
      })
      .catch(() => {
        /* Offline or no access: the remembered name, if any, stands. */
      });

    return () => {
      active = false;
    };
  }, [branchId]);

  if (!branchId) return null;
  if (fetched?.branchId === branchId) return fetched.name;
  return remembered(branchId);
}
