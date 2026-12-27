import {
  billingOf,
  countFilters,
  DEFAULT_FILTERS,
  DEFAULT_SORT,
  formatMoneyShort,
  isGroomingService,
  matchesFilters,
  matchesLens,
  periodRange,
  sortRows,
  summariseDay,
  summariseNewAnimals,
  summarisePeriod,
  toGroomingRows,
  type GroomingFilters,
  type GroomingScope,
} from "@/features/grooming/board";
import type {
  Booking,
  BookingMainService,
  BookingSession,
} from "@/types/api";

/**
 * The Grooming board computes every card from the rows it draws — so the
 * narrowing and the sums are the part worth pinning down. One row is one
 * booking: one animal, one main service.
 */

const scope: GroomingScope = {
  serviceIds: new Set(["svc-groom"]),
  lineName: "Grooming",
};

function session(over: Partial<BookingSession> = {}): BookingSession {
  return {
    sessionId: "ses-1",
    sessionName: "Mandi",
    groomers: [],
    status: "pending",
    startedAt: null,
    finishedAt: null,
    notesSession: null,
    notesInternalSession: null,
    media: [],
    commissionWeight: null,
    ...over,
  };
}

function service(over: Partial<BookingMainService> = {}): BookingMainService {
  return {
    serviceId: "svc-groom",
    name: "Basic Grooming",
    serviceType: "Grooming",
    price: "150000.0000",
    durationMin: 60,
    status: "pending",
    statusHistory: [],
    startedAt: null,
    finishedAt: null,
    sessions: [],
    addons: [],
    ...over,
  };
}

function booking(over: Partial<Booking> = {}): Booking {
  return {
    _id: "bk-1",
    bookingNumber: "BK-260913-001",
    customerName: "Rina",
    petId: "pet-1",
    petName: "Bella",
    status: "confirmed",
    scheduledAt: "2026-09-13T09:00:00",
    location: "in_store",
    pickupRequested: false,
    deliveryRequested: false,
    posTransactionId: null,
    pulledToCartAt: null,
    pulledToInvoiceAt: null,
    internalNotes: null,
    service: service(),
    ...over,
  } as Booking;
}

describe("isGroomingService", () => {
  it("falls back to the snapshotted line name when the id is not in the catalogue", () => {
    const blind: GroomingScope = { serviceIds: new Set(), lineName: "Grooming" };

    expect(isGroomingService({ serviceId: "gone", serviceType: "grooming " }, blind)).toBe(true);
    expect(isGroomingService({ serviceId: "gone", serviceType: "Hotel" }, blind)).toBe(false);
    expect(isGroomingService({ serviceId: "gone", serviceType: null }, blind)).toBe(false);
  });
});

describe("periodRange", () => {
  // 13 September 2026 is a Sunday.
  const sunday = new Date(2026, 8, 13, 15, 30);

  it("runs a week Monday to Sunday", () => {
    expect(periodRange("week", sunday)).toEqual({ from: "2026-09-07", to: "2026-09-13" });
  });

  it("covers the whole calendar month and the single day", () => {
    expect(periodRange("month", sunday)).toEqual({ from: "2026-09-01", to: "2026-09-30" });
    expect(periodRange("today", sunday)).toEqual({ from: "2026-09-13", to: "2026-09-13" });
  });
});

describe("toGroomingRows", () => {
  it("keeps one row per grooming booking, with its add-ons in the value", () => {
    const rows = toGroomingRows(
      [
        booking({
          service: service({
            addons: [
              {
                itemId: "add-1",
                serviceId: "svc-kutu",
                name: "Obat Kutu",
                price: "35000.0000",
                durationMin: 15,
              },
            ],
          }),
        }),
        /* The same visit's other booking — a night in the hotel, not a row. */
        booking({
          _id: "bk-2",
          petId: "pet-2",
          petName: "Milo",
          service: service({
            serviceId: "svc-hotel",
            name: "Hotel 1 malam",
            serviceType: "Hotel",
            price: "200000.0000",
          }),
        }),
      ],
      scope,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].key).toBe("bk-1");
    expect(rows[0].booking.petName).toBe("Bella");
    expect(rows[0].service.name).toBe("Basic Grooming");
    expect(rows[0].value).toBe("185000.0000");
    expect(rows[0].durationMin).toBe(75);
  });

  it("lists each groomer once across turns and counts finished turns", () => {
    const sinta = { _id: "u-sinta", name: "Sinta", offReason: null };
    const [row] = toGroomingRows(
      [
        booking({
          service: service({
            sessions: [
              session({ sessionId: "s1", groomers: [sinta], status: "done" }),
              session({
                sessionId: "s2",
                groomers: [sinta, { _id: "u-dedi", name: "Dedi", offReason: null }],
              }),
            ],
          }),
        }),
      ],
      scope,
    );

    expect(row.groomers.map((who) => who.name)).toEqual(["Sinta", "Dedi"]);
    expect(row.sessionsDone).toBe(1);
    expect(row.sessions).toHaveLength(2);
  });
});

describe("billingOf", () => {
  it("calls finished, unclaimed work unbilled — and nothing else", () => {
    expect(billingOf(booking({ status: "completed" }))).toBe("unbilled");
    expect(billingOf(booking({ status: "return_to_pawrents" }))).toBe("unbilled");
    expect(billingOf(booking({ status: "in_progress" }))).toBe("not_due");
    expect(billingOf(booking({ status: "cancelled" }))).toBe("not_due");
  });

  it("tells an open basket from a settled sale and an invoice", () => {
    const claimed = { status: "completed" as const, pulledToCartAt: "2026-09-13T10:00:00Z" };

    expect(billingOf(booking(claimed))).toBe("in_cart");
    expect(billingOf(booking({ ...claimed, posTransactionId: "pos-1" }))).toBe("paid");
    expect(
      billingOf(booking({ status: "completed", pulledToInvoiceAt: "2026-09-13T10:00:00Z" })),
    ).toBe("invoiced");
  });
});

describe("summariseNewAnimals", () => {
  it("counts each animal once, new when its first-ever booking is a row", () => {
    const rows = toGroomingRows(
      [
        /* Bella's first grooming, and her second in the same month. */
        booking({ _id: "bk-1", petId: "pet-1" }),
        booking({ _id: "bk-2", petId: "pet-1" }),
        /* Milo came before this period. */
        booking({ _id: "bk-3", petId: "pet-2" }),
        /* A cancelled first booking is no visit. */
        booking({ _id: "bk-4", petId: "pet-3", status: "cancelled" }),
        /* A ride carries no animal of its own. */
        booking({ _id: "bk-5", petId: null }),
      ],
      scope,
    );

    expect(summariseNewAnimals(rows, new Set(["bk-1", "bk-4", "bk-5"]))).toEqual({
      animals: 2,
      newAnimals: 1,
      returning: 1,
    });
  });
});

describe("summarisePeriod", () => {
  it("leaves cancelled bookings out, and counts every unpulled booking as belum ditagih", () => {
    const rows = toGroomingRows(
      [
        booking({
          _id: "bk-1",
          scheduledAt: "2026-09-07T09:00:00",
          status: "completed",
        }),
        booking({
          _id: "bk-2",
          scheduledAt: "2026-09-12T09:00:00",
          status: "cancelled",
        }),
        booking({
          _id: "bk-3",
          scheduledAt: "2026-09-12T09:00:00",
          status: "confirmed",
          service: service({
            price: "100000.0000",
            addons: [
              {
                itemId: "a",
                serviceId: "svc-spa",
                name: "Spa",
                price: "50000.0000",
                durationMin: null,
              },
            ],
          }),
        }),
      ],
      scope,
    );

    const summary = summarisePeriod(rows, new Date(2026, 8, 13));

    expect(summary.bookings).toBe(2);
    expect(summary.value).toBe("300000.0000");
    expect(summary.averagePerAnimal).toBe("150000.0000");
    expect(summary.addonRate).toBe(50);
    // bk-1 (completed) and bk-3 (still confirmed) — neither has reached the
    // till or a faktur; the cancelled bk-2 owes nothing.
    expect(summary.unbilledCount).toBe(2);
    expect(summary.unbilledValue).toBe("300000.0000");
    expect(summary.oldestUnbilledDays).toBe(6);
  });

  it("does not count a booking already in a basket or on a faktur", () => {
    const rows = toGroomingRows(
      [
        booking({ _id: "bk-1", status: "confirmed", pulledToCartAt: "2026-09-12T10:00:00" }),
        booking({ _id: "bk-2", status: "completed", pulledToInvoiceAt: "2026-09-12T10:00:00" }),
        booking({ _id: "bk-3", status: "requested" }),
      ],
      scope,
    );

    expect(summarisePeriod(rows).unbilledCount).toBe(1);
    expect(rows.filter((row) => matchesLens(row, "unpulled")).map((row) => row.key)).toEqual([
      "bk-3",
    ]);
  });

  it("answers null rather than zero when there is nothing to average", () => {
    const summary = summarisePeriod([]);

    expect(summary.averagePerAnimal).toBeNull();
    expect(summary.addonRate).toBeNull();
    expect(summary.oldestUnbilledDays).toBeNull();
  });
});

describe("summariseDay", () => {
  it("keeps Draft and Requested out of the queue", () => {
    const statuses = ["in_progress", "arrived", "confirmed", "draft", "requested", "completed"] as const;
    const rows = toGroomingRows(
      statuses.map((status, index) => booking({ _id: `bk-${index}`, status })),
      scope,
    );

    expect(summariseDay(rows)).toEqual({
      working: 1,
      workingValue: "150000.0000",
      queued: 2,
      finished: 1,
      unconfirmed: 2,
    });
  });
});

describe("filters, lens and sort", () => {
  const rows = toGroomingRows(
    [
      booking({
        _id: "late",
        bookingNumber: "BK-2",
        scheduledAt: "2026-09-13T14:00:00",
        location: "in_home",
        status: "in_progress",
      }),
      booking({
        _id: "early",
        bookingNumber: "BK-1",
        scheduledAt: "2026-09-13T08:00:00",
        service: service({ serviceId: "svc-groom-plus", price: "400000.0000" }),
      }),
    ],
    { ...scope, serviceIds: new Set(["svc-groom", "svc-groom-plus"]) },
  );

  /* The ordering is the headers' since 20 October 2026, not a panel field. */
  it("keeps the ordering out of the Filter panel's state", () => {
    expect(DEFAULT_FILTERS).not.toHaveProperty("sort");
    expect(countFilters(DEFAULT_FILTERS)).toBe(0);
    expect(countFilters({ ...DEFAULT_FILTERS, locations: ["in_home"] })).toBe(1);
  });

  it("narrows by place, by service and by the working lens", () => {
    const home = rows.filter((row) =>
      matchesFilters(row, { ...DEFAULT_FILTERS, locations: ["in_home"] }),
    );
    const plus = rows.filter((row) =>
      matchesFilters(row, { ...DEFAULT_FILTERS, serviceIds: ["svc-groom-plus"] }),
    );

    expect(home.map((row) => row.key)).toEqual(["late"]);
    expect(plus.map((row) => row.key)).toEqual(["early"]);
    expect(rows.filter((row) => matchesLens(row, "working")).map((row) => row.key)).toEqual([
      "late",
    ]);
  });

  /* Status faktur (4 December 2026): the same answers as the Faktur column. */
  it("narrows by status faktur, as the Faktur column reads it", () => {
    const billed = toGroomingRows(
      [
        booking({ _id: "invoiced", status: "completed", pulledToInvoiceAt: "2026-09-13T10:00:00" }),
        booking({ _id: "cart", status: "completed", pulledToCartAt: "2026-09-13T10:00:00" }),
        booking({
          _id: "paid",
          status: "completed",
          pulledToCartAt: "2026-09-13T10:00:00",
          posTransactionId: "pos-1",
        }),
        booking({ _id: "unbilled", status: "completed" }),
        booking({ _id: "upcoming", status: "confirmed" }),
      ],
      scope,
    );
    const keys = (billings: GroomingFilters["billings"]) =>
      billed
        .filter((row) => matchesFilters(row, { ...DEFAULT_FILTERS, billings }))
        .map((row) => row.key);

    expect(keys(["unbilled"])).toEqual(["unbilled"]);
    expect(keys(["in_cart", "paid"])).toEqual(["cart", "paid"]);
    expect(keys(["invoiced"])).toEqual(["invoiced"]);
    expect(keys(["not_due"])).toEqual(["upcoming"]);
    expect(keys([])).toHaveLength(5);
    expect(countFilters({ ...DEFAULT_FILTERS, billings: ["paid"] })).toBe(1);
  });

  /* Asal (A5): app bookings apart from the store's; no origin reads as "booking". */
  it("narrows by asal, reading a booking without origin as a store booking", () => {
    const mixed = toGroomingRows(
      [
        booking({ _id: "app", origin: "app" }),
        booking({ _id: "pos", origin: "pos_adhoc" }),
        booking({ _id: "store" }),
      ],
      scope,
    );
    const keys = (origins: GroomingFilters["origins"]) =>
      mixed
        .filter((row) => matchesFilters(row, { ...DEFAULT_FILTERS, origins }))
        .map((row) => row.key);

    expect(keys(["app"])).toEqual(["app"]);
    expect(keys(["booking"])).toEqual(["store"]);
    expect(keys([])).toHaveLength(3);
    expect(countFilters({ ...DEFAULT_FILTERS, origins: ["app"] })).toBe(1);
  });

  /* A filter stored before the field existed has no `billings` at all. */
  it("treats a stored filter without status faktur as no filter", () => {
    const old = { ...DEFAULT_FILTERS } as Partial<GroomingFilters>;
    delete old.billings;

    expect(countFilters(old as GroomingFilters)).toBe(0);
    expect(rows.every((row) => matchesFilters(row, old as GroomingFilters))).toBe(true);
  });

  it("orders by schedule by default, and by value either way", () => {
    expect(sortRows(rows, DEFAULT_SORT).map((row) => row.key)).toEqual(["early", "late"]);
    expect(sortRows(rows, "value_desc").map((row) => row.key)).toEqual(["early", "late"]);
    expect(sortRows(rows, "value_asc").map((row) => row.key)).toEqual(["late", "early"]);
  });

  /*
    THE HEADERS SORT BY WHAT THE CELLS PRINT (BO, 20 October 2026): the booking
    number compared naturally, a draft's missing number last either way, and
    the money exactly — Grooming's `value`, or Antar-Jemput's `net`.
  */
  it("orders by booking number naturally, drafts last both ways", () => {
    const numbered = toGroomingRows(
      [
        booking({ _id: "b10", bookingNumber: "BK-260913-010" }),
        booking({ _id: "draft", bookingNumber: null }),
        booking({ _id: "b2", bookingNumber: "BK-260913-002" }),
        booking({ _id: "a9", bookingNumber: "BK-260912-009" }),
      ],
      scope,
    );

    expect(sortRows(numbered, "booking_asc").map((row) => row.key)).toEqual([
      "a9",
      "b2",
      "b10",
      "draft",
    ]);
    expect(sortRows(numbered, "booking_desc").map((row) => row.key)).toEqual([
      "b10",
      "b2",
      "a9",
      "draft",
    ]);
  });

  it("orders Nilai by the amount the board prints, exactly", () => {
    /* `value` 400.000 vs 120.000; `net` flips them with a big discount. */
    const priced = toGroomingRows(
      [
        booking({
          _id: "dear",
          service: service({ price: "400000.0000" }),
          discountAmount: "350000.0000",
          netAmount: "50000.0000",
        }),
        booking({
          _id: "cheap",
          service: service({ price: "120000.0001" }),
          netAmount: "120000.0001",
        }),
        booking({
          _id: "cheaper",
          service: service({ price: "120000.0000" }),
          netAmount: "120000.0000",
        }),
      ],
      scope,
    );

    /* Nilai is after every discount since 5 December 2026 — `value` and `net` agree. */
    expect(sortRows(priced, "value_desc").map((row) => row.key)).toEqual([
      "cheap",
      "cheaper",
      "dear",
    ]);
    expect(sortRows(priced, "value_desc", "net").map((row) => row.key)).toEqual([
      "cheap",
      "cheaper",
      "dear",
    ]);
  });
});

describe("Nilai after every discount (5 December 2026, BO)", () => {
  it("takes the estimated member and promo discounts off an unbilled booking", () => {
    const [row] = toGroomingRows(
      [
        booking({
          service: service({ price: "150000.0000" }),
          netAmount: "150000.0000",
          plannedDiscounts: {
            membership: "100000.0000",
            membershipLabels: ["Jatah Grooming 1/4"],
            promo: "10000.0000",
            promoNames: ["Flash Sale"],
            estimatedAt: null,
          },
        }),
      ],
      scope,
    );

    expect(row.gross).toBe("150000.0000");
    expect(row.value).toBe("40000.0000");
    expect(row.net).toBe("40000.0000");
    expect(summarisePeriod([row]).value).toBe("40000.0000");
    expect(summarisePeriod([row]).unbilledValue).toBe("40000.0000");
  });

  it("reads the bill once billed, and ignores the estimate", () => {
    const base = service({ price: "150000.0000" });
    const [row] = toGroomingRows(
      [
        booking({
          service: base,
          netAmount: "150000.0000",
          pulledToInvoiceAt: "2026-12-05T03:00:00.000Z",
          plannedDiscounts: {
            membership: "1.0000",
            membershipLabels: [],
            promo: null,
            promoNames: [],
            estimatedAt: null,
          },
          billedDiscounts: {
            via: "invoice",
            documentNumber: "INV-1",
            lines: [
              {
                refId: base.serviceId,
                parentServiceId: null,
                discountAmount: "150000.0000",
                membershipDiscount: "150000.0000",
                benefitLabel: "Jatah Grooming",
                promoDiscount: null,
                promos: [],
              },
            ],
          },
        }),
      ],
      scope,
    );

    expect(row.value).toBe("0.0000");
  });
});

describe("formatMoneyShort", () => {
  it("reads rupiah the way a card has room for", () => {
    expect(formatMoneyShort("3145000.0000")).toBe("Rp 3,1 jt");
    expect(formatMoneyShort("453000")).toBe("Rp 453 rb");
    expect(formatMoneyShort("999999")).toBe("Rp 1 jt");
    expect(formatMoneyShort("500")).toBe("Rp 500");
    expect(formatMoneyShort(null)).toBe("—");
  });
});

describe("canBillAtTill — Tagih di kasir follows what the till accepts", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { canBillAtTill } = require("@/features/booking/billing") as typeof import("@/features/booking/billing");

  it("offers an Arrived booking nobody has charged yet, like Faktur does", () => {
    expect(canBillAtTill({ status: "arrived", posTransactionId: null } as never, "not_due")).toBe(true);
    expect(canBillAtTill({ status: "in_progress", posTransactionId: null } as never, "not_due")).toBe(true);
    expect(canBillAtTill({ status: "completed", posTransactionId: null } as never, "unbilled")).toBe(true);
  });

  it("hides it for cancelled, rescheduled, another basket's draft, and anything already billed", () => {
    expect(canBillAtTill({ status: "cancelled", posTransactionId: null } as never, "not_due")).toBe(false);
    expect(canBillAtTill({ status: "rescheduled", posTransactionId: null } as never, "not_due")).toBe(false);
    expect(canBillAtTill({ status: "draft", posTransactionId: "x" } as never, "not_due")).toBe(false);
    expect(canBillAtTill({ status: "arrived", posTransactionId: null } as never, "in_cart")).toBe(false);
    expect(canBillAtTill({ status: "completed", posTransactionId: "x" } as never, "paid")).toBe(false);
    expect(canBillAtTill({ status: "completed", posTransactionId: null } as never, "invoiced")).toBe(false);
  });
});
