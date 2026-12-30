"use client";

import { useEffect, useState } from "react";

import {
  CheckRow,
  CheckRowGroup,
  FilterSelect,
  LocationFields,
  SelectField,
  TagField,
  TextField,
  TextareaField,
  toGeoLocation,
  toLocationFieldsValue,
  type LocationFieldsValue,
} from "@/components";
import { MapPinButton } from "@/features/antar-jemput/components/MapPinButton";
import { useCustomerTypeList } from "@/features/settings";
import { customerService } from "@/services/customer.service";
import type {
  CreateCustomerInput,
  Customer,
  CustomerAddressDetail,
  CustomerKind,
} from "@/types/api";

import {
  customerNotifications,
  DEFAULT_CUSTOMER_NOTIFICATIONS,
} from "../notifications";

/**
 * Everything the Pelanggan form holds, as one object.
 *
 * STRINGS, NOT THE API's NULLS, because that is what an input holds: a cleared
 * field is `""` on screen and `null` in the database, and mixing the two is how
 * a form starts rendering the word "null" in a box. `toPayload` below is the one
 * place the translation happens.
 */
export interface CustomerFormValue {
  name: string;
  kind: CustomerKind;
  customerTypeId: string;
  phone: string;
  email: string;
  address: string;
  /**
   * The address in parts (27 Dec 2026, SPEK C1) — what the Pawship website
   * ships to. When Jalan is filled the server rebuilds `address` from them.
   */
  addressDetail: AddressDetailForm;
  /** Whether the customer had parts when the form opened — emptying them sends null. */
  hadAddressDetail: boolean;
  location: LocationFieldsValue;
  taxId: string;
  picName: string;
  notes: string;
  /** Already normalised — `TagField` normalises as each one is added. */
  tags: string[];
  notifications: {
    bookingReminder: boolean;
    membershipRenewal: boolean;
    promo: boolean;
  };
}

export interface AddressDetailForm {
  street: string;
  district: string;
  city: string;
  province: string;
  postalCode: string;
  recipientName: string;
  recipientPhone: string;
}

const EMPTY_ADDRESS_DETAIL: AddressDetailForm = {
  street: "",
  district: "",
  city: "",
  province: "",
  postalCode: "",
  recipientName: "",
  recipientPhone: "",
};

function addressDetailToForm(detail: CustomerAddressDetail | null | undefined): AddressDetailForm {
  if (!detail) return { ...EMPTY_ADDRESS_DETAIL };
  return {
    street: detail.street ?? "",
    district: detail.district ?? "",
    city: detail.city ?? "",
    province: detail.province ?? "",
    postalCode: detail.postalCode ?? "",
    recipientName: detail.recipientName ?? "",
    recipientPhone: detail.recipientPhone ?? "",
  };
}

/** A blank form — the defaults a new customer is born with. */
export function emptyCustomerForm(): CustomerFormValue {
  return {
    name: "",
    kind: "individual",
    customerTypeId: "",
    phone: "",
    email: "",
    address: "",
    addressDetail: { ...EMPTY_ADDRESS_DETAIL },
    hadAddressDetail: false,
    location: { lat: "", lng: "" },
    taxId: "",
    picName: "",
    notes: "",
    tags: [],
    // The mockup's own: the two service messages on, marketing off. Promo is
    // opted INTO, never out of. Shared with `customerToForm` so a blank form
    // and an old customer with no stored flags start from the same answer.
    notifications: { ...DEFAULT_CUSTOMER_NOTIFICATIONS },
  };
}

/** An existing customer, as the form holds it. */
export function customerToForm(customer: Customer): CustomerFormValue {
  return {
    name: customer.name,
    kind: customer.kind,
    customerTypeId: customer.customerTypeId ?? "",
    phone: customer.phone ?? "",
    email: customer.email ?? "",
    address: customer.address ?? "",
    addressDetail: addressDetailToForm(customer.addressDetail),
    hadAddressDetail: Boolean(customer.addressDetail?.street),
    location: toLocationFieldsValue(customer.location),
    taxId: customer.taxId ?? "",
    picName: customer.picName ?? "",
    notes: customer.notes ?? "",
    tags: customer.tags ?? [],
    /*
      RESOLVED, NOT SPREAD. Spreading an absent `notifications` used to leave
      all three flags `undefined`, which drew the boxes unticked and then SAVED
      them as false — quietly opting the customer out of reminders nobody had
      asked them about. See features/customers/notifications.ts.
    */
    notifications: customerNotifications(customer),
  };
}

/**
 * The form as the API takes it — trimmed, with every emptied field as `null`.
 *
 * NPWP AND PIC ARE CLEARED WHEN THE CUSTOMER IS A PERSON. The form hides those
 * two for an individual, and a hidden field that keeps its old value is the
 * worst kind: nothing on screen says the record still carries a tax number, and
 * the next person to look at the profile finds one on a private customer. So
 * correcting Perusahaan → Perorangan actually removes them.
 */
export function customerFormToPayload(
  value: CustomerFormValue,
): CreateCustomerInput {
  const company = value.kind === "company";
  const blankToNull = (text: string) => (text.trim() === "" ? null : text.trim());

  /*
    THE PARTS: sent when any is filled (the server then rebuilds `address`),
    `null` when they were emptied on a customer that had them, and left out
    otherwise — so a staff edit that never touched them changes nothing.
  */
  const detail = value.addressDetail;
  const anyPart = Object.values(detail).some((part) => part.trim() !== "");
  const addressDetail = anyPart
    ? {
        street: detail.street.trim(),
        district: blankToNull(detail.district),
        city: blankToNull(detail.city),
        province: blankToNull(detail.province),
        postalCode: blankToNull(detail.postalCode),
        recipientName: blankToNull(detail.recipientName),
        recipientPhone: blankToNull(detail.recipientPhone),
      }
    : value.hadAddressDetail
      ? null
      : undefined;

  return {
    ...(addressDetail !== undefined ? { addressDetail } : {}),
    name: value.name.trim(),
    kind: value.kind,
    customerTypeId: value.customerTypeId === "" ? null : value.customerTypeId,
    phone: blankToNull(value.phone),
    email: blankToNull(value.email),
    address: blankToNull(value.address),
    location: toGeoLocation(value.location),
    taxId: company ? blankToNull(value.taxId) : null,
    picName: company ? blankToNull(value.picName) : null,
    notes: blankToNull(value.notes),
    // Always sent, `[]` included: an emptied list is how tags are cleared.
    tags: value.tags,
    notifications: value.notifications,
  };
}

const KINDS = [
  { value: "individual", label: "Perorangan" },
  { value: "company", label: "Perusahaan" },
];

/**
 * The Pelanggan form's fields, shared by the create and the edit screen.
 *
 * ONE COMPONENT FOR BOTH, which is the whole point of the file. The two screens
 * differ in what they do with the answer — POST or PATCH, where they return to,
 * whether a danger zone follows — and in nothing else. Kept apart, they drifted:
 * before this, the create form had no address pin and the edit form had no way
 * to record that a customer is a company.
 *
 * FIELD ORDER IS ui-rules §16's Form Entitas: the name first and full width,
 * then what KIND of customer this is, then how to reach them, then the optional
 * attributes, then Tag (§16's "metadata ringan"), with Catatan last. Jenis and
 * Kategori lead because they change what the rest of the form shows.
 *
 * TAG IS A LABEL ONLY (BO, 26 October 2026): free text, with the tenant's own
 * tags offered from `GET /customers/tags`. It shows on the profile and nowhere
 * else — no list filter, no column, nothing at the till or on a booking.
 *
 * KATEGORI IS THE TENANT'S OWN LIST, read from Pengaturan › Tipe pelanggan
 * through that feature's own hook — not a copy of it. A shop that has never
 * opened that page has no categories, and the field says so rather than sitting
 * there as an empty dropdown somebody clicks three times.
 *
 * NPWP AND PIC APPEAR FOR A COMPANY ONLY. They are the two facts a company has
 * and a person does not, and on a person's form they would be two fields nobody
 * can fill in — see `customerFormToPayload` for what happens to them when a
 * record changes kind.
 */
export function CustomerFormFields({
  value,
  onChange,
  errors,
  disabled,
}: {
  value: CustomerFormValue;
  onChange: (patch: Partial<CustomerFormValue>) => void;
  errors: Record<string, string>;
  disabled?: boolean;
}) {
  const { types, loading, error } = useCustomerTypeList();
  const [knownTags, setKnownTags] = useState<string[]>([]);

  useEffect(() => {
    let active = true;

    customerService
      .tags()
      .then((result) => {
        if (active) setKnownTags(result);
      })
      /* Suggestions are a convenience. A shop can still type the tag. */
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const categoryOptions = [
    { value: "", label: "Tanpa kategori" },
    ...types.map((type) => ({ value: type._id, label: type.name })),
  ];

  /**
   * What the Kategori field says when it cannot offer anything. An empty
   * dropdown with no explanation is a control people press repeatedly; this
   * names the page that fills it.
   */
  const categoryHint = error
    ? "Daftar tipe pelanggan tidak bisa dimuat."
    : !loading && types.length === 0
      ? "Belum ada tipe pelanggan. Tambahkan dulu di Pengaturan › Tipe pelanggan."
      : "Daftarnya diatur di Pengaturan › Tipe pelanggan.";

  return (
    <div className="flex flex-col gap-4">
      <TextField
        label="Nama pelanggan"
        name="name"
        value={value.name}
        onChange={(event) => onChange({ name: event.target.value })}
        error={errors.name}
        disabled={disabled}
        required
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SelectField
          label="Jenis pelanggan"
          value={value.kind}
          onChange={(kind) => onChange({ kind: kind as CustomerKind })}
          options={KINDS}
          disabled={disabled}
          error={errors.kind}
          hint="Perusahaan menambah kolom NPWP dan PIC."
        />
        {/*
          `FilterSelect layout="form"` is this app's searchable full-width picker
          — ui-rules §16. `active={false}` because a chosen category is an answer,
          not an applied filter, and the navy trigger would announce one.
        */}
        <FilterSelect
          layout="form"
          label="Kategori pelanggan"
          ariaLabel="Kategori pelanggan"
          value={value.customerTypeId}
          options={categoryOptions}
          onChange={(customerTypeId) => onChange({ customerTypeId })}
          placeholder={loading ? "Memuat…" : "Tanpa kategori"}
          active={false}
          disabled={disabled || loading || types.length === 0}
          disabledHint={categoryHint}
          hint={categoryHint}
          error={errors.customerTypeId}
        />

        <TextField
          label="WhatsApp / telepon"
          type="tel"
          name="phone"
          autoComplete="tel"
          placeholder="Opsional"
          value={value.phone}
          onChange={(event) => onChange({ phone: event.target.value })}
          error={errors.phone}
          disabled={disabled}
        />
        <TextField
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          placeholder="Opsional"
          value={value.email}
          onChange={(event) => onChange({ email: event.target.value })}
          error={errors.email}
          disabled={disabled}
        />

        <div className="sm:col-span-2">
          <TextField
            label="Alamat"
            name="address"
            placeholder="Opsional"
            value={value.address}
            onChange={(event) => onChange({ address: event.target.value })}
            error={errors.address}
            disabled={disabled}
          />
        </div>

        <AddressDetailFields
          value={value.addressDetail}
          onChange={(change) => onChange({ addressDetail: { ...value.addressDetail, ...change } })}
          errors={errors}
          disabled={disabled}
        />

        {/* The address's pin — picked from the map, or typed below. */}
        <div className="sm:col-span-2">
          <MapPinButton
            title="Lokasi pelanggan"
            address={value.address}
            location={value.location}
            disabled={disabled}
            onPick={(point) =>
              onChange({ address: point.address, location: point.location })
            }
          />
        </div>
        <LocationFields
          value={value.location}
          onChange={(location) => onChange({ location })}
          errors={errors}
          disabled={disabled}
        />
        <p className="text-xs text-muted sm:col-span-2">
          Titik alamat dipakai untuk menentukan zona antar-jemput dari jarak ke
          cabang.
        </p>

        {value.kind === "company" && (
          <>
            <TextField
              label="NPWP"
              name="taxId"
              placeholder="Opsional"
              value={value.taxId}
              onChange={(event) => onChange({ taxId: event.target.value })}
              error={errors.taxId}
              disabled={disabled}
            />
            <TextField
              label="PIC (contact person)"
              name="picName"
              placeholder="Opsional"
              value={value.picName}
              onChange={(event) => onChange({ picName: event.target.value })}
              error={errors.picName}
              disabled={disabled}
            />
          </>
        )}
      </div>

      <TagField
        value={value.tags}
        onChange={(tags) => onChange({ tags })}
        suggestions={knownTags}
        name="customer-tag"
        placeholder="pelanggan-lama"
        disabled={disabled}
        error={errors.tags}
      />

      {/* Catatan last, as §16 has it — an internal note, not published copy. */}
      <TextareaField
        label="Catatan"
        name="notes"
        value={value.notes}
        onChange={(event) => onChange({ notes: event.target.value })}
        error={errors.notes}
        disabled={disabled}
        hint="Muncul di layar kasir dan di kartu booking."
      />

      <div>
        <h3 className="text-base font-bold text-foreground">Pengingat</h3>
        <p className="mt-0.5 text-xs text-muted">
          Belum ada yang mengirim — pilihan di sini tersimpan sebagai izin dari
          pelanggan, dan dipakai begitu WhatsApp otomatis dibangun.
        </p>
        <CheckRowGroup className="mt-1">
          <CheckRow
            label="Kirim pengingat booking"
            description="WhatsApp H-1 sebelum jadwalnya."
            checked={value.notifications.bookingReminder}
            onCheckedChange={(bookingReminder) =>
              onChange({
                notifications: { ...value.notifications, bookingReminder },
              })
            }
            disabled={disabled}
          />
          <CheckRow
            label="Tawarkan perpanjangan membership"
            description="30 hari sebelum masa berlakunya berakhir."
            checked={value.notifications.membershipRenewal}
            onCheckedChange={(membershipRenewal) =>
              onChange({
                notifications: { ...value.notifications, membershipRenewal },
              })
            }
            disabled={disabled}
          />
          <CheckRow
            label="Kirim promo"
            description="Blast promo bulanan. Mati secara bawaan — promo diminta, bukan ditolak."
            checked={value.notifications.promo}
            onCheckedChange={(promo) =>
              onChange({ notifications: { ...value.notifications, promo } })
            }
            disabled={disabled}
          />
        </CheckRowGroup>
      </div>
    </div>
  );
}

const ADDRESS_PARTS: { key: keyof AddressDetailForm; label: string; placeholder?: string; wide?: boolean }[] = [
  { key: "street", label: "Jalan", placeholder: "mis. Jl. Kertajaya 10", wide: true },
  { key: "district", label: "Kecamatan" },
  { key: "city", label: "Kota" },
  { key: "province", label: "Provinsi" },
  { key: "postalCode", label: "Kode pos" },
  { key: "recipientName", label: "Nama penerima", placeholder: "Kalau beda dengan pelanggan" },
  { key: "recipientPhone", label: "HP penerima", placeholder: "Kalau beda dengan pelanggan" },
];

/**
 * ALAMAT LENGKAP (27 Dec 2026, SPEK C1) — the address in parts, for shipping
 * from the Pawship website. Optional; filling Jalan makes the server rebuild
 * the one-line Alamat above from these, so the till keeps reading one line.
 */
function AddressDetailFields({
  value,
  onChange,
  errors,
  disabled,
}: {
  value: AddressDetailForm;
  onChange: (change: Partial<AddressDetailForm>) => void;
  errors: Record<string, string>;
  disabled?: boolean;
}) {
  const anyPart = Object.values(value).some((part) => part.trim() !== "");
  return (
    <fieldset className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
      <legend className="mb-1 text-sm font-semibold">Alamat lengkap (pengiriman)</legend>
      <p className="-mt-2 text-xs text-muted sm:col-span-2">
        Opsional. Kalau Jalan diisi, Alamat di atas disusun otomatis dari bagian-bagian ini.
      </p>
      {ADDRESS_PARTS.map(({ key, label, placeholder, wide }) => (
        <div key={key} className={wide ? "sm:col-span-2" : undefined}>
          <TextField
            label={label}
            name={`addressDetail-${key}`}
            placeholder={placeholder ?? "Opsional"}
            inputMode={key === "postalCode" || key === "recipientPhone" ? "tel" : undefined}
            value={value[key]}
            onChange={(event) => onChange({ [key]: event.target.value })}
            error={
              errors[`addressDetail.${key}`] ??
              (key === "street" && anyPart && value.street.trim() === "" ? "Isi jalan dulu." : undefined)
            }
            disabled={disabled}
          />
        </div>
      ))}
    </fieldset>
  );
}
