"use client";

import { Card } from "@/components";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Pet, PetAppProfile } from "@/types/api";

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
 * in the Pawship app. READ-ONLY: staff never edit it (the owner's half is kept
 * apart from the shop's `preferences` so neither overwrites the other). The
 * "hati-hati" tags and the note come first — they are what a groomer needs
 * before touching the animal.
 */
export function PetAppProfileCard({ pet }: { pet: Pet }) {
  const profile = pet.appProfile;
  if (!hasAppProfileContent(profile) || !profile) return null;

  const food = profile.food ?? { main: null, portion: null, times: [], treats: null };
  const updated = formatUpdated(profile.updatedAt);

  return (
    <Card
      title="Dari app pemilik"
      description={`Diisi pemilik di app Pawship${updated ? ` · terakhir ${updated}` : ""}. Hanya bisa diubah pemilik.`}
    >
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
        <dt className="text-muted">Hati-hati</dt>
        <dd>
          <Tags items={profile.careful ?? []} tone="warning" />
        </dd>
        <dt className="text-muted">Catatan pemilik</dt>
        <dd className="whitespace-pre-line">{profile.note ?? "—"}</dd>
        <dt className="text-muted">Kepribadian</dt>
        <dd>
          <Tags items={profile.personality ?? []} />
        </dd>
        <dt className="text-muted">Suka</dt>
        <dd>
          <Tags items={profile.loves ?? []} />
        </dd>
        <dt className="text-muted">Makanan</dt>
        <dd>
          {[food.main, food.portion].filter(Boolean).join(" · ") || "—"}
          {food.times?.length ? <span className="text-muted"> — jam {times(food.times)}</span> : null}
        </dd>
        <dt className="text-muted">Camilan</dt>
        <dd>{food.treats ?? "—"}</dd>
        <dt className="text-muted">Jalan-jalan</dt>
        <dd className="tabular-nums">{times(profile.walks ?? [])}</dd>
        <dt className="text-muted">Jam obat</dt>
        <dd className="tabular-nums">{profile.medsTime ?? "—"}</dd>
      </dl>
    </Card>
  );
}
