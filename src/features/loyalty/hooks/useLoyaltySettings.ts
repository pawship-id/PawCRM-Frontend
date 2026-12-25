"use client";

import { useCallback, useEffect, useState } from "react";

import { swalToast } from "@/lib/swal";
import { ApiError } from "@/services/api-error";
import { loyaltyService } from "@/services/loyalty.service";
import type { LoyaltyChannel, LoyaltySettings } from "@/types/loyalty";

/** The inputs hold strings, so a field can be emptied while typing. */
export interface LoyaltyDraft {
  enabled: boolean;
  pointsPerAmount: string;
  amount: string;
  includeMembershipPackages: boolean;
  channels: LoyaltyChannel[];
  redeemEnabled: boolean;
  pointValue: string;
  minPoints: string;
  maxPercentOfBill: string;
}

type DraftErrors = Partial<Record<keyof LoyaltyDraft, string>>;

const toDraft = (s: LoyaltySettings): LoyaltyDraft => ({
  enabled: s.enabled,
  pointsPerAmount: String(s.purchase.pointsPerAmount),
  amount: String(s.purchase.amount),
  includeMembershipPackages: s.purchase.includeMembershipPackages,
  channels: [...s.purchase.channels],
  redeemEnabled: s.redeem.enabled,
  pointValue: String(s.redeem.pointValue),
  minPoints: String(s.redeem.minPoints),
  maxPercentOfBill: String(s.redeem.maxPercentOfBill),
});

const fromDraft = (d: LoyaltyDraft): LoyaltySettings => ({
  enabled: d.enabled,
  purchase: {
    pointsPerAmount: Number(d.pointsPerAmount),
    amount: Number(d.amount),
    includeMembershipPackages: d.includeMembershipPackages,
    channels: d.channels,
  },
  redeem: {
    enabled: d.redeemEnabled,
    pointValue: Number(d.pointValue),
    minPoints: Number(d.minPoints),
    maxPercentOfBill: Number(d.maxPercentOfBill),
  },
});

function intIn(value: string, min: number, max: number): boolean {
  if (value.trim() === "") return false;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max;
}

/** The first thing wrong with each field. Empty when the draft can be saved. */
export function loyaltyDraftErrors(d: LoyaltyDraft): DraftErrors {
  const errors: DraftErrors = {};
  if (!intIn(d.pointsPerAmount, 0, 1000)) errors.pointsPerAmount = "Isi 0–1.000 poin.";
  if (!intIn(d.amount, 1, 1_000_000)) errors.amount = "Isi Rp 1 – Rp 1.000.000.";
  if (!intIn(d.pointValue, 1, 1_000_000)) errors.pointValue = "Isi Rp 1 – Rp 1.000.000.";
  if (!intIn(d.minPoints, 0, 10_000_000)) errors.minPoints = "Isi 0 atau lebih.";
  if (!intIn(d.maxPercentOfBill, 1, 100)) errors.maxPercentOfBill = "Isi 1–100%.";
  return errors;
}

/** `settings.loyalty`, loaded and saved whole through /api/loyalty/settings. */
export function useLoyaltySettings() {
  const [saved, setSaved] = useState<LoyaltySettings | null>(null);
  const [draft, setDraft] = useState<LoyaltyDraft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let active = true;
    loyaltyService
      .getSettings()
      .then((settings) => {
        if (!active) return;
        setSaved(settings);
        setDraft(toDraft(settings));
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof ApiError ? error.fullMessage : "Pengaturan tidak bisa dimuat.");
      });
    return () => {
      active = false;
    };
  }, [nonce]);

  const retry = useCallback(() => {
    setLoadError(null);
    setNonce((n) => n + 1);
  }, []);

  const errors = draft ? loyaltyDraftErrors(draft) : {};
  const dirty =
    saved !== null && draft !== null && JSON.stringify(toDraft(saved)) !== JSON.stringify(draft);

  async function save() {
    if (!draft || !dirty || saving || Object.keys(errors).length > 0) return;
    setSaving(true);
    try {
      const next = await loyaltyService.updateSettings(fromDraft(draft));
      setSaved(next);
      setDraft(toDraft(next));
      swalToast("Pengaturan loyalti tersimpan");
    } catch (error) {
      swalToast(`Belum tersimpan. ${error instanceof ApiError ? error.fullMessage : "Coba lagi."}`, "error", 6000);
    } finally {
      setSaving(false);
    }
  }

  return {
    loading: saved === null && loadError === null,
    loadError,
    retry,
    draft,
    setDraft,
    errors,
    dirty,
    saving,
    save,
    discard: () => saved && setDraft(toDraft(saved)),
  };
}
