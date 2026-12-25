"use client";

import { Alert, Button, Card, Spinner, TextField } from "@/components";
import { usePermissions } from "@/features/permissions";

import { useAppBookingSettings } from "../hooks/useAppBookingSettings";

/**
 * PENGATURAN › INTEGRASI › BOOKING DARI APP (A5, 23 Dec 2026) — how the
 * customer app offers start times. The free times themselves come from the
 * branch's opening hours (Pengaturan › Cabang) and the groomers' days
 * (Layanan › Grooming › Pengaturan › Kapasitas); these two numbers only shape
 * how they are offered.
 */
export function AppBookingSettingsCard() {
  const { can } = usePermissions();
  const mayUpdate = can("tenants", "update");
  const state = useAppBookingSettings();
  const { draft, errors } = state;
  const invalid = Object.keys(errors).length > 0;

  return (
    <Card
      title="Booking dari app"
      description="Cara app pelanggan menawarkan jam booking grooming. Booking dari app masuk sebagai Requested tanpa groomer, lalu dikonfirmasi staf di board Grooming."
      action={
        mayUpdate && state.dirty ? (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={state.discard} disabled={state.saving}>
              Batalkan
            </Button>
            <Button onClick={() => void state.save()} loading={state.saving} disabled={invalid}>
              Simpan pengaturan
            </Button>
          </div>
        ) : undefined
      }
    >
      {state.loadError ? (
        <div className="space-y-3">
          <Alert variant="error">{state.loadError}</Alert>
          <Button variant="secondary" onClick={state.retry}>
            Muat ulang
          </Button>
        </div>
      ) : state.loading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-muted">
          <Spinner /> Memuat…
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {!mayUpdate && (
            <Alert variant="info">
              Role kamu hanya bisa melihat pengaturan ini. Mengubahnya perlu izin ubah data usaha.
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Jarak antar jam mulai (menit)"
              inputMode="numeric"
              value={draft.slotStepMin}
              disabled={!mayUpdate || state.saving}
              onChange={(event) =>
                state.setDraft({ ...draft, slotStepMin: event.target.value.replace(/[^\d]/g, "") })
              }
              hint="30 → app menawarkan 09.00, 09.30, 10.00, …"
              error={errors.slotStepMin}
            />
            <TextField
              label="Jeda minimum booking (menit)"
              inputMode="numeric"
              value={draft.leadTimeMin}
              disabled={!mayUpdate || state.saving}
              onChange={(event) =>
                state.setDraft({ ...draft, leadTimeMin: event.target.value.replace(/[^\d]/g, "") })
              }
              hint="120 → booking untuk hari ini paling cepat 2 jam dari sekarang."
              error={errors.leadTimeMin}
            />
          </div>
          <p className="text-sm text-muted">
            Jam kosong dihitung dari jam buka cabang (Pengaturan › Cabang) dan groomer yang masuk serta
            kapasitas hariannya. Cabang tanpa jam buka tidak bisa dibooking dari app.
          </p>
        </div>
      )}
    </Card>
  );
}
