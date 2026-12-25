"use client";

import { Alert, Button, Card, CheckRow, CheckRowGroup, Spinner, TextField } from "@/components";
import { usePermissions } from "@/features/permissions";
import type { LoyaltyChannel } from "@/types/loyalty";

import { useLoyaltySettings, type LoyaltyDraft } from "../hooks/useLoyaltySettings";
import { formatPoints, formatRupiah } from "../labels";

const digits = (value: string) => value.replace(/[^\d]/g, "");

const CHANNELS: { value: LoyaltyChannel; label: string; description: string }[] = [
  { value: "pos", label: "Kasir", description: "Transaksi kasir yang sudah lunas." },
  { value: "invoice", label: "Faktur penjualan", description: "Faktur yang sudah lunas. Faktur Shopee/TikTok tidak dapat poin." },
];

/**
 * PROMOSI › LOYALTI › PENGATURAN (B1, 25 Dec 2026) — the program's rule book:
 * whether it runs, how a purchase earns points, and how points are spent.
 * Activity points, stamps, tiers and leaderboard prizes join this screen with
 * the stages that use them.
 */
export function LoyaltySettingsScreen() {
  const { can } = usePermissions();
  const mayUpdate = can("loyaltySettings", "update");
  const state = useLoyaltySettings();
  const { draft, errors } = state;
  const invalid = Object.keys(errors).length > 0;
  const locked = !mayUpdate || state.saving;

  const patch = (next: Partial<LoyaltyDraft>) => draft && state.setDraft({ ...draft, ...next });

  if (state.loadError) {
    return (
      <Card>
        <div className="space-y-3">
          <Alert variant="error">{state.loadError}</Alert>
          <Button variant="secondary" onClick={state.retry}>
            Muat ulang
          </Button>
        </div>
      </Card>
    );
  }

  if (state.loading || !draft) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted">
        <Spinner /> Memuat pengaturan…
      </div>
    );
  }

  const perAmount = Number(draft.pointsPerAmount) || 0;
  const amount = Number(draft.amount) || 0;
  const example = amount > 0 ? Math.floor(150_000 / amount) * perAmount : 0;

  return (
    <div className="flex flex-col gap-6">
      {mayUpdate && state.dirty && (
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={state.discard} disabled={state.saving}>
            Batal
          </Button>
          <Button onClick={() => void state.save()} loading={state.saving} disabled={invalid}>
            Simpan pengaturan loyalti
          </Button>
        </div>
      )}

      {!mayUpdate && (
        <Alert variant="info">Role kamu hanya bisa melihat pengaturan ini. Mengubahnya perlu izin ubah pengaturan loyalti.</Alert>
      )}

      <Alert variant="info">
        Poin dari belanja dan pakai poin di kasir sedang disiapkan. Pengaturan ini langsung dipakai begitu fiturnya aktif.
        Koreksi poin manual di profil pelanggan sudah bisa dipakai sekarang.
      </Alert>

      <Card title="Program loyalti" description="Saklar utama. Saat mati, pelanggan tidak dapat atau memakai poin di mana pun. Saldo yang sudah ada tetap tersimpan.">
        <CheckRowGroup>
          <CheckRow
            label="Program loyalti aktif"
            description="Pelanggan dapat poin dari belanja dan bisa memakainya sebagai potongan."
            checked={draft.enabled}
            onCheckedChange={(enabled) => patch({ enabled })}
            disabled={locked}
          />
        </CheckRowGroup>
      </Card>

      <Card title="Poin dari belanja" description="Dihitung dari yang benar-benar dibayar, dibulatkan ke bawah. Poin masuk saat transaksi lunas.">
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Poin yang didapat"
              inputMode="numeric"
              value={draft.pointsPerAmount}
              onChange={(e) => patch({ pointsPerAmount: digits(e.target.value) })}
              disabled={locked}
              error={errors.pointsPerAmount}
            />
            <TextField
              label="Setiap belanja (Rp)"
              inputMode="numeric"
              value={draft.amount}
              onChange={(e) => patch({ amount: digits(e.target.value) })}
              disabled={locked}
              error={errors.amount}
            />
          </div>
          <p className="text-sm text-muted">
            Contoh: belanja {formatRupiah(150_000)} → <span className="font-semibold text-foreground tabular-nums">{formatPoints(example)} poin</span>.
          </p>
          <CheckRowGroup>
            {CHANNELS.map((channel) => (
              <CheckRow
                key={channel.value}
                label={channel.label}
                description={channel.description}
                checked={draft.channels.includes(channel.value)}
                onCheckedChange={(on) =>
                  patch({
                    channels: on
                      ? [...draft.channels, channel.value]
                      : draft.channels.filter((c) => c !== channel.value),
                  })
                }
                disabled={locked}
              />
            ))}
            <CheckRow
              label="Pembelian paket membership dapat poin"
              description="Kalau mati, baris paket membership tidak ikut dihitung."
              checked={draft.includeMembershipPackages}
              onCheckedChange={(includeMembershipPackages) => patch({ includeMembershipPackages })}
              disabled={locked}
            />
          </CheckRowGroup>
        </div>
      </Card>

      <Card title="Pakai poin" description="Poin dipakai sebagai potongan di kasir, dihitung paling akhir setelah potongan lain.">
        <div className="flex flex-col gap-4">
          <CheckRowGroup>
            <CheckRow
              label="Poin bisa dipakai"
              description="Kalau mati, pelanggan tetap dapat poin tapi belum bisa memakainya."
              checked={draft.redeemEnabled}
              onCheckedChange={(redeemEnabled) => patch({ redeemEnabled })}
              disabled={locked}
            />
          </CheckRowGroup>
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField
              label="Nilai 1 poin (Rp)"
              inputMode="numeric"
              value={draft.pointValue}
              onChange={(e) => patch({ pointValue: digits(e.target.value) })}
              disabled={locked || !draft.redeemEnabled}
              error={errors.pointValue}
            />
            <TextField
              label="Minimal poin sekali pakai"
              inputMode="numeric"
              value={draft.minPoints}
              onChange={(e) => patch({ minPoints: digits(e.target.value) })}
              disabled={locked || !draft.redeemEnabled}
              hint="0 = tanpa minimal."
              error={errors.minPoints}
            />
            <TextField
              label="Maksimal dari tagihan (%)"
              inputMode="numeric"
              value={draft.maxPercentOfBill}
              onChange={(e) => patch({ maxPercentOfBill: digits(e.target.value) })}
              disabled={locked || !draft.redeemEnabled}
              hint="100 = boleh menutup seluruh tagihan."
              error={errors.maxPercentOfBill}
            />
          </div>
        </div>
      </Card>
    </div>
  );
}
