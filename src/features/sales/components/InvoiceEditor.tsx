"use client";

import { SkuText } from "@/components/SkuText";
import { useCallback, useEffect, useMemo, useState } from "react";
import { House, Plus, Trash2 } from "lucide-react";

import {
  Alert,
  FilterSelect,
  Spinner,
  TextField,
  namedOptions,
} from "@/components";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useVariantQuote } from "@/features/services";
import { swalToast } from "@/lib/swal";
import { ApiError } from "@/services/api-error";
import { customerService } from "@/services/customer.service";
import { customerInvoiceService } from "@/services/customerInvoice.service";
import { petService } from "@/services/pet.service";
import {
  formatMoney,
  isPositive,
  subtractDecimals,
  sumDecimals,
  toDecimalString,
  toMinor,
  trimDecimal,
  trimQty,
} from "@/utils/decimal";
import {
  AXIS_LABEL,
  variesByZone,
  type PriceLookup,
} from "@/utils/serviceVariant";
import type {
  TripFeeDiscount,
  CustomerInvoiceDetail,
  GeoLocation,
  InvoiceDiscountMode,
  InvoiceItemKind,
  Pet,
  PosCharge,
  Service,
  UpdateCustomerInvoiceInput,
  VariantChoice,
} from "@/types/api";
import type { Product } from "@/types/inventory";

import { arahCardOf, choicesForLeg } from "@/features/antar-jemput/ride";
import {
  pinOf,
  resolveLeg,
} from "@/features/antar-jemput/components/TripPointFields";
import { RideJourneyDialog } from "@/features/antar-jemput/components/RideJourneyDialog";
import type { RideJourney } from "@/features/antar-jemput/components/RideJourneyFields";

import { invoiceBookingShareOf, ownDiscountMinor } from "../bookingDiscount";
import { useInvoiceLookups } from "../hooks/useInvoiceLookups";
import { useProductSearch } from "../hooks/useServerSearch";
import { previewInvoice } from "../invoicePreview";
import { useInvoicePoints, useInvoicePointsCap } from "../hooks/useInvoicePoints";
import { InvoicePointsRow } from "./InvoicePointsRow";
import {
  invoiceAutoApply,
  invoiceBenefitQuoteLines,
  invoicePromoInput,
  invoicePromoSwitches,
  memberLineOfRow,
  potonganItemOf,
  promoLineOfRow,
  rowPotonganPatch,
  matchesBookingPlan,
  unusedBookingPlan,
  rowPromoOf,
  type InvoiceBenefitPick,
  type RowPromo,
} from "../invoicePromo";
import { usePromoQuote } from "@/hooks/usePromoQuote";
import { useBenefitQuote } from "@/features/memberships";
import type { LinePromo } from "@/types/promo";
import { InvoicePotonganSelect } from "./InvoicePotonganSelect";
import {
  hasChoice,
  lineRefusalOf,
  variantSummary,
  type LineRefusal,
} from "../variantLine";
import { InvoiceAddItemsDialog } from "./InvoiceAddItemsDialog";
import { InvoiceBarcodeScan } from "./InvoiceBarcodeScan";
import { InvoiceLineVariant } from "./InvoiceLineVariant";
import { InvoiceLotDialog, type InvoiceLotShare } from "./InvoiceLotDialog";
import { usePermissions } from "@/features/permissions";
import { PosLinePrice } from "@/features/pos/components/PosLinePrice";
import { prefetchProductCandidates } from "@/features/inventory/hooks/useProductCandidates";

/** A line as the editor holds it. */
interface EditLine {
  /** Stable across re-renders — a row's index moves when one above is removed. */
  key: string;
  /** The stored line this continues, or null for a line added here. */
  fromIndex: number | null;
  /**
   * `membership` REACHES THIS EDITOR BUT IS NEVER CREATED IN IT (29 September
   * 2026). A package can be billed on an invoice, so a bill being corrected may
   * already carry one — and dropping it, or narrowing this type so it could not
   * be represented, would quietly delete a line the customer was charged for.
   *
   * WHAT PROTECTS IT: the "Tambah barang atau jasa" dialog offers only products and
   * services, and a KEPT line is sent back by `fromIndex` for the server to
   * re-read rather than re-priced here (`priceOf` runs on new rows only). So a
   * membership line passes through untouched, which is exactly what it should
   * do. An invoice is editable only while UNPAID, and a card is not minted
   * until payment, so there is never a card behind it to keep in step.
   */
  kind: InvoiceItemKind;
  refId: string;
  name: string;
  sku: string | null;
  unitPrice: string;
  qty: string;
  discountMode: InvoiceDiscountMode;
  discountValue: string;
  /** Set on a NEW service line; a kept line keeps the animal it was billed for. */
  petId: string;
  petName: string | null;
  /** Billed from a booking — one per animal, so the quantity is fixed at 1. */
  booked: boolean;
  /**
   * The line's part of "Diskon seluruh booking" — "0" on everything else
   * (16 September 2026). The discount fields hold the line's OWN discount; the
   * server adds this back on save, and the recap shows it as "Diskon booking".
   */
  bookingShare: string;
  /**
   * PROMO V1 — the promo frozen on a KEPT line (its part of the stored
   * discount). The server keeps it on a revision unless the line re-picks, so
   * the fields hold the own part only and the preview adds this back. Absent
   * on a new row: the server applies a promo itself on save.
   */
  promoShare?: string;
  /**
   * THE MEMBERSHIP BENEFIT ON A KEPT LINE (17 November 2026) — its part of the
   * stored discount, and which card and benefit paid it. Sent back as the
   * line's `benefit` so the revision keeps it (an omitted one is dropped, and
   * its jatah handed back); the fields hold the own part only. Absent on a new
   * row.
   */
  membershipShare?: string;
  /**
   * THE PROMOS FROZEN ON A KEPT LINE — what its Potongan select shows while
   * nobody re-picks (5 December 2026). A pick in the select replaces them.
   */
  keptPromos?: LinePromo[];
  /**
   * ─── POTONGAN ON A ROW ADDED HERE (20 November 2026) ─────────────────────
   *
   * Faktur baru's (and the till's) treatment: the best benefit goes on by
   * itself (`pick`, quoted with its amount), a promo that beats an unlimited
   * benefit takes its place, and the row's "Potongan" select can change
   * either. `promoPick`: absent = automatic, `[]` = none, `[ids]` = those.
   * A KEPT ROW HAS THEM TOO since 5 December 2026 ("samain kayak kasir"):
   * `pick` starts at its stored card benefit, re-quoted with what this faktur
   * holds handed back; `promoPick` absent keeps its frozen promo. A kept row
   * is never given a card unasked (`noBenefit` starts true where it had none)
   * — an edit to one row must not re-price the others behind somebody's back.
   */
  pick?: InvoiceBenefitPick | null;
  promoPick?: string[] | null;
  noBenefit?: boolean;
  /** Somebody chose in the select — no automatic swap from then on. */
  potonganChosen?: boolean;
  /**
   * THE "DIPILIH STAF" VALUES CHOSEN on a line added here (17 September 2026),
   * sent as its `variantChoices`. Empty on a kept line — the server keeps what
   * that line was priced on, and never re-quotes it.
   */
  choices: VariantChoice[];
  /**
   * ─── THE JOURNEY A NEW ANTAR-JEMPUT ROW IS (24 September 2026) ───────────
   *
   * Which way the van goes, between which two doors, and the bookings it is
   * fetching for. Null on every other row, and on a KEPT one: the server keeps
   * what that line was agreed on and never re-asks.
   *
   * Asked in `RideJourneyDialog`, the same one the create form opens — none of
   * it fits in a cell beside a quantity and a price.
   */
  ride: RideJourney | null;
  /** Every animal in the van. A ride carries several off ONE row, charged once. */
  passengers: string[];
  /**
   * What a KEPT line was priced on beyond the pet — "Lokasi: Di Rumah · Zona
   * A" — shown read-only. Null on a new line and on one that asked nothing.
   */
  storedVariant: string | null;
  /**
   * THE HOME-GROOMING TRIP this row bills (11 October 2026). On a row ADDED
   * here it is sent as `homeTripIds`, never as an item — the server prices it
   * from the trip. On a kept row it is the stored line's.
   */
  tripId?: string | null;
  /**
   * A PRICE TYPED OVER `unitPrice` (13 October 2026) — `customerInvoices:setPrice`.
   * On a kept row `unitPrice` holds the catalogue's price as recorded (the
   * stored `listPrice`, else what it was billed at), so the row bills
   * `priceOverride ?? unitPrice` exactly as on Faktur baru.
   */
  priceOverride?: string | null;
  /** The override the row was stored with — a kept row sends a price only when it moved. */
  storedOverride?: string | null;
  /** The product expires, so its lots can be named. Unknown on a kept row is offered. */
  hasExpiry?: boolean;
  /** The lots the goods leave from; empty/absent is automatic (FEFO). */
  lots?: InvoiceLotShare[];
}

/** What the row actually bills — the typed price when there is one. */
const chargedPrice = (line: EditLine) => line.priceOverride ?? line.unitPrice;

/** Nobody has a hundred animals; this is a ceiling, not a page size. */
const MAX_PETS = 100;

const toDateInput = (iso: string) => iso.slice(0, 10);

let lineSeq = 0;
const nextKey = () => `baru-${(lineSeq += 1)}`;

/**
 * EDITING AN UNPAID INVOICE, inside its own Rincian card — the mockup's inline
 * edit, opened by "Ubah rincian".
 *
 * WHAT SAVING DOES, said beside the button rather than discovered afterwards:
 * the server reverses the current version's two journal entries and its stock,
 * then issues these lines as a new version — the number and the date stay. A
 * shop owner seeing a reversal pair appear in the ledger should already know why.
 *
 * WHAT CAN MOVE: quantities, discounts, lines added and taken off, the invoice
 * discount and the due date. WHAT CANNOT: the customer, the branch and the
 * date, which the number and the credit check are bound to.
 *
 * PRICES ARE THE CATALOGUE'S unless somebody holding `customerInvoices:setPrice`
 * types over one (13 October 2026) — the same control as Faktur baru. A kept
 * line otherwise keeps the price it was billed at and a new line takes the
 * catalogue's. A row billed from a booking or a trip keeps the booking's price.
 *
 * LOOKUPS LOAD ONLY WHEN EDITING STARTS, which is why this is behind a button
 * rather than inputs drawn on every unpaid invoice: the catalogue, the tenant's
 * tax rule and the customer's animals are three requests nobody reading the
 * invoice needs.
 *
 * THE TOTAL IS A PREVIEW, computed by `invoicePreview.ts` in the server's order.
 * The server prices everything again and is the authority.
 */
export function InvoiceEditor({
  invoice,
  tillTransactionNumber = null,
  onCancel,
  onSaved,
}: {
  invoice: CustomerInvoiceDetail;
  /**
   * A TILL-BORN faktur (18 November 2026): the sale it bridges, named on the
   * save bar — the sale is rewritten with the faktur. Nothing is paid on it
   * by the time it is edited (its payments are cancelled first).
   */
  tillTransactionNumber?: string | null;
  onCancel: () => void;
  onSaved: (updated: CustomerInvoiceDetail) => void;
}) {
  const lookups = useInvoiceLookups();
  const productSearch = useProductSearch(lookups.products);

  const initialLines = useMemo<EditLine[]>(
    () =>
      (invoice.items ?? []).map((item, index) => {
        /*
          THE LINE'S OWN DISCOUNT IN THE FIELDS — the stored figure less its
          part of "Diskon seluruh booking", as the invoice's read view shows it.
          A line with a share holds a nominal figure by then, so its own part is
          shown in rupiah.
        */
        const share =
          invoiceBookingShareOf(item, invoice.bookings ?? []) ?? "0";
        /* Promo V1 — the promo's part is not the line's own discount either. */
        const promoShare =
          item.promoDiscount && isPositive(item.promoDiscount) ? item.promoDiscount : "0";
        /* The card's part — kept on the line as its benefit (17 November 2026). */
        const benefit =
          item.discount?.source === "membership" &&
          item.discount.membershipId &&
          item.discount.benefitId
            ? {
                membershipId: item.discount.membershipId,
                benefitId: item.discount.benefitId,
                optionId: item.discount.optionId ?? null,
              }
            : null;
        const membershipShare =
          benefit && item.membershipDiscount && isPositive(item.membershipDiscount)
            ? item.membershipDiscount
            : "0";
        const own =
          item.discount &&
          (isPositive(share) || isPositive(promoShare) || isPositive(membershipShare))
            ? subtractDecimals(
                subtractDecimals(
                  subtractDecimals(item.discount.resolvedAmount, share),
                  promoShare,
                ),
                membershipShare,
              )
            : null;

        return {
          key: `simpan-${index}`,
          fromIndex: index,
          kind: item.kind,
          refId: item.refId,
          name: item.name,
          sku: item.sku,
          /* The recorded catalogue price; an override rides beside it. */
          unitPrice: item.listPrice ?? item.unitPrice,
          priceOverride: item.listPrice ? item.unitPrice : null,
          storedOverride: item.listPrice ? item.unitPrice : null,
          lots: (item.lots ?? []).map((lot) => ({
            batchId: lot.batchId,
            qty: Number(lot.qty),
            label: lot.batchCode ?? "",
          })),
          qty: trimQty(item.qty),
          discountMode:
            own !== null ? "amount" : (item.discount?.mode ?? "percent"),
          discountValue:
            own !== null
              ? isPositive(own)
                ? trimDecimal(own)
                : ""
              : item.discount
                ? trimDecimal(item.discount.value)
                : "",
          petId: item.petId ?? "",
          /* A KEPT LINE KEEPS WHAT IT WAS AGREED ON — the server never re-asks
             a revision for a journey it already stored. */
          ride: null,
          passengers: [],
          petName: item.petName,
          /* A trip's fee line is one per trip — fixed at 1 like a booked one. */
          booked: Boolean(item.bookingId || item.homeTripId),
          tripId: item.homeTripId ?? null,
          bookingShare: share,
          promoShare,
          membershipShare,
          keptPromos: item.promos ?? [],
          /* The stored card benefit, as the select's pick (5 December 2026). */
          pick: benefit
            ? {
                ...benefit,
                packageRef: null,
                amount: membershipShare,
                benefitLabel: item.discount?.benefitLabel ?? null,
              }
            : null,
          noBenefit: !benefit,
          choices: [],
          storedVariant: variantSummary(item),
        };
      }),
    [invoice.items, invoice.bookings],
  );

  const [draftLines, setLines] = useState<EditLine[]>(initialLines);
  /** The server's last refusal about one row, by the row's `key`. */
  const [lineRefusals, setLineRefusals] = useState<Record<string, LineRefusal>>(
    {},
  );
  /** Whether the "+ Tambah barang atau jasa" dialog is open. */
  const [picking, setPicking] = useState(false);
  // Fetched as the form opens, so "+ Tambah produk" opens on a list that is
  // already here instead of a spinner — see prefetchProductCandidates.
  useEffect(() => {
    prefetchProductCandidates({});
  }, []);
  const [dueDate, setDueDate] = useState(toDateInput(invoice.dueDate));
  const [warehouseId, setWarehouseId] = useState(invoice.warehouseId ?? "");
  /* The row whose lots are being picked — see `InvoiceLotDialog`. */
  const [lotRowKey, setLotRowKey] = useState<string | null>(null);
  const { can } = usePermissions();
  /* Typing over a row's price — Faktur baru's control, see the header. */
  const maySetPrice = can("customerInvoices", "setPrice");
  const [invoiceDiscountMode, setInvoiceDiscountMode] =
    useState<InvoiceDiscountMode>(invoice.invoiceDiscount?.mode ?? "percent");
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState(
    invoice.invoiceDiscount ? trimDecimal(invoice.invoiceDiscount.value) : "",
  );
  /*
    BIAYA LAIN, EDITABLE HERE TOO (26 October 2026, BO) — Faktur baru's rows,
    starting from what is stored. Sent whole on every save: the server replaces
    the stored charges with the array, so deleting the last row clears them.
    `key` is the row's own handle, never the label — see Faktur baru.
  */
  const initialCharges = useMemo(
    () =>
      (invoice.otherCharges ?? []).map((charge) => ({
        label: charge.label,
        amount: trimDecimal(charge.amount),
      })),
    [invoice.otherCharges],
  );
  const [charges, setCharges] = useState<(PosCharge & { key: string })[]>(() =>
    initialCharges.map((charge, index) => ({
      ...charge,
      key: `biaya-${index}`,
    })),
  );
  /** The rows somebody actually typed into, trimmed — what is sent. */
  const filledCharges = charges
    .map((charge) => ({
      label: charge.label.trim(),
      amount: charge.amount.trim(),
    }))
    .filter((charge) => charge.label !== "" || charge.amount !== "");

  /** One charge row typed into, found by its own `key`. */
  function patchCharge(key: string, patch: Partial<PosCharge>) {
    setCharges((current) =>
      current.map((charge) =>
        charge.key === key ? { ...charge, ...patch } : charge,
      ),
    );
  }

  const [saving, setSaving] = useState(false);
  /** The row whose journey is being filled in, by its `key`. */
  const [rideRow, setRideRow] = useState<string | null>(null);

  /*
    THE CUSTOMER'S ANIMALS, for a service line added here. BEST EFFORT AND
    SILENT WHEN IT FAILS — reading /api/pets takes `pets:read`, and the create
    form makes the same trade: without it no service can be added, and the
    blocking reason below says why.
  */
  const [pets, setPets] = useState<Pet[]>([]);

  useEffect(() => {
    if (!invoice.customerId) return;

    let active = true;

    petService
      .list({ customerId: invoice.customerId, isActive: true, limit: MAX_PETS })
      .then((result) => {
        if (active) setPets(result.items);
      })
      .catch(() => {
        if (active) setPets([]);
      });

    return () => {
      active = false;
    };
  }, [invoice.customerId]);

  const petOptions = useMemo(
    () => pets.map((pet) => ({ value: pet._id, label: pet.name })),
    [pets],
  );

  const serviceOf = (refId: string) =>
    lookups.services.find((one) => one._id === refId);

  /*
    PRICING BEYOND THE PET for a line ADDED here (17 September 2026): the
    customer's zone from the invoice's branch, and the "Dipilih staf" cards. A
    kept line is never re-quoted — the server keeps its stored snapshot.

    THE CUSTOMER'S PIN is read from the lookups when the customer is among them,
    and otherwise fetched — but only once a new line actually varies by Zona, so
    an edit that asks no zone costs no request.
  */
  const needsCustomerPin = draftLines.some(
    (line) =>
      line.fromIndex === null &&
      line.kind === "service" &&
      variesByZone(serviceOf(line.refId)),
  );
  const listedCustomer = lookups.customers.find(
    (one) => one._id === invoice.customerId,
  );
  const [fetchedPin, setFetchedPin] = useState<{
    forCustomer: string;
    location: GeoLocation | undefined;
  } | null>(null);

  useEffect(() => {
    const customerId = invoice.customerId;
    if (!customerId || lookups.loading || listedCustomer || !needsCustomerPin) {
      return;
    }
    if (fetchedPin?.forCustomer === customerId) return;

    let active = true;

    customerService
      .getById(customerId)
      .then((customer) => {
        if (active) {
          setFetchedPin({
            forCustomer: customerId,
            location: customer?.location,
          });
        }
      })
      .catch(() => {
        /* The zone line says the pin is missing — the honest answer. */
      });

    return () => {
      active = false;
    };
  }, [
    lookups.loading,
    listedCustomer,
    needsCustomerPin,
    fetchedPin,
    invoice.customerId,
  ]);

  const variant = useVariantQuote({
    branchPin: lookups.branches.find((one) => one._id === invoice.branchId)
      ?.location,
    customerPin:
      listedCustomer?.location ??
      (fetchedPin?.forCustomer === invoice.customerId
        ? fetchedPin.location
        : undefined),
  });

  const branchRecord =
    lookups.branches.find((one) => one._id === invoice.branchId) ?? null;
  const customerRecord =
    lookups.customers.find((one) => one._id === invoice.customerId) ?? null;

  /** Which rows are a journey — the one kind of service that asks for one. */
  const isRideService = (refId: string) =>
    serviceOf(refId)?.serviceKind === "pickup-delivery";

  /** A ride row's two ends, resolved against the registers it may copy from. */
  const endsOf = useCallback(
    (line: EditLine) =>
      line.ride
        ? resolveLeg(line.ride.points, customerRecord, branchRecord)
        : null,
    [customerRecord, branchRecord],
  );

  /**
   * WHAT A JOURNEY COSTS — measured between its OWN two ends, and multiplied by
   * the bookings the van serves when the fare is `per_pet`. Mirrors the server,
   * which measures the same two points. Null until both ends are pinned: a fare
   * is a band of distance.
   */
  const fareOf = useCallback(
    (line: EditLine): string | null => {
      const service = lookups.services.find((one) => one._id === line.refId);
      const ends = endsOf(line);
      const from = ends && pinOf(ends.origin);
      const to = ends && pinOf(ends.destination);

      if (!service || !line.ride || !from || !to) return null;

      const unit = variant.quote(
        service,
        null,
        choicesForLeg(
          service,
          variant.cardsFor([service]),
          line.ride.leg,
          line.choices,
        ),
        variant.zoneBetween(from, to),
      ).price;

      if (unit === null) return null;

      const riders =
        service.billingUnit === "per_pet"
          ? Math.max(1, line.ride.linkedBookingIds.length)
          : 1;

      return riders > 1
        ? toDecimalString(toMinor(unit)! * BigInt(riders))
        : unit;
    },
    [lookups.services, endsOf, variant],
  );

  /** A NEW line's price for its animal, zone and choices — or why not. */
  const quoteOf = (line: EditLine): PriceLookup =>
    variant.quote(
      serviceOf(line.refId),
      pets.find((one) => one._id === line.petId),
      line.choices,
    );

  /*
    THE ROWS AS THE EDITOR READS THEM: a new service line priced again from its
    animal, the zone and its choices as they stand now. The same array when
    nothing moved.
  */
  const lines = useMemo(() => {
    let changed = false;

    const next = draftLines.map((line) => {
      if (line.fromIndex !== null || line.kind !== "service") return line;

      /* A RIDE IS PRICED BY WHERE IT GOES, not by an animal — see `fareOf`. */
      if (line.ride) {
        const fare = fareOf(line) ?? "0";
        if (fare === line.unitPrice) return line;
        changed = true;
        return { ...line, unitPrice: fare };
      }

      if (!line.petId) return line;

      const price =
        variant.quote(
          lookups.services.find((one) => one._id === line.refId),
          pets.find((one) => one._id === line.petId),
          line.choices,
        ).price ?? "0";

      if (price === line.unitPrice) return line;

      changed = true;
      return { ...line, unitPrice: price };
    });

    return changed ? next : draftLines;
  }, [draftLines, lookups.services, pets, variant, fareOf]);

  function setChoices(key: string, choices: VariantChoice[]) {
    setLineRefusals({});
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, choices } : line)),
    );
  }

  /* The shelves of the invoice's branch, plus every central one. */
  const warehousesHere = useMemo(
    () =>
      lookups.warehouses.filter(
        (warehouse) =>
          !warehouse.defaultBranchId ||
          String(warehouse.defaultBranchId) === invoice.branchId,
      ),
    [lookups.warehouses, invoice.branchId],
  );

  const hasProductLine = lines.some((line) => line.kind === "product");
  const hasServiceLine = lines.some((line) => line.kind === "service");

  /*
    WHAT THE SERVER WILL STORE ON THE LINE — its own discount, measured against
    the price less the booking's share, plus that share, as one nominal figure.
    The preview bills exactly that; the fields only ever hold the own part.
  */
  function previewDiscountOf(line: EditLine) {
    const typed = line.discountValue
      ? { mode: line.discountMode, value: line.discountValue }
      : null;

    if (!isPositive(line.bookingShare)) return typed;

    const priceMinor = toMinor(line.unitPrice) ?? BigInt(0);
    const shareMinor = toMinor(line.bookingShare) ?? BigInt(0);
    const capped = shareMinor > priceMinor ? priceMinor : shareMinor;
    const own = ownDiscountMinor(
      priceMinor - capped,
      line.discountMode,
      line.discountValue,
    );

    return { mode: "amount" as const, value: toDecimalString(own + capped) };
  }

  /* The bookings' shares across the edit — shown once, under "Diskon item". */
  const bookingShares = sumDecimals(lines.map((line) => line.bookingShare));
  /*
    ─── BENEFIT & PROMO ON EVERY ROW (20 November 2026; kept rows 5 December) ──

    Faktur baru's treatment, which is the till's — see `invoicePromo.ts`.
    KEPT ROWS ARE QUOTED TOO since 5 December 2026 ("samain kayak kasir"): the
    quote is asked with `invoiceId`, so the jatah this faktur already spent is
    handed back — the same tally the server hands back on save — and a kept
    booking row is asked with its `bookingId` ("sesuai booking").

    A KEPT ROW IS NEVER GIVEN A CARD UNASKED, nor has its card taken off by
    the auto-apply: an edit to one row must not re-price the others behind
    somebody's back. Its select offers the rest; the server re-prices on save.
    A trip's fee row takes neither.
  */
  const isPriced = (line: EditLine) =>
    !line.tripId && (line.kind === "product" || line.kind === "service");
  const isKept = (line: EditLine) => line.fromIndex !== null;
  /** The stored line a kept row bills — its booking and its parent service. */
  const storedOf = (line: EditLine) =>
    line.fromIndex !== null ? (invoice.items?.[line.fromIndex] ?? null) : null;

  const benefitRows = useMemo(
    () =>
      lines.filter(isPriced).map((line) => {
        const stored = storedOf(line);
        return {
          key: line.key,
          kind: line.kind as "product" | "service",
          refId: line.refId,
          petId: line.petId,
          qty: line.qty,
          unitPrice: chargedPrice(line),
          addonOf: stored?.parentServiceId ?? null,
          ride: Boolean(line.ride),
          benefit: line.pick ?? null,
          noBenefit: line.noBenefit,
          bookingId: stored?.bookingId ?? null,
          discountValue: line.discountValue,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `storedOf` reads `invoice.items`
    [lines, invoice.items],
  );
  const benefitQuoteLines = useMemo(
    () => invoiceBenefitQuoteLines(benefitRows),
    [benefitRows],
  );

  /* Judged at the invoice date — the day the server checks on save. */
  const { quote: benefitQuote, settled: benefitSettled } = useBenefitQuote({
    customerId: invoice.customerId || null,
    lines: benefitQuoteLines,
    at: invoice.invoiceDate ? new Date(invoice.invoiceDate).toISOString() : null,
    /* What this faktur holds is handed back — see the note above. */
    invoiceId: invoice._id,
  });

  /*
    THE BEST BENEFIT GOES ON BY ITSELF — once per answer, adjusted during
    render like Faktur baru (no setState in an effect). On a kept row only
    the figure of the card it already has is refreshed.
  */
  const [autoAppliedQuote, setAutoAppliedQuote] = useState<typeof benefitQuote>(null);
  if (benefitSettled && benefitQuote && benefitQuote !== autoAppliedQuote) {
    setAutoAppliedQuote(benefitQuote);
    const syncs = invoiceAutoApply(benefitRows, benefitQuote);
    if (syncs.length > 0) {
      setLines((current) =>
        current.map((line) => {
          const sync = syncs.find((entry) => entry.key === line.key);
          if (!sync) return line;
          if (isKept(line) && (!sync.benefit || !line.pick)) return line;
          return sync.benefit
            ? /* A card takes the line: no typed discount beside it (Promosi V1). */
              { ...line, pick: sync.benefit, ...(isKept(line) ? {} : { discountValue: "" }) }
            : { ...line, pick: null };
        }),
      );
    }
  }

  /*
    PROMO — every product/service row is asked, so a tiered promo counts the
    whole bill as the server does. A kept row nobody re-picked keeps its
    frozen promo (`keptPromos`); one re-picked in the select uses the answer.
  */
  const promoRows = lines.map((line) => ({
    key: line.key,
    kind: line.kind,
    refId: line.tripId ? "" : line.refId,
    petId: line.petId,
    qty: line.qty,
    unitPrice: chargedPrice(line),
    benefit: isPriced(line) ? (line.pick ?? null) : null,
    promoPick: isPriced(line) ? (line.promoPick ?? null) : null,
    chosen: line.potonganChosen || isKept(line),
    benefitLabel: line.pick?.benefitLabel ?? null,
  }));
  const promoQuote = usePromoQuote(
    invoicePromoInput({
      rows: promoRows,
      customerId: invoice.customerId || null,
      branchId: invoice.branchId || null,
      invoiceDate: invoice.invoiceDate ? toDateInput(invoice.invoiceDate) : "",
      memberQuote: benefitQuote ?? null,
    }),
  );
  /** A kept row still on its frozen promo — nobody re-picked it here. */
  const onFrozenPromo = (line: EditLine) => isKept(line) && !Array.isArray(line.promoPick);
  const rowPromos: RowPromo[] = promoRows.map((row, index) => {
    const line = lines[index];
    if (!isPriced(line)) return { discount: "0", parts: [], available: false };
    if (onFrozenPromo(line)) {
      return {
        discount: line.promoShare ?? "0",
        parts: (line.keptPromos ?? []).map((promo) => ({
          promoId: promo.promoId,
          code: promo.code ?? "",
          name: promo.name ?? "",
          label: promo.label ?? "",
          stackable: promo.stackable,
          discount: promo.discount,
        })),
        available: true,
      };
    }
    return rowPromoOf(row, promoLineOfRow(promoQuote.quote, row.key), benefitQuote ?? null);
  });
  const rowPromosKey = JSON.stringify(rowPromos.map((promo) => promo.discount));

  /* A promo that beats an unlimited benefit takes its place — the till's `promoSwitches`. */
  const [switchedQuote, setSwitchedQuote] = useState<typeof promoQuote.quote>(null);
  if (benefitSettled && promoQuote.quote && promoQuote.quote !== switchedQuote) {
    setSwitchedQuote(promoQuote.quote);
    const switches = invoicePromoSwitches(
      promoRows.filter((_, index) => isPriced(lines[index]) && !isKept(lines[index])),
      benefitQuote ?? null,
      promoQuote.quote,
    );
    if (switches.length > 0) {
      setLines((current) =>
        current.map((line) => {
          const change = switches.find((entry) => entry.key === line.key);
          return change
            ? { ...line, pick: null, noBenefit: true, promoPick: change.promoIds }
            : line;
        }),
      );
    }
  }

  /*
    A KEPT BOOKING ROW BILLED WITHOUT ITS JATAH (5 December 2026, on request)
    — a faktur made before booking rows had a Potongan select. Never put on
    by itself (an edit to a due date must not re-price the bill); a note says
    which rows and what to do.
  */
  const unusedPlanOf = (line: EditLine) =>
    isKept(line) && isPriced(line)
      ? unusedBookingPlan(line.pick ?? null, memberLineOfRow(benefitQuote ?? null, line.key))
      : null;
  const unusedPlanRows = lines.filter((line) => unusedPlanOf(line));

  /** The card's part of a row — its pick's figure, kept or new. */
  const memberOffOf = (line: EditLine) => line.pick?.amount ?? "0";
  /** The promo's part of a row — frozen on a kept one nobody re-picked, quoted otherwise. */
  const promoOffOf = (_line: EditLine, index: number) => rowPromos[index]?.discount ?? "0";

  /* Promo V1 — the rows' promos, shown on their own recap row. */
  const promoShares = sumDecimals(lines.map((line, index) => promoOffOf(line, index)));
  /* The rows' card benefits — their own recap row (17 November 2026). */
  const membershipShares = sumDecimals(lines.map((line) => memberOffOf(line)));

  /**
   * Whether the PPN is charged ON TOP of the prices — see `previewInvoice`.
   *
   * A FUNCTION, not a const: this sits above `preview`, and reading it here
   * would be a use before its declaration.
   */
  const taxOnTop = () => preview.taxAdded !== "0.0000";

  /** A row's OWN discount: what the preview takes off it, less the booking's share. */
  function ownOffAt(index: number, line: EditLine): string {
    const own = subtractDecimals(
      subtractDecimals(
        subtractDecimals(preview.lineDiscounts[index], line.bookingShare),
        promoOffOf(line, index),
      ),
      memberOffOf(line),
    );
    return isPositive(own) ? own : "0";
  }

  /**
   * WHAT THE ROW COMES TO: price × qty, less its own discount, plus its PPN
   * where the tax is added on top (16 September 2026). Inclusive pricing has the
   * tax inside the price already, so adding it here would charge it twice.
   *
   * The booking's share is NOT taken off a row — it is taken off once, in the
   * recap — so the rows add up to the total plus that share.
   */
  function rowTotal(index: number, line: EditLine): string {
    const net = subtractDecimals(
      preview.lineTotals[index],
      ownOffAt(index, line),
    );
    return taxOnTop() ? sumDecimals([net, preview.lineTaxes[index]]) : net;
  }
  /*
    ASKED ONLY WHEN THE INVOICE SHIPPED NOTHING BEFORE. One that already moved
    stock keeps its warehouse: the reversal has to put its goods back on the
    shelf they came off.
  */
  const needsWarehouse = hasProductLine && !invoice.warehouseId;

  /*
    PAKAI POIN (Loyalti B2) — as on Faktur baru; what this faktur already
    spent counts as balance for it. Not on a till faktur: its points are the
    sale's, and the server refuses that edit anyway.
  */
  const points = useInvoicePoints({
    customerId: invoice.customerId,
    invoiceId: invoice._id,
    initial: invoice.pointsRedeemed ?? null,
    enabled: !invoice.posTransactionId,
  });

  const preview = useMemo(
    () =>
      previewInvoice(
        lines.map((line, index) => ({
          qty: line.qty,
          unitPrice: chargedPrice(line),
          discount: previewDiscountOf(line),
          /* The row's card benefit, then its promo, before its own discount (server order). */
          benefit: line.pick?.amount ?? null,
          promo: rowPromos[index]?.discount ?? null,
        })),
        invoiceDiscountValue
          ? { mode: invoiceDiscountMode, value: invoiceDiscountValue }
          : null,
        /* The charges as typed count toward the total straight away. */
        { ...lookups.tax, otherCharges: filledCharges, points: points.amount },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `filledCharges` is derived from `charges` every render; `rowPromosKey` is `rowPromos`' content
    [lines, invoiceDiscountMode, invoiceDiscountValue, lookups.tax, charges, rowPromosKey, points.amount],
  );
  useInvoicePointsCap(points, preview.billBeforePoints);



  /** A ride row's two ends, flat as the payload carries them. */
  function tripInputOf(line: EditLine) {
    const ends = endsOf(line);
    const from = ends && pinOf(ends.origin);
    const to = ends && pinOf(ends.destination);

    if (!line.ride || !ends || !from || !to) return undefined;

    return {
      leg: line.ride.leg,
      origin: { address: ends.origin.address, ...from },
      destination: { address: ends.destination.address, ...to },
    };
  }

  /*
    THE TRIPS THIS BILL STILL OWES (11 October 2026): the server's list, less
    any added here, plus a stored trip row this edit took off — which comes back
    as the kept line it was, so it is not claimed a second time.
  */
  const owedHere = [
    ...(invoice.owedTrips ?? [])
      .filter((owed) => !draftLines.some((line) => line.tripId === owed.tripId))
      .map((owed) => ({ ...owed, restore: null as EditLine | null })),
    ...initialLines
      .filter(
        (line) =>
          line.tripId &&
          !draftLines.some((one) => one.key === line.key) &&
          /* Only while a grooming of it is still on the bill, or there never was one. */
          (draftLines.some(
            (one) =>
              one.fromIndex !== null &&
              (invoice.bookings ?? []).find(
                (booking) =>
                  booking._id ===
                  invoice.items?.[one.fromIndex as number]?.bookingId,
              )?.homeTripId === line.tripId,
          ) ||
            !(invoice.bookings ?? []).some(
              (booking) => booking.homeTripId === line.tripId,
            )),
      )
      .map((line) => ({
        tripId: line.tripId as string,
        name: line.name,
        amount: line.unitPrice,
        petNames: [] as string[],
        restore: line as EditLine | null,
      })),
  ];

  function addOwedTrip(owed: (typeof owedHere)[number]) {
    /* A trip starts with the discount set on its page (12 October 2026). */
    const own =
      (owed as { discount?: TripFeeDiscount | null }).discount ?? null;
    setLineRefusals({});
    setLines((current) => [
      ...current,
      owed.restore ?? {
        key: `trip-${owed.tripId}`,
        fromIndex: null,
        kind: "service",
        refId: "",
        name: owed.name,
        sku: null,
        unitPrice: owed.amount,
        qty: "1",
        discountMode: own?.mode ?? "percent",
        discountValue: own ? trimDecimal(own.value) : "",
        petId: "",
        petName: null,
        booked: true,
        bookingShare: "0",
        choices: [],
        ride: null,
        passengers: [],
        storedVariant: null,
        tripId: owed.tripId,
      },
    ]);
  }

  /** The trip a row's booking rides, from the bookings this bill carries. */
  const tripOfBooking = (bookingId: string | null | undefined) =>
    bookingId
      ? ((invoice.bookings ?? []).find((booking) => booking._id === bookingId)
          ?.homeTripId ?? null)
      : null;
  /** The booking a row bills — a kept row's stored one. */
  const bookingOfLine = (line: EditLine) =>
    line.fromIndex !== null
      ? (invoice.items?.[line.fromIndex]?.bookingId ?? null)
      : null;

  /*
    TAKING A ROW OFF (11 October 2026): the last grooming of a trip takes the
    trip's row with it — the till's rule. A trip with no grooming on this bill
    (billed on its own) is untouched.
  */
  function removeLine(line: EditLine) {
    setLines((current) => {
      const rest = current.filter((one) => one.key !== line.key);
      const tripId = tripOfBooking(bookingOfLine(line));
      if (!tripId) return rest;

      const stillRiding = rest.some(
        (one) => tripOfBooking(bookingOfLine(one)) === tripId,
      );
      return stillRiding ? rest : rest.filter((one) => one.tripId !== tripId);
    });
  }

  /** A trip row added on this edit — sent by id, not as an item. */
  const isAddedTrip = (line: EditLine) =>
    Boolean(line.tripId) && line.fromIndex === null;

  function payload(): UpdateCustomerInvoiceInput {
    const addedTrips = lines.filter(isAddedTrip);

    return {
      ...(addedTrips.length > 0
        ? { homeTripIds: addedTrips.map((line) => line.tripId as string) }
        : {}),
      /*
        A trip added here carries its discount beside it (11 October 2026) —
        every one, even cleared, else the server bills the trip's own.
      */
      ...(addedTrips.length > 0
        ? {
            tripDiscounts: addedTrips.map((line) => ({
              homeTripId: line.tripId as string,
              discount: line.discountValue
                ? { mode: line.discountMode, value: line.discountValue }
                : null,
            })),
          }
        : {}),
      items: lines
        .filter((line) => !isAddedTrip(line))
        .map((line) => ({
          kind: line.kind,
          refId: line.refId,
          qty: line.qty,
          discount: line.discountValue
            ? { mode: line.discountMode, value: line.discountValue }
            : null,
          ...(line.fromIndex !== null ? { fromIndex: line.fromIndex } : {}),
          /*
            THE ROW'S POTONGAN (20 November 2026; kept rows 5 December) — which
            card and benefit, never the amount. A kept row with none sends none,
            and the server drops (and hands back) what it had. Promos only when
            chosen: absent = automatic on a new row, frozen on a kept one.
          */
          ...(line.pick
            ? {
                benefit: {
                  membershipId: line.pick.membershipId,
                  benefitId: line.pick.benefitId,
                  ...(line.pick.optionId ? { optionId: line.pick.optionId } : {}),
                },
              }
            : {}),
          ...(Array.isArray(line.promoPick) ? { promoIds: line.promoPick } : {}),
          /*
          A TYPED PRICE (13 October 2026). A new row sends its override; a kept
          row sends one only when it moved — null puts it back to the
          catalogue's recorded price, and absent keeps what it was billed at.
        */
          ...(line.fromIndex === null
            ? line.priceOverride != null
              ? { unitPrice: line.priceOverride }
              : {}
            : (line.priceOverride ?? null) !== (line.storedOverride ?? null)
              ? { unitPrice: line.priceOverride ?? null }
              : {}),
          /* Named lots only — none is FEFO, the server's default. */
          ...(line.lots?.length
            ? {
                lots: line.lots.map((lot) => ({
                  batchId: lot.batchId,
                  qty: String(lot.qty),
                })),
              }
            : {}),
          // A kept line's animal is the one it was billed for; only a new one
          // names one, and the server refuses a pet on a product line.
          ...(line.fromIndex === null && line.petId
            ? { petId: line.petId }
            : {}),
          /*
          ONLY ON A NEW LINE. A kept line is sent by `fromIndex`, and the server
          keeps the choices and zone it was priced on — sending them back would
          ask for a re-quote the revision does not do.
        */
          ...(line.fromIndex === null &&
          line.kind === "service" &&
          line.choices.length > 0
            ? { variantChoices: line.choices }
            : {}),
          /*
          THE JOURNEY, ON A NEW ANTAR-JEMPUT ROW. Flat on the wire, nested in
          the document. The van goes in `passengerPetIds` rather than `petId` —
          the same shape the booking it raises keeps its animals in.
        */
          ...(line.ride
            ? {
                passengerPetIds: line.passengers,
                trip: tripInputOf(line),
                linkedBookingIds: line.ride.linkedBookingIds,
              }
            : {}),
        })),
      invoiceDiscount: invoiceDiscountValue
        ? { mode: invoiceDiscountMode, value: invoiceDiscountValue }
        : null,
      // Always sent: an empty array is what removes the last charge.
      otherCharges: filledCharges,
      /* Sent as chosen (already inside the cap the hook last read); not on a till faktur. */
      ...(invoice.posTransactionId
        ? {}
        : { pointsRedeem: points.value ? { points: points.value.points } : null }),
      dueDate: new Date(dueDate).toISOString(),
      ...(needsWarehouse && warehouseId ? { warehouseId } : {}),
    };
  }

  /*
    WHAT "UNCHANGED" MEANS: the payload the editor would send is the one it would
    have sent before anything was touched. Saving that would still reverse and
    re-issue two entries for nothing, so it is refused here with a sentence.
  */
  /** A row's Potongan as one comparable string — which card, which promos. */
  const potonganKeyOf = (
    benefit: { membershipId?: string | null; packageRef?: string | null; benefitId: string } | null,
    promoIds: string[] | null | undefined,
  ) =>
    `${benefit ? `${benefit.membershipId ?? benefit.packageRef ?? ""}|${benefit.benefitId}` : "-"}#${
      Array.isArray(promoIds) ? promoIds.join(",") : "auto"
    }`;

  const untouched = useMemo(
    () =>
      JSON.stringify({
        items: initialLines.map((line) => ({
          kind: line.kind,
          refId: line.refId,
          qty: line.qty,
          discount: line.discountValue
            ? { mode: line.discountMode, value: line.discountValue }
            : null,
          fromIndex: line.fromIndex,
          unitPrice: undefined,
          /* The Potongan too (5 December 2026) — a jatah put on is an edit. */
          potongan: potonganKeyOf(line.pick ?? null, undefined),
          lots: line.lots?.length
            ? line.lots.map((lot) => ({
                batchId: lot.batchId,
                qty: String(lot.qty),
              }))
            : undefined,
        })),
        invoiceDiscount: invoice.invoiceDiscount
          ? {
              mode: invoice.invoiceDiscount.mode,
              value: trimDecimal(invoice.invoiceDiscount.value),
            }
          : null,
        dueDate: new Date(toDateInput(invoice.dueDate)).toISOString(),
        homeTripIds: [],
        otherCharges: initialCharges,
        points: invoice.pointsRedeemed?.points ?? 0,
      }),
    [initialLines, invoice.invoiceDiscount, invoice.dueDate, initialCharges, invoice.pointsRedeemed],
  );

  /*
    A NEW SERVICE LINE ON A SWITCHED-OFF VARIANT (13 September 2026). The server
    resolves only the rows added in this edit and refuses one of these; a line
    already stored on the invoice is never re-resolved, so it is never flagged —
    blocking it would hold the whole correction over a row the server accepts.
  */
  const variantInactive = (line: EditLine) =>
    line.fromIndex === null &&
    line.kind === "service" &&
    line.petId !== "" &&
    quoteOf(line).inactive;

  const blocking = (() => {
    if (lookups.loading) return "Sedang memuat katalog.";
    if (lines.length === 0) return "Faktur butuh minimal satu baris.";
    if (lines.some((line) => !line.qty || Number(line.qty) <= 0))
      return "Ada baris yang jumlahnya belum diisi.";
    const lotsOff = lines.find(
      (line) =>
        (line.lots?.length ?? 0) > 0 &&
        line.lots!.reduce((sum, lot) => sum + lot.qty, 0) !== Number(line.qty),
    );
    if (lotsOff)
      return `Batch ${lotsOff.name} belum sama dengan jumlahnya — atur ulang batch-nya.`;
    if (!dueDate) return "Isi tanggal jatuh tempo.";
    if (needsWarehouse && !warehouseId)
      return "Pilih gudang — ada barang yang harus dikeluarkan.";
    /*
      ⚠️ AN ANTAR-JEMPUT ROW ANSWERS THIS DIFFERENTLY. It has no `petId` — one
      van carries several animals — and what it is missing is a whole journey,
      not a dropdown. Asked first, so a ride row is never told to "pilih
      hewannya" over a cell that has no picker.
    */
    const needsJourney = lines.find(
      (line) =>
        line.fromIndex === null &&
        line.kind === "service" &&
        isRideService(line.refId) &&
        (!line.ride || line.passengers.length === 0),
    );

    if (needsJourney) {
      return petOptions.length === 0
        ? "Pelanggan ini belum punya hewan — daftarkan dulu di Master Data."
        : `Atur perjalanan ${needsJourney.name} dulu — arah, alamat dan hewan yang ikut.`;
    }

    const unpinnedRide = lines.find((line) => {
      const ends = endsOf(line);
      return ends !== null && (!pinOf(ends.origin) || !pinOf(ends.destination));
    });

    if (unpinnedRide) {
      return `Alamat ${unpinnedRide.name} belum punya titik lokasi — tarifnya dihitung dari jarak yang ditempuh.`;
    }

    if (
      lines.some(
        (line) =>
          line.kind === "service" &&
          line.fromIndex === null &&
          !line.petId &&
          !line.ride &&
          !line.tripId,
      )
    ) {
      return petOptions.length === 0
        ? "Pelanggan ini belum punya hewan — daftarkan dulu di Master Data."
        : "Ada baris jasa yang belum dipilih hewannya.";
    }

    /* Its own sentence: the price is known, so "belum punya harga" would be
       wrong — the variant exists and is switched off. */
    const inactive = lines.find(variantInactive);

    /* A half-filled charge, named by the half that is missing — Faktur baru's rule. */
    const unnamed = filledCharges.find((charge) => charge.label === "");
    if (unnamed)
      return `Beri nama biaya lain yang nominalnya ${formatMoney(unnamed.amount)}.`;
    const nothingToCharge = filledCharges.find(
      (charge) => !(Number(charge.amount) > 0),
    );
    if (nothingToCharge)
      return `Isi nominal ${nothingToCharge.label} — harus lebih dari 0.`;

    if (inactive) {
      const pet = pets.find((one) => one._id === inactive.petId);
      return `Varian ${inactive.name} untuk ${pet?.name ?? "hewan ini"} sedang nonaktif — pilih layanan lain atau aktifkan variannya di katalog.`;
    }

    const unpriced = lines.find(
      (line) =>
        line.fromIndex === null &&
        line.kind === "service" &&
        /* ⚠️ A RIDE HAS NO `petId`. Asked for one, an antar-jemput row the
           catalogue has no band for slipped past here and was refused by the
           server instead. */
        (line.petId || line.ride) &&
        line.unitPrice === "0",
    );

    if (unpriced) {
      const pet = pets.find((one) => one._id === unpriced.petId);

      /*
        A RIDE'S ZONE IS ITS OWN JOURNEY'S, so `quoteOf` cannot explain it — it
        measures branch to customer record. Both ends are pinned by the time
        this is reached, so what is left is a fare with no band.
      */
      if (unpriced.ride) {
        const ends = endsOf(unpriced);
        const from = ends && pinOf(ends.origin);
        const to = ends && pinOf(ends.destination);
        const zone = from && to ? variant.zoneBetween(from, to) : null;

        if (zone && !zone.ok) {
          return `${variant.zoneTextOf(zone)} — tarif '${unpriced.name}' ditentukan dari zona.`;
        }

        return `'${unpriced.name}' belum punya tarif untuk perjalanan ini. Tambahkan variannya di katalog.`;
      }

      const lookup = quoteOf(unpriced);
      const missing = lookup.missingAxis;

      if (missing) {
        return `Lengkapi ${AXIS_LABEL[missing]} ${pet?.name ?? "hewannya"} dulu — harga '${unpriced.name}' ditentukan dari situ.`;
      }

      /* Beyond the pet — the server's sentence, once the cards and zones are in. */
      if (lookup.missingZone || lookup.missingChoice) {
        if (variant.loading) return "Sedang memuat katalog.";

        const service = serviceOf(unpriced.refId);
        const beyond = service ? variant.problemOf(service, lookup) : null;
        if (beyond) return `${beyond}.`;
      }

      return `'${unpriced.name}' belum punya harga untuk ${pet?.name ?? "hewan ini"}.`;
    }

    return null;
  })();

  /**
   * The catalogue price for a NEW row. Never reached by a kept line — see
   * `EditLine.kind` — which is why a membership needs no branch here: one can
   * only arrive as a kept line, and kept lines keep the price they were billed
   * at.
   */
  function priceOf(line: Pick<EditLine, "kind" | "refId" | "petId">) {
    if (line.kind === "membership") {
      return "0";
    }

    if (line.kind === "product") {
      const product = productSearch.find(line.refId);
      return String(product?.sellPrice ?? "0");
    }

    const service = lookups.services.find((one) => one._id === line.refId);
    const pet = pets.find((one) => one._id === line.petId);
    // The zone and choices are applied by `lines`, which prices every new row.
    return variant.quote(service, pet).price ?? "0";
  }

  /** A new row, as `addItems` and the scanner both build it. */
  function newRow(
    kind: "product" | "service",
    found: Product | Service,
  ): EditLine {
    return {
      key: nextKey(),
      fromIndex: null,
      kind,
      refId: found._id,
      name: found.name,
      sku: kind === "product" ? ((found as Product).sku ?? null) : null,
      /*
        A PRODUCT'S PRICE COMES FROM THE PICKED PRODUCT — the dialog searches the
        whole catalogue, past the lookups' first hundred. A service is nought
        until its animal is chosen, then `patchLine` prices it.
      */
      unitPrice:
        kind === "product"
          ? String((found as Product).sellPrice ?? "0")
          : priceOf({ kind, refId: found._id, petId: "" }),
      hasExpiry:
        kind === "product" ? (found as Product).hasExpiry === true : undefined,
      qty: "1",
      discountMode: "percent",
      discountValue: "",
      petId: "",
      petName: null,
      booked: false,
      bookingShare: "0",
      choices: [],
      ride: null,
      passengers: [],
      storedVariant: null,
    };
  }

  /**
   * What "+ Tambah barang atau jasa" ticked — Faktur baru's dialog (13 October
   * 2026, on request) — products first, then services.
   */
  function addItems(picked: { products: Product[]; services: Service[] }) {
    setLines((current) => [
      ...current,
      ...picked.products.map((product) => newRow("product", product)),
      ...picked.services.map((service) => newRow("service", service)),
    ]);
  }

  /** A scanned product, as a row — or one more of it, as on Faktur baru. */
  function addScannedProduct(product: Product) {
    setLines((current) => {
      const at = current.findIndex(
        (line) =>
          line.kind === "product" && line.refId === product._id && !line.booked,
      );

      return at === -1
        ? [...current, newRow("product", product)]
        : current.map((line, index) =>
            index === at
              ? { ...line, qty: String((Number(line.qty) || 0) + 1) }
              : line,
          );
    });
  }

  const lotRow = lines.find((line) => line.key === lotRowKey) ?? null;

  /** A new warehouse drops every named lot — a lot belongs to one shelf. */
  function changeWarehouse(value: string) {
    if (value !== warehouseId) {
      setLines((current) =>
        current.map((line) =>
          line.lots?.length ? { ...line, lots: [] } : line,
        ),
      );
    }
    setWarehouseId(value);
  }

  /**
   * WHICH LOTS THE ROW LEAVES FROM (13 October 2026) — Faktur baru's control.
   * A kept product whose expiry is not in the lookups is offered too; the
   * dialog says so when it has no lots.
   */
  function batchControl(line: EditLine) {
    if (line.kind !== "product" || !warehouseId) return null;

    const known = productSearch.find(line.refId) as
      { hasExpiry?: boolean } | undefined;
    const hasExpiry =
      (line.lots?.length ?? 0) > 0 ||
      (line.hasExpiry ?? known?.hasExpiry ?? line.fromIndex !== null);
    if (!hasExpiry) return null;

    const lots = line.lots ?? [];
    const summary =
      lots.length === 0
        ? "Otomatis (FEFO)"
        : lots.map((lot) => `${lot.label} ×${lot.qty}`).join(", ");
    const adds =
      lots.reduce((sum, lot) => sum + lot.qty, 0) === Number(line.qty);

    return (
      <span className="block text-xs">
        <button
          type="button"
          disabled={saving}
          onClick={() => setLotRowKey(line.key)}
          aria-label={`Batch ${line.name}`}
          className="rounded-sm text-left text-muted underline decoration-dotted underline-offset-2 transition hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60"
        >
          Batch: <span className="tabular-nums">{summary}</span>
        </button>
        {lots.length > 0 && !adds && (
          <span className="block font-semibold text-warning">
            Jumlah batch belum sama dengan jumlah barang
          </span>
        )}
      </span>
    );
  }

  function patchLine(key: string, patch: Partial<EditLine>) {
    if (patch.petId !== undefined) setLineRefusals({});

    setLines((current) =>
      current.map((line) => {
        if (line.key !== key) return line;
        const next = { ...line, ...patch };
        // Re-priced when a NEW service's animal changes — for a variant
        // service that IS the price.
        /* A price typed for the old animal is not a price for the new one —
           nor is a card that was the old animal's: its potongan starts over. */
        return patch.petId === undefined || line.fromIndex !== null
          ? next
          : {
              ...next,
              unitPrice: priceOf(next),
              priceOverride: null,
              ...(patch.petId !== line.petId
                ? { pick: null, noBenefit: false, promoPick: null, potonganChosen: false }
                : {}),
            };
      }),
    );
  }

  async function save() {
    if (blocking) return;

    const body = payload();

    if (
      JSON.stringify({
        items: body.items.map((item) => ({
          kind: item.kind,
          refId: item.refId,
          qty: item.qty,
          discount: item.discount ?? null,
          fromIndex: item.fromIndex ?? null,
          unitPrice: item.unitPrice,
          potongan: potonganKeyOf(item.benefit ?? null, item.promoIds),
          lots: item.lots,
        })),
        invoiceDiscount: body.invoiceDiscount ?? null,
        dueDate: body.dueDate,
        homeTripIds: body.homeTripIds ?? [],
        otherCharges: body.otherCharges ?? [],
        points: invoice.posTransactionId
          ? (invoice.pointsRedeemed?.points ?? 0)
          : (body.pointsRedeem?.points ?? 0),
      }) === untouched
    ) {
      swalToast("Belum ada yang diubah.");
      return;
    }

    setSaving(true);
    setLineRefusals({});

    try {
      const updated = await customerInvoiceService.update(invoice._id, body);
      setSaving(false);
      onSaved(updated);
      swalToast(`${invoice.invoiceNumber} diperbarui.`);
    } catch (error) {
      /* A refusal about one NEW row is also said on that row — see Faktur baru. */
      if (error instanceof ApiError) {
        const found = lineRefusalOf(error);
        const optionId = found?.refusal.optionId;
        const added = lines.filter((line) => line.fromIndex === null);
        const asks = (line: EditLine) =>
          Boolean(optionId) &&
          line.kind === "service" &&
          variant
            .cardsFor([serviceOf(line.refId)])
            .some((card) => card.axisKey === optionId);
        const target = !found
          ? undefined
          : found.index !== null
            ? lines[found.index]
            : (added.find(
                (line) =>
                  asks(line) && !hasChoice(line.choices, optionId ?? ""),
              ) ?? added.find(asks));

        if (found && target) setLineRefusals({ [target.key]: found.refusal });
      }

      // Eight seconds: a short shelf or a payment that landed first is an
      // instruction, not an acknowledgement.
      swalToast(
        error instanceof ApiError
          ? error.fullMessage
          : "Perubahan gagal disimpan. Coba lagi.",
        "error",
        8000,
      );
      setSaving(false);
    }
  }

  if (lookups.loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted">
        <Spinner /> Memuat katalog…
      </div>
    );
  }

  if (lookups.error) {
    return (
      <div className="flex flex-col gap-3">
        <Alert variant="error">{lookups.error}</Alert>
        <div>
          <Button type="button" variant="secondary" onClick={onCancel}>
            Kembali
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Jatuh tempo"
          name="dueDate"
          type="date"
          value={dueDate}
          onChange={(event) => setDueDate(event.target.value)}
          disabled={saving}
          required
        />
        {needsWarehouse && (
          <FilterSelect
            layout="form"
            label="Gudang"
            ariaLabel="Gudang"
            value={warehouseId}
            options={namedOptions(warehousesHere)}
            active={false}
            required
            placeholder="Pilih gudang"
            disabled={saving}
            onChange={changeWarehouse}
          />
        )}
      </div>

      {unusedPlanRows.length > 0 && (
        <Alert variant="warning">
          {unusedPlanRows.length === 1
            ? "1 booking di faktur ini punya jatah member yang belum terpotong."
            : `${unusedPlanRows.length} booking di faktur ini punya jatah member yang belum terpotong.`}{" "}
          Kalau jatahnya mau dipakai, pilih jatahnya di kolom Potongan pada baris yang ditandai.
          Kalau tidak, biarkan saja — faktur tidak berubah.
        </Alert>
      )}

      {/*
        WIDE ENOUGH FOR ITS INPUTS, scrolling sideways when the card is not —
        a discount field squeezed to two characters cannot be read back.
      */}
      <div className="overflow-x-auto">
        <Table className="min-w-275">
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              {hasServiceLine && <TableHead className="w-44">Hewan</TableHead>}
              <TableHead className="text-right">Harga</TableHead>
              <TableHead className="w-24">Jumlah</TableHead>
              <TableHead className="min-w-64">Diskon</TableHead>
              <TableHead>Pajak</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line, index) => (
              <TableRow key={line.key}>
                <TableCell>
                  <span className="font-medium">{line.name}</span>
                  <span className="block text-xs text-muted tabular-nums">
                    <SkuText value={line.sku} fallback="Jasa" />
                    {line.fromIndex === null && " · baru"}
                  </span>
                  {batchControl(line)}
                  {/* WHAT A KEPT LINE WAS PRICED ON, read-only — it is not
                      quoted again. */}
                  {line.storedVariant && (
                    <span className="block text-xs text-muted">
                      {line.storedVariant}
                    </span>
                  )}
                  {line.fromIndex === null &&
                    line.kind === "service" &&
                    (() => {
                      const service = serviceOf(line.refId);
                      if (!service) return null;

                      const lookup = quoteOf(line);
                      const cards = variant.cardsFor([service]);
                      /*
                      ⚠️ "ARAH" IS ANSWERED BY THE DIRECTION, NOT ASKED TWICE.
                      It carries the price like any owner's option, but a select
                      here beside the direction chosen in the journey dialog is
                      two ways to disagree. Same rule as the create form's.
                    */
                      /* ⚠️ KEYED ON THE SERVICE, NOT ON `line.ride`: before a
                       journey is filled in the row has no `ride` yet, which is
                       exactly when the select was still drawn. The direction
                       only ever comes from the dialog. */
                      const arah = isRideService(line.refId)
                        ? arahCardOf(service, cards)
                        : null;

                      return (
                        <InvoiceLineVariant
                          cards={
                            arah
                              ? cards.filter(
                                  (card) => card.axisKey !== arah.card.axisKey,
                                )
                              : cards
                          }
                          choices={line.choices}
                          onChange={(next) => setChoices(line.key, next)}
                          /* A ride's zone is its own journey's — the bill's
                           would be a different distance for a different trip,
                           and before there is a journey it is about a pin the
                           fare will never be measured from. */
                          zoneText={
                            isRideService(line.refId)
                              ? null
                              : variant.needsZone([service])
                                ? variant.zoneText
                                : null
                          }
                          problem={
                            line.petId && !variant.loading
                              ? variant.problemOf(service, lookup)
                              : null
                          }
                          refusal={lineRefusals[line.key] ?? null}
                          disabled={saving}
                        />
                      );
                    })()}
                </TableCell>

                {hasServiceLine && (
                  <TableCell>
                    {line.kind !== "service" ? (
                      <span className="text-xs text-muted">—</span>
                    ) : line.tripId ? (
                      /* A trip is for the house, not for one animal. */
                      <span className="text-xs text-muted">—</span>
                    ) : line.fromIndex !== null ? (
                      /* The animal a kept line was billed for — changing it
                         is removing the line and adding another. On a ride
                         this is the whole van, as the server named it. */
                      <span className="text-sm">{line.petName ?? "—"}</span>
                    ) : line.ride !== null ? (
                      /*
                        ─── A JOURNEY, NOT AN ANIMAL (24 September 2026) ─────

                        An antar-jemput row carries a whole van and two doors;
                        none of it fits beside a quantity and a price. The cell
                        says where it goes and who is in it, and the questions
                        live in the same dialog the create form opens.
                      */
                      <div className="flex flex-col items-start gap-1">
                        {/* THE COLUMN IS "HEWAN", so it says the animals and
                            nothing else — "Cici, Comoo". The direction, the
                            addresses and the linked bookings are a tap away in
                            the dialog (24 September 2026, on request). */}
                        <span className="text-sm text-foreground">
                          {line.passengers
                            .map(
                              (id) => pets.find((one) => one._id === id)?.name,
                            )
                            .filter(Boolean)
                            .join(", ") || "—"}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={saving}
                          onClick={() => setRideRow(line.key)}
                        >
                          Ubah perjalanan
                        </Button>
                      </div>
                    ) : isRideService(line.refId) ? (
                      /* NOT FILLED IN YET — the row has no price until it is. */
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={saving}
                        onClick={() => setRideRow(line.key)}
                      >
                        Atur perjalanan
                      </Button>
                    ) : (
                      <FilterSelect
                        layout="field"
                        label=""
                        ariaLabel={`Hewan untuk ${line.name}`}
                        value={line.petId}
                        options={petOptions}
                        placeholder={
                          petOptions.length === 0
                            ? "Belum ada hewan"
                            : "Pilih hewan"
                        }
                        active={false}
                        disabled={saving || petOptions.length === 0}
                        onChange={(value) =>
                          patchLine(line.key, { petId: value })
                        }
                      />
                    )}
                  </TableCell>
                )}

                <TableCell className="text-right tabular-nums">
                  {line.kind === "service" &&
                  line.unitPrice === "0" &&
                  line.priceOverride == null ? (
                    <span className="text-muted">—</span>
                  ) : (
                    <PosLinePrice
                      item={{
                        name: line.name,
                        unitPrice: chargedPrice(line),
                        listPrice:
                          line.priceOverride != null ? line.unitPrice : null,
                      }}
                      label={`Harga ${line.name}`}
                      // A booked or trip row keeps the booking's price.
                      editable={maySetPrice && !line.booked && !line.tripId}
                      disabled={saving}
                      stacked
                      onChange={(typed) =>
                        patchLine(line.key, {
                          priceOverride:
                            typed !== null &&
                            Number(typed) !== Number(line.unitPrice)
                              ? typed
                              : null,
                        })
                      }
                    />
                  )}
                  {/* The row the blocking sentence is about, marked in words. */}
                  {variantInactive(line) && (
                    <span className="block text-xs text-warning">
                      Varian nonaktif
                    </span>
                  )}
                </TableCell>

                <TableCell>
                  <Input
                    aria-label={`Jumlah ${line.name}`}
                    value={line.qty}
                    inputMode="decimal"
                    onChange={(event) =>
                      patchLine(line.key, { qty: event.target.value })
                    }
                    // One per animal — see `booked`.
                    disabled={saving || line.booked}
                    title={
                      line.booked
                        ? "Ditagih dari booking — satu per hewan."
                        : undefined
                    }
                  />
                </TableCell>

                <TableCell>
                  <div className="flex gap-1">
                    <select
                      aria-label={`Jenis diskon ${line.name}`}
                      className="h-9 shrink-0 rounded-md border border-border bg-surface px-2 text-sm focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                      value={line.discountMode}
                      onChange={(event) =>
                        patchLine(line.key, {
                          discountMode: event.target
                            .value as InvoiceDiscountMode,
                        })
                      }
                      disabled={saving}
                    >
                      <option value="percent">%</option>
                      <option value="amount">Rp</option>
                    </select>
                    <Input
                      aria-label={`Diskon ${line.name}`}
                      className="min-w-32 text-right tabular-nums"
                      value={line.discountValue}
                      inputMode="decimal"
                      placeholder="0"
                      onChange={(event) =>
                        patchLine(line.key, {
                          discountValue: event.target.value,
                        })
                      }
                      disabled={saving}
                    />
                  </div>
                  {/* The line's own part only — the share is in the recap.
                      A priced row shows it on the Potongan pill's line instead. */}
                  {!isPriced(line) && isPositive(
                    subtractDecimals(
                      preview.lineDiscounts[index],
                      line.bookingShare,
                    ),
                  ) && (
                    <span className="mt-1 block text-xs text-danger-ink tabular-nums">
                      −
                      {formatMoney(
                        subtractDecimals(
                          preview.lineDiscounts[index],
                          line.bookingShare,
                        ),
                      )}
                    </span>
                  )}
                  {/*
                    THE TILL'S "POTONGAN" SELECT on every row (20 November
                    2026; kept rows 5 December) — Faktur baru's control. A kept
                    row opens on the card and promo it was billed with.
                  */}
                  {isPriced(line) && (
                    <InvoicePotonganSelect
                      note={
                        matchesBookingPlan(
                          line.pick ?? null,
                          memberLineOfRow(benefitQuote ?? null, line.key),
                          line.noBenefit,
                        )
                          ? "sesuai booking"
                          : null
                      }
                      name={line.name}
                      item={potonganItemOf(
                        { benefit: line.pick ?? null, benefitLabel: line.pick?.benefitLabel ?? null },
                        rowPromos[index],
                      )}
                      memberLine={memberLineOfRow(benefitQuote ?? null, line.key)}
                      promoLine={promoLineOfRow(promoQuote.quote, line.key)}
                      disabled={saving}
                      off={subtractDecimals(preview.lineDiscounts[index], line.bookingShare)}
                      onChange={(change) => {
                        const patch = rowPotonganPatch(
                          change,
                          memberLineOfRow(benefitQuote ?? null, line.key),
                        );
                        patchLine(line.key, {
                          pick: patch.benefit,
                          promoPick: patch.promoPick,
                          noBenefit: patch.noBenefit,
                          potonganChosen: true,
                          /* A card takes the line: no typed discount beside it. */
                          ...(patch.benefit ? { discountValue: "" } : {}),
                        });
                      }}
                    />
                  )}
                  {(() => {
                    const unused = unusedPlanOf(line);
                    return unused ? (
                      <span className="mt-1 block text-xs font-medium text-warning">
                        {`Jatah belum terpotong: ${unused.label} (−${formatMoney(unused.discount)})`}
                      </span>
                    ) : null;
                  })()}
                </TableCell>

                {/*
                  THE PPN THIS ROW WOULD CARRY, beside the discount it is charged
                  after — the same pair the read view shows, so an edit can be
                  checked against the bill it will become.
                */}
                <TableCell className="tabular-nums">
                  {preview.lineTaxes[index] === "0.0000" ? (
                    <span className="text-xs text-muted">Non-PPN</span>
                  ) : (
                    <>
                      <span className="rounded-full bg-tint-brand px-2 py-0.5 text-xs font-semibold text-primary">
                        {`PPN ${lookups.tax.taxRate}%`}
                      </span>
                      <span className="mt-1 block text-xs font-semibold text-success">
                        {taxOnTop()
                          ? `+${formatMoney(preview.lineTaxes[index])}`
                          : `termasuk ${formatMoney(preview.lineTaxes[index])}`}
                      </span>
                    </>
                  )}
                </TableCell>

                <TableCell className="text-right font-semibold tabular-nums">
                  {formatMoney(rowTotal(index, line))}
                </TableCell>

                <TableCell>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Hapus ${line.name}`}
                    onClick={() => removeLine(line)}
                    disabled={saving}
                  >
                    <Trash2 className="size-4 text-danger" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/*
        A TRIP STILL OWED (11 October 2026) — the till's "Biaya perjalanan belum
        ditagih", on the bill. A trip of this bill's home bookings that nobody
        has billed is offered to add; a trip row taken off in this edit is
        offered back as it was.
      */}
      {owedHere.map((owed) => (
        <div
          key={`owed-${owed.tripId}`}
          data-owed-trip
          className="flex items-start gap-2 rounded-lg border border-dashed border-border px-3 py-2"
        >
          <House className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">
              Biaya perjalanan belum ditagih
            </p>
            <p className="truncate text-xs text-muted">
              {owed.name} · {formatMoney(owed.amount)}
              {owed.petNames.length > 0
                ? ` · untuk ${owed.petNames.join(", ")}`
                : ""}
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={saving}
            onClick={() => addOwedTrip(owed)}
          >
            <Plus className="size-4" />
            Tambahkan
          </Button>
        </div>
      ))}

      {/* Faktur baru's two ways in: a scan lands straight on the bill, and the
          dialog ticks several items at once. */}
      <InvoiceBarcodeScan
        onProduct={addScannedProduct}
        warehouseId={warehouseId}
        warehouseName={
          lookups.warehouses.find((one) => one._id === warehouseId)?.name
        }
        disabled={saving}
      />
      <div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => setPicking(true)}
          disabled={saving}
        >
          + Tambah barang atau jasa
        </Button>
      </div>
      {picking && (
        <InvoiceAddItemsDialog
          services={lookups.services}
          existingProductIds={lines
            .filter((line) => line.kind === "product")
            .map((line) => line.refId)}
          onAdd={addItems}
          onClose={() => setPicking(false)}
        />
      )}

      <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
        <div>
          <span className="text-sm font-medium">Diskon faktur</span>
          <div className="mt-1.5 flex gap-1">
            <select
              aria-label="Jenis diskon faktur"
              className="h-11 rounded-md border border-border bg-surface px-2 text-sm focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              value={invoiceDiscountMode}
              onChange={(event) =>
                setInvoiceDiscountMode(
                  event.target.value as InvoiceDiscountMode,
                )
              }
              disabled={saving}
            >
              <option value="percent">%</option>
              <option value="amount">Rp</option>
            </select>
            <Input
              aria-label="Diskon faktur"
              className="h-11"
              value={invoiceDiscountValue}
              inputMode="decimal"
              placeholder="0"
              onChange={(event) => setInvoiceDiscountValue(event.target.value)}
              disabled={saving}
            />
          </div>
          <p className="mt-1.5 text-xs text-muted">
            Dihitung dari subtotal <strong>setelah</strong> diskon item.
          </p>
        </div>

        <dl className="flex flex-col gap-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Subtotal</dt>
            <dd className="tabular-nums">{formatMoney(preview.subtotal)}</dd>
          </div>
          {/* The lines' own discounts, then the bookings' shares — as on the read view. */}
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Diskon item</dt>
            <dd className="tabular-nums">
              −
              {formatMoney(
                subtractDecimals(
                  subtractDecimals(
                    subtractDecimals(preview.itemDiscount, bookingShares),
                    promoShares,
                  ),
                  membershipShares,
                ),
              )}
            </dd>
          </div>
          {isPositive(membershipShares) && (
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Benefit membership</dt>
              <dd className="tabular-nums">−{formatMoney(membershipShares)}</dd>
            </div>
          )}
          {isPositive(bookingShares) && (
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Diskon booking</dt>
              <dd className="tabular-nums">−{formatMoney(bookingShares)}</dd>
            </div>
          )}
          {isPositive(promoShares) && (
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Potongan promo</dt>
              <dd className="tabular-nums">−{formatMoney(promoShares)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Diskon faktur</dt>
            <dd className="tabular-nums">
              −{formatMoney(preview.invoiceDiscount)}
            </dd>
          </div>
          <InvoicePointsRow
            info={points.info}
            value={points.value}
            discount={preview.pointsDiscount}
            disabled={saving}
            onApply={points.setPoints}
          />
          {/*
            BIAYA LAIN — one editable row each, as on Faktur baru. Each row and
            the link keep a `dt` of their own, visually hidden: bare inputs in a
            `dl` are invalid markup a screen reader stumbles over.
          */}
          {charges.map((charge, index) => (
            <div key={charge.key}>
              <dt className="sr-only">{`Biaya lain ${index + 1}`}</dt>
              <dd className="flex items-center gap-1">
                <Input
                  aria-label={`Nama biaya ${index + 1}`}
                  placeholder="Ongkos kirim"
                  className="h-9 flex-1"
                  value={charge.label}
                  onChange={(event) =>
                    patchCharge(charge.key, { label: event.target.value })
                  }
                  disabled={saving}
                />
                <Input
                  aria-label={`Nominal biaya ${index + 1}`}
                  placeholder="10000"
                  inputMode="numeric"
                  className="h-9 w-28 text-right tabular-nums"
                  value={charge.amount}
                  onChange={(event) =>
                    patchCharge(charge.key, {
                      /* DIGITS ONLY — "10.000" is ten thousand here. */
                      amount: event.target.value.replace(/\D/g, ""),
                    })
                  }
                  disabled={saving}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Hapus biaya lain ${index + 1}`}
                  onClick={() =>
                    setCharges((current) =>
                      current.filter((one) => one.key !== charge.key),
                    )
                  }
                  disabled={saving}
                >
                  <Trash2 className="size-4 text-danger" />
                </Button>
              </dd>
            </div>
          ))}
          <div className="flex justify-end">
            <dt className="sr-only">Biaya lain</dt>
            <dd>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setCharges((current) => [
                    ...current,
                    { key: nextKey(), label: "", amount: "" },
                  ])
                }
                disabled={saving}
              >
                + Tambah biaya lain
              </Button>
            </dd>
          </div>
          {/*
            THE PPN STANDS ON ITS BASE — "Dasar pengenaan pajak" directly above
            it, under a dashed rule, as the read view and Faktur baru draw it
            (16 September 2026). The two are a breakdown of the figure below, not
            two more things added to it, and a tax nobody can check against what
            it was charged on is a tax nobody can check.

            ONLY WHERE TAX IS ADDED ON TOP: on inclusive pricing it is already
            inside the subtotal, and a "PPN Rp 0" row would deny a tax that was
            charged.
          */}
          {preview.taxAdded !== "0.0000" && (
            <div className="flex flex-col gap-2 border-t border-dashed border-border pt-2">
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Dasar pengenaan pajak</dt>
                <dd className="tabular-nums">
                  {formatMoney(
                    subtractDecimals(preview.grandTotal, preview.taxAdded),
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                {/* One template string, not `PPN {rate}%` — interpolation splits
                    it into three text nodes a query cannot match as a label. */}
                <dt className="text-muted">{`PPN ${lookups.tax.taxRate}%`}</dt>
                <dd className="tabular-nums">
                  {formatMoney(preview.taxAdded)}
                </dd>
              </div>
            </div>
          )}
          <div className="flex justify-between gap-4 border-t-[1.5px] border-primary pt-2.5 text-base font-bold">
            <dt>Total tagihan</dt>
            <dd className="tabular-nums">{formatMoney(preview.grandTotal)}</dd>
          </div>
        </dl>
      </div>

      <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface-hover px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted">
          {blocking ??
            (tillTransactionNumber !== null
              ? `Menyimpan membalik jurnal & stok penjualan sebelumnya lalu menerbitkan ulang baris ini di tanggal transaksi. Transaksi kasir ${tillTransactionNumber} ikut diperbarui.`
              : "Menyimpan membalik jurnal & stok versi sebelumnya lalu menerbitkan ulang baris ini. Nomor dan tanggal faktur tetap.")}
        </p>
        <div className="flex shrink-0 gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={onCancel}
            disabled={saving}
          >
            Buang perubahan
          </Button>
          <Button
            type="button"
            onClick={save}
            disabled={saving || blocking !== null}
          >
            {saving ? "Menyimpan…" : "Simpan faktur"}
          </Button>
        </div>
      </div>

      {/*
        THE JOURNEY OF ONE ROW — the same dialog the create form opens, so a
        ride agreed while raising a bill and one added while revising it cannot
        come to disagree about which end is the customer's or when a booking
        already has a van.

        Mounted only while a row is being filled in: it asks the customer's
        diary the moment its switch is turned on.
      */}
      {lotRow && (
        <InvoiceLotDialog
          open
          onOpenChange={(open) => {
            if (!open) setLotRowKey(null);
          }}
          productId={lotRow.refId}
          productName={lotRow.name}
          warehouseId={warehouseId}
          qty={Number(lotRow.qty) || 0}
          value={lotRow.lots ?? []}
          onSave={(lots) =>
            setLines((current) =>
              current.map((line) =>
                line.key === lotRow.key ? { ...line, lots } : line,
              ),
            )
          }
        />
      )}

      {rideRow && (
        <RideJourneyDialog
          open
          serviceName={lines.find((line) => line.key === rideRow)?.name ?? ""}
          pets={pets}
          /* A till invoice may have no customer; a journey has nobody to
             fetch for then, and the picker offers nothing. */
          customerId={invoice.customerId ?? ""}
          customer={customerRecord}
          branch={branchRecord}
          value={(() => {
            const row = lines.find((line) => line.key === rideRow);
            return row?.ride
              ? { passengerPetIds: row.passengers, journey: row.ride }
              : null;
          })()}
          perAnimal={
            serviceOf(lines.find((line) => line.key === rideRow)?.refId ?? "")
              ?.billingUnit === "per_pet"
          }
          /* The bookings this bill already carries — marked, not closed. */
          alreadyHere={(invoice.items ?? [])
            .map((item) => item.bookingId)
            .filter((id): id is string => Boolean(id))}
          alreadyHereLabel="Sudah ada di faktur ini."
          busy={saving}
          onOpenChange={(next) => {
            if (!next) setRideRow(null);
          }}
          onSave={({ passengerPetIds, journey }) => {
            setLines((current) =>
              current.map((line) =>
                line.key === rideRow
                  ? { ...line, passengers: passengerPetIds, ride: journey }
                  : line,
              ),
            );
            setRideRow(null);
          }}
        />
      )}
    </div>
  );
}
