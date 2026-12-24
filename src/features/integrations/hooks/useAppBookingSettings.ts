"use client";

import { useCallback, useEffect, useState } from "react";

import { swalToast } from "@/lib/swal";
import { ApiError } from "@/services/api-error";
import { tenantService } from "@/services/tenant.service";
import type { AppBookingSettings } from "@/types/api";

/** What the server uses until the shop saves its own (tenant.model.js). */
export const APP_BOOKING_DEFAULTS: AppBookingSettings = { slotStepMin: 30, leadTimeMin: 120 };
export const APP_SLOT_STEP_MIN = 5;
export const APP_SLOT_STEP_MAX = 120;
export const APP_LEAD_TIME_MAX = 2880;

/** The draft as the inputs hold it — strings, so a field can be emptied while typing. */
export interface AppBookingDraft {
  slotStepMin: string;
  leadTimeMin: string;
}

const toDraft = (settings: AppBookingSettings): AppBookingDraft => ({
  slotStepMin: String(settings.slotStepMin),
  leadTimeMin: String(settings.leadTimeMin),
});

/** The first thing wrong with the draft, per field. Empty when it can be saved. */
export function appBookingErrors(draft: AppBookingDraft): Partial<Record<keyof AppBookingDraft, string>> {
  const errors: Partial<Record<keyof AppBookingDraft, string>> = {};
  const step = Number(draft.slotStepMin);
  const lead = Number(draft.leadTimeMin);
  if (!Number.isInteger(step) || step < APP_SLOT_STEP_MIN || step > APP_SLOT_STEP_MAX) {
    errors.slotStepMin = `Isi ${APP_SLOT_STEP_MIN}–${APP_SLOT_STEP_MAX} menit.`;
  }
  if (draft.leadTimeMin.trim() === "" || !Number.isInteger(lead) || lead < 0 || lead > APP_LEAD_TIME_MAX) {
    errors.leadTimeMin = `Isi 0–${APP_LEAD_TIME_MAX} menit.`;
  }
  return errors;
}

/**
 * `settings.appBooking`, loaded and saved on its own — the pattern of
 * `useGroomerAppSettings`: its own key on the server, its own button here.
 */
export function useAppBookingSettings() {
  const [saved, setSaved] = useState<AppBookingSettings | null>(null);
  const [draft, setDraft] = useState<AppBookingDraft>(toDraft(APP_BOOKING_DEFAULTS));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let active = true;
    tenantService
      .me()
      .then((tenant) => {
        if (!active) return;
        const next = { ...APP_BOOKING_DEFAULTS, ...(tenant.settings?.appBooking ?? {}) };
        setSaved(next);
        setDraft(toDraft(next));
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadError(error instanceof ApiError ? error.fullMessage : "Pengaturan tidak bisa dimuat.");
        }
      });
    return () => {
      active = false;
    };
  }, [nonce]);

  const retry = useCallback(() => {
    setLoadError(null);
    setNonce((n) => n + 1);
  }, []);

  const errors = appBookingErrors(draft);
  const dirty =
    saved !== null &&
    (draft.slotStepMin !== String(saved.slotStepMin) || draft.leadTimeMin !== String(saved.leadTimeMin));

  async function save() {
    if (!dirty || saving || Object.keys(errors).length > 0) return;
    setSaving(true);
    try {
      // THE WHOLE OBJECT — the server refuses a partial one.
      const tenant = await tenantService.updateSettings({
        appBooking: { slotStepMin: Number(draft.slotStepMin), leadTimeMin: Number(draft.leadTimeMin) },
      });
      const next = { ...APP_BOOKING_DEFAULTS, ...(tenant.settings?.appBooking ?? {}) };
      setSaved(next);
      setDraft(toDraft(next));
      swalToast("Tersimpan — berlaku untuk booking dari app berikutnya");
    } catch (error) {
      swalToast(
        `Belum tersimpan. ${error instanceof ApiError ? error.fullMessage : "Coba lagi."}`,
        "error",
        6000,
      );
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
