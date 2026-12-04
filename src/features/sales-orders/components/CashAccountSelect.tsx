"use client";

import { useEffect, useState } from "react";

import { FilterSelect } from "@/components";
import { CASH_ACCOUNT_CATEGORY } from "@/features/accounting";
import { cashBankAccounts } from "@/features/cash-transactions/hooks/useCashBankAccountOptions";
import { chartOfAccountsService } from "@/services/chartOfAccounts.service";
import type { ChartOfAccount } from "@/types/accounting";

/**
 * A Kas & Bank account — where a deposit comes in, or goes back out on a
 * cancellation. Every active `cash_bank` account, in code order (ui-rules §16).
 */
export function CashAccountSelect({
  label,
  value,
  onChange,
  error,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  error?: string;
  disabled?: boolean;
}) {
  const [accounts, setAccounts] = useState<ChartOfAccount[]>([]);

  useEffect(() => {
    let active = true;
    chartOfAccountsService
      .list({ accountCategory: CASH_ACCOUNT_CATEGORY, isActive: true, limit: 100 })
      .then((result) => {
        if (!active) return;
        const usable = cashBankAccounts(result.items);
        setAccounts(usable);
        if (usable.length === 1 && !value) onChange(usable[0]._id);
      })
      .catch(() => {
        if (active) setAccounts([]);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <FilterSelect
      layout="form"
      label={label}
      active={false}
      placeholder="Pilih akun Kas & Bank"
      value={value}
      unsetValue=""
      searchable
      disabled={disabled}
      error={error}
      options={accounts.map((account) => ({
        value: account._id,
        label: `${account.code} · ${account.name}`,
      }))}
      onChange={onChange}
    />
  );
}
