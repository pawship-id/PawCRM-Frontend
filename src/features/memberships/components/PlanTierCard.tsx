"use client";

import { useEffect, useMemo, useState } from "react";

import { Card, FilterSelect, TextField } from "@/components";
import { membershipService } from "@/services/membership.service";
import type { MembershipTierOption } from "@/types/membership";

import { TIER_RANK_MAX, type PlanDraft } from "../planDraft";

const NONE = "none";
const NEW = "new";

/** What the picker shows for the draft's current tier. */
function pickedValue(draft: Pick<PlanDraft, "tierName">, tiers: MembershipTierOption[], creating: boolean) {
  const code = draft.tierName.trim().toUpperCase();
  if (!code) return creating ? NEW : NONE;
  if (creating) return NEW;
  return tiers.some((tier) => tier.code === code) ? code : NEW;
}

/**
 * TIER MEMBER (A4, 23 Dec 2026) — the member level the customer app shows
 * (LITE, EXPLORER, …). Plans that share a tier name are one level: "LITE" and
 * "LITE RENEW" both pick "Lite". So the picker offers the tiers already in use
 * first, and a new one only when it is really new.
 *
 * The server derives the code from the name (uppercased) and refuses a rank
 * that differs from the other plans of the same tier — that error lands on
 * the Peringkat field as `tier.rank`.
 */
export function PlanTierCard({
  draft,
  planId,
  onChange,
  errors,
}: {
  draft: Pick<PlanDraft, "tierName" | "tierRank">;
  /** The plan being edited, so it is not listed as "dipakai juga oleh" itself. */
  planId?: string;
  onChange: (patch: Partial<Pick<PlanDraft, "tierName" | "tierRank">>) => void;
  errors: Record<string, string>;
}) {
  const [tiers, setTiers] = useState<MembershipTierOption[]>([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let alive = true;
    membershipService
      .listTiers()
      .then((rows) => alive && setTiers(rows ?? []))
      /* Fails soft: without the list, "Tier baru" still works. */
      .catch(() => alive && setTiers([]));
    return () => {
      alive = false;
    };
  }, []);

  const value = pickedValue(draft, tiers, creating);
  const existing = tiers.find((tier) => tier.code === value);
  const sharedWith = existing?.plans.filter((plan) => plan.id !== planId) ?? [];

  const options = useMemo(
    () => [
      { value: NONE, label: "Tanpa tier" },
      ...[...tiers]
        .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
        .map((tier) => ({ value: tier.code, label: tier.name, meta: `Peringkat ${tier.rank}` })),
      { value: NEW, label: "Tier baru…" },
    ],
    [tiers],
  );

  function pick(next: string) {
    if (next === NONE) {
      setCreating(false);
      onChange({ tierName: "", tierRank: "" });
    } else if (next === NEW) {
      setCreating(true);
      onChange({ tierName: "", tierRank: "" });
    } else {
      const tier = tiers.find((row) => row.code === next);
      if (!tier) return;
      setCreating(false);
      onChange({ tierName: tier.name, tierRank: String(tier.rank) });
    }
  }

  return (
    <Card
      title="Tier member"
      description="Level member yang tampil di app pelanggan. Paket perpanjangan pilih tier yang sama dengan paket utamanya."
    >
      <div className="flex flex-col gap-4">
        <FilterSelect
          layout="form"
          label="Tier"
          value={value}
          unsetValue={NONE}
          placeholder="Tanpa tier"
          active={false}
          options={options}
          onChange={pick}
          error={value === NEW ? undefined : errors["tier.rank"] ?? errors.tier}
          hint={
            sharedWith.length > 0
              ? `Dipakai juga oleh: ${sharedWith.map((plan) => plan.name).join(", ")}.`
              : undefined
          }
        />

        {value === NEW ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Nama tier"
              value={draft.tierName}
              placeholder="mis. Explorer"
              maxLength={40}
              onChange={(event) => onChange({ tierName: event.target.value })}
              error={errors["tier.name"]}
            />
            <TextField
              label="Peringkat"
              inputMode="numeric"
              value={draft.tierRank}
              placeholder={`1–${TIER_RANK_MAX}`}
              hint="Makin besar, makin tinggi tiernya."
              onChange={(event) => onChange({ tierRank: event.target.value.replace(/[^\d]/g, "") })}
              error={errors["tier.rank"]}
            />
          </div>
        ) : null}
      </div>
    </Card>
  );
}
