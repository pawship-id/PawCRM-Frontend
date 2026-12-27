"use client";

import { useState } from "react";

import { Card, TextareaField, TextField } from "@/components";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/features/permissions";
import { swalToast } from "@/lib/swal";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-error";
import { petService } from "@/services/pet.service";
import type { Pet, PetAppProfile, UpdatePetAppProfileInput } from "@/types/api";

/* Mirrors the APP_* limits in the backend's pet.model.js. */
const TAG_MAX = 8;
const TAG_LENGTH = 30;
const FOOD_TIMES_MAX = 6;
const WALKS_MAX = 4;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

type TagKey = "careful" | "personality" | "loves";
type TimeKey = "foodTimes" | "walks";

interface Draft {
  careful: string;
  personality: string;
  loves: string;
  foodMain: string;
  foodPortion: string;
  foodTimes: string;
  foodTreats: string;
  walks: string;
  medsTime: string;
  note: string;
}

const TAG_FIELDS: { key: TagKey; label: string; placeholder: string }[] = [
  { key: "careful", label: "Hati-hati", placeholder: "mis. Dryer, Potong kuku" },
  { key: "personality", label: "Kepribadian", placeholder: "mis. Zoomies, Pemalu" },
  { key: "loves", label: "Suka", placeholder: "mis. Dielus perut, Ayam" },
];

/** "a, b , ,c" → ["a", "b", "c"]. Duplicates are left to the server, which drops them. */
function splitList(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function toDraft(profile: PetAppProfile | null | undefined): Draft {
  const food = profile?.food ?? { main: null, portion: null, times: [], treats: null };
  return {
    careful: (profile?.careful ?? []).join(", "),
    personality: (profile?.personality ?? []).join(", "),
    loves: (profile?.loves ?? []).join(", "),
    foodMain: food.main ?? "",
    foodPortion: food.portion ?? "",
    foodTimes: (food.times ?? []).join(", "),
    foodTreats: food.treats ?? "",
    walks: (profile?.walks ?? []).join(", "),
    medsTime: profile?.medsTime ?? "",
    note: profile?.note ?? "",
  };
}

/** The whole profile (the endpoint is a PUT), or the problems keyed by field. */
export function appProfileDraftToPayload(
  draft: Draft,
): { payload: UpdatePetAppProfileInput; errors: null } | { payload: null; errors: Partial<Record<keyof Draft, string>> } {
  const errors: Partial<Record<keyof Draft, string>> = {};

  const tags = {} as Record<TagKey, string[]>;
  for (const { key } of TAG_FIELDS) {
    const list = splitList(draft[key]);
    if (list.length > TAG_MAX) errors[key] = `Maksimal ${TAG_MAX} isian.`;
    else if (list.some((item) => item.length > TAG_LENGTH)) errors[key] = `Tiap isian maksimal ${TAG_LENGTH} huruf.`;
    tags[key] = list;
  }

  const timeLists = {} as Record<TimeKey, string[]>;
  for (const [key, max] of [
    ["foodTimes", FOOD_TIMES_MAX],
    ["walks", WALKS_MAX],
  ] as const) {
    const list = splitList(draft[key]);
    if (list.some((item) => !HHMM.test(item))) errors[key] = "Pakai format jam 24, mis. 07:00, 18:30.";
    else if (list.length > max) errors[key] = `Maksimal ${max} jam.`;
    timeLists[key] = list;
  }

  const medsTime = draft.medsTime.trim();
  if (medsTime && !HHMM.test(medsTime)) errors.medsTime = "Pakai format jam 24, mis. 08:00.";

  if (Object.keys(errors).length > 0) return { payload: null, errors };

  const text = (value: string) => (value.trim() === "" ? null : value.trim());
  return {
    errors: null,
    payload: {
      personality: tags.personality,
      loves: tags.loves,
      careful: tags.careful,
      food: {
        main: text(draft.foodMain),
        portion: text(draft.foodPortion),
        times: timeLists.foodTimes,
        treats: text(draft.foodTreats),
      },
      walks: timeLists.walks,
      medsTime: medsTime || null,
      note: text(draft.note),
    },
  };
}

function formatUpdated(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function Tags({ items, tone }: { items: string[]; tone?: "warning" }) {
  if (items.length === 0) return <span className="text-muted">—</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <Badge
          key={item}
          variant="outline"
          className={cn(
            "border-transparent",
            tone === "warning" ? "bg-tint-warning text-warning" : "bg-navy-100 text-primary",
          )}
        >
          {item}
        </Badge>
      ))}
    </div>
  );
}

function times(list: string[]): string {
  return list.length ? list.join(", ") : "—";
}

/** Whether the owner wrote anything at all — an all-empty profile is not shown. */
export function hasAppProfileContent(profile: PetAppProfile | null | undefined): boolean {
  if (!profile) return false;
  const food = profile.food ?? { main: null, portion: null, times: [], treats: null };
  return Boolean(
    profile.personality?.length ||
      profile.loves?.length ||
      profile.careful?.length ||
      food.main ||
      food.portion ||
      food.times?.length ||
      food.treats ||
      profile.walks?.length ||
      profile.medsTime ||
      profile.note,
  );
}

/**
 * DARI APP PEMILIK (27 Dec 2026, SPEK P1) — what the owner wrote about the pet
 * in the Pawship app. Kept apart from the shop's `preferences` so neither
 * overwrites the other. STAFF MAY CORRECT IT (BO, 27 Dec 2026: "admin tetap
 * harus bisa edit") on the same grant as preferences; the website then gets a
 * `pet.updated` webhook and shows the owner the corrected version. The
 * "hati-hati" tags and the note come first — they are what a groomer needs
 * before touching the animal.
 */
export function PetAppProfileCard({ pet, onSaved }: { pet: Pet; onSaved?: (pet: Pet) => void }) {
  const { can } = usePermissions();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => toDraft(null));
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [saving, setSaving] = useState(false);

  const profile = pet.appProfile;
  if (!editing && (!hasAppProfileContent(profile) || !profile)) return null;

  const food = profile?.food ?? { main: null, portion: null, times: [], treats: null };
  const updated = formatUpdated(profile?.updatedAt ?? null);
  const canEdit = Boolean(onSaved) && can("pets", "update");

  function startEdit() {
    setDraft(toDraft(profile));
    setErrors({});
    setEditing(true);
  }

  function field(key: keyof Draft) {
    return {
      name: `app-profile-${key}`,
      value: draft[key],
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setDraft((d) => ({ ...d, [key]: event.target.value })),
      error: errors[key],
      disabled: saving,
    };
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const result = appProfileDraftToPayload(draft);
    if (result.errors) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      onSaved?.(await petService.updateAppProfile(pet._id, result.payload));
      setEditing(false);
      swalToast("Profil dari app disimpan.");
    } catch (error) {
      swalToast(error instanceof ApiError ? error.message : "Gagal menyimpan. Coba lagi.", "error", 6000);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      title="Dari app pemilik"
      description={`Diisi pemilik di app Pawship${updated ? ` · terakhir diubah ${updated}` : ""}. Perubahan di sini ikut tampil di app pemilik.`}
      action={
        !editing && canEdit ? (
          <Button type="button" variant="secondary" size="sm" onClick={startEdit}>
            Ubah
          </Button>
        ) : undefined
      }
    >
      {editing ? (
        <form onSubmit={save} noValidate className="flex flex-col gap-4">
          <p className="text-sm text-muted">Pisahkan beberapa isian dengan koma.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {TAG_FIELDS.map(({ key, label, placeholder }) => (
              <TextField key={key} label={label} placeholder={placeholder} {...field(key)} />
            ))}
            <TextField label="Makanan utama" placeholder="mis. Royal Canin Mini" maxLength={80} {...field("foodMain")} />
            <TextField label="Porsi" placeholder="mis. 1/2 cup" maxLength={40} {...field("foodPortion")} />
            <TextField label="Jam makan" placeholder="mis. 07:00, 18:00" inputMode="numeric" {...field("foodTimes")} />
            <TextField label="Camilan" placeholder="mis. Dental stick" maxLength={80} {...field("foodTreats")} />
            <TextField label="Jam jalan-jalan" placeholder="mis. 07:30, 17:00" inputMode="numeric" {...field("walks")} />
            <TextField label="Jam obat" placeholder="mis. 08:00" inputMode="numeric" {...field("medsTime")} />
          </div>
          <TextareaField label="Catatan pemilik" maxLength={300} {...field("note")} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(false)} disabled={saving}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Menyimpan…" : "Simpan profil dari app"}
            </Button>
          </div>
        </form>
      ) : (
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
          <dt className="text-muted">Hati-hati</dt>
          <dd>
            <Tags items={profile?.careful ?? []} tone="warning" />
          </dd>
          <dt className="text-muted">Catatan pemilik</dt>
          <dd className="whitespace-pre-line">{profile?.note ?? "—"}</dd>
          <dt className="text-muted">Kepribadian</dt>
          <dd>
            <Tags items={profile?.personality ?? []} />
          </dd>
          <dt className="text-muted">Suka</dt>
          <dd>
            <Tags items={profile?.loves ?? []} />
          </dd>
          <dt className="text-muted">Makanan</dt>
          <dd>
            {[food.main, food.portion].filter(Boolean).join(" · ") || "—"}
            {food.times?.length ? <span className="text-muted"> — jam {times(food.times)}</span> : null}
          </dd>
          <dt className="text-muted">Camilan</dt>
          <dd>{food.treats ?? "—"}</dd>
          <dt className="text-muted">Jalan-jalan</dt>
          <dd className="tabular-nums">{times(profile?.walks ?? [])}</dd>
          <dt className="text-muted">Jam obat</dt>
          <dd className="tabular-nums">{profile?.medsTime ?? "—"}</dd>
        </dl>
      )}
    </Card>
  );
}
