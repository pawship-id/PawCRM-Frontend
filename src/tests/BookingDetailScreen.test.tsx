import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { BookingDetailScreen } from "@/features/booking";
import { ApiError } from "@/services/api-error";
import { homeTripService } from "@/services/homeTrip.service";
import { bookingService } from "@/services/booking.service";
import { branchService } from "@/services/branch.service";
import { customerService } from "@/services/customer.service";
import { petService } from "@/services/pet.service";
import { petOptionService } from "@/services/petOption.service";
import type {
  Booking,
  BookingHomeTrip,
  BookingSession,
  HomeTripStatus,
} from "@/types/api";

import { primePetOptions } from "./helpers/petOptions";
import { renderWithAuth } from "./helpers/renderWithAuth";

jest.mock("@/services/booking.service");
jest.mock("@/services/homeTrip.service");
jest.mock("@/services/pet.service");
jest.mock("@/services/petOption.service");
jest.mock("@/services/customer.service");
jest.mock("@/services/branch.service");
jest.mock("@/lib/swal", () => ({ swalToast: jest.fn() }));

/*
  THE SCREEN NAVIGATES NOW (23 September 2026) — a ride is sent to its own page
  at `/dashboard/service/pickup-delivery/:id`, so the router has to be here.

  ⚠️ ONE OBJECT, NOT A FRESH ONE PER CALL. Next's own `useRouter` is stable, and
  the load effect depends on it; a mock that built a new object each render made
  that effect re-run on every render — `setLoading(true)`, re-render, repeat —
  and the page never left its spinner.
*/
const replace = jest.fn();
const router = { replace, push: jest.fn(), refresh: jest.fn() };
jest.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/dashboard/booking/bk-1",
}));

const bookings = bookingService as jest.Mocked<typeof bookingService>;
const pets = petService as jest.Mocked<typeof petService>;
const customers = customerService as jest.Mocked<typeof customerService>;
const branches = branchService as jest.Mocked<typeof branchService>;

/** One turn at the service. `mandi` by default, with one person on it. */
const session = (over: Partial<BookingSession> = {}): BookingSession => ({
  sessionId: "se-1",
  sessionName: "mandi",
  groomers: [{ _id: "user-1", name: "Mbak Sari", offReason: null }],
  status: "pending",
  startedAt: null,
  finishedAt: null,
  notesSession: null,
  notesInternalSession: null,
  media: [],
  commissionWeight: null,
  ...over,
});

type Overrides = Omit<Partial<Booking>, "service"> & {
  service?: Partial<Booking["service"]>;
};

/**
 * ONE BOOKING — Mochi, one Full Grooming, one turn — in the shape `GET
 * /bookings/:id` sends. `in_progress` by default, because a turn can only be
 * worked once the booking is on the table, and most cases below press Mulai.
 */
const booking = ({ service, ...over }: Overrides = {}): Booking =>
  ({
    _id: "bk-1",
    tenantId: "t1",
    branchId: "branch-1",
    bookingNumber: "BK-260903-001",
    groupId: "grp-1",
    customerId: "cust-1",
    customerName: "Bu Lisa",
    petId: "pet-1",
    petName: "Mochi",
    petSize: "opt-size-kecil",
    status: "in_progress",
    statusHistory: [],
    nextStatuses: [],
    cancelReason: null,
    scheduledAt: "2026-09-03T02:00:00.000Z",
    origin: "booking",
    posTransactionId: null,
    location: "in_store",
    pickupRequested: false,
    deliveryRequested: false,
    tripAddress: null,
    service: {
      serviceId: "svc-1",
      name: "Grooming Full Service",
      serviceType: "Grooming",
      price: "150000.0000",
      durationMin: 90,
      status: "pending",
      statusHistory: [],
      startedAt: null,
      finishedAt: null,
      sessions: [session()],
      addons: [],
      ...service,
    },
    groomerName: "Mbak Sari",
    belongings: [],
    internalNotes: null,
    customerNotes: null,
    notes: null,
    media: [],
    pulledToCartAt: null,
    pulledToInvoiceAt: null,
    billingState: "unbilled",
    totalAmount: null,
    totalDurationMin: null,
    createdBy: "user-9",
    createdByName: "Fitria",
    createdByRoleName: "Staff",
    createdAt: "2026-08-30T04:52:00.000Z",
    updatedAt: "2026-08-30T04:52:00.000Z",
    group: [],
    ...over,
  }) as Booking;

const PARFUM = {
  itemId: "ad-1",
  serviceId: "svc-addon",
  name: "Parfum",
  price: "20000.0000",
  durationMin: 10,
};

const LADDER_ONLY = [
  { feature: "bookings", actions: ["read", "advanceStatus"] },
];

beforeEach(() => {
  jest.clearAllMocks();
  /* The words for species, size and coat — tenant data, read via usePetOptions. */
  primePetOptions(petOptionService.list);
  bookings.getById.mockResolvedValue(booking());
  bookings.advanceSessionWork.mockResolvedValue(booking());
  bookings.setSessionCrew.mockResolvedValue(booking());
  bookings.changeStatus.mockResolvedValue(booking());
  bookings.checkBelonging.mockResolvedValue(booking());
  /* Who may be booked that day — read by the crew editor, best effort. */
  bookings.availability.mockResolvedValue([
    { _id: "user-1", fullName: "Mbak Sari", offReason: null },
  ] as never);
  customers.getById.mockResolvedValue({
    _id: "cust-1",
    name: "Bu Lisa",
    phone: "0812-3456-7890",
  } as never);
  branches.getById.mockResolvedValue({
    _id: "branch-1",
    name: "Cibubur",
  } as never);
  pets.getById.mockResolvedValue({
    _id: "pet-1",
    name: "Mochi",
    preferences: { text: null, tags: [] },
    medical: {
      allergies: [],
      conditions: [],
      medications: [],
      vaccinations: [],
      vet: { clinicName: null, phone: null },
    },
  } as never);
});

const show = (options = {}) =>
  renderWithAuth(<BookingDetailScreen id="bk-1" />, options);

/** Opens a folded turn by its name. The row being worked on opens itself. */
async function openSession(name = /^mandi/i) {
  await userEvent.click(await screen.findByRole("button", { name }));
}

/**
 * ONE BOOKING, WHOLE — `/dashboard/booking/:id`.
 *
 * A booking is one animal and one main service, so the overview and the work
 * sheet that used to live under `/hewan/:petId` are one page now.
 */
describe("BookingDetailScreen — the header", () => {
  it("has exactly one h1, and it is the booking number", async () => {
    show();

    const headings = await screen.findAllByRole("heading", { level: 1 });

    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent("BK-260903-001");
  });

  it("says a draft has no number rather than showing a blank", async () => {
    bookings.getById.mockResolvedValue(
      booking({ bookingNumber: null, status: "draft" }),
    );

    show();

    expect(
      await screen.findByRole("heading", { name: /booking \(draf\)/i }),
    ).toBeInTheDocument();
  });

  it("says what the service was priced on beyond the animal — the choice and the zone", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        service: {
          variantChoices: [
            { optionId: "vo-lokasi", code: "rumah", name: "Lokasi", label: "Di Rumah" },
          ],
          zone: { zoneId: "zone-a", name: "Zona A", distanceKm: 2.1 },
          addons: [
            {
              ...PARFUM,
              variantChoices: [
                { optionId: "vo-lokasi", code: "rumah", name: "Lokasi", label: "Di Rumah" },
                { optionId: "vo-wangi", code: "vanila", name: "Aroma", label: "Vanila" },
              ],
            },
          ],
        },
      }),
    );
    show();

    expect(await screen.findByText("Lokasi: Di Rumah · Zona A · 2,1 km")).toBeInTheDocument();
    /* The add-on's own choice only — the inherited Lokasi is not repeated. */
    expect(screen.getByText("Aroma: Vanila")).toBeInTheDocument();
  });

  it("names the animal, the service, and whose it is with their number", async () => {
    show();

    await screen.findByText("BK-260903-001");
    expect(screen.getAllByText(/Mochi/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Grooming Full Service/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Bu Lisa/).length).toBeGreaterThan(0);
    expect(
      (await screen.findAllByText(/0812-3456-7890/)).length,
    ).toBeGreaterThan(0);
  });

  it("shows the booking's status and billing as words", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        status: "completed",
        billingState: "billed",
        pulledToInvoiceAt: "2026-09-03T06:00:00.000Z",
      }),
    );

    show();

    expect(await screen.findByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("Sudah ditagih")).toBeInTheDocument();
  });

  it("says a basket holds it, rather than that it was paid, until the till settles", async () => {
    bookings.getById.mockResolvedValue(
      booking({ pulledToCartAt: "2026-09-03T04:00:00.000Z" }),
    );

    show();

    expect(await screen.findByText(/ada di keranjang/i)).toBeInTheDocument();
  });

  /*
    "TERTAHAN DI KERANJANG MANA?" (4 December 2026): the page names the basket
    holding the booking, and a role with `bookings:releaseCart` can let it go.
  */
  describe("the basket holding it", () => {
    const held = () =>
      booking({
        pulledToCartAt: "2026-12-02T07:00:00.000Z",
        cartHolder: {
          state: "cart",
          carts: [
            {
              _id: "cart-3",
              label: "Keranjang 3 (Bu Rina)",
              status: "held",
              statusLabel: "disimpan",
              syncOnline: false,
              branchId: "br-1",
              branchName: "Klampis",
              shiftId: "sh-1",
              shiftNumber: "SH-0123",
              shiftClosed: true,
              cashierName: "Budi",
              updatedAt: "2026-12-02T07:00:00.000Z",
            },
          ],
        },
      });

    it("names the basket, its cashier and its closed shift", async () => {
      bookings.getById.mockResolvedValue(held());

      show();

      expect(await screen.findByText("Keranjang 3 (Bu Rina)")).toBeInTheDocument();
      expect(screen.getByText(/kasir Budi · shift SH-0123 \(sudah ditutup\)/)).toBeInTheDocument();
    });

    it("lets the booking go after a confirmation", async () => {
      const user = userEvent.setup();
      bookings.getById.mockResolvedValue(held());
      bookings.releaseCart.mockResolvedValue(booking({ cartHolder: null }));

      show();

      await user.click(await screen.findByRole("button", { name: /lepas dari keranjang/i }));
      const dialog = await screen.findByRole("dialog");
      await user.click(within(dialog).getByRole("button", { name: /lepas dari keranjang/i }));

      await waitFor(() => expect(bookings.releaseCart).toHaveBeenCalledWith("bk-1"));
      await waitFor(() =>
        expect(screen.queryByText("Keranjang 3 (Bu Rina)")).not.toBeInTheDocument(),
      );
    });

    it("hides the release from a role without bookings:releaseCart", async () => {
      bookings.getById.mockResolvedValue(held());

      show({
        isSuperAdmin: false,
        permissions: [{ feature: "bookings", actions: ["read", "update"] }],
      });

      expect(await screen.findByText("Keranjang 3 (Bu Rina)")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /lepas dari keranjang/i }),
      ).not.toBeInTheDocument();
    });
  });

  it("says who wrote the booking down, with their role", async () => {
    show();

    expect(
      await screen.findByText(/dibuat .* Fitria \(staff\)/i),
    ).toBeInTheDocument();
  });

  it("offers Ubah, pointing at the edit route for this booking", async () => {
    show();

    const edit = await screen.findByRole("link", { name: /^ubah$/i });
    expect(edit).toHaveAttribute("href", "/dashboard/booking/bk-1/edit");
  });

  it.each(["completed", "return_to_pawrents", "cancelled"] as const)(
    "offers no Ubah on a %s booking",
    async (status) => {
      /* The server refuses a PATCH once the work is completed; a cancelled
         booking has nowhere left to go. */
      bookings.getById.mockResolvedValue(booking({ status }));

      show();

      await screen.findByText("BK-260903-001");
      expect(
        screen.queryByRole("link", { name: /^ubah$/i }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: /ubah layanan/i }),
      ).not.toBeInTheDocument();
    },
  );

  it("shows a groomer the status moves but not the edit button", async () => {
    /* `advanceStatus` without `update`: a groomer checks a dog in and marks it
       done, and has no business repricing it. */
    bookings.getById.mockResolvedValue(booking({ status: "confirmed" }));

    show({ isSuperAdmin: false, permissions: LADDER_ONLY });

    await screen.findByText("BK-260903-001");
    expect(
      screen.queryByRole("link", { name: /^ubah$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /tandai sudah tiba →/i }),
    ).toBeInTheDocument();
  });

  it("shows why a cancelled booking was called off", async () => {
    bookings.getById.mockResolvedValue(
      booking({ status: "cancelled", cancelReason: "Pelanggan batal" }),
    );

    show();

    expect(await screen.findByText(/pelanggan batal/i)).toBeInTheDocument();
  });

  it("links Cetak at the printable pet card", async () => {
    show();

    expect(await screen.findByRole("link", { name: /cetak/i })).toHaveAttribute(
      "href",
      "/dashboard/pets/pet-1/print",
    );
  });

  it("builds a working wa.me link from a locally-formatted number", async () => {
    show();

    expect(
      await screen.findByRole("link", { name: /whatsapp/i }),
    ).toHaveAttribute("href", "https://wa.me/6281234567890");
  });

  it("offers no WhatsApp button when the customer has no number", async () => {
    customers.getById.mockResolvedValue({
      _id: "cust-1",
      name: "Bu Lisa",
      phone: null,
    } as never);

    show();

    await screen.findByText("BK-260903-001");
    await waitFor(() => expect(customers.getById).toHaveBeenCalled());
    expect(
      screen.queryByRole("link", { name: /whatsapp/i }),
    ).not.toBeInTheDocument();
  });

  /*
    ─── A RIDE IS NOT THIS DOCUMENT (23 September 2026) ─────────────────────

    It goes to `/dashboard/service/pickup-delivery/:id`. Answered HERE, after the
    read, because half the links that reach a booking — a commission row, an
    invoice line — hold nothing but an id and cannot know which page to aim at.
  */
  it("sends a ride to its own page in the Antar-Jemput module", async () => {
    bookings.getById.mockResolvedValue(
      booking({ _id: "bk-aj", tripLeg: "pickup", petId: null, petName: null }),
    );

    renderWithAuth(<BookingDetailScreen id="bk-aj" />);

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        "/dashboard/service/pickup-delivery/bk-aj",
      ),
    );
  });

  it("leaves an ordinary booking where it is", async () => {
    show();

    await screen.findByRole("heading", { level: 1 });

    expect(replace).not.toHaveBeenCalled();
  });

  it("says plainly when the booking is not there", async () => {
    bookings.getById.mockRejectedValue(new ApiError("Not found", 404));

    show();

    expect(
      await screen.findByText(/tidak ada, atau bukan milik toko/i),
    ).toBeInTheDocument();
  });

  it("still shows the work when the pet, customer and branch cannot be read", async () => {
    pets.getById.mockRejectedValue(new Error("offline"));
    customers.getById.mockRejectedValue(new Error("offline"));
    branches.getById.mockRejectedValue(new Error("offline"));

    show();

    expect(
      await screen.findByText(/profil hewan tidak bisa dimuat/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^mandi/i })).toBeInTheDocument();
  });
});

describe("BookingDetailScreen — the status track", () => {
  it("has one segment per rung the booking walks, and none for draft", async () => {
    bookings.getById.mockResolvedValue(booking({ status: "in_progress" }));

    show();

    /* requested, confirmed, arrived, in_progress, completed, return_to_pawrents */
    expect(
      await screen.findByRole("img", { name: "4 dari 6 tahap: In Progress" }),
    ).toBeInTheDocument();
  });

  it("grows the track when a van was booked", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        status: "confirmed",
        pickupRequested: true,
        deliveryRequested: true,
      }),
    );

    show();

    expect(
      await screen.findByRole("img", { name: "2 dari 8 tahap: Confirmed" }),
    ).toBeInTheDocument();
  });

  it("names the last move and who made it under Status sejak", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        statusHistory: [
          {
            status: "in_progress",
            at: new Date("2026-09-03T10:15:00").toISOString(),
            by: "user-2",
            byName: "Rio",
            byRoleName: "Groomer",
            implied: false,
          },
        ],
      }),
    );

    show();

    /* Scoped to the block: the trail in the rail names the same move too. */
    const since = (await screen.findByText("Status sejak")).parentElement!;
    expect(within(since).getByText(/^10\.15 · Rio \(groomer\)$/)).toBeInTheDocument();
  });

  it("moving the booking updates the page from the answer, without re-reading it", async () => {
    bookings.getById.mockResolvedValue(booking({ status: "confirmed" }));
    bookings.changeStatus.mockResolvedValue(booking({ status: "arrived" }));

    show();

    await userEvent.click(
      await screen.findByRole("button", { name: /tandai sudah tiba →/i }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: /^tandai sudah tiba$/i }),
    );

    /* ⚠️ THE BADGE MOVED — asserted first, because "no second fetch" is
       trivially true of a page that also did not update. */
    expect(await screen.findByText("Arrived")).toBeInTheDocument();
    expect(bookings.changeStatus).toHaveBeenCalledWith("bk-1", "arrived", null);
    expect(bookings.getById).toHaveBeenCalledTimes(1);
  });

  it("warns that something is unfinished before completing, and stops once it is done", async () => {
    show();

    expect(
      await screen.findByText(/layanan belum selesai/i),
    ).toBeInTheDocument();
  });

  it("says nothing is blocking once every turn is done", async () => {
    bookings.getById.mockResolvedValue(
      booking({ service: { sessions: [session({ status: "done" })] } }),
    );

    show();

    await screen.findByText("BK-260903-001");
    expect(screen.queryByText(/layanan belum selesai/i)).not.toBeInTheDocument();
  });
});

describe("BookingDetailScreen — the Kunjungan card", () => {
  /* "Benefit yang akan diberikan" (22 October 2026) — a note from the form. */
  it("lists the benefits noted for this visit, and says nothing when none were", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        plannedExtras: [
          { membershipId: "mem-1", benefitId: "ben-prio", label: "Prioritas booking" },
          { membershipId: "mem-1", benefitId: "ben-food", label: "Gratis makanan" },
        ],
      } as never),
    );

    const { unmount } = show();

    expect(await screen.findByText("Benefit yang akan diberikan")).toBeInTheDocument();
    const block = document.querySelector("[data-planned-extras]") as HTMLElement;
    expect(within(block).getByText("Prioritas booking")).toBeInTheDocument();
    expect(within(block).getByText("Gratis makanan")).toBeInTheDocument();
    unmount();

    bookings.getById.mockResolvedValue(booking());
    show();
    await screen.findByText("Kunjungan");
    expect(screen.queryByText("Benefit yang akan diberikan")).not.toBeInTheDocument();
  });

  it("shows the total the API sent", async () => {
    bookings.getById.mockResolvedValue(booking({ totalAmount: "274000.0000" }));

    show();

    expect(await screen.findByText("Rp 274.000")).toBeInTheDocument();
  });

  it("hangs the add-on off its service, and counts it when no total was computed", async () => {
    bookings.getById.mockResolvedValue(
      booking({ service: { addons: [PARFUM] } }),
    );

    show();

    expect(await screen.findByText(/\+ Parfum/)).toBeInTheDocument();
    // 150.000 + 20.000
    expect(screen.getByText(/Rp\s?170[.,]000/)).toBeInTheDocument();
  });

  it("says when the visit ends, not only when it starts", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        scheduledAt: new Date("2026-09-05T20:30:00").toISOString(),
        totalDurationMin: 121,
      }),
    );

    show();

    // 20.30 + 121 menit.
    expect(await screen.findByText(/20\.30 – 22\.31/)).toBeInTheDocument();
  });

  it("names the branch it was booked to", async () => {
    show();

    expect(await screen.findByText("Cibubur")).toBeInTheDocument();
  });

  it("spells out that there is no trip rather than leaving it blank", async () => {
    show();

    expect(await screen.findByText("Tidak ada")).toBeInTheDocument();
  });

  it("names the trip and where it goes when there is one", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        pickupRequested: true,
        deliveryRequested: true,
        tripAddress: "Jl. Kenanga 5",
      }),
    );

    show();

    expect(
      await screen.findByText("Jemput & antar pulang"),
    ).toBeInTheDocument();
    expect(screen.getByText("Jl. Kenanga 5")).toBeInTheDocument();
  });

  it("offers the way to correct the price, and keeps it from somebody who may not", async () => {
    const { unmount } = show();

    expect(
      await screen.findByRole("link", { name: /ubah layanan/i }),
    ).toHaveAttribute("href", "/dashboard/booking/bk-1/edit");

    unmount();
    show({ isSuperAdmin: false, permissions: LADDER_ONLY });

    await screen.findByText("BK-260903-001");
    expect(
      screen.queryByRole("link", { name: /ubah layanan/i }),
    ).not.toBeInTheDocument();
  });

  it("warns about a severe allergy from the animal's profile", async () => {
    pets.getById.mockResolvedValue({
      _id: "pet-1",
      name: "Mochi",
      preferences: { text: null, tags: [] },
      medical: {
        allergies: [{ name: "Sampo strawberry", severity: "severe", note: null }],
        conditions: [],
        medications: [],
        vaccinations: [],
        vet: { clinicName: null, phone: null },
      },
    } as never);

    show();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Sampo strawberry",
    );
  });
});

describe("BookingDetailScreen — the turns", () => {
  it("keeps turns folded, and opens the one being worked on", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        service: {
          sessions: [
            session(),
            session({
              sessionId: "se-2",
              sessionName: "blow dry",
              status: "in_progress",
              startedAt: new Date().toISOString(),
            }),
          ],
        },
      }),
    );

    show();

    expect(
      await screen.findByRole("button", { name: /^mandi/i }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.getByRole("button", { name: /^blow dry/i }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("starts a turn through its session route, and the button becomes the one that finishes it", async () => {
    bookings.advanceSessionWork.mockResolvedValue(
      booking({
        service: {
          sessions: [
            session({
              status: "in_progress",
              startedAt: new Date().toISOString(),
            }),
          ],
        },
      }),
    );

    show();
    await openSession();

    await userEvent.click(screen.getByRole("button", { name: "Mulai" }));

    await waitFor(() =>
      expect(bookings.advanceSessionWork).toHaveBeenCalledWith(
        "bk-1",
        "se-1",
        "in_progress",
      ),
    );
    expect(
      await screen.findByRole("button", { name: "Selesai" }),
    ).toBeInTheDocument();
  });

  it("offers no way to reopen finished work", async () => {
    bookings.getById.mockResolvedValue(
      booking({ service: { sessions: [session({ status: "done" })] } }),
    );

    show();
    await openSession();

    expect(
      screen.queryByRole("button", { name: /buka lagi/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^(mulai|selesai)$/i }),
    ).not.toBeInTheDocument();
  });

  it.each(["draft", "requested", "confirmed", "arrived"] as const)(
    "keeps Mulai disabled while the booking is %s, and says why",
    async (status) => {
      bookings.getById.mockResolvedValue(booking({ status }));

      show();
      await openSession();

      expect(screen.getByRole("button", { name: "Mulai" })).toBeDisabled();
      expect(
        screen.getByText(/sudah in progress/i),
      ).toBeInTheDocument();
    },
  );

  it("names the crew once the rung is no longer the blocker", async () => {
    bookings.getById.mockResolvedValue(
      booking({ service: { sessions: [session({ groomers: [] })] } }),
    );

    show();
    await openSession();

    expect(screen.getByText(/tentukan groomernya dulu/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Mulai" }),
    ).not.toBeInTheDocument();
  });

  it("names each person with their part of the turn in the session header", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        service: {
          sessions: [
            session({
              groomers: [
                { _id: "user-1", name: "Sinta", offReason: null, sharePercent: 33 },
                { _id: "user-2", name: "Dedi", offReason: null, sharePercent: 33 },
                { _id: "user-3", name: "Rina", offReason: null, sharePercent: 34 },
              ],
            }),
          ],
        },
      }),
    );

    show();

    expect(
      await screen.findByText("Sinta 33% · Dedi 33% · Rina 34%"),
    ).toBeInTheDocument();
  });

  it("carries the leave warning, and says what to do about it", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        service: {
          sessions: [
            session({
              status: "in_progress",
              groomers: [
                { _id: "user-1", name: "Mbak Sari", offReason: "Libur setiap Kamis" },
              ],
            }),
          ],
        },
      }),
    );

    show();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/libur setiap kamis/i);
    expect(alert).toHaveTextContent(/ganti groomer atau hubungi pelanggan/i);
  });

  it("adds a turn by name only, without naming a service", async () => {
    show();

    await userEvent.click(
      await screen.findByRole("button", { name: /tambah sesi/i }),
    );
    await userEvent.type(
      screen.getByLabelText(/nama sesi baru/i),
      "blow dry",
    );
    await userEvent.click(screen.getByRole("button", { name: /^simpan$/i }));

    await waitFor(() =>
      expect(bookings.setSessionCrew).toHaveBeenCalledWith("bk-1", {
        sessionName: "blow dry",
      }),
    );
  });

  it.each(["completed", "return_to_pawrents"] as const)(
    "offers no new turn once the booking is %s",
    async (status) => {
      bookings.getById.mockResolvedValue(booking({ status }));

      show();

      await screen.findByText("BK-260903-001");
      expect(
        screen.queryByRole("button", { name: /tambah sesi/i }),
      ).not.toBeInTheDocument();
    },
  );
});

describe("BookingDetailScreen — the rail and the cards beside the work", () => {
  it("carries the booking's two notes, editable", async () => {
    bookings.getById.mockResolvedValue(
      booking({ internalNotes: "Takut hairdryer" }),
    );

    show();

    expect(
      await screen.findByDisplayValue("Takut hairdryer"),
    ).toBeInTheDocument();
  });

  it("carries the titipan list, and ticks a thing back out from here", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        belongings: [
          {
            _id: "bel-1",
            name: "Carrier biru",
            checkedInAt: "2026-09-03T02:00:00.000Z",
            checkedOutAt: null,
            checkedInBy: null,
            checkedOutBy: null,
          },
        ],
      }),
    );

    show();

    expect(await screen.findByText("1 belum kembali")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText(/carrier biru keluar/i));

    await waitFor(() =>
      expect(bookings.checkBelonging).toHaveBeenCalledWith("bk-1", "bel-1", {
        checkedOut: true,
      }),
    );
  });

  it("lists the other bookings of the same visit, each linking to its own page", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        group: [
          {
            _id: "bk-2",
            bookingNumber: "BK-260903-002",
            petId: "pet-2",
            petName: "Coco",
            serviceName: "Potong Kuku",
            status: "confirmed",
            scheduledAt: "2026-09-03T02:00:00.000Z",
            pickupRequested: false,
            deliveryRequested: false,
          },
          {
            _id: "bk-3",
            bookingNumber: null,
            petId: "pet-1",
            petName: "Mochi",
            serviceName: "Penitipan",
            status: "draft",
            scheduledAt: "2026-09-03T02:00:00.000Z",
            pickupRequested: false,
            deliveryRequested: false,
          },
        ],
      }),
    );

    show();

    /* "Satu kunjungan" grew into "Booking terkait" (21 September 2026). */
    const card = (await screen.findByText("Booking terkait")).closest(
      "section, div[class*='rounded']",
    ) as HTMLElement;

    expect(screen.getByText("2 booking")).toBeInTheDocument();
    expect(within(card).getAllByText("Satu kunjungan")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /coco/i })).toHaveAttribute(
      "href",
      "/dashboard/booking/bk-2",
    );
    /* The same animal with a second service is a sibling too. */
    expect(
      within(card).getByRole("link", { name: /penitipan/i }),
    ).toHaveAttribute("href", "/dashboard/booking/bk-3");
    expect(within(card).getByText(/Potong Kuku · BK-260903-002/)).toBeInTheDocument();
  });

  it.each([
    ["an empty group", []],
    ["no group at all", undefined],
  ])("says nothing is related for %s, and offers the way to relate one", async (_label, group) => {
    bookings.getById.mockResolvedValue(booking({ group }));

    show();

    await screen.findByText("BK-260903-001");
    expect(screen.queryByText("Satu kunjungan")).not.toBeInTheDocument();
    expect(screen.getByText(/Belum terkait dengan booking lain/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /tautkan booking/i })).toBeInTheDocument();
  });

  /*
    ─── NOTHING IS ADDED TO A BOOKING FROM HERE (24 September 2026) ──────────

    "+ Antar-jemput" opened the ride form started from this booking. The shop
    asked for it back on 21 September and asked for it off today, on one rule:
    once a booking is CREATED, this card only relates what already exists.
  */
  it("offers no way to add a ride to a booking that already exists", async () => {
    bookings.getById.mockResolvedValue(booking({ group: [] }));

    show();

    await screen.findByText("BK-260903-001");
    expect(
      screen.queryByRole("link", { name: /antar-jemput/i }),
    ).not.toBeInTheDocument();
  });

  it("lets a booking of the visit go, and re-reads this one", async () => {
    const member = {
      _id: "bk-2",
      bookingNumber: "BK-260903-002",
      petId: "pet-1",
      petName: "Mochi",
      serviceName: "Antar-Jemput",
      status: "confirmed" as const,
      scheduledAt: "2026-09-03T01:30:00.000Z",
      pickupRequested: false,
      deliveryRequested: false,
      tripLeg: "pickup" as const,
    };
    bookings.getById
      .mockResolvedValueOnce(booking({ group: [member] }))
      .mockResolvedValueOnce(booking({ group: [] }));
    bookings.setGroup.mockResolvedValue(booking({ _id: "bk-2" }));

    show();

    expect(await screen.findByText("Jemput · Mochi")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: /lepas BK-260903-002 dari kunjungan ini/i }),
    );

    await waitFor(() => expect(bookings.setGroup).toHaveBeenCalledWith("bk-2", null));
    await waitFor(() =>
      expect(screen.queryByText("Jemput · Mochi")).not.toBeInTheDocument(),
    );
  });

  it("names what one invoice billed beside it, which cannot be let go", async () => {
    bookings.getById.mockResolvedValue(
      booking({
        related: [
          {
            _id: "bk-9",
            bookingNumber: "BK-260903-009",
            petId: "pet-1",
            petName: "Mochi",
            serviceName: "Antar-Jemput",
            status: "completed",
            scheduledAt: "2026-09-03T08:00:00.000Z",
            pickupRequested: false,
            deliveryRequested: false,
            tripLeg: "delivery",
            via: "invoice",
            documentNumber: "INV-100381",
          },
        ],
      }),
    );

    show();

    expect(await screen.findByText("Satu faktur · INV-100381")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /lepas/i })).not.toBeInTheDocument();
  });

  it("points at the commission report rather than showing the money", async () => {
    show();

    expect(
      await screen.findByRole("link", { name: /laporan › komisi/i }),
    ).toHaveAttribute("href", "/dashboard/finance/commissions");
  });
});

/* ─── The journey to the house (10 October 2026) ───────────────────────── */

const trips = homeTripService as jest.Mocked<typeof homeTripService>;

const LABEL: Record<string, string> = {
  scheduled: "Dijadwalkan",
  otw_customer: "Berangkat",
  arrived_customer: "Sampai di rumah",
  otw_store: "Pulang",
  arrived_store: "Sampai di toko",
};

const RUNGS = Object.keys(LABEL);

/** The summary a booking carries: every rung up to `status` has a stamp. */
function summaryAt(status: HomeTripStatus): BookingHomeTrip {
  const reached = RUNGS.slice(0, RUNGS.indexOf(status) + 1);
  return {
    _id: "trip-1",
    status,
    performerUserId: null,
    zoneName: "Zona B",
    distanceKm: 7.5,
    history: reached.map((rung, index) => ({
      status: rung as HomeTripStatus,
      at: `2026-09-03T0${index + 1}:15:00.000Z`,
      byName: "Rio",
    })),
  };
}

const FEE = {
  itemId: "fee-1",
  serviceId: "svc-fee",
  name: "Biaya kunjungan · Zona B",
  price: "35000.0000",
  durationMin: null,
  visitFee: { zoneId: "z-b", zoneName: "Zona B", distanceKm: 7.5, unit: "per_km" },
};

const homeBooking = (status: HomeTripStatus, over: Overrides = {}): Booking =>
  booking({
    location: "in_home",
    visitAddress: { address: "Jl. Melati 5, Cibubur", lat: -6.37, lng: 106.9 },
    homeTrip: summaryAt(status),
    service: { addons: [PARFUM, FEE] } as never,
    ...over,
  });

/*
  THE TRIP HAS ITS OWN PAGE since 11 October 2026 — this card is the address,
  where the trip stands, and a link. Its timeline and buttons are tested in
  HomeTripDetailScreen.test.tsx.
*/
describe("BookingDetailScreen — the journey to the house", () => {
  it("draws the card only for a booking made at the customer's house", async () => {
    bookings.getById.mockResolvedValue(homeBooking("scheduled"));
    show();

    expect(await screen.findByText("Kunjungan ke rumah")).toBeInTheDocument();
    expect(screen.getByText("Jl. Melati 5, Cibubur")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buka di peta" })).toHaveAttribute(
      "href",
      expect.stringContaining("-6.37%2C106.9"),
    );
    /* The zone and the fee belong to the trip's page now. */
    expect(screen.queryByText(/Zona B · 7,5 km/)).not.toBeInTheDocument();
  });

  it("is absent — no empty state — on a salon booking", async () => {
    show();

    await screen.findByRole("heading", { level: 1 });

    expect(screen.queryByText("Kunjungan ke rumah")).not.toBeInTheDocument();
    expect(trips.get).not.toHaveBeenCalled();
  });

  it("says where the trip stands and links to its own page", async () => {
    bookings.getById.mockResolvedValue(homeBooking("otw_customer"));
    show();

    await screen.findByText("Kunjungan ke rumah");

    expect(screen.getByText("Berangkat")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Lihat perjalanan/ })).toHaveAttribute(
      "href",
      "/dashboard/booking/rides/trip-1",
    );
    /* The buttons live on the trip's page now. */
    expect(screen.queryByRole("button", { name: "Sampai di rumah" })).not.toBeInTheDocument();
    expect(trips.get).not.toHaveBeenCalled();
  });

  it("says the trip's fee is billed apart, once the trip carries one", async () => {
    bookings.getById.mockResolvedValue(
      homeBooking("scheduled", {
        service: { addons: [PARFUM] } as never,
        homeTrip: { ...summaryAt("scheduled"), hasFee: true, feeBilled: false },
      }),
    );
    const { container } = show();

    await screen.findByText("Kunjungan ke rumah");

    expect(container.querySelector("[data-visit-fee-note]")).toHaveTextContent(
      "Belum termasuk biaya kunjungan",
    );
  });

  it("offers no link for a home booking made before trips existed", async () => {
    bookings.getById.mockResolvedValue(homeBooking("scheduled", { homeTrip: null }));
    show();

    expect(
      await screen.findByText("Booking ini belum punya catatan perjalanan."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Lihat perjalanan/ })).not.toBeInTheDocument();
  });

  it("leaves the visit fee out of the booking — it is shown on the trip", async () => {
    bookings.getById.mockResolvedValue(
      homeBooking("scheduled", { totalAmount: "175000.0000", netAmount: "175000.0000" }),
    );
    const { container } = show();

    await screen.findByText("Kunjungan ke rumah");

    expect(screen.queryByText(/Biaya kunjungan · Zona B/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Zona B · 7,5 km/)).not.toBeInTheDocument();
    /* The ordinary add-on is still the plain "+ name" row. */
    expect(screen.getByText(/\+ Parfum/)).toBeInTheDocument();
    /* 175.000 stored, less the 35.000 fee — the Total adds up what is drawn. */
    expect(screen.getByText("Rp 140.000")).toBeInTheDocument();

    const note = container.querySelector("[data-visit-fee-note]") as HTMLElement;
    expect(note).toHaveTextContent("Belum termasuk biaya kunjungan");
    expect(within(note).getByRole("link", { name: "lihat di perjalanan" })).toHaveAttribute(
      "href",
      "/dashboard/booking/rides/trip-1",
    );
  });
});
