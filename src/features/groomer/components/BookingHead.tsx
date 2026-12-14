import { Clock, PawPrint, StickyNote, TriangleAlert } from "lucide-react";

import type { GroomerBooking } from "@/types/groomer";
import { clock } from "../dates";
import { HomeVisitInfo } from "./HomeVisit";
import { Pill } from "./Pill";

/**
 * The animal, said once — the top of a card and of the detail screen.
 *
 * THE ANIMAL, NEVER ITS OWNER. There is no owner, phone, address or price in the
 * data this draws from, so nothing here could show one.
 */
export function BookingHead({
  booking,
  showHandling = true,
}: {
  booking: GroomerBooking;
  /** A collapsed card leaves the note to the expanded one; the warning tags stay. */
  showHandling?: boolean;
}) {
  const { pet } = booking;
  const facts = [pet.breed ?? pet.species, pet.weightKg != null ? `${pet.weightKg} kg` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex size-10 flex-none items-center justify-center rounded-xl bg-tint-warning text-warning"
        >
          <PawPrint className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-bold">{pet.name ?? "Hewan"}</h3>
          {facts && <p className="text-xs text-muted">{facts}</p>}
        </div>
        {/*
          THE HOUR, BIG — a groomer glances at the list to know what comes next
          and when (BO, 14 December 2026: "jam booking wajib tertera").
        */}
        <div className="flex-none rounded-lg bg-tint-info px-2.5 py-1 text-right text-primary">
          <p className="text-xs font-semibold leading-tight">Jam</p>
          <p className="flex items-center gap-1 text-lg font-extrabold leading-tight tabular-nums">
            <Clock className="size-4" aria-hidden="true" />
            <span aria-label={`Jam booking ${clock(booking.scheduledAt)}`}>{clock(booking.scheduledAt)}</span>
          </p>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {pet.size && <Pill>{pet.size}</Pill>}
        {pet.furType && <Pill>{pet.furType}</Pill>}
        {pet.tags.map((tag) => (
          <Pill key={tag} tone="warning" icon={<TriangleAlert className="size-3" aria-hidden="true" />}>
            {tag}
          </Pill>
        ))}
      </div>

      <p className="mt-2 text-xs text-muted">
        {booking.serviceName}
        {booking.addons.length > 0 && ` · + ${booking.addons.join(", ")}`}
      </p>

      <HomeVisitInfo booking={booking} />

      {/*
        THE BOOKING'S NOTES, ALWAYS — folded card or not. They are what the
        front desk wrote for whoever handles this animal today, and a note that
        hides behind a tap is a note nobody reads (BO, 14 December 2026).
      */}
      {(booking.notes || booking.internalNotes) && (
        <div className="mt-3 space-y-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
          {booking.notes && <Note label="Catatan pesanan" text={booking.notes} />}
          {booking.internalNotes && <Note label="Catatan internal" text={booking.internalNotes} />}
        </div>
      )}

      {showHandling && pet.handling && (
        <div className="mt-3 rounded-lg bg-tint-warning px-3 py-2 text-sm text-warning">
          <p className="text-xs font-semibold">Catatan penanganan</p>
          {pet.handling}
        </div>
      )}
    </>
  );
}

function Note({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="flex items-center gap-1 text-xs font-semibold text-muted">
        <StickyNote className="size-3.5" aria-hidden="true" />
        {label}
      </p>
      <p className="whitespace-pre-wrap text-foreground">{text}</p>
    </div>
  );
}
