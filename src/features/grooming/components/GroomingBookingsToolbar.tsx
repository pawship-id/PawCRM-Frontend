"use client";

import { useEffect, useState } from "react";
import { ListFilter } from "lucide-react";

import {
  FilterBar,
  FilterCheckMenu,
  FilterPanel,
  FilterSearch,
  FilterTrigger,
} from "@/components";
import { BILLING_BADGES, bookingStatusLabel, type BillingState } from "@/features/booking";
import { bookingService } from "@/services/booking.service";
import type {
  BookingLocation,
  BookingOrigin,
  BookingStatus,
  GroomerAvailability,
  Service,
  TripLeg,
} from "@/types/api";

import {
  countFilters,
  DEFAULT_FILTERS,
  isoDate,
  type GroomingFilters,
} from "../board";

/** In the order a booking walks them — see BookingsToolbar. */
const STATUSES: BookingStatus[] = [
  "draft",
  "requested",
  "confirmed",
  "pickup",
  "arrived",
  "in_progress",
  "completed",
  "delivery",
  "return_to_pawrents",
  "cancelled",
];

/**
 * A VAN WALKS FOUR (23 September 2026) — the rungs `RIDE_LADDER` holds, plus
 * `cancelled`.
 *
 * Offering the salon's rungs here would be a filter for a state no antar-jemput
 * booking can be in: every one of them would answer with an empty table, and a
 * filter that can never match is one people stop trusting.
 */
const RIDE_STATUSES: BookingStatus[] = [
  "draft",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
];

/**
 * STATUS FAKTUR — in the order a bill travels, worded as the Faktur column's
 * badges (`BILLING_BADGES`). `not_due` has no badge (its cell is blank), so it
 * gets words of its own here: nothing is owed on it yet.
 */
const BILLINGS: BillingState[] = ["unbilled", "in_cart", "invoiced", "paid", "not_due"];

const BILLING_OPTIONS = BILLINGS.map((value) => ({
  value,
  label: BILLING_BADGES[value]?.label ?? "Belum perlu ditagih",
}));

const LOCATIONS: { value: BookingLocation; label: string }[] = [
  { value: "in_store", label: "Di toko" },
  { value: "in_home", label: "Di rumah" },
];

/** ASAL (A5) — "App" is what customers booked themselves in the shop's app. */
const ORIGINS: { value: BookingOrigin; label: string }[] = [
  { value: "booking", label: "Booking toko" },
  { value: "app", label: "App pelanggan" },
  { value: "pos_adhoc", label: "Kasir" },
  { value: "invoice_adhoc", label: "Faktur" },
];

const LEGS: { value: TripLeg; label: string }[] = [
  { value: "pickup", label: "Jemput" },
  { value: "delivery", label: "Antar" },
];

/**
 * WHAT DIFFERS ON ANTAR-JEMPUT'S BOARD — BO's note 5 (21 September 2026): its
 * search and filters are Grooming's. Only two fields change their words: the
 * crew is the drivers, and Arah takes Tempat's place (a ride is always at the
 * customer's door, so Tempat would narrow nothing).
 */
export type BookingsToolbarKind = "grooming" | "antar-jemput";

/**
 * Search, and one Filter button.
 *
 * A PANEL OF SIX MULTI-SELECTS (Status faktur joined 4 December 2026, Asal 23
 * December 2026). Every field waits for Terapkan, so composing
 * "Sinta, di rumah, In Progress" does not redraw the table three times on the
 * way.
 *
 * DROPDOWNS, NOT CHECKBOX LISTS (12 November 2026, on request): ten statuses
 * and every grooming service laid out as ticks made the panel taller than the
 * screen. Each field is a `FilterCheckMenu` — nothing ticked reads "Semua …".
 *
 * NO URUTKAN HERE (BO, 20 October 2026): the table sorts from its Booking and
 * Nilai headers, as the mockup draws it (`BOOKING_SORT_OPTIONS` in `board.ts`).
 * The ordering is the screen's own state, outside `GroomingFilters`, so Reset
 * clears the fields and leaves the ordering alone, and Filter (n) never counts
 * it.
 *
 * THE MOCKUP'S "Jenis hewan" IS NOT OFFERED. A booking does not carry the
 * animal's species, so the field would filter nothing.
 */
export function GroomingBookingsToolbar({
  search,
  onSearch,
  filters,
  onFilters,
  services,
  kind = "grooming",
}: {
  kind?: BookingsToolbarKind;
  search: string;
  onSearch: (search: string) => void;
  filters: GroomingFilters;
  onFilters: (filters: GroomingFilters) => void;
  /** The Grooming line's services, for the Layanan field. */
  services: Service[];
}) {
  /*
    From `bookings/availability`, not the user register — the same reason
    BookingsToolbar gives: it rides on `bookings:read`.
  */
  const [groomers, setGroomers] = useState<GroomerAvailability[]>([]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(filters);
  const rides = kind === "antar-jemput";

  useEffect(() => {
    let active = true;

    bookingService
      .availability(isoDate(new Date()), rides ? "driver" : "groomer")
      .then((rows) => {
        if (active) setGroomers(rows);
      })
      .catch(() => {
        /* The field says there is nobody to pick. */
      });

    return () => {
      active = false;
    };
  }, [rides]);

  const count = countFilters(filters);

  function onOpenChange(next: boolean) {
    // Seeded on every open, so clicking away abandons the draft.
    if (next) setDraft(filters);
    setOpen(next);
  }

  function patch(change: Partial<GroomingFilters>) {
    setDraft((prev) => ({ ...prev, ...change }));
  }

  return (
    <FilterBar
      searchPlacement="leading"
      searchClassName="min-w-[12rem] flex-1"
      search={
        <FilterSearch
          value={search}
          onChange={onSearch}
          placeholder="Cari hewan, pelanggan, atau nomor booking…"
          ariaLabel={rides ? "Cari booking antar-jemput" : "Cari booking grooming"}
          fill
        />
      }
    >
      <FilterTrigger
        label={count === 0 ? "Filter" : `Filter (${count})`}
        active={count > 0}
        icon={<ListFilter className="size-4" />}
        aria-label="Filter"
        onClick={() => onOpenChange(true)}
      />

      <FilterPanel
        open={open}
        onOpenChange={onOpenChange}
        onReset={() => {
          onFilters(DEFAULT_FILTERS);
          setOpen(false);
        }}
        onApply={() => {
          onFilters(draft);
          setOpen(false);
        }}
      >
        <FilterCheckMenu
          label="Status"
          allLabel="Semua status"
          unit="status"
          options={(rides ? RIDE_STATUSES : STATUSES).map((status) => ({
            value: status,
            /* "On the Way", not "In Progress", on a van — see the label map. */
            label: bookingStatusLabel(status, rides ? { tripLeg: "pickup" } : undefined),
          }))}
          selected={draft.statuses}
          onChange={(statuses) => patch({ statuses })}
        />
        <FilterCheckMenu
          label="Status faktur"
          allLabel="Semua status faktur"
          unit="status"
          options={BILLING_OPTIONS}
          selected={draft.billings ?? []}
          onChange={(billings) => patch({ billings })}
        />
        <FilterCheckMenu
          label={rides ? "Driver" : "Groomer"}
          allLabel={rides ? "Semua driver" : "Semua groomer"}
          unit="orang"
          options={groomers.map((groomer) => ({
            value: groomer._id,
            label: groomer.fullName,
          }))}
          selected={draft.groomerIds}
          onChange={(groomerIds) => patch({ groomerIds })}
        />
        <FilterCheckMenu
          label="Layanan"
          allLabel="Semua layanan"
          unit="layanan"
          options={services
            .filter(
              (service) =>
                service.serviceType !== "addon" && service.deletedAt === null,
            )
            .map((service) => ({ value: service._id, label: service.name }))}
          selected={draft.serviceIds}
          onChange={(serviceIds) => patch({ serviceIds })}
        />
        {rides ? (
          <FilterCheckMenu
            label="Arah"
            allLabel="Semua arah"
            unit="arah"
            options={LEGS}
            selected={draft.legs}
            onChange={(legs) => patch({ legs })}
          />
        ) : (
          <FilterCheckMenu
            label="Tempat"
            allLabel="Semua tempat"
            unit="tempat"
            options={LOCATIONS}
            selected={draft.locations}
            onChange={(locations) => patch({ locations })}
          />
        )}
        <FilterCheckMenu
          label="Asal"
          allLabel="Semua asal"
          unit="asal"
          options={ORIGINS}
          selected={draft.origins ?? []}
          onChange={(origins) => patch({ origins })}
        />
      </FilterPanel>
    </FilterBar>
  );
}
