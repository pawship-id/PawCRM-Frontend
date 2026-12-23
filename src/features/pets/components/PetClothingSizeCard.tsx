"use client";

import { useState } from "react";

import { Card, SelectField, TextField } from "@/components";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/features/permissions";
import { swalToast } from "@/lib/swal";
import { ApiError } from "@/services/api-error";
import { petService } from "@/services/pet.service";
import { CLOTHING_SIZES, type ClothingSize, type Pet, type PetClothingSize } from "@/types/api";

const CM_MAX = 300;
const NO_SIZE = "none";

const EMPTY: PetClothingSize = { chestCm: null, neckCm: null, backCm: null, usualSize: null };

const SIZE_OPTIONS = [
  { value: NO_SIZE, label: "Belum diisi" },
  ...CLOTHING_SIZES.map((size) => ({ value: size, label: size })),
];

const FIELDS: { key: "chestCm" | "neckCm" | "backCm"; label: string }[] = [
  { key: "chestCm", label: "Lingkar dada" },
  { key: "neckCm", label: "Lingkar leher" },
  { key: "backCm", label: "Panjang punggung" },
];

function cm(value: number | null): string {
  return value == null ? "—" : `${value.toLocaleString("id-ID")} cm`;
}

/**
 * UKURAN BAJU (23 Dec 2026) — the pet's clothing measurements, on the Info tab.
 * The customer app reads and writes the same four fields, so a size measured at
 * the counter is the size the owner sees when shopping, and the other way round.
 */
export function PetClothingSizeCard({ pet, onSaved }: { pet: Pet; onSaved: (pet: Pet) => void }) {
  const { can } = usePermissions();
  const current = { ...EMPTY, ...(pet.clothingSize ?? {}) };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<"chestCm" | "neckCm" | "backCm", string>>({
    chestCm: "",
    neckCm: "",
    backCm: "",
  });
  const [usualSize, setUsualSize] = useState<string>(NO_SIZE);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [saving, setSaving] = useState(false);

  function startEdit() {
    setDraft({
      chestCm: current.chestCm == null ? "" : String(current.chestCm),
      neckCm: current.neckCm == null ? "" : String(current.neckCm),
      backCm: current.backCm == null ? "" : String(current.backCm),
    });
    setUsualSize(current.usualSize ?? NO_SIZE);
    setErrors({});
    setEditing(true);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const next: Partial<PetClothingSize> = {};
    const problems: Record<string, string> = {};
    for (const { key } of FIELDS) {
      const raw = draft[key].trim().replace(",", ".");
      if (raw === "") {
        next[key] = null;
        continue;
      }
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0 || value > CM_MAX) {
        problems[key] = `Isi angka 0–${CM_MAX} cm.`;
      } else {
        next[key] = value;
      }
    }
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    next.usualSize = usualSize === NO_SIZE ? null : (usualSize as ClothingSize);

    setSaving(true);
    try {
      onSaved(await petService.update(pet._id, { clothingSize: next }));
      setEditing(false);
      swalToast("Ukuran baju disimpan.");
    } catch (error) {
      swalToast(error instanceof ApiError ? error.message : "Gagal menyimpan. Coba lagi.", "error", 6000);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      title="Ukuran baju"
      description="Dipakai juga di app customer untuk memilih baju yang pas."
      action={
        !editing && can("pets", "update") ? (
          <Button type="button" variant="secondary" size="sm" onClick={startEdit}>
            Ubah
          </Button>
        ) : undefined
      }
    >
      {editing ? (
        <form onSubmit={save} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map(({ key, label }) => (
              <TextField
                key={key}
                label={`${label} (cm)`}
                name={`clothing-${key}`}
                inputMode="decimal"
                value={draft[key]}
                onChange={(event) => setDraft((d) => ({ ...d, [key]: event.target.value }))}
                error={errors[key]}
                disabled={saving}
              />
            ))}
            <SelectField
              label="Ukuran biasa"
              value={usualSize}
              onChange={setUsualSize}
              options={SIZE_OPTIONS}
              disabled={saving}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(false)} disabled={saving}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Menyimpan…" : "Simpan ukuran baju"}
            </Button>
          </div>
        </form>
      ) : (
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
          {FIELDS.map(({ key, label }) => (
            <div key={key} className="contents">
              <dt className="text-muted">{label}</dt>
              <dd className="tabular-nums">{cm(current[key])}</dd>
            </div>
          ))}
          <dt className="text-muted">Ukuran biasa</dt>
          <dd className="font-semibold">{current.usualSize ?? "—"}</dd>
        </dl>
      )}
    </Card>
  );
}
