/**
 * The backend response contract, defined in .claude/architecture.md and
 * implemented by PawCRM-Backend/src/utils/apiResponse.js.
 *
 * Kept in sync with the backend by hand. If the envelope changes there,
 * it changes here in the same pull request.
 */

/**
 * Type-only, and the direction matters: `inventory.ts` imports nothing, so this
 * cannot cycle. A goods receipt's preview returns the stock gateway's OWN
 * movement and HPP rows verbatim, so redeclaring them here would be a second
 * definition of the same payload that drifts the first time the gateway changes.
 */
import type { CashflowType } from "./accounting";
import type { MediaAsset, PreviewHpp, PreviewMovementRow } from "./inventory";
import type { CatalogPromoTag, LinePromo } from "./promo";

/**
 * Something that happened alongside a SUCCESSFUL request and that the person who
 * made it should know about.
 *
 * The mirror of `ApiFailure.details`, and it exists for a case a failure cannot
 * express: creating a customer whose phone number somebody else already holds
 * SUCCEEDS — two people in one household share a handset, and a shop that could
 * not register the second is one where the second gets written on paper. But the
 * cashier still has to be told, so they can check whether this is the same
 * person walking in twice.
 */
export interface ApiWarning {
  /** Stable identifier a caller can branch on, e.g. "phone-duplicate". */
  code: string;
  /** The input it is about, when there is one. Lets a form bind it to a field. */
  field?: string;
  /** Ready to show. Written in Bahasa Indonesia by the backend. */
  message: string;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
  /**
   * Omitted entirely when there is nothing to warn about, so a response that
   * carries none is byte-for-byte what it was before warnings existed.
   *
   * NOT INSIDE `data`: the warning is about the REQUEST, not about the record,
   * and folding it in would add a field to every domain shape that nothing
   * stores. `apiClient.post` unwraps to `data` and drops this — a caller that
   * needs it uses `apiClient.postEnvelope`.
   */
  warnings?: ApiWarning[];
}

export interface ApiFailure {
  success: false;
  message: string;
  details?: ValidationDetail[];
  /**
   * The WHY behind a refusal, when the message alone is only the WHAT.
   *
   * Emitted by ApiError.conflict(message, reason) on the backend — a 409 whose
   * message is "Cannot delete warehouse" carries the actionable half here
   * ("still holds stock for 3 product(s) … deactivate it instead"). Absent on
   * ordinary errors, so a caller shows `message` alone when it is missing.
   */
  reason?: string;
  /** Structured payload of the few refusals that carry one (a 409 with fresh numbers). */
  data?: unknown;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

/** Per-field validation error emitted by the backend validate middleware. */
export interface ValidationDetail {
  field: string;
  message: string;
  /** A price refused for a missing "Dipilih staf" choice — which card (17 September 2026). */
  optionId?: string;
  /** A price refused because the customer's zone is unknown — why. */
  zoneReason?:
    "customer_location_missing" | "branch_location_missing" | "outside_zones";
}

/** Payload of GET /api/health. */
export interface HealthPayload {
  status: "ok" | "degraded";
  service: string;
  version: string;
  uptimeSeconds: number;
  timestamp: string;
  dependencies: {
    database: {
      status: string;
      readyState: number;
    };
  };
}

/**
 * A staff user, as returned by /api/auth/login, /api/auth/me and /api/users.
 * The backend never returns `passwordHash` — see user.model.js.
 *
 * `commissionRate` AND `availability` USED TO BE OMITTED HERE, with a note
 * saying to add them when a screen needed one. FR-4 and FR-6 made both
 * load-bearing — the roster decides who may be booked, the rate decides what
 * they earn — and until the roster screen landed there was no way to set either
 * except by calling the API by hand.
 */
/**
 * How a groomer's commission is worked out — FR-6.
 *
 *   percentage — `value` per cent of the row's price
 *   fixed      — `value` currency units per row, whatever it was worth
 *   matrix     — a different rate per service, keyed by `serviceId` (K6)
 *
 * NULLABLE AS A WHOLE, and the null is the answer for most staff: cashiers,
 * receptionists and a vet on salary earn no commission, and `null` says that far
 * more clearly than a rate of zero.
 */
export type CommissionRateType = "percentage" | "fixed" | "matrix";

/** As the API RETURNS it — every key present, whichever one is meaningful. */
export interface CommissionRate {
  type: CommissionRateType;
  /** Meaningful for `percentage` and `fixed`; null alongside a matrix. */
  value: number | null;
  /** Meaningful for `matrix` only. `key` is a serviceId since K6. */
  matrix: { key: string; value: number }[];
}

/**
 * As the API ACCEPTS it — a UNION, so only the meaningful key can be sent.
 *
 * THE SERVER FORBIDS THE OTHER ONE, and it is right to: `value` alongside a
 * matrix is a number no row would ever read, and `matrix` alongside a percentage
 * is rows nothing would ever consult. Sending both is a payload that cannot mean
 * anything, so Joi answers "commissionRate.matrix is not allowed for this
 * commission type".
 *
 * A UNION RATHER THAN A COMMENT SAYING "ONLY SEND ONE". The first version of the
 * roster form sent `matrix: []` with every percentage and was refused on every
 * save — and the test that should have caught it used `objectContaining`, which
 * passes happily on an extra key. The type makes the mistake unrepresentable
 * instead of merely discouraged.
 */
export type CommissionRateInput =
  | { type: "percentage" | "fixed"; value: number }
  | { type: "matrix"; matrix: { key: string; value: number }[] };

/**
 * When a staff member cannot be booked — FR-4.
 *
 * `weeklyOff` USES JAVASCRIPT'S DAY NUMBERING: 0 is Sunday, 3 is Wednesday. It
 * is the numbering `Date#getDay` returns, which is what the server compares
 * against, and inventing a friendlier one here would be a translation layer with
 * exactly one job — to be got wrong once.
 */
export interface UserAvailability {
  weeklyOff: number[];
  /** ISO dates. One-off absences, not a recurring pattern. */
  leaveDates: string[];
}

/**
 * One branch's worth of warehouse scope on a user.
 *
 * A branch is a set of books and a warehouse is a shelf, so the two axes are
 * nested rather than flat: `allWarehouses` means every shelf of THIS branch and
 * keeps meaning that as new ones open, which an enumerated list cannot.
 *
 * SHARED WAREHOUSES ARE NEVER LISTED HERE. A warehouse with
 * `defaultBranchId: null` is the central one serving every branch, so it comes
 * with any branch access at all; the backend refuses one sent in `warehouseIds`
 * rather than storing a duplicate of a grant the user already has.
 */
export interface WarehouseScopeEntry {
  branchId: string;
  /** Every warehouse of this branch, including ones opened later. */
  allWarehouses: boolean;
  /** Empty whenever `allWarehouses` is true — one representation of "all". */
  warehouseIds: string[];
}

export interface User {
  _id: string;
  tenantId: string;
  email: string;
  fullName: string;
  phone: string | null;
  roleId: string | null;
  allBranches: boolean;
  branchAccess: string[];
  /**
   * Exactly one entry per id in `branchAccess`, and `[]` whenever `allBranches`
   * is true. Read defensively: users stored before this field existed come back
   * with `[]` alongside a non-empty `branchAccess`, which the backend reads as
   * "never configured" and treats as every warehouse of those branches.
   */
  warehouseAccess: WarehouseScopeEntry[];
  /** Null for staff who earn no commission — which is most of them. */
  /**
   * Can this person be assigned an animal to groom?
   *
   * NOT A ROLE AND NOT A PERMISSION. A role says what somebody may DO in this
   * system; this says what they do in the SHOP — an owner who grooms on
   * Saturdays holds every permission there is and must appear in the booking
   * form's dropdown, while a manager with identical permissions must not.
   *
   * The groomer dropdown, the calendar's columns and the booking list's filter
   * all read it. Before it existed they read "every active user".
   */
  isGroomer: boolean;
  /**
   * Drives the antar-jemput van (21 September 2026) — the roster a ride's PIC
   * is picked from, as `isGroomer` is for a bath. Optional for older responses.
   */
  isDriver?: boolean;
  /**
   * How senior this groomer is — shown beside the name on a session's crew
   * ("Sinta · Senior"). A label only; `null` when nobody has set it.
   */
  groomerLevel: GroomerLevel | null;
  /**
   * ⚠️ NO LONGER READ BY THE SERVER (13 September 2026). Commission is one rule
   * for the whole shop now — `TenantSettings.grooming.commission` — and nothing
   * in this app sets it. Still typed because old users come back carrying it.
   */
  commissionRate: CommissionRate | null;
  /**
   * THIS GROOMER'S MINUTES PER DAY, when they differ from the shop's
   * `grooming.capacity.defaultMinutes`. `null` follows the default — which is
   * what most groomers do, and why an override is the exception rather than a
   * copy of the default on every row.
   */
  dailyCapacityMin: number | null;
  availability: UserAvailability;
  status: "active" | "suspended";
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  /**
   * When set to a future time, the account is locked out of sign-in; the user
   * admin screen offers an Unlock action. The list/read endpoints project this
   * (they exclude only __v and passwordHash), so it is safe to rely on here.
   */
  lockedUntil: string | null;
  /** Soft-delete marker; non-null means deleted (restorable), null means live. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The session context returned alongside the user. */
export interface SessionContext {
  /**
   * WHICH SHOP THIS DEVICE IS STANDING IN — the till's choice, not "the branch".
   *
   * The POS is what it is for: a cashier picks it once and works there all day.
   * EVERY HAND-TYPED FORM ASKS FOR ITS OWN BRANCH instead — the invoice, the
   * receipt, the stock forms, the booking — because the person filling one in is
   * not necessarily standing where the work will happen. A booking taken over
   * the phone for the other shop is the ordinary case.
   *
   * Reading it as "the branch" cost two bugs: bookings filed to whichever branch
   * the session pointed at, and a calendar filter that silently showed one
   * branch when asked for all. Use `useBranchScope` and a picker.
   */
  currentBranchId: string | null;
  /** Present on login, omitted by /me. */
  expiresAt?: string;
}

/**
 * The effective RBAC context of the signed-in user, returned alongside the user
 * by /api/auth/login and /api/auth/me. The frontend gates navigation, buttons
 * and pages on this — never as a security boundary (the backend still owns
 * enforcement), only so a user is not shown actions their role cannot perform.
 *
 * `permissions` is the flattened grant set of the user's role (the same
 * `[{ feature, actions }]` shape a role stores). `isSuperAdmin` mirrors the
 * role's bypass flag: when true, every permission check passes regardless of the
 * grants. A user with no role (`roleId: null`) has an empty `permissions` array.
 */
export interface AuthPermissions {
  permissions: PermissionGrant[];
  isSuperAdmin: boolean;
  /**
   * Modules Buloo admin switched off for this tenant, and
   * the catalog features inside them. Closed to everyone, the Owner included —
   * `can()` answers no for these before it looks at the grants.
   */
  disabledModules?: string[];
  disabledFeatures?: string[];
}

/** Payload of POST /api/auth/login. */
export interface LoginPayload extends AuthPermissions {
  user: User;
  session: SessionContext;
}

/** Payload of GET /api/auth/me. */
export interface MePayload extends AuthPermissions {
  user: User;
  session: SessionContext;
}

/** Generic message payloads (forgot-password, reset-password, logout). */
export interface MessagePayload {
  message: string;
}

/** Fields the profile screen may edit via PATCH /api/users/:id. */
export interface UpdateProfileInput {
  fullName?: string;
  email?: string;
  phone?: string | null;
}

/** Shape of a paginated list response, for future list endpoints. */
export interface Paginated<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

/**
 * The paginated list envelope the backend actually returns from its list
 * endpoints (GET /api/users, /api/roles, /api/branches): the page metadata is
 * nested under `pagination`, unlike the flat `Paginated<T>` above. Use this for
 * real list calls; `Paginated<T>` predates the endpoints and stays for now.
 */
export interface PageResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

/** Query parameters accepted by GET /api/users. All optional. */
export interface UserListQuery {
  page?: number;
  limit?: number;
  status?: User["status"];
  roleId?: string;
  branchId?: string;
  /** Free-text over fullName / email / phone. */
  search?: string;
  /** Include soft-deleted users (default false on the backend). */
  includeDeleted?: boolean;
}

/**
 * Body of POST /api/users. The backend requires a branch scope: either
 * `allBranches: true` OR a non-empty `branchAccess`. `tenantId` is derived from
 * the session, never sent from here.
 *
 * `warehouseAccess` is optional and derived from the branch scope: omitting it
 * grants every warehouse of every granted branch, which is what a branch grant
 * meant before the field existed. Rows for branches not granted are dropped by
 * the backend rather than refused, so a form may send what it has on screen.
 */
export interface CreateUserInput {
  email: string;
  password: string;
  fullName: string;
  phone?: string | null;
  roleId?: string | null;
  allBranches?: boolean;
  branchAccess?: string[];
  warehouseAccess?: WarehouseScopeEntry[];
  status?: User["status"];
}

/**
 * Body of PATCH /api/users/:id — every field optional (send only what changed).
 * Password and status have their own dedicated endpoints and are not accepted
 * here.
 */
export interface UpdateUserInput {
  fullName?: string;
  email?: string;
  phone?: string | null;
  roleId?: string | null;
  allBranches?: boolean;
  branchAccess?: string[];
  warehouseAccess?: WarehouseScopeEntry[];
  /**
   * REPLACED WHOLE, never patched key by key. `type` decides whether `value` or
   * `matrix` is the meaningful one, so sending half of it would leave the old
   * matrix rows behind a new percentage — a document no reader can interpret.
   * `null` clears it: this person earns no commission.
   */
  /** See `User.isGroomer` — what they do in the shop, not what they may do here. */
  isGroomer?: boolean;
  /** See `User.isDriver`. */
  isDriver?: boolean;
  /** `null` clears it. See `User.groomerLevel`. */
  groomerLevel?: GroomerLevel | null;
  /** Ignored by the server since 13 September 2026 — see `User.commissionRate`. */
  commissionRate?: CommissionRateInput | null;
  /** Integer 1–1440; `null` puts this groomer back on the shop's default. */
  dailyCapacityMin?: number | null;
  /**
   * MERGED, unlike the rate. Its two keys are independent, so writing the weekly
   * pattern must not wipe next month's leave.
   */
  availability?: Partial<UserAvailability>;
}

/**
 * A single stored permission grant: one feature and the actions granted on it.
 * Mirrors the backend's `{ feature, actions }` subdocument (role.model.js) and
 * the entries GET /api/roles/catalog returns. The vocabulary of valid features
 * and actions is the catalog — see PermissionCatalog.
 */
export interface PermissionGrant {
  feature: string;
  actions: string[];
}

/**
 * The RBAC permission catalog, as returned by GET /api/roles/catalog. The
 * catalog lives in backend code (config/permissionCatalog.js), so the client
 * fetches it rather than hard-coding a copy that could drift. `features` is an
 * array of `{ feature, actions }` — every feature and the actions it supports.
 */
export interface PermissionCatalog {
  features: PermissionGrant[];
  /** The same features grouped modul → layar, labelled — drives the role editor. */
  modules?: PermissionModule[];
  /** Starting points for a new role. */
  templates?: RoleTemplate[];
}

/** A preset grant set a new role can start from. */
export interface RoleTemplate {
  key: string;
  label: string;
  description: string;
  permissions: PermissionGrant[];
}

/** One action as the role editor shows it. */
export interface PermissionActionInfo {
  key: string;
  label: string;
  /** Moves money, undoes a posted record or bypasses a limit — flagged in the UI. */
  sensitive: boolean;
}

/**
 * A tab (or a page with no tabs) and the `feature:action` pairs it shows — a
 * feature may be split across tabs by action.
 */
export interface PermissionScreen {
  key: string;
  label: string;
  description: string | null;
  features: { feature: string; actions: PermissionActionInfo[] }[];
}

/** A page (halaman) of a module, as the sidebar names it. */
export interface PermissionPage {
  key: string;
  label: string;
  description: string | null;
  /** A page with no tabs of its own — drawn as one row, `tabs` holds it alone. */
  single: boolean;
  tabs: PermissionScreen[];
}

/** A module (modul) — the unit an owner thinks in and Buloo admin switches. */
export interface PermissionModule {
  key: string;
  label: string;
  /** False for Pelanggan and Pengaturan, which can never be switched off. */
  toggleable?: boolean;
  pages: PermissionPage[];
}

/**
 * A role, as returned by GET /api/roles and GET /api/roles/:id.
 *
 * `permissions` is the array of grants the role confers. `isSystem` (a seeded
 * baseline role — cannot be deleted) and `isSuperAdmin` (bypasses every
 * permission check) are SERVER-OWNED: read them, never send them — the backend
 * strips both from any create/update payload. The user-screen role picker only
 * reads `_id`/`name`, so those fields stay effectively required while the rest
 * describe the role master-data screens.
 */
export interface Role {
  _id: string;
  tenantId?: string;
  name: string;
  description?: string | null;
  permissions: PermissionGrant[];
  isSystem?: boolean;
  isSuperAdmin?: boolean;
  /** Soft-delete marker; non-null means deleted (restorable), null means live. */
  deletedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

/** Query parameters accepted by GET /api/roles. All optional. */
export interface RoleListQuery {
  page?: number;
  limit?: number;
  isSystem?: boolean;
  isSuperAdmin?: boolean;
  /** Free-text over name / description. */
  search?: string;
  /** Include soft-deleted roles (default false on the backend). */
  includeDeleted?: boolean;
}

/**
 * Body of POST /api/roles. Only `name` is required; a role with no grants yet is
 * legitimate. `tenantId`, `isSystem` and `isSuperAdmin` are derived/owned by the
 * server and never sent from here.
 */
export interface CreateRoleInput {
  name: string;
  description?: string | null;
  permissions?: PermissionGrant[];
}

/**
 * Body of PATCH /api/roles/:id — every field optional, but the backend rejects
 * an empty body (send at least one). `permissions` REPLACES the grant set
 * wholesale, so send the complete array, not a delta.
 */
export interface UpdateRoleInput {
  name?: string;
  description?: string | null;
  permissions?: PermissionGrant[];
}

/**
 * A tenant's subscription state, embedded on the tenant document.
 *
 * `plan` is a string enum rather than a reference — there is no plans collection
 * on the backend yet. `trialEndsAt` is null for a tenant that never started a
 * trial (migrated, or paid up front), so a countdown must handle its absence.
 */
export interface TenantSubscription {
  status: "trialing" | "active" | "past_due" | "suspended" | "cancelled";
  plan: "free" | "basic" | "pro" | "enterprise";
  trialEndsAt: string | null;
}

/**
 * Pengaturan › Keuangan › Membership — the tenant's DEFAULT for how a package's
 * money becomes revenue (PLAN-Membership-Pengakuan-Pendapatan.md). Each package
 * form opens prefilled with `recognition`. A null account is the seeded 4104 /
 * 2104. Absent until saved once; WRITTEN WHOLE.
 */
export interface MembershipAccountingSettings {
  recognition: "immediate" | "deferred";
  revenueAccountId: string | null;
  unearnedAccountId: string | null;
}

/** Per-tenant behaviour switches. */
export interface TenantSettings {
  /** See `MembershipAccountingSettings`. */
  membershipAccounting?: MembershipAccountingSettings;

  /**
   * Whether boarding capacity is addressed by numbered cages or named zones.
   * It changes how the hotel module reads and writes, hence a tenant-level
   * switch rather than a per-request option.
   */
  hotelMode: "numbered" | "zone";

  /**
   * PPN, as a plain percentage — `11` means 11%.
   *
   * Reaches the client because `GET /api/tenants/me` returns the settings object
   * whole. The invoice form needs it to show a total that will match what the
   * server issues.
   */
  taxRate?: number;

  /**
   * Whether catalogue prices already include PPN. **Defaults to true** — that is
   * the Indonesian shelf-price norm and the server's own default (`!== false`).
   *
   * It changes what a total MEANS, not merely how it is displayed: with inclusive
   * prices the grand total is simply subtotal minus discounts, and the tax is
   * unwound out of it; with exclusive prices the tax is added on top. A preview
   * that assumed the wrong one would understate a bill by 11%.
   */
  priceIncludesTax?: boolean;

  /**
   * FREE TEXT PRINTED AT THE FOOT OF EVERY INVOICE — usually where to send the
   * money.
   *
   * ONE BLOCK RATHER THAN bank-name / number / holder. A shop with two accounts,
   * or one that wants payment terms or a returns line, would need a second field
   * and then a third; a paragraph the shop writes for itself covers all of them.
   * The cost, stated plainly: nothing can validate an account number in here.
   *
   * EMPTY PRINTS NOTHING — no heading, no blank block. A default sentence would
   * be a claim the shop never made appearing on every bill it sends.
   *
   * NEWLINES ARE MEANINGFUL. Bank details run to two or three lines, so whatever
   * renders this must preserve them.
   */
  invoiceFooterNote?: string;

  /**
   * MAY A SALE DRIVE STOCK BELOW ZERO? **Defaults to true** — the server's own
   * default, read as `!== false` everywhere for the tenants written before the
   * field existed.
   *
   * TRUE is the honest setting for a shop: the goods left the shelf, the
   * customer is holding them, and the usual cause of an empty balance is a
   * delivery nobody has keyed in yet. Recording the sale and letting the number
   * go negative is what puts the gap on the Inventory hub instead of behind a
   * cashier's workaround.
   *
   * FALSE makes the till the control — the server refuses any sale that would
   * take a shelf below zero, whether it comes from the counter or an invoice.
   * It does NOT restate history: balances already negative stay where they are
   * until a receipt or an opname puts them right.
   */
  allowNegativeStock?: boolean;

  /**
   * Layanan › Grooming › Pengaturan — commission and daily capacity.
   *
   * ⚠️ ABSENT ON A TENANT THAT HAS NEVER SAVED IT. Fill the defaults in on the
   * client (`withGroomingDefaults`); the server does the same when it reads.
   *
   * ⚠️ WRITTEN WHOLE. `PATCH /tenants/me` refuses a partial grooming object with
   * a 400, so every key goes back every time.
   */
  grooming?: GroomingSettings;

  /**
   * Layanan › Antar-Jemput › Pengaturan — what a ride pays its driver (21
   * September 2026). Absent until saved once; WRITTEN WHOLE like `grooming`.
   */
  antarJemput?: AntarJemputSettings;

  /**
   * Layanan › Hotel › Pengaturan — what a night pays staff (21 November 2026).
   * Absent until saved once; WRITTEN WHOLE like `grooming`.
   */
  hotel?: HotelSettings;

  /**
   * What the groomer's phone app may show and do (8 October 2026) — a SIBLING of
   * `grooming`, not a key inside it, so the grooming screen's whole-object save
   * cannot reset these. Absent until saved once, and both OFF until then.
   * Written whole.
   */
  groomerApp?: GroomerAppSettings;

  /**
   * Booking from the customer app (A5, 23 December 2026) — Pengaturan ›
   * Integrasi. A sibling of `grooming` for the reason `groomerApp` is. Absent
   * until saved once; the server fills 30 and 120. Written whole.
   */
  appBooking?: AppBookingSettings;

  /**
   * Pengaturan › Nomor dokumen — what this tenant asked to differ about the
   * shape of its document numbers, keyed by series (23 September 2026).
   *
   * OVERRIDES, NOT THE SERIES. The server's registry owns which series exist,
   * their separators and their branch qualifiers, and supplies every default;
   * only what a tenant changed lands here. Read the merged result from
   * `GET /tenants/me/numbering` rather than reconstructing it.
   *
   * ⚠️ WRITTEN WHOLE, like `grooming`: the server flattens `settings` one level,
   * so a partial map drops every series it leaves out.
   */
  numbering?: Record<string, DocumentNumberOverride>;

  /**
   * Pengaturan › Notifikasi — which automatic messages the shop wants.
   *
   * ⚠️ NOTHING SENDS THEM YET. The shape is stored because the decisions are the
   * shop's and do not change with the provider; the screen says so plainly.
   * Absent on a tenant that never saved it, and every switch defaults to off.
   */
  notifications?: NotificationSettings;
}

/** One series' overrides. Every field optional — the rest stays the registry's. */
export interface DocumentNumberOverride {
  /** A-Z and 0-9, up to 6 characters. Uppercased server-side. */
  prefix?: string;
  reset?: DocumentNumberReset;
  /** Minimum digits in the sequence, 1–8. A longer number is never truncated. */
  padding?: number;
}

export type DocumentNumberReset = "never" | "yearly" | "monthly" | "daily";

/**
 * One series as this tenant will issue it — `GET /tenants/me/numbering`. The
 * registry's default with the tenant's overrides merged over it.
 */
export interface DocumentNumberSeries {
  /** The permanent series key — "customerInvoice", "booking". */
  key: string;
  /** What this tenant issues now: the registry's shape with its overrides merged. */
  prefix: string;
  reset: DocumentNumberReset;
  padding: number;
  /**
   * What we would use if the tenant said nothing.
   *
   * AN OVERRIDE IS THE DIFFERENCE FROM THIS, never from the merged shape above:
   * a form comparing against the merged one would send an empty map the second
   * time somebody pressed Simpan, silently dropping every override.
   */
  defaults: {
    prefix: string;
    reset: DocumentNumberReset;
    padding: number;
  };
  /** What joins the segments — "-", or "/" for an invoice. Not a tenant's to change. */
  separator: string;
  /** How the period is written: "2026-09", or "2609" on an invoice. Ours too. */
  scopeStyle: "long" | "short";
  /** False for the series whose shape is ours: the four bukti kas & bank, and the till's own. */
  editable: boolean;
  /** True when this tenant changed something about it. */
  overridden: boolean;
  /** Sequence 1 of today's bucket — a preview of the SHAPE, not a peek at the counter. */
  example: string;
}

/** Which automatic messages a shop wants. Nothing sends them yet. */
export interface NotificationSettings {
  bookingReminder?: boolean;
  membershipExpiry?: boolean;
  receivableDue?: boolean;
  payableDue?: boolean;
  fixedCostDue?: boolean;
  lowStock?: boolean;
  promo?: boolean;
}

/** One rule of a ride's commission — a percentage, or a flat rupiah amount. */
export interface AntarJemputCommissionRule {
  mode: "percentage" | "fixed";
  /** 0–100, up to 2 decimals. */
  percent: number;
  /** Whole rupiah. */
  fixed: number;
}

/**
 * The ride's rule — split across its tahapan by the service's weights, exactly
 * as grooming's is. A rate of 0 is "no commission": there is no switch.
 */
export interface AntarJemputSettings {
  commission: {
    service: AntarJemputCommissionRule;
    addon: AntarJemputCommissionRule;
  };
}

/**
 * Layanan › Hotel › Pengaturan (21 November 2026) — mirrors
 * hotelSettings.schema.js. The night's pool is `service`; `split` says whether
 * the whole night goes to the day's PIC or is shared by tahapan weight.
 */
export interface HotelSettings {
  commission: {
    service: {
      mode: "none" | "fixed" | "size_nominal" | "percentage";
      percent: number;
      fixed: number;
      /** Rp per night, keyed by size option `_id`. */
      sizeNominal: Record<string, number>;
    };
    split: "night_pic" | "by_step";
    addon: {
      mode: "none" | "percentage" | "fixed";
      percent: number;
      fixed: number;
    };
  };
  /**
   * KEGIATAN HARIAN (BO, 21 November 2026) — the tahapan every NEW hotel
   * service starts with, in a service's own three arrays (by position). Names
   * come from the one tahapan list. Each service may change its own after.
   */
  defaultSteps: {
    sessions: string[];
    sessionWeights: number[];
    sessionTimes: (string | null)[];
  };
}

/** An add-on's or a trip's commission — a percentage, or a flat amount. */
export interface GroomingFlatCommissionRule {
  enabled: boolean;
  mode: "percentage" | "fixed";
  /** 0–100, up to 2 decimals. */
  percent: number;
  /** Whole rupiah, 0–100.000.000. */
  fixed: number;
}

/**
 * ONE RULE FOR THE WHOLE SHOP — decided 13 September 2026, replacing the
 * per-staff `commissionRate`.
 *
 * The service's commission is split across its tahapan by the service's own
 * `sessionWeights`, and evenly between the people on one tahapan.
 */
export interface GroomingSettings {
  commission: {
    service: {
      mode: "percentage" | "size_nominal";
      percent: number;
      /**
       * Whole rupiah, KEYED BY SIZE-OPTION CODE — one key per size the tenant
       * has (14 September 2026; it was exactly small/medium/large). A size with
       * no key earns nothing. The server accepts any code-shaped key.
       */
      sizeNominal: Record<string, number>;
    };
    addon: GroomingFlatCommissionRule;
    /**
     * STORED, NOT COMPUTED. Zones and trips do not exist yet, so nothing earns
     * this today; the rule is kept so it is ready when they do.
     */
    travel: GroomingFlatCommissionRule;
  };
  capacity: {
    /** Integer 1–1440 — a groomer's minutes per day unless they override it. */
    defaultMinutes: number;
    /** `warn` asks before overbooking; `block` refuses the booking. */
    overLimit: "warn" | "block";
  };
  /**
   * HOME GROOMING (10 October 2026) — every setting of it, in one place. The
   * zones are the shop's distance bands (Pengaturan › Layanan › Zona) and carry
   * nothing about money; what a visit to each costs is chosen here.
   */
  homeGrooming: {
    /** Once per visit however many animals (the default), or once per animal. */
    feeUnit: VisitFeeUnit;
    /** One row per zone that has a fee, in whole rupiah. A zone with no row is free. */
    fees: HomeGroomingFee[];
  };
}

/** How a home visit's fee is counted — one rule for the whole shop. */
export type VisitFeeUnit = "per_visit" | "per_pet";

/** One zone's home-visit fee as the grooming settings store it. */
export interface HomeGroomingFee {
  zoneId: string;
  /** Whole rupiah. */
  fee: number;
}

/**
 * GET /api/bookings/home-visit-fees — what the booking forms preview a visit
 * with. Behind the booking grants, so a cashier who cannot open the settings can
 * still say the figure. Live zones, nearest first; `fee` is "0.0000" for a zone
 * with no row.
 */
export interface HomeVisitFees {
  unit: VisitFeeUnit;
  fees: {
    zoneId: string;
    zoneName: string;
    minKm: number;
    maxKm: number;
    fee: string;
  }[];
}

/**
 * The signed-in user's business, as returned by GET /api/tenants/me — the root
 * document every other record hangs off. Deliberately has no `tenantId` of its
 * own: a tenant IS the tenant, so there is nothing above it to scope by.
 *
 * `slug` follows the business name — the backend re-derives it on a rename
 * (24 October 2026). `code` is the one that never changes.
 */
export interface Tenant {
  _id: string;
  /** The name on the sign — what the shop is called. */
  name: string;
  /**
   * The name on the paper: "PT Anabul Sejahtera Bersama" beside a `name` of
   * "Anabul Group". Printed on invoices, which fall back to `name` when it is
   * null — a sole trader has no second name to give.
   */
  legalName?: string | null;
  /**
   * NPWP, stored as typed. Printed, never computed with.
   *
   * OPTIONAL, like `legalName` above: both arrived on 22 September 2026, and
   * repository reads use `.lean()`, which skips Mongoose defaults — so a tenant
   * written before then comes back without the keys at all.
   */
  taxId?: string | null;
  slug: string;
  /**
   * `T0001`, … — the tenant's fixed code and media folder. Optional: a tenant
   * the backend backfill has not reached yet comes back without it.
   */
  code?: string;
  logoUrl: string | null;
  /**
   * The zone the tenant's day is measured in — one of the three official
   * Indonesian zones (see `TIMEZONES`). Typed as `string` rather than the
   * closed union: the enum only started being enforced on 23 September 2026,
   * so a tenant written earlier could in principle carry something else, and a
   * value display must not throw on it.
   */
  timezone: string;
  /**
   * ISO 4217. Only "IDR" exists today — see `CURRENCIES`. `string`, like
   * `timezone`, for the same reason: the enum is enforced going forward, not
   * retrofitted onto history.
   */
  currency: string;
  /**
   * How this tenant's dates are written back to it — a format token a date
   * library reads, not a label (23 September 2026). See `DATE_FORMATS`.
   *
   * ⚠️ NOTHING RENDERS DATES WITH THIS YET. Stored because the choice is the
   * shop's own and does not change with whichever screen reads it first — the
   * same reasoning `settings.notifications` was stored on before any sender
   * existed. OPTIONAL: `.lean()` reads skip Mongoose defaults, so a tenant
   * written before this field existed comes back without the key.
   */
  dateFormat?: string;
  /**
   * Which month this tenant's fiscal (book) year starts in — 1, 4 or 7. See
   * `FISCAL_YEAR_START_MONTHS`.
   *
   * ⚠️ NOTHING READS THIS YET, for the same reason as `dateFormat`. OPTIONAL
   * for the same reason too.
   */
  fiscalYearStartMonth?: number;
  subscription: TenantSubscription;
  settings: TenantSettings;
  /** Modules Buloo admin switched off for this tenant. */
  disabledModules?: string[];
  /** Schema version, stamped on write so a migration can find older shapes. */
  sv: number;
  /** Soft-delete marker; a live session on a deleted tenant reads a 404 instead. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * How a pin got into the database.
 *
 * "manual" means someone read the numbers off Google Maps and typed them in;
 * "google_places" means the Places picker wrote them. Server-owned — it is
 * absent from the input type below because the backend strips a client-supplied
 * value, so typing it as optional would suggest sending it does something.
 */
export type GeoLocationSource = "manual" | "google_places";

/**
 * A geographic pin on a branch or a warehouse.
 *
 * A subdocument rather than two flat fields on the parent, deliberately: the
 * Places picker returns a placeId and a formatted address alongside the pair,
 * and adding them here later is additive — neither Branch nor Warehouse changes
 * shape. See location.schema.js on the backend.
 *
 * `lat` and `lng` are always both set or both null; the backend rejects half a
 * pair with a 400, because a latitude alone points at the Greenwich meridian.
 */
export interface GeoLocation {
  lat: number | null;
  lng: number | null;
  source: GeoLocationSource;
}

/**
 * What a client MAY send as a pin. `null` clears it.
 *
 * `source` is omitted because the server stamps it from whichever code path
 * wrote the coordinates.
 */
export type GeoLocationInput = Pick<GeoLocation, "lat" | "lng">;

/**
 * A branch, as returned by GET /api/branches. A tenant's physical location.
 *
 * `isActive` (temporarily closed vs. open) and `deletedAt` (removed, restorable)
 * are ORTHOGONAL axes — see branch.model.js. The branch master-data screens read
 * every field below; the user branch-scope picker only needs `_id`/`name`.
 */
export interface Branch {
  _id: string;
  tenantId: string;
  name: string;
  /**
   * The short identifier that goes INSIDE this branch's invoice numbers —
   * `INV/CBS/2608/0001`.
   *
   * Null on every branch created before invoices needed one, and on any branch
   * whose owner has not filled it in. A branch with no code cannot issue an
   * invoice; the API refuses with a message naming the branch.
   */
  code: string | null;
  address: string | null;
  /**
   * The city, separately from the free-text address it cannot be parsed out of.
   *
   * OPTIONAL for the reason `location` is read defensively: it arrived on
   * 22 September 2026 and list reads use `.lean()`, so a branch written before
   * then comes back without the key.
   */
  city?: string | null;
  phone: string | null;
  /** The line printed at the foot of this branch's receipts (FR-8). */
  receiptFooter: string | null;
  /**
   * THE TOP OF THE RECEIPT — logo, a line of the shop's own, and which names
   * print. OPTIONAL because list reads are `.lean()`: a branch written before
   * these existed comes back without the keys, and a missing toggle means ON.
   */
  receiptLogo?: MediaAsset | null;
  receiptHeaderText?: string | null;
  receiptShowTenantName?: boolean;
  /** Null prints the tenant's own name; a value replaces it on this branch's receipts. */
  receiptTenantName?: string | null;
  receiptShowBranchName?: boolean;
  /** Null prints the branch's own name. */
  receiptBranchName?: string | null;
  /**
   * THE FAKTUR'S OWN HEADER AND FOOTER (22 Oktober 2026) — the struk's rules,
   * read by the faktur and its kwitansi, its own logo included.
   * `invoiceFooterNote` null prints nothing (no default sentence).
   */
  invoiceLogo?: MediaAsset | null;
  invoiceHeaderText?: string | null;
  invoiceShowTenantName?: boolean;
  invoiceTenantName?: string | null;
  invoiceShowBranchName?: boolean;
  invoiceBranchName?: string | null;
  invoiceFooterNote?: string | null;
  /**
   * When the doors are open — `HH:mm` in the tenant's timezone, both or neither.
   * Null means UNRECORDED, not closed, and nothing enforces them yet: the
   * booking validator that will read them is why they are stored as times rather
   * than as a sentence.
   */
  openTime?: string | null;
  closeTime?: string | null;
  /**
   * Which days those hours apply to. `[]` means unrecorded — a branch open no
   * day at all is what `isActive: false` says, and says better.
   */
  operatingDays?: OperatingDay[];
  /**
   * Where the branch actually is, independent of the `address` text. Present on
   * every document written by the current schema — but read it defensively, as
   * the backend's list reads use `.lean()` and skip schema defaults, so a
   * document predating the field comes back without the key entirely.
   */
  location: GeoLocation;
  isActive: boolean;
  /** Soft-delete marker; non-null means deleted (restorable), null means live. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Body of PATCH /tenants/me when a business edits WHO IT IS (22 September
 * 2026), joined by its locale preferences on 23 September 2026 — timezone,
 * currency, date format and fiscal year start are the shop's own choice, not
 * something Buloo sets on its behalf. Every field optional, at least one
 * required. `""` clears the nullable ones.
 */
export interface TenantIdentityInput {
  name?: string;
  legalName?: string | null;
  taxId?: string | null;
  logoUrl?: string | null;
  timezone?: Timezone;
  currency?: string;
  dateFormat?: DateFormat;
  fiscalYearStartMonth?: FiscalYearStartMonth;
}

/**
 * The three official Indonesian time zones — the whole list this product
 * offers (23 September 2026). A closed enum, not a free IANA string: a tenant
 * cannot mistype "Asia/Jakart" into a picker that only names three zones.
 */
export const TIMEZONES = [
  "Asia/Jakarta",
  "Asia/Makassar",
  "Asia/Jayapura",
] as const;

export type Timezone = (typeof TIMEZONES)[number];

/** ISO 4217. Only "IDR" exists today. */
export const CURRENCIES = ["IDR"] as const;

/**
 * How a date is written back to the reader — a format token a date library
 * reads, not a label. ⚠️ Nothing renders dates with this yet; see
 * `Tenant.dateFormat`.
 */
export const DATE_FORMATS = [
  "DD MMM YYYY",
  "DD/MM/YYYY",
  "YYYY-MM-DD",
] as const;

export type DateFormat = (typeof DATE_FORMATS)[number];

/**
 * Which month a fiscal year may start in. ⚠️ Nothing reads this yet; see
 * `Tenant.fiscalYearStartMonth`.
 */
export const FISCAL_YEAR_START_MONTHS = [1, 4, 7] as const;

export type FiscalYearStartMonth = (typeof FISCAL_YEAR_START_MONTHS)[number];

/** The seven day codes a branch's `operatingDays` is drawn from, Monday first. */
export const OPERATING_DAYS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;

export type OperatingDay = (typeof OPERATING_DAYS)[number];

/** Query parameters accepted by GET /api/branches. All optional. */
export interface BranchListQuery {
  page?: number;
  limit?: number;
  isActive?: boolean;
  /** Free-text over name / address. */
  search?: string;
  /** Include soft-deleted branches (default false on the backend). */
  includeDeleted?: boolean;
}

/**
 * Body of POST /api/branches. Only `name` is required; `tenantId` is derived
 * from the session, never sent from here.
 */
export interface CreateBranchInput {
  name: string;
  /** A-Z and 0-9 only, 2–8 characters. Uppercased server-side. */
  code?: string | null;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  /** `HH:mm`, both or neither — the backend refuses one on its own. */
  openTime?: string | null;
  closeTime?: string | null;
  operatingDays?: OperatingDay[];
  /** The line printed at the foot of this branch's receipts (FR-8). */
  receiptFooter?: string | null;
  /** The upload response as returned — its `token` must travel back. `null` clears it. */
  receiptLogo?: MediaAsset | null;
  receiptHeaderText?: string | null;
  receiptShowTenantName?: boolean;
  receiptTenantName?: string | null;
  receiptShowBranchName?: boolean;
  receiptBranchName?: string | null;
  /** The faktur's logo — same upload rules as `receiptLogo`. */
  invoiceLogo?: MediaAsset | null;
  invoiceHeaderText?: string | null;
  invoiceShowTenantName?: boolean;
  invoiceTenantName?: string | null;
  invoiceShowBranchName?: boolean;
  invoiceBranchName?: string | null;
  invoiceFooterNote?: string | null;
  /** `null` clears the pin; both coordinates must be sent together. */
  location?: GeoLocationInput | null;
  isActive?: boolean;
}

/**
 * Body of PATCH /api/branches/:id — every field optional, but the backend
 * rejects an empty body (send only what changed, at least one field).
 */
export interface UpdateBranchInput {
  name?: string;
  /** `""` or `null` clears it. Uppercased server-side. */
  code?: string | null;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  /** `HH:mm`, both or neither — the backend refuses one on its own. */
  openTime?: string | null;
  closeTime?: string | null;
  operatingDays?: OperatingDay[];
  /** The line printed at the foot of this branch's receipts (FR-8). */
  receiptFooter?: string | null;
  /** The upload response as returned — its `token` must travel back. `null` clears it. */
  receiptLogo?: MediaAsset | null;
  receiptHeaderText?: string | null;
  receiptShowTenantName?: boolean;
  receiptTenantName?: string | null;
  receiptShowBranchName?: boolean;
  receiptBranchName?: string | null;
  /** The faktur's logo — same upload rules as `receiptLogo`. */
  invoiceLogo?: MediaAsset | null;
  invoiceHeaderText?: string | null;
  invoiceShowTenantName?: boolean;
  invoiceTenantName?: string | null;
  invoiceShowBranchName?: boolean;
  invoiceBranchName?: string | null;
  invoiceFooterNote?: string | null;
  /** `null` clears the pin; both coordinates must be sent together. */
  location?: GeoLocationInput | null;
  isActive?: boolean;
}

/**
 * A warehouse — a tenant's PHYSICAL stock location, as returned by
 * /api/warehouses.
 *
 * Deliberately NOT a branch, and the two are not 1:1 (see warehouse.model.js): a
 * branch is a unit of bookkeeping, a warehouse a unit of stock. A tenant can run
 * one central warehouse serving three branches, or two warehouses inside one.
 * Quantities and movements reference `warehouseId`, never `branchId`.
 *
 * `defaultBranchId` is the soft link between the two — the branch a movement
 * here posts against by default. It is returned as a bare id, NOT populated, so
 * a screen wanting the branch NAME resolves it against the branch list
 * (useWarehouseBranches).
 *
 * `isActive` and `deletedAt` are orthogonal, exactly as on a branch: inactive
 * means "still owns its stock, not accepting movement"; deleted means "removed,
 * restorable". `isDefault` is server-owned — set only when a branch is created
 * and its stock location auto-provisioned — and is what makes DELETE refuse, so
 * the UI reads it but can never write it.
 */
export interface Warehouse {
  _id: string;
  tenantId: string;
  name: string;
  /** The branch this warehouse posts against by default; null = central. */
  defaultBranchId: string | null;
  address: string | null;
  /**
   * Where the warehouse physically sits. Inherited from the branch when a
   * default warehouse is auto-provisioned, and editable afterwards. Read it
   * defensively for the same reason as on Branch.
   */
  location: GeoLocation;
  /** Who is accountable for stock here — a plain name, not a user reference. */
  picName: string | null;
  picPhone: string | null;
  isActive: boolean;
  /**
   * Is there a till here? False even on the warehouse created with a branch — a
   * till is switched on deliberately. Nothing gates the POS on it yet; the
   * tenant profile counts it, and the subscription will be priced on it.
   */
  hasPos?: boolean;
  /** True for the warehouse auto-created with a branch. Read-only: DELETE refuses. */
  isDefault: boolean;
  /** Soft-delete marker; non-null means deleted (restorable), null means live. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Query parameters accepted by GET /api/warehouses. All optional. */
export interface WarehouseListQuery {
  page?: number;
  limit?: number;
  isActive?: boolean;
  /** The stock locations of one branch — the POS switcher's filter. */
  defaultBranchId?: string;
  /** Free-text over name / address / picName. */
  search?: string;
  /** Include soft-deleted warehouses (default false on the backend). */
  includeDeleted?: boolean;
}

/**
 * Body of POST /api/warehouses. Only `name` is required — a tenant may register
 * its locations before it has the address or PIC details to hand. `isDefault` is
 * absent by design: the backend strips it, so it cannot be forged from here.
 */
export interface CreateWarehouseInput {
  name: string;
  defaultBranchId?: string | null;
  address?: string | null;
  /** `null` clears the pin; both coordinates must be sent together. */
  location?: GeoLocationInput | null;
  picName?: string | null;
  picPhone?: string | null;
  isActive?: boolean;
  /** Is there a till here? See Warehouse.hasPos. */
  hasPos?: boolean;
}

/**
 * Body of PATCH /api/warehouses/:id — every field optional, but the backend
 * rejects an empty body (send only what changed, at least one field).
 */
export interface UpdateWarehouseInput {
  name?: string;
  defaultBranchId?: string | null;
  address?: string | null;
  /** `null` clears the pin; both coordinates must be sent together. */
  location?: GeoLocationInput | null;
  picName?: string | null;
  picPhone?: string | null;
  isActive?: boolean;
  /** Is there a till here? See Warehouse.hasPos. */
  hasPos?: boolean;
}

/**
 * What a category is FOR — the discriminator on the backend's shared
 * `categories` collection (see category.model.js).
 *
 * TWO KINDS, TWO RESOURCES, AND NO SCREEN EVER CHOOSES BETWEEN THEM. Product
 * categories come from `/api/categories` and supplier categories from
 * `/api/supplier-categories`; each endpoint filters on its own kind server-side
 * and refuses the other one on a write. So the field is something a response
 * CARRIES, never something a form sets — which is why `CreateCategoryInput`
 * takes `kind?: "product"` for backwards compatibility and
 * `CreateSupplierCategoryInput` does not take it at all.
 */
export type CategoryKind = "product" | "supplier";

/**
 * One account of a tenant's chart of accounts.
 *
 * Only the fields a NON-accounting screen needs to name an account it is about
 * to post against; the finance module's own type will be wider. Resolved by
 * `code` rather than by id — ids differ per tenant, codes do not, which is why
 * `/chart-of-accounts/by-code/:code` exists at all.
 */
export interface ChartAccount {
  _id: string;
  code: string;
  name: string;
  accountType: "asset" | "liability" | "equity" | "income" | "expense";
  isActive: boolean;
}

/**
 * A product category — the label a product is filed under.
 *
 * Grouping is all a category does: it carries no price, no stock and no rules.
 * The three fields that describe it are therefore all about the LABEL — what it
 * is called, what belongs under it, and what it looks like on a tile.
 */
export interface Category {
  _id: string;
  tenantId: string;
  /**
   * Always `"product"` on this shape: every read that produces a `Category`
   * goes through `/api/categories`, which filters on the kind server-side.
   * Narrowed rather than left as `CategoryKind` so a screen holding one of
   * these cannot be handed a supplier category by a type that says it might.
   */
  kind: "product";
  name: string;
  /**
   * WHERE THIS CATEGORY'S PRODUCTS POST BY DEFAULT — the middle tier of
   * PCR-009's three-level resolution: the item's own account, then this, then
   * the seeded code.
   *
   * Setting an account per product is correct and unusable at four hundred SKUs;
   * the category is the grouping a shop already maintains, so it is the grouping
   * the ledger reads. All three null is the ordinary case and posts exactly
   * where the system did before the tier existed.
   */
  salesAccountId: string | null;
  cogsAccountId: string | null;
  inventoryAccountId: string | null;
  /** The sub akun under `salesAccountId` / `cogsAccountId` — required once that account has active ones. */
  salesSubAccountId?: string | null;
  cogsSubAccountId?: string | null;
  /**
   * HOW MANY LIVE PRODUCTS ARE FILED UNDER IT — present only when the read
   * asked for it (`withProductCount`), which the till's pill row does and
   * nothing else (28 September 2026).
   *
   * ACTIVE products, not merely undeleted: it exists to RANK, and a category
   * whose stock has all been retired has nothing to sell.
   */
  productCount?: number;
  /**
   * The category this one sits under, or `null` for a top-level category.
   *
   * THE TREE IS EXACTLY TWO DEEP. A category with a `parentId` cannot itself
   * be a parent — the API refuses it — so `parent.parent` is a shape that does
   * not exist and nothing needs to recurse.
   */
  parentId: string | null;
  /**
   * The parent, resolved by the API so a list does not need one request per row.
   *
   * A SIBLING OF `parentId` RATHER THAN A POPULATED VERSION OF IT: the id stays
   * an id, so code that only asks "is this a sub-category" reads one scalar,
   * and code that prints the trail reads `parent.name`. `null` whenever
   * `parentId` is.
   */
  parent: { _id: string; name: string } | null;
  /**
   * A sentence or two saying what belongs under this label — a hint for
   * whoever is filing a product, not marketing copy.
   *
   * PLAIN TEXT, unlike a product's description, which is sanitised HTML. Render
   * it as text; never as `dangerouslySetInnerHTML`.
   */
  description: string | null;
  /**
   * The one picture that represents the label — a category tile, a POS group
   * button, a storefront strip.
   *
   * ONE IMAGE, NOT A GALLERY: a category is a label, not the thing being
   * photographed nine ways. Always an image; the API refuses a video here,
   * because there is no second item to fall back to.
   *
   * `thumbUrl` and `mediumUrl` are null on assets stored before those
   * derivatives existed, so read it as `thumbUrl ?? url`.
   */
  image: MediaAsset | null;
  /**
   * Whether the label is still offered for new products.
   *
   * ORTHOGONAL TO `deletedAt`: a retired category keeps everything filed under
   * it and can be reinstated, where a deleted one is gone from ordinary reads.
   * Both exist because a category cannot be deleted while a live product is
   * filed under it — retiring the label is what people mean when a shop stops
   * stocking a line.
   */
  isActive: boolean;
  /** Soft-delete marker; non-null means deleted (restorable), null means live. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * The two words `?parentId=` accepts alongside an actual category id.
 *
 * Words rather than empty values, because an empty query parameter is `""` on
 * one client and dropped on another, and dropped already means something else
 * here (both levels).
 */
export const TOP_LEVEL_ONLY = "none";
export const SUB_LEVEL_ONLY = "sub";

/** Query parameters accepted by GET /api/categories. All optional. */
export interface CategoryListQuery {
  page?: number;
  limit?: number;
  /**
   * Adds `productCount` to each row. Opt-in: it costs an aggregation over the
   * products collection, and most readers want a name and an id.
   */
  withProductCount?: boolean;
  /**
   * Product only, and the API refuses anything else on this resource. Kept
   * because the field predates the second kind and clients were already sending
   * it; there is nothing to vary here — supplier categories have their own
   * query type below.
   */
  kind?: "product";
  /**
   * One parent's children (an id), only top-level categories
   * (`TOP_LEVEL_ONLY`), only sub-categories (`SUB_LEVEL_ONLY`), or — omitted —
   * both levels, which is what the category screen opens on.
   */
  parentId?: string;
  /** Free-text over the name. */
  search?: string;
  /** Retired state. Omit for both — the API applies no default, unlike `includeDeleted`. */
  isActive?: boolean;
  /** Include soft-deleted categories (default false on the backend). */
  includeDeleted?: boolean;
  /**
   * Which ordering to page through. A NAME, not a field plus a direction — the
   * API accepts a closed list. Omitted means `newest`, its own default.
   */
  sort?: CategorySort;
}

/** The orderings `GET /api/categories` accepts — CATEGORY_SORTS in the model. */
export type CategorySort = "newest" | "oldest" | "nameAsc" | "nameDesc";

/** Body of POST /api/categories. `kind` defaults to "product" server-side. */
export interface CreateCategoryInput {
  name: string;
  /** Product only — the API 400s on any other kind. See CategoryKind. */
  kind?: "product";
  /**
   * Files this category under another. The parent must itself be top-level —
   * the API refuses a three-level tree with a 400 naming the field.
   */
  parentId?: string | null;
  /**
   * The posting defaults for everything filed under this category. Each must be
   * of its own type — income / expense / asset — or the API answers 400 naming
   * the field. Null clears one back to the seeded default.
   */
  salesAccountId?: string | null;
  salesSubAccountId?: string | null;
  cogsAccountId?: string | null;
  cogsSubAccountId?: string | null;
  inventoryAccountId?: string | null;
  /** `""` is accepted and stored as null. */
  description?: string | null;
  /**
   * The asset `POST /api/media/upload` returned, HANDED BACK WHOLE — `token`
   * included. The API refuses an asset without it: everything else in the
   * object passed through this browser and is therefore client-controlled by
   * the time it arrives.
   */
  image?: MediaAsset | null;
  /** Defaults to true server-side; a category is made because it is wanted. */
  isActive?: boolean;
}

/**
 * Body of PATCH /api/categories/:id. Every field is independent, and the
 * backend rejects an empty body — so at least one must be present.
 *
 * Send only what MOVED. A patch that resends an unchanged `image` is a round
 * trip away from losing it, because the API deletes the bytes an update drops.
 */
export interface UpdateCategoryInput {
  name?: string;
  /** A new id moves it; `null` promotes it back to the top level. */
  parentId?: string | null;
  /** Posting defaults — see CreateCategoryInput. `null` clears one. */
  salesAccountId?: string | null;
  salesSubAccountId?: string | null;
  cogsAccountId?: string | null;
  cogsSubAccountId?: string | null;
  inventoryAccountId?: string | null;
  /** `""` and `null` both clear it. */
  description?: string | null;
  /** A new asset replaces the picture; `null` removes it. */
  image?: MediaAsset | null;
  isActive?: boolean;
}

/**
 * A supplier category — the label a VENDOR is grouped by, from
 * `/api/supplier-categories`.
 *
 * A NAME AND A SWITCH. It shares the backend's `categories` collection with
 * product categories (told apart by `kind`), and it is deliberately NOT the
 * `Category` shape with fields omitted: this kind has no parent, no
 * description and no picture, and the API neither returns nor accepts them.
 * A separate interface is what stops a screen from reaching for
 * `category.image` and getting `undefined` at runtime from a type that
 * promised `MediaAsset | null`.
 */
export interface SupplierCategory {
  _id: string;
  tenantId: string;
  /** Always `"supplier"` here — the resource filters on it server-side. */
  kind: "supplier";
  name: string;
  /**
   * Whether the label is still offered when grouping a vendor.
   *
   * ORTHOGONAL TO `deletedAt`, the same split product categories make: a
   * retired label keeps everything already grouped under it and can be
   * reinstated, where a deleted one is gone from ordinary reads.
   */
  isActive: boolean;
  /** Soft-delete marker; non-null means deleted (restorable), null means live. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Query parameters accepted by GET /api/supplier-categories. All optional.
 *
 * NO `parentId` AND NO `kind`. There is no tree to filter on, and the kind is
 * what the resource IS — a parameter with one legal value is a control
 * pretending to be a choice.
 */
export interface SupplierCategoryListQuery {
  page?: number;
  limit?: number;
  /** Free-text over the name. */
  search?: string;
  /** Retired state. Omit for both — the API applies no default, unlike `includeDeleted`. */
  isActive?: boolean;
  /** Include soft-deleted categories (default false on the backend). */
  includeDeleted?: boolean;
  /** Which ordering to page through. Omitted means `newest`, the API's default. */
  sort?: CategorySort;
}

/**
 * Body of POST /api/supplier-categories.
 *
 * `name` is the whole form. `kind` is NOT accepted by the API here — unlike the
 * product resource, which still takes it for backwards compatibility — so it is
 * absent from this type rather than optional.
 */
export interface CreateSupplierCategoryInput {
  name: string;
  /** Defaults to true server-side; a category is made because it is wanted. */
  isActive?: boolean;
}

/**
 * Body of PATCH /api/supplier-categories/:id. Both fields are independent, and
 * the backend rejects an empty body — so at least one must be present.
 */
export interface UpdateSupplierCategoryInput {
  name?: string;
  isActive?: boolean;
}

/**
 * A customer, as returned by GET /api/customers. A person a tenant does business
 * with (pet owner, buyer, client).
 *
 * `email` is unique PER TENANT (never globally) and optional — a walk-in may be
 * recorded with just a name. `deletedAt` is the soft-delete axis (removed,
 * restorable). `createdBy` and `sv` are server-owned audit/versioning fields the
 * UI does not edit; they are omitted here rather than typed loosely — add them
 * when a screen needs them. Mirrors the Branch shape — including `isActive`
 * now (2 October 2026): a customer can be switched off without being deleted,
 * the same orthogonal pair a branch has.
 */
/** Perorangan or Perusahaan — a closed enum, unlike the tenant's own Kategori. */
export type CustomerKind = "individual" | "company";

/**
 * Which automatic messages a customer agreed to.
 *
 * ⚠️ NOTHING SENDS ANY OF THEM YET, the same state Pengaturan › Notifikasi is
 * in. Stored now because consent has to be true from the day it was given.
 */
export interface CustomerNotifications {
  bookingReminder: boolean;
  membershipRenewal: boolean;
  promo: boolean;
}

/** `customers.addressDetail` — see the backend's `addressDetailSchema`. */
export interface CustomerAddressDetail {
  street: string;
  district: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  /** ISO-3166 alpha-2, `ID` by default. */
  country: string;
  recipientName: string | null;
  recipientPhone: string | null;
}

/** What a form sends — every part but the street may be blank. */
export interface CustomerAddressDetailInput {
  street: string;
  district?: string | null;
  city?: string | null;
  province?: string | null;
  postalCode?: string | null;
  country?: string | null;
  recipientName?: string | null;
  recipientPhone?: string | null;
}

export interface Customer {
  _id: string;
  tenantId: string;
  /**
   * The customer's own number — "CUST-0001", allocated by the server when the
   * record is created (27 September 2026). Never sent by a client: whatever a
   * form put here is overwritten.
   *
   * `null` on customers registered before the series existed, until
   * `seeds/backfillCustomerCodes.js` has been run — the screens show a dash for
   * those rather than inventing a number the shop never printed.
   */
  code: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  /**
   * The address in parts (27 Dec 2026, SPEK C1) — `null`/absent for a customer
   * with one line only. When written, the server rebuilds `address` from it.
   */
  addressDetail?: CustomerAddressDetail | null;
  /** Perorangan or Perusahaan. Every customer has one; it defaults to individual. */
  kind: CustomerKind;
  /**
   * The tenant's own category, from Pengaturan › Tipe pelanggan — the id to
   * PATCH with, and the name to print, side by side.
   *
   * A CATEGORY THE TENANT HAS RETIRED still reads back with its name: the label
   * still describes this customer, only new filings under it are refused.
   */
  customerTypeId: string | null;
  customerTypeName: string | null;
  /** NPWP and the contact person — shown by the form for a company only. */
  taxId: string | null;
  picName: string | null;
  /** What the shop needs to remember. Read at the till and on a booking card. */
  notes: string | null;
  /**
   * Free-form labels (26 October 2026) — `pelanggan-lama`, `reseller`. Stored
   * normalised (trim, lowercase, spaces → hyphens, deduped; the pet tag limits)
   * and always present, `[]` when none. A LABEL ONLY: shown on the profile, not
   * filtered on, not carried into the list, the booking card or the till.
   */
  tags: string[];
  /**
   * ⚠️ ABSENT ON A CUSTOMER WRITTEN BEFORE THE FIELD — the API reads with
   * `.lean()`, which skips the schema defaults behind it, exactly as `location`
   * below is absent for its own reason. Never read a flag off this directly;
   * `customerNotifications()` resolves it against the model's defaults.
   */
  notifications?: CustomerNotifications;
  /**
   * The address's coordinates (17 September 2026) — what a service priced by
   * Zona is quoted from, measured to the transaction's branch. `{lat: null,
   * lng: null}` = no pin. Absent on a customer read before the field existed.
   */
  location?: GeoLocation;
  /**
   * Whether this customer appears in another module's picker (POS, booking,
   * the sales invoice form) — orthogonal to `deletedAt`, the same pair
   * `Branch.isActive` is (2 October 2026).
   *
   * ⚠️ ABSENT ON A CUSTOMER WRITTEN BEFORE THE FIELD EXISTED, same reason as
   * `notifications` above. Never compare this directly — `isCustomerActive()`
   * in `CustomerStatusBadge.tsx` is the one place that resolves it, and absent
   * reads as active.
   */
  isActive?: boolean;
  /** Soft-delete marker; non-null means deleted (restorable), null means live. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Query parameters accepted by GET /api/customers. All optional. */
export interface CustomerListQuery {
  page?: number;
  limit?: number;
  /** The toolbar's Kategori and Jenis — narrowed on the server, never here. */
  customerTypeId?: string;
  kind?: CustomerKind;
  /** Free-text over name / email / phone. */
  search?: string;
  /** Include soft-deleted customers (default false on the backend). */
  includeDeleted?: boolean;
  /**
   * Omitted = don't filter ("Semua status"); `true`/`false` narrow to
   * active-only or inactive-only. Every cross-module picker sends `true`.
   */
  isActive?: boolean;
  /**
   * ISO datetime. Only ever arrives via the Ringkasan tab's "Pelanggan baru"
   * card — its "Lihat semua" carries the exact cutoff the card was measured
   * from (2 October 2026). No toolbar control sets this; there is no
   * "registered since" filter of the register's own.
   */
  createdSince?: string;
  /**
   * A name from the server's closed `CUSTOMER_SORTS` — never a field. Omitted
   * means `newest`, which is what the API defaults to anyway.
   */
  sort?: CustomerSort;
}

/**
 * The orderings GET /api/customers accepts — the server's `CUSTOMER_SORTS`
 * (BO header sorting, 20 October 2026). Kode sorts by `code`, Pelanggan by
 * `name`, Bergabung by `createdAt` (`newest` / `oldest`). Every key is stored
 * and indexed.
 */
export type CustomerSort =
  "newest" | "oldest" | "codeAsc" | "codeDesc" | "nameAsc" | "nameDesc";

/**
 * What GET /api/customers/stats answers — the numbers on the Pelanggan header's
 * tiles (27 September 2026).
 *
 * THE WINDOW COMES BACK WITH THE ANSWER. Both figures are measured over a number
 * of days the caller may change, so a tile that drew "30 hari terakhir" from a
 * constant could caption a 60-day figure. It says which window it used.
 */
export interface CustomerStats {
  /** Live customers on the books, ignoring whatever the list is filtered by. */
  total: number;
  /**
   * Arrivals in the window, and in the window of the same length before it —
   * what the Ringkasan tab's "vs periode lalu" is measured against.
   */
  newCustomers: { days: number; count: number; previousCount: number };
  /**
   * What the register did inside the window: who bought, how much of it came
   * back, and what they spent.
   *
   * THE SHARES ARE NULL ON AN EMPTY REGISTER, and `averageSpend` is null when
   * nobody bought anything — 0 of 0 is a question with no answer, not 0% and not
   * Rp 0.
   *
   * `revenue` and `averageSpend` are decimal STRINGS, like every other amount
   * from this API: they never pass through a float, and the average is divided
   * on the server so it cannot disagree with the two figures it came from.
   */
  activeCustomers: {
    days: number;
    count: number;
    share: number | null;
    revenue: string;
    averageSpend: string | null;
    /** Customers with a second settled sale inside the window. */
    repeatCount: number;
    /** Those as a share of the whole register, not of the active customers. */
    repeatShare: number | null;
  };
}

/** One row of GET /api/customers/dormant — a customer worth ringing. */
export interface DormantCustomer {
  _id: string;
  name: string;
  phone: string | null;
  email: string | null;
  createdAt: string;
  /** Their last settled sale. ABSENT when they have never bought anything. */
  lastVisitAt?: string | null;
  /**
   * Counted by the server, from the clock that set the cutoff — measured from
   * the last visit, or from the day they were registered when there is none.
   */
  daysSinceLastVisit: number;
}

/**
 * What GET /api/customers/dormant answers, window included.
 *
 * `pagination` JOINED `days`/`items` (2 October 2026) — the Ringkasan panel
 * still asks for its own capped page and ignores the field; the "Lihat
 * semua" page is the caller that reads it.
 */
export interface DormantCustomerList {
  days: number;
  items: DormantCustomer[];
  pagination: PageResult<never>["pagination"];
}

/**
 * What a Riwayat row is about: a service kelompok, or one of the three kinds the
 * history adds itself — a sale's products, a membership, a back-office invoice.
 * `service` is a service with no kelompok set.
 */
export type CustomerHistoryKind =
  ServiceKind | "service" | "product" | "membership" | "invoice";

/** Where a Riwayat row was written: the till, or the invoice book. */
export type CustomerHistorySource = "pos" | "invoice";

/** A name the server joined in, by id. `name` is null when the record is gone. */
export interface NamedRef {
  id: string;
  name: string | null;
}

/**
 * One row of GET /api/customers/history (25 October 2026) — one service done
 * for one animal, one sale's products, or one invoice typed in the back office.
 */
export interface CustomerHistoryRow {
  id: string;
  date: string;
  source: CustomerHistorySource;
  kind: CustomerHistoryKind;
  /** The till transaction's id, or the invoice's. */
  documentId: string;
  documentNumber: string | null;
  /** The line's name, or "Faktur INV-…" for an invoice. */
  activity: string;
  /** How many more product lines the row folds in — "+2 lainnya". */
  otherLines: number;
  customer: NamedRef | null;
  pet: NamedRef | null;
  branch: NamedRef | null;
  warehouse: NamedRef | null;
  amount: string;
}

/** Orderings GET /api/customers/history accepts — the server's `HISTORY_SORTS`. */
export type CustomerHistorySort =
  "dateDesc" | "dateAsc" | "amountDesc" | "amountAsc";

/** Query for GET /api/customers/history. Dates are `yyyy-mm-dd`. */
export interface CustomerHistoryQuery {
  dateFrom?: string;
  dateTo?: string;
  kind?: CustomerHistoryKind;
  source?: CustomerHistorySource;
  customerId?: string;
  search?: string;
  /** Omitted means `dateDesc`. */
  sort?: CustomerHistorySort;
  page?: number;
  limit?: number;
}

/**
 * Body of POST /api/customers. Only `name` is required; `tenantId` and
 * `createdBy` are derived from the session, never sent from here. The nullable
 * fields accept `null` to leave them unset.
 */
export interface CreateCustomerInput {
  name: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  /** `null` clears the parts; when sent, the server rebuilds `address`. */
  addressDetail?: CustomerAddressDetailInput | null;
  location?: GeoLocationInput | null;
  kind?: CustomerKind;
  customerTypeId?: string | null;
  taxId?: string | null;
  picName?: string | null;
  notes?: string | null;
  /** Normalised by the server too. `[]` clears them. */
  tags?: string[];
  /** Partial: a form that flips one switch may send one key. */
  notifications?: Partial<CustomerNotifications>;
  /** Defaults to `true` on the server when omitted. */
  isActive?: boolean;
}

/**
 * Body of PATCH /api/customers/:id — every field optional, but the backend
 * rejects an empty body (send only what changed, at least one field). A field
 * set to `null`/"" clears it.
 */
export interface UpdateCustomerInput {
  name?: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  /** `null` clears the parts; when sent, the server rebuilds `address`. */
  addressDetail?: CustomerAddressDetailInput | null;
  location?: GeoLocationInput | null;
  kind?: CustomerKind;
  customerTypeId?: string | null;
  taxId?: string | null;
  picName?: string | null;
  notes?: string | null;
  /** Normalised by the server too. `[]` clears them. */
  tags?: string[];
  notifications?: Partial<CustomerNotifications>;
  isActive?: boolean;
}

/* ------------------------------------------------------------------- POS */

/** Open, or closed. Two values and no third — see posShift.model.js. */
export type PosShiftStatus = "open" | "closed";

/**
 * A cashier's session at one till.
 *
 * The closing four are null together while the shift is open: a half-closed
 * shift is not a state the model can hold. Every money field is a decimal
 * STRING.
 */
export interface PosShift {
  _id: string;
  tenantId: string;
  branchId: string;
  warehouseId: string;
  shiftNumber: string;
  cashierUserId: string;
  openedAt: string;
  openingCash: string;
  closedAt: string | null;
  countedCash: string | null;
  /** Opening float plus the shift's own cash takings. Computed by the server. */
  expectedCash: string | null;
  /** countedCash − expectedCash. Positive is a surplus. */
  difference: string | null;
  /** Non-cash methods counted at closing: expected, counted and the gap. */
  channelCounts?: Array<{
    channelId: string;
    channelType: string | null;
    channelName: string | null;
    expected: string;
    counted: string | null;
    difference: string | null;
  }>;
  closingNotes: string | null;
  status: PosShiftStatus;
  createdAt: string;
  updatedAt: string;
}

/**
 * A row of GET /pos/shifts — the shift plus the two names a list across
 * cashiers and branches needs. Null when the branch or user is gone.
 */
export interface PosShiftListItem extends PosShift {
  branchName: string | null;
  cashierName: string | null;
}

/** One channel's takings during a shift. `net` is amount minus change given. */
export interface PosPaymentBreakdownRow {
  channelId: string;
  channelType: PaymentChannelType;
  channelName: string;
  count: number;
  amount: string;
  change: string;
  net: string;
  /** What went back out through this channel as returns, and what is left. */
  refunded?: string;
  netAfterRefunds?: string;
}

/**
 * The X-Report (FR-9). Read-only and repeatable — running it commits to nothing.
 *
 * `expectedCash` counts ONLY cash: a transfer settles into a bank account, and
 * counting it would make the drawer look flush and the cashier look short.
 */
export interface PosXReport {
  shift: PosShift;
  /**
   * Tills still holding this cashier's sales rung up offline and not sent yet
   * — not in the figures below (POS offline mode, 19 October 2026). As each
   * device last reported; absent from an older server.
   */
  offlinePending?: Array<{
    deviceId: string;
    code: string;
    name: string | null;
    count: number;
    lastSeenAt: string | null;
  }>;
  transactionCount: number;
  breakdown: PosPaymentBreakdownRow[];
  /**
   * This shift's cash refunds, shown on their own line rather than only netted
   * away — a figure with no explanation behind it is one nobody trusts.
   */
  refunds: {
    count: number;
    cashRefunds: string;
    /** Every return of the shift, however it was refunded (9 October 2026). */
    returnCount?: number;
    total?: string;
    /** The part that moved no money — a lowered bill or credit kept for later. */
    nonCash?: string;
  };
  /**
   * Uang muka pesanan taken this shift (Pesanan, 3 December 2026). Money in the
   * drawer and inside `takings` / the channel rows, but NOT a sale — `netSales`
   * already leaves it out. Absent from an older server.
   */
  orderDeposits?: { count: number; total: string };
  /**
   * Pakai poin this shift (Loyalti B2) — already off the sales above like any
   * discount; shown so the points' cost can be read. Absent from an older server.
   */
  pointsDiscount?: { count: number; points: number; total: string };
  totals: {
    takings: string;
    /** Gross sales less every return — the headline figure on a till report. */
    netSales?: string;
    /** NET of this shift's cash refunds. */
    cashTakings: string;
    expectedCash: string;
  };
}

/** What a cart line is. A service consumes no stock and posts no HPP. */
/**
 * `membership` JOINED THE LIST ON 29 SEPTEMBER 2026 — a package sold as a line
 * of its own. It holds no stock, earns no groomer commission, has its own
 * revenue account, and is the only line whose completion CREATES something the
 * customer keeps: a card, minted when the sale is paid.
 */
export type PosItemKind = "product" | "service" | "membership";

/** How a discount was expressed. Both are stored — see PosDiscount. */
export type PosDiscountMode = "percent" | "amount";

/**
 * A discount at either level.
 *
 * `resolvedAmount` IS THE AUTHORITY — `mode` and `value` record what was typed.
 * FR-4: changing a line's quantity after a nominal discount does not rescale it.
 *
 * `approvedBy` is set only when the discount exceeded the cashier's limit. Null
 * means it was within limit, not that nobody approved it.
 */
export interface PosDiscount {
  mode: PosDiscountMode;
  value: string;
  resolvedAmount: string;
  approvedBy: string | null;
  /**
   * WHERE THIS DISCOUNT CAME FROM (29 September 2026).
   *
   *   manual     — somebody typed it.
   *   membership — a benefit on the animal's card was applied. The amount was
   *                priced by the server from the card's frozen plan; the cashier
   *                chose only WHETHER to apply it.
   *
   * A `membership` discount is NOT EDITABLE on the line and does not consume the
   * cashier's approval ceiling: it is not their discretion, it is an entitlement
   * the customer already bought. To change it, remove it and re-apply.
   *
   * Optional only because older fixtures lack it; absent means `manual`.
   *
   * `promo` (Promo V1, 8 November 2026): a "harga coret" promo contributed and
   * no card did — the promo's part is `PosItem.promoDiscount`. `voucher` is
   * reserved for a later promo type.
   */
  source?: "manual" | "membership" | "promo" | "voucher";
  membershipId?: string | null;
  benefitId?: string | null;
  /** Frozen onto the line so a reprinted receipt can name it without a lookup. */
  benefitLabel?: string | null;
  /** Promosi V1 (contract §6.4): a package of the SAME cart paid for it. */
  packageRef?: string | null;
  optionId?: string | null;
  /** Quota uses spent (>1 only for a free item on qty > 1). */
  units?: number | null;
  visitFee?: "free" | "zone" | null;
  /** True on a visit-fee line waived by a member pick — derived, not picked. */
  visitFeeWaiver?: boolean;
}

/**
 * WHICH CARD, WHICH BENEFIT, WHICH OPTION — never an amount (contract §6.3).
 *
 * A real card is named by `membershipId`; a package bought in this same cart
 * by `packageRef` (its virtual card's id changes on every quote).
 */
export interface PosBenefitPick {
  membershipId?: string | null;
  packageRef?: string | null;
  benefitId: string;
  optionId?: string | null;
}

/** One line in the basket. `name` and `unitPrice` are snapshots. */
export interface PosItem {
  kind: PosItemKind;
  refId: string;
  name: string;
  sku: string | null;
  qty: string;
  unitPrice: string;
  /**
   * WHAT THE CATALOGUE SAID, when the cashier typed something else
   * (28 September 2026). Null on every ordinary line, which is nearly all of
   * them — its presence IS the flag that this line was re-priced.
   *
   * It cannot be looked up later: a shelf price moves, so the figure has to be
   * frozen at the moment of sale for the question "sold below list?" to stay
   * answerable. Optional only because older fixtures lack it.
   */
  listPrice?: string | null;
  /**
   * `qty × unitPrice`, GROSS — before this line's own discount.
   *
   * Read, never recomputed. Multiplying qty by price here would round
   * differently from the server's minor-unit arithmetic on a fractional quantity
   * or a 7,5% discount, and the basket would then disagree with the receipt.
   */
  lineTotal: string;
  discount: PosDiscount | null;
  /**
   * HOW MUCH OF `discount` IS THE BOOKING'S "DISKON SELURUH BOOKING" — a PART of
   * it, never beside it (15 September 2026). The till shows `discount` less this
   * on the line and this under the booking, and sends the line's own part back.
   * Optional only because older fixtures lack it.
   */
  bookingDiscount?: string | null;
  /**
   * HOW MUCH OF `discount` A MEMBERSHIP BENEFIT PAID FOR — a PART of it, never
   * beside it, exactly like `bookingDiscount` above (29 September 2026). A line
   * may carry a benefit AND a discount the cashier typed on top of it.
   */
  membershipDiscount?: string | null;
  /** The card this line minted, once the sale is paid. Membership lines only. */
  membershipId?: string | null;
  /**
   * PROMOSI V1 (contract §6.4) — the line's current member pick in the shape a
   * write sends back. Null when none, and on a visit-fee waiver line.
   */
  benefit?: PosBenefitPick | null;
  /**
   * PROMO V1 — HOW MUCH OF `discount` A PROMO PAID FOR, a PART of it like
   * `membershipDiscount`. Null when no promo applies.
   */
  promoDiscount?: string | null;
  /** The promo(s) behind `promoDiscount`, as the server froze them. */
  promos?: LinePromo[];
  /**
   * THE CASHIER'S EXPLICIT PROMO CHOICE — null = automatic (the server applies
   * the best promo itself), `[]` = "Tanpa potongan". Re-sent as `promoIds`.
   */
  promoPick?: string[] | null;
  /** The line bills a booking. */
  fromBooking?: boolean;
  /** The booking's agreed pick — main line only. "Sesuai booking" when it equals `benefit`. */
  plannedBenefit?: {
    membershipId: string;
    benefitId: string;
    optionId: string | null;
  } | null;
  /** A booking add-on agreed "Tanpa member" — the till does not auto-apply it. */
  plannedNoBenefit?: boolean;
  /**
   * The line's booking's "Benefit yang akan diberikan" — read live from the
   * booking. A reminder for the cashier; it applies nothing. `[]` off a booking.
   */
  bookingPlannedExtras?: PlannedExtra[];
  /** Package line: when cover starts (null = when paid). */
  membershipStartDate?: string | null;
  /** Package line: the referral code collected at the till. */
  referralCode?: string | null;
  /** Package line: the client's id for it, so same-cart lines can spend it. */
  packageRef?: string | null;
  /** Package line: the card it renews. */
  renewFromId?: string | null;
  hppAtTime: string | null;
  /**
   * THE BOOKING BEHIND THIS LINE — and since one booking is one animal and one
   * main service, it points at exactly that pair. The main service and its
   * add-ons share it, which is what the basket groups on.
   */
  bookingId: string | null;
  /** Set only on a home-grooming trip's fee line (11 October 2026). */
  homeTripId?: string | null;
  /**
   * THE MAIN SERVICE THIS LINE HANGS OFF — a CATALOGUE service id, matched
   * against another line's `refId`.
   *
   * Null on a main service, on every retail line, and on an add-on sold on its
   * own at the till. Set on an add-on pulled in with its parent, so the basket
   * can draw "Extra Handling" underneath the bath instead of as a third thing
   * the customer bought.
   *
   * ⚠️ NOT A LINE ID. A cart line has no stable identity — the server rebuilds
   * every line from the payload on each write — so the link is by service, and
   * a booking holds at most one row per (animal, service). Match on
   * `bookingId` + `petId` + this, never on this alone.
   */
  parentServiceId: string | null;
  /**
   * SET ONLY ON A HOME-VISIT FEE LINE (11 October 2026), resolved on read from
   * the booking. It still bills as an add-on of the grooming (`parentServiceId`
   * stays), but the till draws it as a row of its own — it pays for the
   * journey, not for something done to the animal.
   */
  visitFee?: PosItemVisitFee | null;
  /**
   * The trip this line's booking rides — set on a house call's grooming lines
   * (11 October 2026), so taking the last of them off takes the trip's line too.
   */
  bookingTripId?: string | null;
  /** What a walk-in service was priced on beyond the pet (17 September 2026). */
  variantChoices?: VariantChoiceSnapshot[];
  /**
   * THE LOT THE CASHIER CHOSE (8 October 2026) and its label, frozen beside it.
   * Null on nearly every line — FEFO decides when nobody named one.
   */
  lots?: PosLineLot[];
  /** Free text on THIS line, not the transaction's note. */
  note?: string | null;
  zone?: ZoneSnapshot | null;
  /**
   * THE JOURNEY THIS LINE IS (24 September 2026) — which way the van is going
   * and the two doors it drives between.
   *
   * Set only on an antar-jemput line rung up at the counter. Null on every
   * other line, and on a ride PULLED from the diary: that one carries its
   * booking's own ends and is never re-asked.
   *
   * ⚠️ AN ADD-ON ON A RIDE CARRIES A COPY of its main line's, because the
   * server keys a line's draft booking by the direction too — a pickup and a
   * delivery off one service for one animal are two bookings.
   */
  trip?: PosItemTrip | null;
  /**
   * The bookings this ride serves — a grooming the van is fetching for. Empty
   * on everything else, and the multiplier of a `per_pet` fare.
   */
  linkedBookingIds?: string[];
  petId: string | null;
  /**
   * EVERY ANIMAL IN THE VAN — on an antar-jemput line rung up at the counter,
   * and nothing else. Such a line has `petId: null`, exactly as the booking it
   * raises keeps its animals in `passengerPets`.
   */
  passengerPetIds?: string[];
  petName: string | null;
  groomerName: string | null;
  /**
   * Where this line's booking stands, resolved on read (FR-3).
   *
   * A service line for a named animal owns a DRAFT booking, and the basket may
   * only change it while it IS a draft — once the animal has checked in or the
   * groomer has started, the line is work already underway and the server
   * refuses to touch it. This is what lets the till grey the control out rather
   * than let a cashier press it and be told no.
   *
   * Null on every retail line.
   */
  bookingStatus: BookingStatus | null;
  /**
   * Whether THIS basket raised the booking, or merely pulled it in.
   *
   * The difference decides what the till may do. A booking the basket RAISED is
   * its own document — removing the line deletes it, so once the animal has
   * checked in that is refused. A booking it PULLED belongs to an appointment
   * somebody made; removing the line only releases the claim, which is always
   * safe and is how a mis-pull is undone.
   */
  bookingOwned: boolean;
  /** The booking's number, or null while it is still a draft. */
  bookingNumber: string | null;
}

/** An ADDITIVE charge — ongkos kirim, packaging (FR-5). Never negative. */
export interface PosCharge {
  label: string;
  amount: string;
}

/** One settlement. Channel type and name are snapshotted beside the id. */
export interface PosPayment {
  channelId: string;
  channelType: PaymentChannelType;
  channelName: string;
  amount: string;
  change: string | null;
  reference: string | null;
  /**
   * The numbered cash transaction this line became (BKM/BBM…) — "POS hanya
   * channel". Absent on a settlement recorded before that existed, and on a
   * store-credit line, which moves no money.
   */
  cashTransactionId?: string | null;
}

/** Every figure, computed once when the basket settles. Null until then. */
export interface PosTotals {
  subtotal: string;
  itemDiscount: string;
  /** The basket discount — the points spent included (`pointsDiscount`). */
  cartDiscount: string;
  /** Loyalti B2 — how much of `cartDiscount` was paid with points. */
  pointsDiscount?: string;
  otherCharges: string;
  dpp: string;
  tax: string;
  grandTotal: string;
  /**
   * How much of `grandTotal` walked out unpaid, as a receivable (FR-7).
   *
   * "0.0000" on an ordinary sale, which is almost all of them. Frozen with the
   * rest, because the receipt prints it — and it must keep saying what it said
   * on the day even after the debt is settled.
   */
  credit: string;
}

/**
 * The live figures a till shows while a basket is being built (FR-2).
 *
 * A SEPARATE TYPE FROM `PosTotals`, not an optional-fields version of it,
 * because they are different kinds of fact: this is derived and changes with
 * every tap, `PosTotals` is a record frozen at payment.
 */
export interface PosRunningTotals {
  subtotal: string;
  itemDiscount: string;
  /**
   * Σ the lines' `membershipDiscount`, visit-fee waivers included — "Potongan
   * membership" (contract §6.4). A part of `itemDiscount`, never beside it.
   */
  membershipDiscount?: string;
  /** Promo V1 — Σ the lines' `promoDiscount`, when the server sends it. */
  promoDiscount?: string;
  cartDiscount: string;
  /** Loyalti B2 — "Pakai poin", off the bill after every other discount. */
  pointsDiscount?: string;
  otherCharges: string;
  /** What is owed BEFORE tax is separated out. Not what a payment must cover. */
  net: string;
  /**
   * The tax on this basket — inside `net` when prices include it, on top of it
   * when they do not. `taxAdded` is which.
   *
   * OPTIONAL because the server omits the whole group rather than guessing when
   * it cannot read the shop's tax rule. Absent means "fall back to `net`", which
   * is exact for the inclusive default and merely incomplete for the other.
   */
  tax?: string;
  /**
   * WHAT A PAYMENT HAS TO COVER, and the field the till must total against.
   *
   * Equal to `net` for a tax-inclusive shop, which is why nothing noticed its
   * absence for so long. For an exclusive-tax shop it is `net` PLUS the tax, and
   * a screen totalling against `net` there refuses every payment the cashier can
   * possibly enter.
   */
  payable?: string;
  /** The rate as a percentage, for the "PPN 11%" label. */
  taxRate?: number;
  /**
   * True when the tax is charged ON TOP of the prices.
   *
   * THE FLAG A SCREEN NEEDS, not `tax > 0`. An inclusive shop has real tax that
   * is already inside every price shown; adding it again overstates the bill by
   * the whole tax.
   */
  taxAdded?: boolean;
}

/**
 * Where a basket stands.
 *
 * `active` is the one on the cashier's screen right now — NOT parked, and not in
 * Keranjang Tersimpan. `held` is one somebody deliberately put aside. Every cart
 * used to be born `held`, which made parking the default rather than a decision.
 *
 * `open` is the Hotel module's open bill, carried with no UI. There is no
 * `cancelled`: an unpaid cart is deleted, a paid one is voided.
 */
/** `ordered` (3 December 2026): the basket became a Pesanan — its money is a deposit, not a sale. */
export type PosTransactionStatus =
  | "active"
  | "held"
  | "open"
  | "paid"
  | "void"
  | "ordered";

/**
 * A basket at the till.
 *
 * THE SHAPE IS A LIFECYCLE, not a completed sale — which is why almost
 * everything is nullable. `transactionNumber` is null until payment, because the
 * counter is not reversible and parked carts would burn the series.
 */
export interface PosTransaction {
  /**
   * TRIPS OF THE BOOKINGS ON THIS BASKET STILL OWED (11 October 2026) — a fee
   * nobody has billed and no line here carries. The till offers to add it.
   */
  owedTrips?: {
    tripId: string;
    name: string;
    amount: string;
    discount?: TripFeeDiscount | null;
    petNames: string[];
  }[];
  _id: string;
  tenantId: string;
  branchId: string;
  warehouseId: string;
  shiftId: string;
  transactionNumber: string | null;
  /** The Pesanan this basket became (status `ordered`), when it was short of stock. */
  salesOrderId?: string | null;
  salesOrderNumber?: string | null;
  customerId: string | null;
  /**
   * Who the basket belongs to, named.
   *
   * RESOLVED ON READ rather than snapshotted onto the basket: a cart is
   * short-lived, and a customer renamed between parking and paying should show
   * the new name. Unlike `totals`, this is a label rather than a record of what
   * was agreed.
   *
   * Still present when the customer has since been removed from the list — an id
   * on screen is worse than a name that belongs to a retired record.
   */
  customer: {
    _id: string;
    name: string;
    phone: string | null;
  } | null;
  items: PosItem[];
  cartDiscount: PosDiscount | null;
  /** Loyalti B2 — the points this basket spends. */
  pointsRedeemed?: PosPointsRedeemed | null;
  /**
   * Loyalti B2 — the customer's balance and what this bill may take. Absent
   * when the program is off or there is no customer: the till hides the row.
   */
  loyalty?: PosLoyaltyInfo;
  otherCharges: PosCharge[];
  note: string | null;
  payments: PosPayment[];
  /** The FROZEN record, written at settlement. Null until then. */
  totals: PosTotals | null;
  /**
   * The receivable a credit sale raised (FR-7). Null on every cash sale.
   *
   * Its PRESENCE is the answer to "was this sold on account" — which the void
   * screen needs before it offers a button it will then refuse.
   */
  customerInvoiceId: string | null;
  /**
   * What the basket comes to right now — computed by the server on every read,
   * never stored.
   *
   * NO TAX IN IT: the split is frozen at payment. For the tax-inclusive default
   * `net` is what the customer pays.
   */
  runningTotals: PosRunningTotals;
  status: PosTransactionStatus;
  heldLabel: string | null;
  /**
   * The N in "Keranjang N" — drawn from ONE counter per branch per day, so two
   * cashiers never hold the same number. Null on baskets made before it existed.
   */
  cartNumber?: number | null;
  /**
   * SYNC ONLINE: once parked, the basket shows in Keranjang Tersimpan at every
   * till of the branch. Off, it belongs to the cashier holding it alone.
   */
  syncOnline?: boolean;
  /** Who opened it — tells "mine" from a synced one parked at another till. */
  createdBy?: string | null;
  /** Where it was rung up — "offline" arrived later from a till's queue (19 Oct 2026). */
  source?: "online" | "offline";
  deviceId?: string | null;
  /** Who rang it up — on the transaction list only (19 Oct 2026). */
  cashierName?: string | null;
  /**
   * Set once the sale was corrected from its faktur (17 November 2026).
   * `originalItems` are the lines as the till took them — what the shift
   * report counts, since the shift keeps its original figures. Stored as
   * Mixed, so its money may arrive as `{ $numberDecimal }` rather than a string.
   */
  correction?: {
    count?: number;
    originalItems?: Array<{
      kind: PosItemKind;
      refId: string;
      name: string;
      sku: string | null;
      qty: unknown;
      lineTotal: unknown;
      discount: { resolvedAmount: unknown } | null;
    }>;
  } | null;
  bookingIds: string[];
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Whether a tile can be sold right now. Absent on services and parents. */
export type PosStockState = "ok" | "low" | "out";

/**
 * One tile in the till grid — a product OR a service, flattened to one shape.
 *
 * `stock: null` is NOT the same as `ok`: a service, a parent and a bundle all
 * carry null, because a badge saying "in stock" on a grooming invites the
 * question of how many are left.
 */
/**
 * An add-on a service may be sold with, priced the same way the service is.
 *
 * ⚠️ THE SAME THREE FIELDS `Service` CARRIES, and deliberately the same types —
 * `priceForPet` takes either, so the till and the booking form resolve a price
 * through one function rather than two that can drift.
 */
export interface PosCatalogAddon {
  _id: string;
  name: string;
  price: string | null;
  hasVariants: boolean;
  variantAxes: VariantAxisKey[];
  variants: ServiceVariant[];
}

export interface PosCatalogItem {
  kind: PosItemKind;
  /**
   * PROMO V1 — the "harga coret" tag on the tile, null when none. Online grid
   * only: the offline snapshot carries no promos, and the till hides it there.
   */
  promo?: CatalogPromoTag | null;
  /**
   * ON A MEMBERSHIP TILE ONLY (29 September 2026) — how long the package runs,
   * and how many benefits come with it.
   *
   * The two questions a cashier is asked at the counter: "berapa lama?" and
   * "dapat apa saja?". A tile that could answer neither would send them to
   * another screen in the middle of a sale.
   */
  durationDays?: number | null;
  benefitCount?: number;
  /** Promosi V1 (contract §6.1) — months win over days when set. */
  durationMonths?: number | null;
  /** On a `variant` plan `price` is the lowest variant price: print "mulai". */
  priceFrom?: boolean;
  priceMode?: "fixed" | "variant";
  eligibility?: "all" | "new_customer" | "renewal" | "referral";
  attachTo?: "pet" | "customer";
  /** Pet-option ids; empty = every species. */
  petSpecies?: string[];
  /** Empty = every branch. */
  branchIds?: string[];
  _id: string;
  name: string;
  code: string | null;
  /**
   * What a scanner reads. Null on a service and on anything never scanned in.
   *
   * DRAWN ONLY WHEN A SEARCH MATCHED IT — see PosProductCard. A search looks at
   * five fields while a tile shows two, so a scan used to return a result with
   * nothing on it explaining why.
   */
  barcode: string | null;
  /**
   * The internal lot code that brought this tile back, and null on every tile
   * that arrived any other way.
   *
   * SET BY THE SERVER ONLY FOR A BATCH MATCH AT THIS TILL'S WAREHOUSE. A lot
   * lives at one warehouse, so a code from another branch's shelf resolves to
   * nothing here — which is the point of it, not a limitation.
   *
   * The tile draws it whenever it is present: unlike `barcode`, which is stored
   * on every product and needs a rule about when it explains a match, this field
   * IS the explanation.
   */
  batchCode: string | null;
  /**
   * THE ONE LOT A SCAN NAMED (25 Oct 2026) — only on a scan's result, and only
   * when exactly one lot of this product matched. The till pins it on the line
   * so the sale takes from the carton that was scanned, not from FEFO's pick.
   */
  scannedLot?: {
    batchId: string;
    batchCode: string;
    expiryDate: string | null;
  } | null;
  /**
   * The one photo a tile draws, at the three sizes it may draw it at.
   *
   * RESOLVED BY THE SERVER through `variant's own → its own gallery → its
   * parent's` — the same chain the catalogue screen uses. A variant showing its
   * parent's photo in Inventory and a blank square at the till would read as a
   * bug in the till.
   *
   * Null on a service (there is no field for one) and on anything never
   * photographed. The tile draws a placeholder rather than a broken image.
   */
  image: {
    url: string;
    mediumUrl: string | null;
    thumbUrl: string | null;
    mediaType: string;
  } | null;
  /** Null on a parent — its variants carry the price. */
  price: string | null;
  categoryId: string | null;
  unit: string | null;
  productType?: string;
  parentId?: string | null;
  isConsignment?: boolean;
  /** Null unless this is a parent. */
  variantCount: number | null;
  /**
   * ─── WHAT A SERVICE COSTS DEPENDS ON THE ANIMAL ──────────────────────────
   *
   * A service in variant mode carries NO top-level `price` — the axes it varies
   * by are the pet's own facts (species, size, coat), so the figure is looked up
   * from the animal on the table. Without these the tile drew an em-dash where a
   * price goes and the cashier could not find out what a grooming cost until it
   * was already in the basket.
   *
   * ⚠️ NOT `variantCount`, which is a PRODUCT parent's count of things to sell. A
   * service's variants are a pricing axis, not separate items.
   *
   * Absent on every product tile and on a server older than this field.
   */
  hasVariants?: boolean;
  variantAxes?: VariantAxisKey[];
  variants?: ServiceVariant[];
  /**
   * WHICH KIND OF SERVICE THIS TILE IS — "grooming", "hotel",
   * "pickup-delivery" (24 September 2026).
   *
   * The till reads it for ONE thing: "pickup-delivery" is the tile that asks
   * which way the van is going and between which two doors, instead of going
   * straight into the basket. Before this, a ride's direction was only ever a
   * variant select — a price with nowhere to drive to.
   *
   * Null on an add-on and on a service saved before the field existed.
   */
  serviceKind?: ServiceKind | null;
  /**
   * MAIN OR ADD-ON (21 October 2026). An add-on tile, once its animal is
   * chosen, asks which of that animal's unfinished groomings it goes on.
   * Absent on a product tile and on a server older than the field.
   */
  serviceType?: "main" | "addon";
  /**
   * How it is charged. On a ride it is the multiplier: `per_pet` is the
   * catalogue's price once per booking the van serves, `per_visit` once
   * however many ride.
   */
  billingUnit?: ServiceBillingUnit;
  /**
   * The add-ons this service may be sold with, resolved to names and prices.
   *
   * ONLY THE ONES THAT STILL EXIST AND ARE STILL OFFERED — a service retired
   * since it was attached is dropped rather than listed and refused, because a
   * checkbox the server will reject is worse than one that is not there.
   *
   * Each is the SAME shape as a main service, so an add-on may itself be priced
   * by the animal. Empty on a service nobody attached anything to.
   */
  addons?: PosCatalogAddon[];
  /**
   * PESANAN (3 December 2026): `qty` is TERSEDIA — the shelf less what open
   * orders hold — and may be negative. `physical` and `reserved` say how it
   * was reached; absent on the offline snapshot and on an older server.
   */
  stock: {
    qty: string;
    state: PosStockState;
    physical?: string;
    reserved?: string;
  } | null;
  /**
   * Nothing tersedia (Pesanan). The tile still adds — the basket becomes a
   * pesanan at Bayar. Absent offline and on an older server.
   */
  orderOnly?: boolean;
  /**
   * WHETHER THE TILL MAY ADD THIS RIGHT NOW — which is NOT `stock.state !==
   * "out"`.
   *
   * An empty shelf is sellable wherever the shop allows the balance to go
   * negative (`settings.allowNegativeStock`, true by default), so the badge and
   * the button answer different questions: "Habis" is a fact about the shelf,
   * this is a permission.
   *
   * DECIDED BY THE SERVER, because the same rule is enforced at the posting
   * gateway. A till that worked it out for itself would either grey out a tile
   * the server would have accepted, or offer one it is about to refuse — and the
   * second is a cashier who builds a basket and is told no at the payment screen.
   *
   * Always true on a service, a parent and a bundle: a grooming does not run
   * out, a parent opens a picker rather than adding anything, and a bundle's
   * components are checked when the sale posts.
   *
   * OPTIONAL for the tenants of an older server: absent is read as sellable,
   * which is the behaviour the till had before this existed.
   */
  sellable?: boolean;
}

/** Query parameters accepted by GET /api/pos/catalog. */
/** How much of a line's quantity comes from one lot the cashier named. */
export interface PosLineLot {
  batchId: string;
  batchCode: string | null;
  qty: string;
}

/** One lot of a product at the shift's warehouse — GET /pos/catalog/:id/lots. */
export interface PosLot {
  _id: string;
  batchCode: string;
  supplierBatchCode: string | null;
  expiryDate: string | null;
  qtyRemaining: string;
}

export interface PosLots {
  /** False for a product that does not expire — the dialog shows no picker. */
  hasExpiry: boolean;
  lots: PosLot[];
}

export interface PosCatalogQuery {
  page?: number;
  limit?: number;
  search?: string;
  categoryId?: string;
  /**
   * One parent's variants — what the picker a parent tile opens asks for.
   *
   * ASKED OF THE CATALOGUE rather than the products endpoint, and that is the
   * whole reason the picker can show stock at all: the catalogue knows the
   * shift's warehouse, the products endpoint does not, and a badge drawn from
   * the second would be counting a shelf in another building.
   */
  parentId?: string;
  /** The "Layanan" pill sends ["service"]. Absent means both. */
  kinds?: PosItemKind[];
  /**
   * `search` came from the camera: a whole code (SKU, barcode, lot) matched
   * EXACTLY. A batch label's QR is recognised with or without this.
   */
  scan?: boolean;
}

/**
 * One settlement line, on the way out (FR-7).
 *
 * NOTE WHAT IS ABSENT: `channelType` and `channelName`. The server snapshots
 * both from the channel — labelling a QRIS line "Kas" would move it into the
 * drawer's expected total and make the cashier short by exactly that amount.
 */
export interface PosPaymentInput {
  channelId: string;
  /** What the customer handed over. A string — see PosTotals. */
  amount: string;
  /** Cash only. The server refuses it on any other channel type. */
  change?: string;
  reference?: string;
}

/**
 * Selling on account (FR-7).
 *
 * NOTE WHAT IS ABSENT: the amount. Credit closes whatever the payment lines did
 * not — the server derives it, and a client that could name its own figure could
 * raise a receivable smaller than the shortfall and leave the difference
 * belonging to nobody.
 *
 * A DUE DATE OR A TERM, NEVER BOTH — the server refuses the pair, because two
 * ways of saying the same thing eventually disagree.
 */
export interface CreditTerms {
  /** ISO date. Wins over `termDays`; send one or the other. */
  dueDate?: string;
  /** Days from the sale. Defaults to 30 when neither is given. */
  termDays?: number;
}

/**
 * Body of POST /api/pos/transactions/:id/pay.
 *
 * `payments` MAY BE EMPTY when `credit` is present — a sale settled entirely on
 * account moves no money at all. One of the two must be there.
 */
export interface PayInput {
  payments: PosPaymentInput[];
  credit?: CreditTerms;
}

/**
 * How much a customer may still buy on account (FR-7).
 *
 * `creditLimit` AND `remaining` ARE NULL WHEN THERE IS NO CEILING, which is not
 * the same as zero: "no limit" and "nothing left" are opposite facts, and a till
 * that conflated them would draw a full bar for an unlimited customer.
 */
export interface CustomerCreditStatus {
  customerId: string;
  /** What they owe across every live receivable, right now. */
  outstanding: string;
  invoiceCount: number;
  creditLimit: string | null;
  remaining: string | null;
}

/** One printed line on a receipt. */
export interface PosReceiptItem {
  kind: PosItemKind;
  name: string;
  sku: string | null;
  qty: string;
  unitPrice: string;
  lineTotal: string;
  discount: { resolvedAmount: string } | null;
  /**
   * THE CARD'S SHARE OF `discount` (1 October 2026) — null on a line no
   * membership benefit paid for. What lets the totals below tell "Diskon
   * item" (cashier-typed) apart from "Diskon membership" (a card's giveaway),
   * the way the till's own basket does.
   */
  membershipDiscount?: string | null;
  /** Promo V1 — the promo's share of `discount`, when the server sends it. */
  promoDiscount?: string | null;
  /** The promo names, joined with " + " — frozen for a reprint. */
  promoLabel?: string | null;
  promos?: LinePromo[];
  /** FR-8's sub-line, denormalised at sale time so a reprint survives a rename. */
  petName: string | null;
  groomerName: string | null;
  /** What a walk-in service was priced on beyond the pet — names and labels only. */
  variantChoices?: Pick<VariantChoiceSnapshot, "name" | "label">[];
  zone?: Pick<ZoneSnapshot, "name" | "distanceKm"> | null;
  /**
   * The add-ons attached to THIS service, printed inside its line rather than
   * beside it — the same shape the basket shows, so the paper says what the
   * cashier just checked on screen.
   *
   * GROUPED BY THE SERVER, once, because four things render this payload — the
   * preview, the print sheet, the PDF and the public page — and a receipt that
   * grouped differently in any of them would be a different document.
   *
   * ALWAYS EMPTY ON A NESTED ONE: nesting is one deep by construction (an add-on
   * has no add-ons — see the booking model), and on every retail line.
   */
  addons: PosReceiptItem[];
}

/**
 * What GET /pos/transactions/:id/receipt returns (FR-8).
 *
 * TWO HALVES THAT AGE DIFFERENTLY, deliberately. `header` is the shop as it is
 * TODAY — a shop that moved wants its new address on the reprint a customer
 * walks back in with. `totals` is frozen at settlement, because the tenant's tax
 * rate may have changed and recomputing would rewrite what was charged.
 */
export interface PosReceipt {
  header: {
    /** "" when the branch hides it — the server already applied the toggle and override. */
    tenantName: string;
    branchName: string;
    /**
     * The branch's receipt logo and its header line. OPTIONAL: an offline
     * snapshot taken before they existed has neither, and "" means none.
     */
    logoUrl?: string;
    headerText?: string;
    /** Empty string, never null — an unfilled field prints as a blank line. */
    address: string;
    phone: string;
    /**
     * The closing line (FR-8) — the branch's own words, or the standard ones.
     *
     * ALREADY RESOLVED BY THE SERVER. A branch that has written nothing gets
     * "Terima kasih" here, so neither the printed slip nor the copied text has
     * to remember a fallback of its own.
     */
    receiptFooter: string;
  };
  transactionNumber: string | null;
  /**
   * The unguessable name this sale answers to at /struk/:token (FR-8).
   *
   * What "Salin Link WA" builds its URL from. NULL on sales settled before 27
   * Agt — the till falls back to copying the receipt text for those, which is
   * what the button did before links existed.
   */
  receiptToken: string | null;
  paidAt: string | null;
  status: PosTransactionStatus;
  cashierUserId: string | null;
  /**
   * Who rang it up (FR-8). Resolved on read, like the shop's own address.
   *
   * Null when the sale carries no user — a seeded or imported one — rather than
   * a placeholder, because inventing a name would hide that it has none.
   */
  cashierName: string | null;
  customerName: string | null;
  /** Loyalti B2 — Poin dipakai · Poin didapat · Saldo poin (saldo hari ini). */
  loyalty?: { redeemed: number; earned: number; balance: number } | null;
  items: PosReceiptItem[];
  otherCharges: PosCharge[];
  totals: PosTotals | null;
  payments: PosPayment[];
  /**
   * What is still owed, and when — on a credit sale only (FR-7).
   *
   * NOT FROZEN, unlike `totals`, and the difference is deliberate: this is the
   * CURRENT state of the debt, so a reprint after an instalment shows what is
   * left rather than what was owed on the day. That is what a customer asking
   * for a reprint wants to know.
   */
  credit: {
    invoiceNumber: string;
    dueDate: string;
    total: string;
    paidAmount: string;
    outstandingAmount: string;
    status: "unpaid" | "partial" | "paid" | "void";
  } | null;
  note: string | null;
  /**
   * Corrected from its faktur (17 November 2026): the lines and totals are the
   * corrected ones, the payments what was taken that day. Optional — older
   * servers and offline snapshots do not send it.
   */
  correction?: {
    at: string | null;
    invoiceNumber: string | null;
  } | null;
}

/**
 * The same receipt, as the public page gets it (FR-8).
 *
 * ONE FIELD LIGHTER, and the missing one is the point: `cashierUserId` is a
 * handle on the shop's staff, and a page anybody holding a link can open has no
 * business carrying one. `cashierName` stays, because the paper prints it and it
 * is the first thing asked when somebody comes back unhappy.
 */
export type PublicReceipt = Omit<PosReceipt, "cashierUserId">;

/** Query for GET /api/pos/transactions — the Void list's source. */
export interface PosTransactionListQuery {
  page?: number;
  limit?: number;
  shiftId?: string;
  branchId?: string;
  customerId?: string;
  /** "Transaksi saya": only the sales this user rang up. */
  createdBy?: string;
  status?: PosTransactionStatus | PosTransactionStatus[];
  paidFrom?: string;
  paidTo?: string;
}

/**
 * Body of POST /api/pos/transactions/:id/void.
 *
 * A REASON AND NOTHING ELSE. A void is all or nothing: no item list, because
 * voiding part of a sale is a return; no amount, because the amount is whatever
 * the sale was.
 */
export interface VoidSaleInput {
  reason: string;
}

/**
 * One line coming back (FR-11).
 *
 * `posItemIndex` POINTS AT THE SALE'S LINE rather than naming a product: a
 * basket can hold the same product twice — one line discounted, one not — and a
 * return keyed on the product alone could not say which came back.
 *
 * NOTE WHAT IS ABSENT: `refundAmount`. The server computes it from what was
 * actually paid, so the till cannot refund a shelf price on a discounted sale.
 */
export interface PosReturnItemInput {
  posItemIndex: number;
  qty: string;
  /** Per line — one bag holds an unopened sack and a chewed toy. */
  returnToStock: boolean;
  /**
   * The lots the goods go back to, with how many to each — absent for the
   * automatic split. Their quantities must add up to `qty`.
   */
  lots?: Array<{ batchId: string; qty: string }>;
}

/**
 * What is still returnable on a sale.
 *
 * READ FROM THE SERVER, never derived here. The alternative is the browser
 * subtracting earlier returns itself — a second implementation of a money rule,
 * and the browser's copy is the one that drifts.
 */
export interface PosReturnable {
  posTransactionId: string;
  transactionNumber: string | null;
  status: PosTransactionStatus;
  /**
   * How this particular sale will be refunded — decided by the server.
   *
   * `cash` — money leaves a drawer, and the till has to say which.
   * `credit_note` — the sale is still on account, so nothing is paid out and
   * what the customer owes shrinks instead. No channel applies.
   *
   * ASKED FOR BEFORE THE FORM IS DRAWN, because a form that asks which drawer
   * the money comes from — for a refund that moves no money — is asking a
   * question with no answer, and the cashier would pick one and believe it.
   */
  refundMethod: "cash" | "credit_note";
  /** The bill the refund comes off, when it is a credit note. */
  invoice: { invoiceNumber: string; outstandingAmount: string } | null;
  items: {
    posItemIndex: number;
    kind: PosItemKind;
    name: string;
    soldQty: string;
    remainingQty: string;
    /** The lots this product was sold from, and how many each may take back. */
    lots?: { batchId: string; batchCode: string | null; qty: string }[];
  }[];
}

/** Body of POST /api/pos/returns. */
export interface CreateReturnInput {
  posTransactionId: string;
  items: PosReturnItemInput[];
  refundMethod: "cash" | "store_credit";
  refundChannelId?: string;
  /** Required by the server when the refund channel `requiresReference`. */
  refundReference?: string;
  reason: string;
}

/** A processed return, as the API returns it. */
export interface PosReturn {
  _id: string;
  tenantId: string;
  branchId: string;
  shiftId: string;
  warehouseId: string;
  returnNumber: string;
  posTransactionId: string;
  items: {
    posItemIndex: number;
    kind: PosItemKind;
    refId: string;
    name: string;
    qty: string;
    refundAmount: string;
    returnToStock: boolean;
  }[];
  refundMethod: "cash" | "store_credit";
  refundChannelId: string | null;
  refundTotal: string;
  reason: string;
  approvedBy: string | null;
  journalEntryId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Body of POST /api/pos/shifts. `cashierUserId` is NOT accepted. */
export interface OpenShiftInput {
  warehouseId: string;
  openingCash: string;
  branchId?: string;
}

/**
 * Body of POST /api/pos/shifts/:id/close.
 *
 * `expectedCash` and `difference` are NOT accepted — the server computes both.
 * A client-supplied expectation is a variance a client can make disappear.
 */
export interface CloseShiftInput {
  countedCash: string;
  /** The other payment methods' counts — one per non-cash channel the shift used. */
  counts?: Array<{ channelId: string; counted: string }>;
  closingNotes?: string | null;
}

/**
 * One line as the till sends it.
 *
 * NO `unitPrice`, `name` or `sku` — the server reads all three from the
 * catalogue, because a price a client can set is a discount a client can grant.
 */
export interface PosItemInput {
  kind: PosItemKind;
  refId: string;
  qty?: string;
  /**
   * A PRICE TYPED OVER THE CATALOGUE'S (28 September 2026). Refused with 403
   * unless the cashier holds `posTransactions:setPrice`.
   *
   * ⚠️ SEND IT ON EVERY WRITE once a line carries one, exactly as
   * `variantChoices` is sent: the server rebuilds each line from this payload,
   * so an override left out of the next write — changing the quantity of some
   * other line — silently reverts that line to the shelf price.
   *
   * Omitted means "whatever the catalogue says", which is nearly every line.
   */
  unitPrice?: string;
  /**
   * The lots to take this product from, with the quantity from each — absent
   * for FEFO. Their quantities must add up to `qty`. SENT ON EVERY WRITE.
   */
  lots?: Array<{ batchId: string; qty: string }>;
  /** A note on this line. SENT ON EVERY WRITE, like `lots`. */
  note?: string | null;
  discount?: {
    mode: PosDiscountMode;
    value: string;
    approvedBy?: string;
  } | null;
  /**
   * WHICH CARD, AND WHICH BENEFIT ON IT (29 September 2026) — and NOTHING about
   * what it is worth.
   *
   * The server reads the card, its frozen plan and the ledger, and prices the
   * benefit itself. SENT BACK ON EVERY WRITE like `variantChoices` and
   * `unitPrice`: the server rebuilds each line from this payload, so a benefit
   * left out of the next write silently drops off that line.
   */
  benefit?: PosBenefitPick | null;
  /**
   * PROMO V1 — WHICH promos, never their value. Absent/null = automatic (the
   * server applies the best one), `[]` = "Tanpa potongan", ids = those promos
   * (several only when every one is "bisa digabung").
   */
  promoIds?: string[] | null;
  /** On a `membership` line: when cover starts. Default is the day it is paid. */
  membershipStartDate?: string;
  /** On a `membership` line: the card this one renews. */
  renewFromId?: string;
  /** On a `membership` line: required by a `referral` plan (stored, not verified). */
  referralCode?: string;
  /** On a `membership` line: unique per cart — the quote's `packages[].ref`. */
  packageRef?: string;
  bookingId?: string | null;
  /** A home-grooming trip's fee line — sent back so the server keeps it (11 October 2026). */
  homeTripId?: string | null;
  petId?: string | null;
  petName?: string | null;
  groomerName?: string | null;
  /** The "Dipilih staf" values a walk-in service is priced on; an add-on inherits its main line's. */
  variantChoices?: VariantChoice[];
  /**
   * The journey an antar-jemput line is — see `PosItemTrip`.
   *
   * SENT BACK ON EVERY WRITE, like `variantChoices`: the server rebuilds each
   * line from this payload, and a fare re-measured without the two ends would
   * be a different number for a journey nobody re-agreed.
   */
  trip?: PosItemTripInput | null;
  /** The bookings this ride serves. Only on a ride. */
  linkedBookingIds?: string[];
  /** Every animal in the van. Only on a ride, which has no `petId`. */
  passengerPetIds?: string[];
  /**
   * THE MAIN SERVICE AN ADD-ON IS HUNG ON (21 October 2026) — sent ONCE, on
   * the write where the cashier answers "Add-on ini untuk layanan yang mana?",
   * together with that main line's `bookingId`. The server checks it and, from
   * then on, reads the parent off the booking itself; `cartItemsAsInput` never
   * sends it back.
   */
  parentServiceId?: string | null;
}

/**
 * GET /api/pos/transactions/:id/addon-hosts — one place an add-on picked alone
 * off the grid may go (21 October 2026): a grooming line already in this
 * basket (`cart`), or a grooming booking in the diary the basket may pull
 * (`diary`).
 */
export interface PosAddonHost {
  source: "cart" | "diary";
  /** Null only on a basket line not yet written — the till never offers one. */
  bookingId: string | null;
  bookingNumber: string | null;
  /** The main service's catalogue id — what the add-on line sends as its parent. */
  serviceId: string;
  serviceName: string | null;
  status: BookingStatus | null;
  scheduledAt: string | null;
  /**
   * This host already carries the add-on asked about (`addonId`) — one add-on
   * at most once per booking, so the till draws it disabled (21 October 2026).
   */
  hasAddon: boolean;
}

/** One counter line's journey, as a response carries it. */
export interface PosItemTrip {
  leg: TripLeg;
  origin: TripPoint | null;
  destination: TripPoint | null;
}

/** The same going out — the pin is not optional, because a fare is a band of distance. */
export interface PosItemTripInput {
  leg: TripLeg;
  origin: TripPointInput;
  destination: TripPointInput;
}

/**
 * Body of PATCH /api/pos/transactions/:id.
 *
 * THE WHOLE BASKET IS SENT. A cart discount is measured against the
 * post-item-discount subtotal, so changing one line changes what every other
 * figure means.
 */
/** Loyalti B2 — points spent on a basket. */
export interface PosPointsRedeemed {
  points: number;
  pointValue: number;
  /** Rupiah they take off. */
  amount: string;
}

/** Loyalti B2 — what the till shows beside the customer. */
export interface PosLoyaltyInfo {
  balance: number;
  maxPoints: number;
  pointValue: number;
  minPoints: number;
}

export interface UpdateCartInput {
  items?: PosItemInput[];
  /** Loyalti B2 — `{ points }`; 0 or null stops using points. */
  pointsRedeem?: { points: number } | null;
  cartDiscount?: {
    mode: PosDiscountMode;
    value: string;
    approvedBy?: string;
  } | null;
  otherCharges?: PosCharge[];
  customerId?: string | null;
  note?: string | null;
  heldLabel?: string | null;
  /** Share the basket with every till of the branch — see `PosTransaction`. */
  syncOnline?: boolean;
  /**
   * Parked, or picked back up (FR-6).
   *
   * ONLY THESE TWO. `paid` and `void` have their own endpoints with irreversible
   * work behind them, and `open` belongs to the Hotel module — the server
   * refuses anything else here.
   */
  status?: "active" | "held";
}

/** Where a booking stands. Mirrors BOOKING_STATUSES in booking.model.js. */
export type BookingStatus =
  | "draft"
  | "requested"
  | "confirmed"
  /* The two trip legs — only on a booking that asked to be fetched or taken home. */
  | "pickup"
  | "arrived"
  | "in_progress"
  | "completed"
  | "delivery"
  | "return_to_pawrents"
  | "cancelled"
  /*
    RECORDED, NEVER RESTED IN. A reschedule moves the date and leaves the booking
    on `confirmed`; this value appears in `statusHistory` so the trail can say
    the appointment moved, and never in `booking.status`.
  */
  | "rescheduled";

/**
 * How the booking came to exist.
 *
 * `pos_adhoc` is a walk-in who bought a service at the till with no appointment —
 * the POS creates one to hang the attribution on. A field rather than an
 * inference from `posTransactionId`, because a booked appointment paid at the
 * till also ends up with one.
 *
 * `invoice_adhoc` is the same idea one document over (PCR-035): a grooming typed
 * straight onto an invoice, for which the invoice raises a booking so the work
 * reaches a day sheet instead of existing only as a line on a bill.
 *
 * `app` — the customer booked it in the shop's app, through the integration API
 * (A5, 23 December 2026). Always born `requested`, with no groomer yet.
 */
export type BookingOrigin = "booking" | "pos_adhoc" | "invoice_adhoc" | "app";

/**
 * One move in a booking's life, as the API returns it.
 *
 * THE TRAIL, not an audit log. `status` says where a booking stands and nothing
 * about how it got there, and `updatedAt` answers only the last move because the
 * next one overwrites it. "Jam berapa hewannya datang", "sudah dikonfirmasi
 * sebelum datang atau langsung check-in", "siapa yang membatalkan" are asked
 * afterwards, and this is what can answer them.
 */
/** The three rungs one animal's service walks. */
export type BookingWorkStatus = "pending" | "in_progress" | "done";

export interface BookingStatusEvent {
  status: BookingStatus;
  /** When it happened. ISO instant. */
  at: string;
  /** Who moved it. Null when nothing human did — a settlement, a migration. */
  by: string | null;
  /**
   * That person's name, RESOLVED ON READ — same rule as `petName`. Null when
   * `by` is null, or when the user behind it is gone.
   */
  byName: string | null;
  /**
   * The role that person held — "ops", "groomer" — so a trail read after the
   * fact says whether whoever moved this was at the counter or at the table.
   *
   * NULL EVEN WHEN THE NAME IS NOT, for the seeded Owner: it reaches every
   * permission by bypass rather than an assigned role, so there is genuinely
   * none to show.
   */
  byRoleName: string | null;
  /**
   * True when this rung was filled in behind a skipped step rather than chosen.
   *
   * A receptionist who takes an animal straight to check-in has confirmed the
   * appointment by doing so, so the server records the confirmation too — at the
   * SAME instant. This flag is what keeps that honest: it says which of two
   * entries stamped at the same second somebody actually decided.
   */
  implied: boolean;
}

/**
 * A booking, as returned by GET /api/bookings — ONE ANIMAL, ONE MAIN SERVICE.
 *
 * ─── ONE NUMBER, ONE PAIR ──────────────────────────────────────────────────
 *
 * The add-ons ride under the service, and the sessions under it are who works
 * it. An owner bringing two dogs gets two bookings; the same dog having a bath
 * and a hotel stay is two bookings as well. Everything a screen acts on — the
 * status, the billing claim, the notes, the album, what was handed over — is
 * about this one pair, so nothing here needs a second id to say which animal
 * it means.
 *
 * Bookings saved together are tied by `groupId`, and `GET /bookings/:id` lists
 * the others in `group[]`.
 */
export interface Booking {
  _id: string;
  tenantId: string;
  branchId: string;
  /**
   * BK-260824-003 — and **null while the booking is a draft**.
   *
   * ALLOCATED THE FIRST TIME IT LEAVES `draft`, which in the ordinary case is
   * check-in: the animal is at the shop. Until then there is nothing for two
   * people to talk about across a counter, and allocation is not reversible —
   * numbering drafts would make gaps in the series the rule rather than the
   * exception, because a draft is the one kind of booking that routinely never
   * happens.
   */
  bookingNumber: string | null;
  /**
   * THE BOOKINGS SAVED TOGETHER SHARE IT — one save of the form is one group,
   * and a booking made on its own is a group of one.
   *
   * It is what the list filters on after a save that made several, and what a
   * per-visit transport fee will be counted across later. Nothing is billed
   * from it yet.
   */
  groupId: string;
  customerId: string;
  /**
   * The owner's name, RESOLVED ON READ.
   *
   * A booking list is read as a day sheet ("whose dog is at ten"), and an id
   * there is a row nobody can act on.
   */
  customerName: string | null;
  /**
   * NULL ON A RIDE (23 September 2026), and only there. An antar-jemput booking
   * carries several animals and promotes none of them — they are `passengers`.
   */
  petId: string | null;
  /**
   * RESOLVED ON READ — a LABEL, NOT A RECORD. A pet renamed between the
   * appointment and the counter appears under its new name. (The price on
   * `service` is the opposite and IS frozen: a booking is a quote.)
   */
  petName: string | null;
  /**
   * The size commission is read against. A booking cannot be written for an
   * animal without one (400); `null` survives only on bookings older than that.
   */
  petSize: PetSize | null;
  status: BookingStatus;
  /**
   * Every status this booking has reached, oldest first.
   *
   * ⚠️ A LOG, NOT A STATUS. Nothing decides from it; it answers "what happened"
   * — "jam berapa hewannya datang", "siapa yang membatalkan".
   *
   * EMPTY ON BOOKINGS MADE BEFORE THE TRAIL EXISTED, and left that way on
   * purpose. Read an empty array as "tidak tercatat", never as "never moved".
   */
  statusHistory: BookingStatusEvent[];
  /**
   * WHERE IT MAY GO NEXT — the server's answer, not a list the client filters.
   * The two trip rungs depend on this booking's own van, and a client that
   * recomputed the ladder would offer "Pickup" on a visit with none booked.
   */
  nextStatuses: BookingStatus[];
  cancelReason: string | null;
  scheduledAt: string;
  origin: BookingOrigin;
  /** Set by the POS when this booking is paid for. */
  posTransactionId: string | null;
  /** Where the work happens — `in_store` unless the visit is a house call. */
  location: BookingLocation;
  /**
   * The trip, PER BOOKING. Bookings saved together start with the same answer;
   * after that each can be changed on its own. Both are forced to false on an
   * `in_home` booking — the salon is already going to the animal.
   */
  pickupRequested: boolean;
  deliveryRequested: boolean;
  /**
   * Where the animal is, on a booking that only ASKS to be collected. Null
   * means the customer's stored address, not "no address".
   *
   * ⚠️ A RIDE USES `tripOrigin` / `tripDestination` INSTEAD — see below.
   */
  tripAddress: string | null;
  /**
   * ─── THE TWO ENDS OF A RIDE (23 September 2026) ───────────────────────────
   *
   * Both are written down and both carry a pin, because the fare is a band of
   * the distance BETWEEN THEM: a ride whose address is typed for this one trip
   * is priced from that address, not from the customer record's pin.
   *
   * Null on every booking that is not a ride. On a ride the server requires
   * both, each with `lat` and `lng`. Optional only because older fixtures lack
   * them, like `tripLeg` below.
   */
  tripOrigin?: TripPoint | null;
  tripDestination?: TripPoint | null;
  /**
   * ─── HOME GROOMING (10 October 2026) ──────────────────────────────────────
   *
   * Where the groomer goes, on a booking whose `location` is `in_home` — with a
   * pin, because the zone and the visit fee are measured to it. Null on every
   * other booking. NOT `tripDestination`, which is a van's end.
   */
  visitAddress?: TripPoint | null;
  /** The groomer's journey to it — null until the booking has one. */
  homeTrip?: BookingHomeTrip | null;
  /**
   * The trip this booking is part of (11 October 2026) — `homeTrips`, one trip to
   * many bookings, the pointer held HERE. Null on a salon booking, and on a home
   * booking made before trips existed.
   */
  homeTripId?: string | null;
  /**
   * WHERE THE HOME-VISIT FEE STANDS — only on `GET /bookings/bridge` (11 October
   * 2026). Owed: drawn once as a trip row, pulled with the first booking of the
   * trip. Billed: already on another booking's bill, said as a note. Null on a
   * booking with no trip fee.
   */
  visitTrip?: BookingVisitTrip | null;
  /**
   * ─── ANTAR-JEMPUT (21 September 2026) ─────────────────────────────────────
   *
   * `tripLeg` is set only on a booking whose main service IS the ride, and a
   * null here is what "not an antar-jemput booking" means. On one,
   * `tripAddress` is the customer's end; the other end is the branch.
   * Optional only because older fixtures lack them.
   */
  /**
   * A MEMBERSHIP BENEFIT THIS BOOKING MEANS TO USE (30 September 2026).
   *
   * A PLAN, NOT A SPEND — nothing is deducted here. The quota moves when the
   * booking is BILLED, and the till re-reads the card at that moment: a booking
   * is a promise, and one that ate a customer's weekly free bath and was then
   * cancelled would have taken something from somebody who received nothing.
   *
   * NO LABEL COMES BACK, deliberately: a stored one would be either forgeable
   * client text or a card read per booking to decorate a board. The till names
   * the benefit where the name changes what somebody does.
   */
  plannedBenefit?: PlannedBenefit | null;
  /** "Benefit yang akan diberikan" — noted on the form, labelled by the server. */
  plannedExtras?: PlannedExtra[];
  tripLeg?: TripLeg | null;
  /**
   * EVERY ANIMAL IN THE VAN (23 September 2026) — all of them, not "the others".
   *
   * A ride has NO `petId` and no `petName`: it used to promote whichever animal
   * the form listed first, which nothing chose and which froze that one's size
   * while the rest were read live. `passengerPetIds` is the plain list the form
   * posts back; `passengers` is the same list named, each with the size it was
   * when the ride was booked. Both are empty on every booking that is not a ride.
   */
  passengerPetIds?: string[];
  passengers?: BookingPassenger[];
  /**
   * THE BOOKINGS THIS RIDE SERVES (23 September 2026) — set only on a ride, and
   * what a `per_pet` fare is multiplied by, since one booking is one animal.
   * An animal riding along with no booking of its own is in `passengers` and
   * costs nothing here — being in the van is not being billed for.
   */
  linkedBookingIds?: string[];
  /** Those bookings in full — `GET /bookings/:id` only, like `group`. */
  linked?: BookingGroupMember[];
  /**
   * EVERY LIVE RIDE THIS BOOKING HAS — on a grooming booking, the van that
   * brings it and takes it home. Read, never stored on the grooming: a ride of
   * the same visit, or one that names this booking in `linkedBookingIds`, which
   * is how two bookings from different visits share one van.
   */
  trips?: BookingTrip[];
  /** The one main service, with its add-ons and sessions under it. */
  service: BookingMainService;
  /**
   * A LABEL: the first person on the first live session, or "Belum
   * ditentukan". NEVER NULL — an empty slot is named once, on the server, rather
   * than three times on three screens that would eventually disagree.
   */
  groomerName: string;
  /** What the owner handed over with this animal. See `BookingBelonging`. */
  belongings: BookingBelonging[];
  /**
   * ─── TWO NOTES, TWO AUDIENCES ─────────────────────────────────────────────
   *
   * This was one field, and it held operational instructions: "takut hairdryer,
   * mandi duluan". A shop that also wanted to tell the OWNER something had
   * nowhere to put it but the same box — shown to the customer it leaks,
   * hidden from them the advice never arrives.
   *
   * Staff-facing, never shown to the customer — the same contract
   * `Pet.internalNotes` carries, and named to match it.
   */
  internalNotes: string | null;
  /**
   * What the shop wants the OWNER to read — advice, a warning about the coat.
   *
   * NOTHING SHOWS IT TO A CUSTOMER YET. No struk, no invoice line, no WhatsApp
   * message carries it; it is stored and shown to staff, labelled so nobody
   * writes an internal remark into it.
   */
  customerNotes: string | null;
  /** About THIS APPOINTMENT, not about the animal. */
  notes: string | null;
  /**
   * ⚠️ THE BOOKING'S OWN ALBUM — a DIFFERENT array from
   * `service.sessions[].media[]`, not a view of it.
   *
   * A turn's photos are evidence for that stretch of work and live beside its
   * clock and its crew; these are about the VISIT — what the dog came in like,
   * what it left like. `kind` here is only `before` / `after` / `other`.
   */
  media: SessionMedia[];
  /** When this booking was dropped into a POS cart. Null = still billable. */
  pulledToCartAt: string | null;
  /** When this booking was claimed by an invoice. Null = still billable. */
  pulledToInvoiceAt: string | null;
  /** DERIVED from the two claims above. Draw a badge from it. */
  billingState: BookingBillingState;
  /** The service plus its live add-ons. Null only before a summary has run. */
  totalAmount: string | null;
  /** The service's minutes plus its live add-ons'. */
  totalDurationMin: number | null;
  /**
   * "DISKON SELURUH BOOKING" — `mode`/`value` as typed for the whole save,
   * `resolvedAmount` THIS booking's share of it. Optional, like the two below,
   * only because older fixtures lack them.
   */
  bookingDiscount?: InvoiceDiscount | null;
  /** Every discount this booking carries. `totalAmount` stays before discount. */
  discountAmount?: string | null;
  /** What the bill comes to — `totalAmount` less `discountAmount`. */
  netAmount?: string | null;
  createdBy: string | null;
  /**
   * WHO CREATED THE BOOKING, resolved on read. Null when nothing human made it
   * (a migration, a scheduled job), never a placeholder.
   */
  createdByName: string | null;
  /**
   * The role that person held AT THE TIME — null even when the name is not,
   * for the seeded Owner: it reaches every permission by bypass rather than an
   * assigned role, so there is genuinely no role to show.
   */
  createdByRoleName: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * ONLY ON `GET /bookings/:id` — the other LIVE bookings saved in the same
   * group. Absent on a list row, empty on a booking made on its own.
   */
  group?: BookingGroupMember[];
  /**
   * ONLY ON `GET /bookings/:id` — bookings BILLED WITH this one (one invoice,
   * one till basket) that are not in its group (21 September 2026).
   */
  related?: BookingRelated[];
  /**
   * What the bill (faktur, or the till's sale) took off this booking's lines
   * by membership and promo (20 November 2026). Null until something bills
   * it. On `GET /bookings/:id` and, since 5 December 2026, on list rows too
   * (the board's Nilai). See `BookingBilledDiscounts`.
   */
  billedDiscounts?: BookingBilledDiscounts | null;
  /**
   * PERKIRAAN DISKON MEMBER & PROMO (5 December 2026) — what the bill will
   * take off on top of `netAmount` when it is billed, from the same quote the
   * till asks (the booking's plan pinned). Null = not estimated yet. Read only
   * while the booking is unbilled; once billed, `billedDiscounts` is the truth.
   */
  plannedDiscounts?: BookingPlannedDiscounts | null;
  /**
   * ONLY ON `GET /bookings/:id` — the unpaid till basket(s) holding this
   * booking (4 December 2026, "tertahan di keranjang mana?"). Null when no
   * basket holds it. `orphan`: marked as in a basket, but none is left.
   */
  cartHolder?: BookingCartHolder | null;
}

/** One unpaid basket holding a booking — see `Booking.cartHolder`. */
export interface BookingCartHolderCart {
  _id: string;
  /** "Keranjang 3 (Bu Rina)". */
  label: string;
  status: "active" | "held" | "open";
  /** "sedang dibuka di layar kasir", "disimpan", "tagihan terbuka". */
  statusLabel: string;
  syncOnline: boolean;
  branchId: string | null;
  branchName: string | null;
  shiftId: string | null;
  shiftNumber: string | null;
  shiftClosed: boolean;
  cashierName: string | null;
  updatedAt: string | null;
}

export interface BookingCartHolder {
  state: "cart" | "orphan";
  carts: BookingCartHolderCart[];
}

/**
 * THE BILL'S DISCOUNTS ON ONE BOOKING. A booking stores only what was typed on
 * it; a card benefit and a promo are priced when it is billed, so they are read
 * off the document — never stored on the booking.
 */
export interface BookingBilledDiscounts {
  via: "invoice" | "pos";
  documentNumber: string | null;
  lines: BookingBilledLine[];
}

/** See `Booking.plannedDiscounts`. Amounts as decimal strings. */
export interface BookingPlannedDiscounts {
  membership: string | null;
  /** "Jatah Grooming Basic 1/4", "Member · Diskon 10%". */
  membershipLabels: string[];
  promo: string | null;
  promoNames: string[];
  estimatedAt: string | null;
}

/** One booking line as the bill priced it — matched by `refId` + `parentServiceId`. */
export interface BookingBilledLine {
  refId: string | null;
  /** Null on the main service; the service's id on an add-on. */
  parentServiceId: string | null;
  /** Everything the bill took off the line — typed, card and promo together. */
  discountAmount: string | null;
  membershipDiscount: string | null;
  benefitLabel: string | null;
  promoDiscount: string | null;
  promos: { name: string | null; label: string | null }[];
}

/** An antar-jemput booking's direction: the door to the branch, or back. */
export type TripLeg = "pickup" | "delivery";

/**
 * ONE END OF A TRIP — flat, the way the API sends and takes it.
 *
 * `lat`/`lng` are nullable in a RESPONSE, because a booking written before
 * this field existed has none; a request must carry both.
 */
export interface TripPoint {
  address: string | null;
  lat: number | null;
  lng: number | null;
}

/** One end as a request carries it — the pin is not optional going out. */
export interface TripPointInput {
  address?: string | null;
  lat: number;
  lng: number;
}

/** Another ride of the same visit, as `Booking.trips` carries it. */
export interface BookingTrip {
  _id: string;
  bookingNumber: string | null;
  tripLeg: TripLeg;
  status: BookingStatus;
  scheduledAt: string;
}

/**
 * ONE PERSON'S TURN AT A SERVICE — PCR-042.
 *
 * A "Full Grooming" is not one act by one person: the bath is Sinta's, the blow
 * dry is Rio's, the nail clip happens after lunch. Each is a session, with its
 * own clock, its own notes and its own photos.
 *
 * ⚠️ THIS IS THE ONLY PLACE A GROOMER IS NAMED. The `groomerUserId` /
 * `assistantGroomers` pair that used to sit on the service is gone — it existed
 * because commission was unique per service, so a second person could not be
 * paid. Every session earns.
 */
export interface BookingSession {
  sessionId: string;
  /** "mandi", "blow dry". Free text the shop chooses — not an enum yet. */
  sessionName: string;
  /**
   * WHO IS ON THIS TURN — everybody standing at the table for it. Everybody here
   * is counted busy by the clash check, and each earns their `sharePercent` of
   * the turn's commission. Empty is a real state — such a turn cannot be started.
   *
   * `sharePercent` IS THE SERVER'S ANSWER, in whole per cent: the split set on
   * the turn when it fits the crew and adds up to 100, otherwise an even split
   * rounded down with the last person taking the rest (33 · 33 · 34).
   * Optional only because older responses and fixtures lack it — a screen falls
   * back to the even split.
   *
   * `offReason` IS PER PERSON and computed on read: leave changes after a
   * booking is made, so a stamped-at-write flag would be stale exactly when it
   * matters. It refuses nothing — the shop decides whether to move the groomer
   * or ring the customer.
   */
  groomers: {
    _id: string;
    name: string;
    level?: GroomerLevel | null;
    sharePercent?: number;
    offReason: string | null;
  }[];
  status: BookingWorkStatus;
  startedAt: string | null;
  finishedAt: string | null;
  /** What the shop is willing to show the owner about this turn. */
  notesSession: string | null;
  /** For whoever handles the animal next. Never shown to a customer. */
  notesInternalSession: string | null;
  media: SessionMedia[];
  /**
   * This tahapan's share of the service's commission, in per cent — snapshotted
   * from `Service.sessionWeights` when the booking was written. `null` when the
   * service splits evenly.
   */
  commissionWeight: number | null;
}

/**
 * WHEN IN THE WORK A PHOTO WAS TAKEN.
 *
 * ⚠️ NOT `mediaType`, which is image/video. This is the axis a grooming gallery
 * is actually read on — the matted coat, the finished cut, everything else.
 *
 * `other` IS THE DEFAULT AND THE HONEST ONE. A shot taken mid-groom is neither a
 * before nor an after, and forcing a choice while somebody is holding a wet dog
 * produces a gallery where half the labels are wrong.
 */
export type SessionMediaKind =
  | "before"
  | "after"
  | "other"
  /**
   * ⚠️ ONE PER TURN — `session_Mandi`. A photo uploaded from a session's own
   * card is filed under its turn, and the Album IGNORES these: they are working
   * evidence for that stretch of work, not the visit's gallery, and mixing them
   * in would bury three visit photos under nine working ones.
   *
   * THE TURN'S NAME IS SNAPSHOTTED INTO THE VALUE. Renaming a turn afterwards
   * does not retitle photos already filed under the old name.
   */
  | `session_${string}`;

/** The three the Album is made of — everything else is a turn's own evidence. */
export const ALBUM_MEDIA_KINDS = ["before", "after", "other"] as const;

export type AlbumMediaKind = (typeof ALBUM_MEDIA_KINDS)[number];

/**
 * A photo or clip on one turn: the shared asset, plus the two things a gallery
 * of grooming work is read for beyond the picture itself.
 *
 * ⚠️ `uploadedByName` IS RESOLVED BY THE API, and `uploadedBy` — an id — is not
 * what any screen should draw. The pair travels together for the same reason
 * `groomers[]` carries `_id` and `name`.
 */
export interface SessionMedia extends MediaAsset {
  kind: SessionMediaKind;
  uploadedBy?: string | null;
  uploadedByName: string | null;
  uploadedAt?: string | null;
}

/**
 * THE MAIN SERVICE ON A BOOKING — exactly one — with its add-ons and sessions.
 *
 * `name` and `price` are a SNAPSHOT taken when the booking was made — a booking
 * is a quote. Reading the price through `serviceId` at payment time would
 * silently reprice every outstanding booking the moment the catalogue changed.
 */
export interface BookingMainService {
  serviceId: string;
  name: string;
  /**
   * THE KIND OF WORK — "Grooming", "Hotel", "Day Care" — as TEXT.
   *
   * ⚠️ NOT `Service["serviceType"]`, which is `main` | `addon`. Same name, two
   * meanings, one join apart. A SNAPSHOT like `name` and `price`: renaming a
   * line of business must not rewrite last month's day sheets.
   */
  serviceType: string | null;
  /**
   * The catalogue's `billingUnit` when booked (21 September 2026) — on a ride,
   * `per_pet` prices it for every animal in the van. Null on older bookings.
   */
  billingUnit?: ServiceBillingUnit | null;
  /**
   * What this line BILLS AT — the catalogue's quote, unless somebody holding
   * `bookings:setPrice` typed another (15 September 2026). Commission reads it.
   */
  price: string;
  /**
   * The catalogue's quote when the line was written. Equal to `price` when
   * nobody typed one; null on bookings the till or an invoice raised. Optional
   * only because older responses and fixtures lack it — so are the two below.
   */
  catalogPrice?: string | null;
  /** This line's own discount, as typed and resolved. */
  discount?: InvoiceDiscount | null;
  /**
   * WHAT THE BILL TAKES OFF THIS LINE — its own discount plus its part of the
   * booking's share of "Diskon seluruh booking". The till and the invoice pull
   * exactly this as a nominal line discount.
   */
  discountAmount?: string | null;
  /**
   * How long it takes, in minutes. Snapshotted and overridable — a nervous dog
   * genuinely takes longer than the catalogue says. NULL WHEN THE CATALOGUE
   * CARRIES NONE; a calendar draws such a booking at a default height.
   */
  durationMin: number | null;
  /**
   * The whole service's rung — `pending | in_progress | done`. The sessions
   * beneath it carry one of their own; this one summarises them.
   */
  status: BookingWorkStatus;
  statusHistory: { status: BookingWorkStatus; at: string; by: string | null }[];
  /** A summary across every session — first to start, last to finish. */
  startedAt: string | null;
  finishedAt: string | null;
  /** Who is doing it, in how many turns. Empty means nobody is assigned yet. */
  sessions: BookingSession[];
  addons: BookingAddon[];
  /**
   * What it was priced on beyond the pet (17 September 2026) — the "Dipilih
   * staf" values, and the zone with the distance it was measured at. Absent on
   * older bookings.
   */
  variantChoices?: VariantChoiceSnapshot[];
  zone?: ZoneSnapshot | null;
}

/**
 * An add-on ticked under the main service.
 *
 * It carries its own price and duration, so it bills and prints as a line of
 * its own — but nobody chose "Parfum" by itself, so every screen draws it under
 * the service. `itemId` is stable, like a session id.
 */
export interface BookingAddon {
  itemId: string;
  serviceId: string;
  name: string;
  price: string;
  /** As on `BookingMainService`. */
  catalogPrice?: string | null;
  discount?: InvoiceDiscount | null;
  discountAmount?: string | null;
  durationMin: number | null;
  /** Its own "Dipilih staf" values — inherited from the main service unless changed. */
  variantChoices?: VariantChoiceSnapshot[];
  /** "Tanpa member" agreed for this add-on — billed at normal price (22 Oct 2026). */
  noMemberBenefit?: boolean;
  /**
   * Set ONLY on the home-visit fee line (10 October 2026). The server owns the
   * row: it cannot be ticked, priced or removed from a form, and it is
   * recomputed from the visit address.
   */
  visitFee?: {
    zoneId: string;
    zoneName: string | null;
    distanceKm: number | null;
    unit: VisitFeeUnit;
  } | null;
  /** Whether staff earn on it — a hotel add-on goes on the checklist when true. */
  commissionable?: boolean;
  /** The sale that billed it — set once it has been paid for. */
  posTransactionId?: string | null;
  /** A HOTEL add-on's count (21 November 2026). `price` is the whole run. */
  hotel?: HotelAddonCount | null;
}

/** How a hotel add-on is counted — per night from a date, or a number of times on a day. */
export interface HotelAddonCount {
  unit: "night" | "time";
  unitPrice: string;
  qty: number;
  date: string;
  time: string | null;
}

/** One tahapan of a stay, done every night at its clock time. */
export interface HotelStepTime {
  stepName: string;
  time: string | null;
  weight: number | null;
}

export interface HotelStayTask {
  _id: string;
  key: string;
  kind: "step" | "medicine" | "addon";
  doneBy: string;
  doneAt: string;
}

export interface HotelStayDay {
  _id?: string;
  date: string;
  picUserId: string | null;
  tasks: HotelStayTask[];
}

export interface HotelCare {
  food: "owner" | "hotel";
  portion: string | null;
  medicine: string | null;
  medicineTime: string | null;
  behaviour: string | null;
}

/**
 * A NIGHT IN THE HOTEL, on its booking (21 November 2026) — mirrors
 * hotelStay.schema.js. Dates are the shop's calendar, "YYYY-MM-DD".
 */
export interface HotelStay {
  checkInDate: string;
  checkOutDate: string;
  leftDate: string | null;
  arrivalTime: string | null;
  pickupTime: string | null;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  roomTypeId: string;
  roomTypeName: string;
  roomMode: "numbered" | "zone";
  unitId: string | null;
  unitCode: string | null;
  nightPrice: string;
  nightCatalogPrice: string | null;
  care: HotelCare;
  stepTimes: HotelStepTime[];
  days: HotelStayDay[];
  conditionIn: string | null;
  conditionOut: string | null;
  belongingsNote: string | null;
  billedAmount: string | null;
  billedMain?: string | null;
  /** One row per sale that billed part of the stay. */
  bills?: HotelStayBill[];
  /** Goods and charges rung up with the stay — "Barang selama menginap". */
  purchases?: HotelStayPurchase[];
}

export interface HotelStayBill {
  posTransactionId: string;
  transactionNumber: string | null;
  amount: string;
  addonIds: string[];
  at: string;
}

/** One commission row of a stay — a night, a tahapan, or an add-on done. */
export interface HotelStayCommissionRow {
  _id: string;
  date: string | null;
  userId: string;
  userName: string | null;
  label: string | null;
  kind: "night" | "addon";
  amount: string;
  status: "pending" | "approved" | "paid" | "accrued";
}

export interface HotelStayPurchase {
  posTransactionId: string;
  name: string;
  qty: string;
  amount: string;
  at: string;
}

/** Worked out on the server for every screen that shows a stay. */
export interface HotelStayFacts {
  nights: number;
  /** The day the animal goes (or went) home. */
  end: string;
  /** Today on the shop's calendar. */
  today: string;
  /** What the till would still bill: net − already billed. */
  unbilledAmount: string;
  /** Its unbilled part is sitting in a till basket right now. */
  inCart: boolean;
  priceEdited: boolean;
}

/** A booking that is a stay — `stay` is set. */
export type HotelStayBooking = Booking & {
  stay: HotelStay;
  stayFacts: HotelStayFacts;
};

/** One item of a day's checklist, as /hotel/tasks returns it. */
export interface HotelDayItem {
  key: string;
  kind: "step" | "medicine" | "addon";
  label: string;
  detail?: string;
  time: string | null;
  weight: number | null;
  addonId?: string;
  doneBy: string | null;
  doneAt: string | null;
}

export interface HotelTasks {
  date: string;
  stays: {
    _id: string;
    bookingNumber: string | null;
    petName: string | null;
    customerName: string | null;
    roomTypeName: string;
    unitCode: string | null;
    picUserId: string | null;
    items: HotelDayItem[];
  }[];
}

export type HotelAvailability =
  | {
      mode: "zone";
      capacity: number;
      used: number;
      free: number;
      closed: boolean;
    }
  | {
      mode: "numbered";
      petsPerUnit: number;
      units: {
        _id: string;
        code: string;
        underRepair: boolean;
        used: number;
        free: boolean;
      }[];
    };

export interface HotelAddonInput {
  _id?: string;
  serviceId: string;
  unitPrice?: string | null;
  qty?: number;
  date?: string;
  time?: string | null;
  discount?: { mode: "percent" | "amount"; value: string } | null;
}

export interface HotelStayPetInput {
  petId: string;
  serviceId: string;
  roomTypeId: string;
  unitId?: string | null;
  choices?: { optionId: string; code: string }[];
  nightPrice?: string | null;
  discount?: { mode: "percent" | "amount"; value: string } | null;
  bookingDiscount?: { mode: "percent" | "amount"; value: string } | null;
  addons?: HotelAddonInput[];
  care?: Partial<HotelCare>;
  stepTimes?: { stepName: string; time: string | null }[];
  internalNotes?: string | null;
}

export interface CreateHotelStaysInput {
  branchId: string;
  customerId: string;
  checkInDate: string;
  arrivalTime?: string | null;
  checkOutDate: string;
  pickupTime?: string | null;
  notes?: string | null;
  pets: HotelStayPetInput[];
}

export type UpdateHotelStayInput = Partial<
  Omit<HotelStayPetInput, "petId"> & {
    checkInDate: string;
    checkOutDate: string;
    arrivalTime: string | null;
    pickupTime: string | null;
    conditionIn: string | null;
    conditionOut: string | null;
    belongingsNote: string | null;
  }
>;

/**
 * ONE ANIMAL IN THE VAN, named (23 September 2026) — with the size it was when
 * the ride was booked, which is a snapshot and not the profile's value today.
 */
export interface BookingPassenger {
  _id: string;
  name: string | null;
  petSize: string | null;
}

/**
 * Another booking saved in the same group — what the "Satu kunjungan" card
 * lists. Just enough to name it and link to it.
 */
export interface BookingGroupMember {
  _id: string;
  bookingNumber: string | null;
  /** NULL ON A RIDE — see `passengers`, which is where its animals are. */
  petId: string | null;
  petName: string | null;
  /** A ride's animals. Empty on every other booking. */
  passengers?: BookingPassenger[];
  serviceName: string;
  /** The line of business, as the booking snapshotted it. */
  serviceType?: string | null;
  status: BookingStatus;
  scheduledAt: string;
  pickupRequested: boolean;
  deliveryRequested: boolean;
  /** Set when that booking is a ride. */
  tripLeg?: TripLeg | null;
}

/** A booking billed together with this one — see `Booking.related`. */
export interface BookingRelated extends BookingGroupMember {
  via: "invoice" | "pos";
  /** The invoice or sale number, when it has one. */
  documentNumber: string | null;
}

/**
 * Whether a booking has been billed — derived from its two claims.
 *
 * No `partial`: one booking is one animal and one service, so it is either on a
 * basket or a bill, or it is not.
 */
export type BookingBillingState = "unbilled" | "billed";

/**
 * One block on the calendar — FR-3.
 *
 * A BLOCK IS A SESSION, NOT A BOOKING. A bath worked by Sinta and then Rio is
 * two blocks in two columns; both carry `bookingId`, which is what opens the
 * booking from either. A booking with no session yet is one block of its own.
 */
export interface BookingCalendarEntry {
  /** The session's id — or the booking's, when it has no session yet. */
  _id: string;
  bookingId: string;
  bookingNumber: string | null;
  status: BookingStatus;
  branchId: string;
  /** The visit's arrival time — every row of a booking shares it (K4). */
  startAt: string;
  /**
   * NULL WHEN THE SERVICE CARRIES NO DURATION, rather than a guess. The screen
   * draws such a block at a default height and says so; inventing a length would
   * put a number on the calendar that nobody chose.
   */
  durationMin: number | null;
  groomerUserId: string | null;
  groomerName: string | null;
  /** Why this groomer cannot work that day, computed on read — usually null. */
  groomerOffReason?: string | null;
  /** Null on a ride, whose animals are named together in `petName`. */
  petId: string | null;
  /** On a ride, every animal in the van, comma-separated (23 September 2026). */
  petName: string | null;
  /** Set when this block is a ride — it changes the status WORD, not the rung. */
  tripLeg?: TripLeg | null;
  customerName: string | null;
  serviceName: string;
  /**
   * THE INTERNAL ONE ONLY — a calendar block is a staff day sheet. The
   * customer-facing note is a message for the owner and the API does not send
   * it here.
   */
  internalNotes: string | null;
}

/** GET /api/bookings/calendar. */
export interface BookingCalendar {
  from: string;
  to: string;
  /**
   * The columns, derived from what is actually booked rather than from the staff
   * list — a column for every user is mostly empty columns.
   */
  /**
   * The calendar's columns.
   *
   * `idle` MEANS "IN TODAY, NOTHING BOOKED" — a column that exists so somebody
   * can be given work, not because they already have some. Only ever true on a
   * single-day range: "who is in" is a per-day fact and a week has no single
   * answer.
   */
  groomers: { _id: string; name: string | null; idle?: boolean }[];
  /** True when anything at all is waiting for somebody to be put on it. */
  hasUnassigned: boolean;
  entries: BookingCalendarEntry[];
}

export interface BookingCalendarQuery {
  branchId?: string;
  dateFrom?: string;
  dateTo?: string;
}

/**
 * One staff member, and why they cannot be booked on a given day — FR-4.
 *
 * `offReason` IS PART OF THE ANSWER, not a nicety. A disabled row with no
 * explanation is the commonest dead end in this app: "Libur setiap Rabu" tells a
 * receptionist to offer Thursday; a greyed name tells them to phone somebody.
 *
 * EVERYBODY IS LISTED, including the ones who are off. A list that silently
 * omitted them would leave somebody wondering whether the name they wanted is
 * missing or the list is broken.
 */
export interface GroomerAvailability {
  _id: string;
  fullName: string;
  /** For the picker's "Sinta · Senior". Optional for older responses. */
  groomerLevel?: GroomerLevel | null;
  offReason: string | null;
}

/**
 * How senior a groomer is. Mirrors GROOMER_LEVELS in user.model.js — lowest
 * first. A label only: nothing reads it for money or permissions.
 */
export const GROOMER_LEVELS = ["junior", "senior"] as const;

export type GroomerLevel = (typeof GROOMER_LEVELS)[number];

export const GROOMER_LEVEL_LABELS: Record<GroomerLevel, string> = {
  junior: "Junior",
  senior: "Senior",
};

/**
 * GET /api/bookings/capacity?date= — each groomer's minutes that day.
 *
 * `dailyCapacityMin` is what is STORED on the user (null = follows the default);
 * `capacityMin` is what APPLIES. The screen edits the first and draws the second.
 */
export interface GroomerCapacityDay {
  date: string;
  defaultMinutes: number;
  overLimit: "warn" | "block";
  groomers: {
    _id: string;
    fullName: string;
    offReason: string | null;
    dailyCapacityMin: number | null;
    capacityMin: number;
    usedMin: number;
  }[];
}

/** A booking row that a proposed leave would strand — FR-4 kriteria 4.9. */
export interface AffectedBooking {
  _id: string;
  bookingId: string;
  bookingNumber: string | null;
  scheduledAt: string;
  durationMin: number | null;
  petId: string;
  name: string;
}

/**
 * One line of Rekap Komisi — FR-6.
 *
 * `reversedRows` IS COUNTED SEPARATELY and never folded into `amount`. A payroll
 * figure that quietly included work that was undone is wrong in the direction
 * that costs money; one that pretended the reversal never happened is wrong in
 * the direction nobody can audit.
 */
export interface CommissionRecapRow {
  groomerUserId: string;
  groomerName: string | null;
  /** Records that count — reversals excluded. */
  rows: number;
  reversedRows: number;
  amount: string;
}

/**
 * GET /api/reports/commissions.
 *
 * `total` IS SUMMED FROM `rows`, not queried separately — kriteria 6.12 asks
 * that the recap match the sum of its records to the last rupiah, and the surest
 * way to satisfy that is to have one number, computed once.
 */
export interface CommissionRecap {
  rows: CommissionRecapRow[];
  total: string;
}

export interface CommissionRecapQuery {
  /** `YYYY-MM`. Payroll is monthly; a range across a boundary pays nobody. */
  period?: string;
  branchId?: string;
  groomerUserId?: string;
}

/**
 * Where one row of the Komisi screen stands (21 September 2026).
 *
 *   pending  — Menunggu Persetujuan: billed and done, nobody approved it yet
 *   approved — Disetujui: may be paid
 *   paid     — Dibayar: settled by one cash transaction
 *   reversed — Dibatalkan: its invoice (or booking) was cancelled
 *   mixed    — the row's turns disagree; shown as such, never picked for payment
 */
export type CommissionStatus =
  "pending" | "approved" | "paid" | "reversed" | "mixed";

/** A row's address — one booking × one groomer. */
export interface CommissionRowKey {
  bookingId: string;
  groomerUserId: string;
}

/**
 * ONE ROW OF THE KOMISI SCREEN — a booking × groomer, which may be several turns
 * (tahapan) of that booking. `amount` is what will be paid: the hand-set figure
 * when `overridden`, otherwise what the rule computed (`computedAmount`).
 */
export interface CommissionRow extends CommissionRowKey {
  /** `bookingId:groomerUserId` — stable across pages, used for selection. */
  key: string;
  groomerName: string | null;
  branchId: string | null;
  branchName: string | null;
  bookingNumber: string | null;
  bookingDate: string | null;
  petName: string | null;
  serviceName: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  /** The service's price — the mockup's "Nilai Layanan". */
  basisAmount: string;
  amount: string;
  computedAmount: string;
  overridden: boolean;
  status: CommissionStatus;
}

/** GET /api/reports/commissions/records. */
export interface CommissionRowsResult {
  rows: CommissionRow[];
  page: number;
  limit: number;
  total: number;
  /** Over the context bar's scope, ignoring status and search. */
  cards: { total: string; paid: string; pending: string };
}

/** Cabang and Status stopped sorting on 20 October 2026 (BO). */
export type CommissionSort =
  "bookingDate" | "groomer" | "basisAmount" | "amount";

export interface CommissionRowsQuery {
  branchId?: string;
  /** Sets (12 Oct 2026) — repeated params; `__none__` among the lini is the shared bucket. */
  branchIds?: string[];
  businessLineIds?: string[];
  /** `"__none__"` for "no line of business". */
  businessLineId?: string;
  /** `YYYY-MM-DD`, the booking's date in the shop's zone. */
  dateFrom?: string;
  dateTo?: string;
  status?: CommissionStatus | "";
  /** Grooming (with antar-jemput) or Hotel (21 November 2026). */
  serviceKind?: "grooming" | "hotel" | "";
  q?: string;
  sort?: CommissionSort;
  dir?: "asc" | "desc";
  page?: number;
  limit?: number;
}

/** One turn of the row — the mockup's "Rincian per Tahapan". */
export interface CommissionStage {
  recordId: string;
  sessionName: string | null;
  /** The tahapan's share of the service, per cent. */
  sharePercent: number | null;
  crewSize: number | null;
  crewSharePercent: number | null;
  /**
   * This tahapan's part of the commission pool — pool × `sharePercent`, before
   * the crew split. Null on records from before the pool was stored.
   */
  stagePool: string | null;
  /**
   * Add-ons paid to this tahapan whole (22 September 2026) — part of
   * `stagePool`, on top of its bobot share of `pool.shared`. Absent on an
   * older server.
   */
  directAddon?: string;
  rateType: "percentage" | "fixed" | "matrix" | "size_nominal";
  rateValue: number;
  amount: string;
  status: Exclude<CommissionStatus, "mixed">;
}

/** GET /api/reports/commissions/records/:bookingId/:groomerUserId. */
export interface CommissionDetail extends CommissionRow {
  /**
   * The pool the tahapan share: the service's commission (`rateType`/`rateValue`
   * of the service price) plus the add-ons'. Null on pre-rule records.
   */
  pool: {
    /** The booked service — "Basic Grooming". */
    serviceName: string | null;
    rateType: CommissionStage["rateType"];
    rateValue: number;
    service: string;
    addon: string;
    /**
     * One line per earning add-on. EMPTY when an older record's add-ons cannot
     * be named any more — `addon` then stands alone.
     */
    addons: {
      name: string | null;
      /** The tahapan it was paid to (22 September 2026) — empty when it was in the shared pool. */
      sessionNames?: string[];
      price: string;
      rateType: "percentage" | "fixed";
      rateValue: number;
      commission: string;
    }[];
    total: string;
    /**
     * What the tahapan share by bobot: `total` less the add-ons paid to one
     * tahapan whole (22 September 2026). Absent on an older server.
     */
    shared?: string;
  } | null;
  stages: CommissionStage[];
  override: { reason: string | null; at: string | null } | null;
  approvedAt: string | null;
  reversal: { at: string | null; reason: string | null } | null;
  payment: {
    id: string;
    number: string | null;
    at: string;
    cashAccountName: string | null;
    journalEntryId: string | null;
    entryNumber: string | null;
  } | null;
}

/** One payment written by POST /api/reports/commissions/pay. */
export interface CommissionPayment extends CommissionRowKey {
  groomerName: string;
  bookingNumber: string | null;
  branchId: string;
  paymentId: string;
  number: string | null;
  journalEntryId: string;
  entryNumber: string | null;
  amount: string;
}

/**
 * What is still owed to one groomer at one branch.
 *
 * COMPUTED FROM THE SAME ROWS A PAYMENT WOULD TAKE, not from the ledger and not
 * from the recap. The recap is one MONTH's earnings; this is everything closed
 * and unpaid, which may span several — and two figures computed two ways is how
 * a reconciliation becomes an argument.
 */
export interface CommissionOutstanding {
  groomerUserId: string;
  branchId: string;
  periods: string[];
  amount: string;
  recordCount: number;
}

/**
 * KOMISI SAYA — one person's own commission.
 *
 * `earned` IS NULL, NOT A ZEROED ROW, for a month with no work. "You earned
 * nothing" and "there is nothing here yet" are different sentences, and a zeroed
 * row says the first when the second is true.
 */
/** The two switches behind the groomer app. Both default OFF. */
/** Booking from the customer app — see `TenantSettings.appBooking`. */
export interface AppBookingSettings {
  /** The start times offered are this many minutes apart (5–120). */
  slotStepMin: number;
  /** How far ahead of now a booking for today must start (0–2880). */
  leadTimeMin: number;
}

export interface GroomerAppSettings {
  /** The groomer sees their own commission summary in the app. */
  showOwnCommission: boolean;
  /** The groomer may take a session nobody holds ("Open Job"). */
  allowOpenJobClaim: boolean;
  /** Closing a session needs an "after" photo. Default OFF (BO, 14 Dec 2026). */
  requireAfterPhoto: boolean;
}

export interface MyCommission {
  period: string | null;
  earned: CommissionRecapRow | null;
  total: string;
  outstanding: CommissionOutstanding;
}

/** Query parameters accepted by GET /api/bookings. All optional. */
export interface BookingListQuery {
  page?: number;
  limit?: number;
  customerId?: string;
  petId?: string;
  /** The bookings saved together — where a save that made several lands. */
  groupId?: string;
  /** Whose work — anybody on any of the booking's sessions. */
  groomerUserId?: string;
  branchId?: string;
  /** Several cabang — repeated params, `$in` on the server (12 Oct 2026). */
  branchIds?: string[];
  /** One status or several — a day sheet usually wants more than one. */
  status?: BookingStatus | BookingStatus[];
  origin?: BookingOrigin;
  /** Calendar dates; the server expands them in the tenant's timezone. */
  scheduledFrom?: string;
  scheduledTo?: string;
  /** Only bookings not already sitting in a POS cart. */
  notPulled?: boolean;
  /**
   * Only work somebody owes for that nobody has billed.
   *
   * NOT THE SAME AS `notPulled`, which looks close enough to be dangerous. That
   * one answers "may the till offer this" and says yes to a DRAFT sitting in an
   * open basket and to a CANCELLED booking — neither of which anybody can bill.
   * This one excludes both, because the screen it feeds says "go and bill these".
   */
  unbilled?: boolean;
}

/**
 * How much work is owed for and unbilled — GET /api/bookings/unbilled-summary.
 *
 * IT EXISTS SO THE PILL CAN CARRY A COUNT before anybody filters. A number that
 * only appeared after you filtered would answer a question you had already
 * asked.
 *
 * TWO COUNTS, because they answer different things: `bookingCount` is how many
 * visits somebody has to raise a bill for, `serviceCount` how many lines those
 * bills will carry.
 */
export interface BookingUnbilledSummary {
  bookingCount: number;
  serviceCount: number;
  /** Decimal string, "0.0000" when there is nothing — never null. */
  total: string;
}

/**
 * GET /api/bookings/service-counts — bookings per catalogue service.
 *
 * BOOKINGS — one per animal, so two dogs having the same bath count twice.
 * An add-on counts where it was ticked. Draft and cancelled work is left out.
 * Every asked id is a key, `0` when nothing used it.
 */
export interface ServiceBookingCounts {
  counts: Record<string, number>;
}

/**
 * GET /api/bookings/first-visits — Grooming's "Hewan baru".
 *
 * For every animal booked in the scope, its EARLIEST live booking on these
 * services, across every cabang and every date. Draft and cancelled bookings
 * are not visits. A ride has no `petId` and is never here.
 */
export interface BookingFirstVisits {
  firsts: { petId: string; bookingId: string; scheduledAt: string }[];
}

/** Which animals to ask about — the board's own line, cabang and period. */
export interface BookingFirstVisitsQuery {
  serviceIds?: string[];
  /** The line's name, matched against `service.serviceType`. */
  serviceType?: string;
  branchIds?: string[];
  scheduledFrom?: string;
  scheduledTo?: string;
}

/**
 * What a booking count may be narrowed to — the catalogue's Cabang and Periode.
 * Calendar dates; the server expands them in the tenant's timezone. All
 * optional: without them the count is all-time, across every branch.
 */
export interface ServiceBookingCountScope {
  branchId?: string;
  /** Several cabang (12 Oct 2026). */
  branchIds?: string[];
  scheduledFrom?: string;
  scheduledTo?: string;
}

/**
 * "Save it anyway" — FR-4 kriteria 4.6.
 *
 * A CLASH IS A WARNING, NOT A REFUSAL: two small dogs at ten really can be
 * handled together sometimes, and the shop is the only one who knows. The server
 * refuses this flag without `bookings:overrideClash` and writes every override
 * to the audit log.
 *
 * LEAVE IS NOT OVERRIDABLE. A groomer who is off is off, and this flag does not
 * change that.
 */

/** Where the work happens. Mirrors BOOKING_LOCATIONS in booking.model.js. */
export type BookingLocation = "in_store" | "in_home";

/**
 * One thing the owner handed over with the animal — barang bawaan pawrents.
 *
 * TWO DATES, NOT A `returned` FLAG. `checkedInAt: null` means it was written
 * down when the booking was taken and never actually handed over, which is not
 * the same as "handed over and given back" — and only the second kind can hold a
 * visit open. A single boolean could not tell them apart.
 */
export interface BookingBelonging {
  _id: string;
  name: string;
  /** How many — "Mangkok × 2" (hotel). */
  qty?: number;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  checkedInBy: string | null;
  checkedOutBy: string | null;
}

/**
 * What an edit sends. `_id` keeps a stored item's check-in when the list is
 * sent back; a new one has none.
 */
export interface BookingBelongingInput {
  _id?: string;
  name: string;
  checkedInAt?: string | null;
}

/**
 * ONE BOOKING IN A CREATE — one animal, one MAIN service.
 *
 * NOTE WHAT IS ABSENT: a price. It is read from the catalogue by the server and
 * never accepted from a client, because a price a client can set is a discount a
 * client can grant. `durationMin` IS accepted, and the asymmetry is deliberate:
 * it is a receptionist recording that this nervous dog takes longer than the
 * catalogue thinks, which is not the same kind of fact at all.
 */
/**
 * THE MEMBERSHIP BENEFIT A BOOKING MEANS TO USE (membership-v1 §8).
 *
 * Since Promosi V1 it HOLDS the quota: a live, unbilled booking counts as used
 * in the period of its own date until it is billed, cancelled or rescheduled.
 * `optionId` null = the best covering option when billed.
 */
export interface PlannedBenefit {
  membershipId: string;
  benefitId: string;
  optionId?: string | null;
}

/**
 * "BENEFIT YANG AKAN DIBERIKAN" (22 October 2026) — a card benefit a booking
 * cannot bill (a product jatah, a perk), ticked as a NOTE for this visit. No
 * quota moves and no price changes. `label` is the server's snapshot of the
 * card's own label; a label sent in is ignored.
 */
export interface PlannedExtra {
  membershipId: string;
  benefitId: string;
  label?: string;
}

export interface CreateBookingEntry {
  /**
   * OMITTED ON A RIDE, and required everywhere else. A card that sends both
   * this and `tripLeg` is refused: the van's animals are `passengerPetIds`.
   */
  petId?: string;
  /** Must be a MAIN service — an add-on goes in `addonServiceIds`. */
  serviceId: string;
  /**
   * ─── PRICE AND DISCOUNT (15 September 2026) ───────────────────────────────
   *
   * Absent or null follows the catalogue. A price different from the quote, or
   * any discount, is refused (403) without `bookings:setPrice`. A price EQUAL to
   * the quote is not a typed price, so the form may always send what it shows.
   */
  price?: string | null;
  discount?: TypedDiscountInput | null;
  /** Only for add-ons ticked in `addonServiceIds`. */
  addonPricing?: {
    serviceId: string;
    price?: string | null;
    discount?: TypedDiscountInput | null;
    /** Overrides the main service's choices for this add-on only. */
    variantChoices?: VariantChoice[];
  }[];
  /**
   * The "Dipilih staf" values the service is priced on (17 September 2026) —
   * one per card the service declares. Add-ons inherit them.
   */
  variantChoices?: VariantChoice[];
  /**
   * The add-ons ticked under the service. Each must be filed `serviceType:
   * "addon"` AND listed in the service's own `addonServiceIds`; the server
   * refuses anything else.
   */
  addonServiceIds?: string[];
  /** Omit to follow the catalogue. 1–1440. */
  durationMin?: number | null;
  /** Null is FR-3's "Belum ditentukan" — a real state, not a gap. */
  groomerUserId?: string | null;
  /** Only on a ride — see `Booking.tripLeg`. */
  tripLeg?: TripLeg | null;
  /**
   * EVERY animal on the ride. Required on a ride (at least one) and refused
   * without `tripLeg` — a ride card sends no `petId` at all.
   */
  passengerPetIds?: string[];
  /**
   * The bookings this ride serves; refused without `tripLeg`. The same
   * customer's, still live, and never another ride. A `per_pet` fare is the
   * catalogue's price once per booking here.
   */
  linkedBookingIds?: string[];
  internalNotes?: string | null;
  customerNotes?: string | null;
  belongings?: { name: string; checkedInAt?: string | null }[];
  /** The membership benefit this booking holds — see `PlannedBenefit`. */
  plannedBenefit?: PlannedBenefit | null;
  /** Ticked add-ons agreed "Tanpa member" (`service.addons[].noMemberBenefit`). */
  noMemberBenefitAddonIds?: string[];
  /** "Benefit yang akan diberikan" — a note, see `PlannedExtra`. */
  plannedExtras?: PlannedExtra[];
}

/**
 * Body of POST /api/bookings — ONE SAVE, 1–10 BOOKINGS, ONE GROUP.
 *
 * The header is what the bookings share: who, where, when, and the trip. Each
 * entry is one booking. The server writes them in one transaction and checks
 * clashes and capacity across the entries as well as against the diary.
 */
export interface CreateBookingInput {
  customerId: string;
  branchId: string;
  scheduledAt: string;
  status?: BookingStatus;
  origin?: BookingOrigin;
  notes?: string | null;
  /**
   * Where the work happens — and it NARROWS what may be booked: a service that
   * does not list this location in its own `serviceLocations` is refused.
   */
  location?: BookingLocation;
  /** Written onto every booking of the group; editable per booking after. */
  pickupRequested?: boolean;
  deliveryRequested?: boolean;
  /** Null means the customer's stored address, not "no address". */
  tripAddress?: string | null;
  /** The two ends of a ride — required together on an antar-jemput save. */
  tripOrigin?: TripPointInput | null;
  tripDestination?: TripPointInput | null;
  /**
   * WHERE THE GROOMER GOES — required, with its pin, when `location` is
   * `in_home`. The customer must also have a phone number, and the distance must
   * fall in a zone; the server refuses either in Indonesian.
   */
  visitAddress?: TripPointInput | null;
  /**
   * "Save it anyway" — FR-4 kriteria 4.6. A CLASH IS A WARNING, NOT A REFUSAL;
   * the server refuses this flag without `bookings:overrideClash`. LEAVE IS NOT
   * OVERRIDABLE.
   */
  forceClash?: boolean;
  /** Join an existing group (the same customer's) instead of starting one. */
  groupId?: string;
  /**
   * "Diskon seluruh booking", measured against what the entries come to after
   * their own discounts and split across them by that figure. Needs
   * `bookings:setPrice`.
   */
  bookingDiscount?: TypedDiscountInput | null;
  bookings: CreateBookingEntry[];
}

/** `201` from POST /api/bookings — the group, and every booking it made. */
export interface CreateBookingResult {
  groupId: string;
  bookings: Booking[];
}

/**
 * Body of PATCH /api/bookings/:id — ONE booking, flat.
 *
 * `status` IS DELIBERATELY ABSENT — it moves through its own route, because a
 * transition has rules a `$set` cannot express. A billed booking, or one whose
 * work is completed, may not have its service or price changed; the server
 * answers 409. Changing `customerId` takes the booking out of its group.
 */
export interface UpdateBookingInput {
  customerId?: string;
  petId?: string;
  serviceId?: string;
  addonServiceIds?: string[];
  /** New "Dipilih staf" values — re-quotes the line in its agreed zone. */
  variantChoices?: VariantChoice[];
  /**
   * ─── A PRICE AND A DISCOUNT ON AN EDIT (24 September 2026) ────────────────
   *
   * They were create-only, so correcting a fare meant cancelling the booking
   * and writing it again. Both need `bookings:setPrice`, asked for only when
   * the payload carries one — an edit that moved the driver does not.
   *
   * ⚠️ `null` IS A REAL VALUE, not "leave it alone": it puts the line back on
   * the catalogue. Omit the field to carry the typed price forward.
   */
  price?: string | null;
  discount?: TypedDiscountInput | null;
  /** The same, per add-on. Sent whole — a row left out keeps what it had. */
  addonPricing?: {
    serviceId: string;
    price?: string | null;
    discount?: TypedDiscountInput | null;
  }[];
  durationMin?: number | null;
  groomerUserId?: string | null;
  internalNotes?: string | null;
  customerNotes?: string | null;
  /**
   * SENT WHOLESALE: what this list holds IS the booking's belongings afterwards.
   */
  belongings?: BookingBelongingInput[];
  scheduledAt?: string;
  branchId?: string;
  notes?: string | null;
  location?: BookingLocation;
  pickupRequested?: boolean;
  deliveryRequested?: boolean;
  tripAddress?: string | null;
  /** The two ends of a ride — required together on an antar-jemput save. */
  tripOrigin?: TripPointInput | null;
  tripDestination?: TripPointInput | null;
  /** Refused with 409 once the groomer has set off. */
  visitAddress?: TripPointInput | null;
  tripLeg?: TripLeg | null;
  /** Who is in the van. Does NOT re-quote — see `linkedBookingIds`. */
  passengerPetIds?: string[];
  /** The bookings the ride serves. Re-quotes a `per_pet` ride. */
  linkedBookingIds?: string[];
  /** `null` clears the plan (and releases its hold). */
  plannedBenefit?: PlannedBenefit | null;
  /** Replaces the add-ons agreed "Tanpa member"; absent keeps them. */
  noMemberBenefitAddonIds?: string[];
  /** Replaces the noted benefits; absent keeps them, `[]` clears. */
  plannedExtras?: PlannedExtra[];
  forceClash?: boolean;
}
/**
 * The four kinds of real money movement a POS sale can settle through. Mirrors
 * CHANNEL_TYPES in paymentChannel.model.js.
 *
 * `piutang` is absent on purpose although the POS shows it as a fifth tab: it is
 * a route to AR rather than a place money arrived, so it has no channel row.
 */
/**
 * `giro` ARRIVED WITH THE PURCHASING SIDE. It had no meaning at a till — nobody
 * hands a shop a post-dated cheque — but it is one of four ways a shop settles a
 * supplier invoice, so it is a channel type that only moves money OUT.
 */
export type PaymentChannelType = "cash" | "transfer" | "qris" | "edc" | "giro";

/** Which way money moves through a channel. */
export type ChannelDirection = "in" | "out";

/**
 * A payment channel, as returned by GET /api/payment-channels. One named place
 * money can arrive — "BCA — 8730123456" — and the account it debits.
 *
 * `branchId: null` is the TENANT-WIDE scope, not "unset". A branch's channel
 * list returns its own channels plus every tenant-wide one.
 */
export interface PaymentChannel {
  _id: string;
  tenantId: string;
  type: PaymentChannelType;
  name: string;
  /** The COA account a payment through this channel debits. Always an asset. */
  accountId: string;
  /** Only meaningful for qris/edc; the API refuses a rate on the other two. */
  mdrPercent: number;
  /**
   * Which directions this channel may be used in.
   *
   * A NARROWING, not a grant: it defaults to everything the TYPE structurally
   * allows, so a channel that never mentions it behaves the way its type
   * implies. What it buys is the case the type cannot express — a tenant with
   * two bank accounts who receives into one and pays out of the other.
   */
  usableFor: ChannelDirection[];
  /** null = every branch. */
  branchId: string | null;
  requiresReference: boolean;
  sortOrder: number;
  isActive: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Query parameters accepted by GET /api/payment-channels. All optional. */
export interface PaymentChannelListQuery {
  page?: number;
  limit?: number;
  type?: PaymentChannelType;
  /** Returns this branch's channels AND the tenant-wide ones. */
  branchId?: string;
  isActive?: boolean;
  search?: string;
  includeDeleted?: boolean;
  /**
   * `out` is what the supplier payment picker asks for.
   *
   * Matches a channel that DECLARES the direction, and also one that declares
   * nothing but is a type implying it — every channel written before the field
   * existed is the second kind, and a stricter filter would hide all of them.
   */
  usableFor?: ChannelDirection;
}

/** Body of POST /api/payment-channels. */
export interface CreatePaymentChannelInput {
  type: PaymentChannelType;
  name: string;
  accountId: string;
  branchId?: string | null;
  mdrPercent?: number;
  requiresReference?: boolean;
  sortOrder?: number;
  isActive?: boolean;
}

/**
 * Body of PATCH /api/payment-channels/:id — every field optional, but the
 * backend rejects an empty body.
 *
 * `type` IS editable; it moves the channel to another tab and re-scopes its name
 * uniqueness, which the server checks against the destination type.
 */
export interface UpdatePaymentChannelInput {
  type?: PaymentChannelType;
  name?: string;
  accountId?: string;
  branchId?: string | null;
  mdrPercent?: number;
  requiresReference?: boolean;
  sortOrder?: number;
  isActive?: boolean;
}

/**
 * A service, as returned by GET /api/services. Something a tenant sells the
 * DOING of — grooming, penitipan, vaksinasi.
 *
 * NOT a `Product` with a flag. A service owns no stock, posts no HPP line, and
 * credits a different revenue account; the two are separate collections and
 * separate permission features. The POS searches them together, which is a query
 * over both rather than a reason to share a type.
 *
 * `price` is a STRING, never a number — the API returns and accepts the decimal
 * as written, because JSON.parse("199999.99") is already not 199999.99.
 */
/**
 * Whether a service is booked directly (`main`) or only ever tagged onto one
 * (`addon`). Mirrors SERVICE_TYPES in service.model.js.
 */
export type ServiceType = "main" | "addon";

/**
 * The three facts a service's price may vary by. Mirrors VARIANT_AXES in
 * service.model.js — a CLOSED list, unlike a product's free-text `variantAxes`,
 * because a service varies by what is standing on the table.
 */
export type ServiceVariantAxis = "petType" | "sizeCategory" | "furType";

/**
 * ANY KEY A SERVICE'S `variantAxes` MAY HOLD (17 September 2026): one of the
 * pet's three facts (`ServiceVariantAxis`), `"zone"`, or the id of a "Dipilih
 * staf" card — see `VariantOption.axisKey`.
 */
export type VariantAxisKey = ServiceVariantAxis | "zone" | (string & {});

/** One "Dipilih staf" value a variant is priced on, or a line was sold on. */
export interface VariantChoice {
  /** The card's id. */
  optionId: string;
  /** One of the card's `values[].code`. */
  code: string;
}

/** A choice as a sold line remembers it — the card's name and the value's word. */
export interface VariantChoiceSnapshot extends VariantChoice {
  name: string;
  label: string;
}

/** The zone a sold line was priced in, and the distance it was measured at. */
export interface ZoneSnapshot {
  zoneId: string;
  name: string;
  distanceKm: number | null;
}

/** Where a card's values come from — see `VariantOption`. */
export type VariantOptionSource =
  "species" | "size" | "furType" | "zone" | "staff";

/** A value of a "Dipilih staf" card. */
export interface VariantOptionValue {
  code: string;
  label: string;
  sortOrder: number;
  /** Retired: kept for services already priced on it, not offered to new ones. */
  isActive: boolean;
}

/**
 * One Opsi Varian card, as GET /api/variant-options returns it.
 *
 * `species` / `size` / `furType` — "Otomatis" from the pet; values are the
 * tenant's pet options of that type. `zone` — "Otomatis" from the customer's
 * pin and the branch; values are zones. `staff` — "Dipilih staf" at booking,
 * till and invoice; the only source whose values are on the card.
 */
export interface VariantOption {
  _id: string;
  tenantId: string;
  name: string;
  nameKey: string;
  description: string | null;
  source: VariantOptionSource;
  /** The pet's three and the trip card — seeded, never deleted. */
  builtIn: boolean;
  /**
   * "trip" on the system card "Perjalanan" (16 November 2026): values
   * `one_way` ("Antar / Jemput") and `round_trip` ("Antar + Jemput"), fixed,
   * answered by the trip somebody picks. Null on every other card.
   */
  systemKey?: "trip" | "roomType" | null;
  values: VariantOptionValue[];
  sortOrder: number;
  /** What a service's `variantAxes` uses for this card. */
  axisKey: VariantAxisKey;
  /**
   * The kinds of service this card is offered for (22 September 2026) — EMPTY
   * MEANS EVERY KIND. A filter for the service form, not a rule the server
   * enforces. Optional for older responses.
   */
  serviceKinds?: ServiceKind[];
  /** Live services declaring this axis. */
  serviceCount: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * What the product itself sells — Grooming, Hotel, Antar-Jemput — fixed words,
 * unlike the tenant's own business lines (22 September 2026, hardcoded on
 * request). Mirrors SERVICE_KINDS in variantOption.model.js.
 */
export const SERVICE_KINDS = ["grooming", "hotel", "pickup-delivery"] as const;

export type ServiceKind = (typeof SERVICE_KINDS)[number];

export const SERVICE_KIND_LABELS: Record<ServiceKind, string> = {
  grooming: "Grooming",
  hotel: "Hotel",
  "pickup-delivery": "Antar-Jemput",
};

/** Where a service is performed. Mirrors SERVICE_LOCATIONS. */
export type ServiceLocation = "in_home" | "in_store";

/**
 * One priced combination of the axes a service declares. Only the fields named
 * in the service's `variantAxes` are populated; the rest are null.
 *
 * The values are the PET's own vocabulary, deliberately — and since
 * 25 September 2026 they are its `_id`s, the same `PetOptionId` a pet profile
 * records. They were codes; both ends of the comparison are ids now, so
 * `utils/serviceVariant.ts` matches `pet.species` against `variant.petType`
 * without translating either.
 */
export interface ServiceVariant {
  petType: PetOptionId | null;
  sizeCategory: PetOptionId | null;
  furType: PetOptionId | null;
  /** The zone this row prices, when the service varies by `"zone"`. */
  zoneId?: string | null;
  /** One value per "Dipilih staf" axis the service declares. */
  choices?: VariantChoice[];
  /** Decimal as a string, e.g. "120000.0000". */
  price: string;
  /**
   * This variant's own length, in minutes (13 September 2026). A variant
   * service has no service-level `durationMin`. Null only on a variant stored
   * before the field whose service had no duration either.
   */
  durationMin: number | null;
  /**
   * Whether this variant may be sold. An inactive one is still SHOWN, but
   * cannot be chosen — the server refuses a new line for it.
   */
  isActive: boolean;
}

/**
 * How a service is charged — mirrors BILLING_UNITS in service.model.js.
 * `per_visit` is stored and shown; billing still charges per animal until the
 * antar-jemput feature that needs it arrives.
 */
export type ServiceBillingUnit = "per_pet" | "per_visit" | "per_night";

export interface Service {
  _id: string;
  tenantId: string;
  name: string;
  /** Quick-entry code, uppercased, required and unique per tenant. */
  code: string;
  /** One image, not a gallery — the same shape a category's picture takes. */
  image: MediaAsset | null;
  /*
    NO `businessLineId` (removed 6 Okt 2026): a service has no lini of its own.
    The lini of its sales is the rule of the sub akun it is booked to.
  */
  salesAccountId: string | null;
  /** The sub akun under `salesAccountId` — required once that account has active ones. */
  salesSubAccountId?: string | null;
  categoryId: string | null;
  /**
   * Decimal as a string, e.g. "150000.0000" — or NULL when `hasVariants` is
   * true, where each variant carries its own price instead.
   */
  price: string | null;
  /**
   * A FLAT service's length, in minutes. NULL when `hasVariants` is true — each
   * variant carries its own (13 September 2026). Read an animal's length with
   * `priceForPet`, which picks the right one.
   */
  durationMin: number | null;
  /** Per animal or per visit — see `ServiceBillingUnit`. */
  billingUnit: ServiceBillingUnit;
  /**
   * Grooming, Hotel or Antar-Jemput (22 September 2026) — which Opsi Varian
   * cards the service is offered. Null on an add-on, and on a service saved
   * before the field until it is answered.
   */
  serviceKind?: ServiceKind | null;
  /**
   * AN ADD-ON's kinds — which main services offer it (22 September 2026).
   * Empty is every kind. Always empty on a main service.
   */
  serviceKinds?: ServiceKind[];
  description: string | null;
  /** Whether the price depends on the pet — see `variants`. */
  hasVariants: boolean;
  variantAxes: VariantAxisKey[];
  variants: ServiceVariant[];
  /** The stops a booking of this service moves through. */
  sessions: string[];
  /**
   * EACH TAHAPAN'S SHARE OF THE COMMISSION, in per cent, position for position
   * with `sessions`. `[]` splits evenly; otherwise integers 0–100 summing to
   * exactly 100 — the server refuses anything else.
   */
  sessionWeights: number[];
  /**
   * A HOTEL tahapan's default clock time (21 November 2026), position for
   * position with `sessions` — "HH:mm" or null for "whenever". `[]` = none.
   */
  sessionTimes?: (string | null)[];
  /** The room types a HOTEL service is sold in — "Berlaku untuk". */
  roomTypeIds?: string[];
  /** Jenis hewan (species ids) a hotel service takes; empty = every kind (23 November 2026). */
  petTypeIds?: string[];
  /** `true` means every branch, now and as new ones open — `branchIds` is []. */
  allBranches: boolean;
  branchIds: string[];
  serviceType: ServiceType;
  /** Only a `main` service carries these, and only ids of `addon` services. */
  addonServiceIds: string[];
  /**
   * ─── AN ADD-ON'S OWN SETTINGS (17 September 2026) ─────────────────────────
   * Only an `addon` carries values; the server resets them on a `main`
   * service. Edited on Master › Layanan › Add-on.
   *
   * An add-on's TAHAPAN are its `sessions` since 22 September 2026, several
   * allowed — it was one `addonStepId`.
   *
   * Whether selling it earns commission. Copied onto a booking when booked.
   */
  commissionable: boolean;
  /** Whether it may be chosen without a main service — read by the booking card (16 November 2026). */
  soldSeparately: boolean;
  /** What the price covers, for a storefront to list — not the description. */
  included: string[];
  serviceLocations: ServiceLocation[];
  pickupDeliveryAvailable: boolean;
  taxExempt: boolean;
  /** Still offered at the till. Orthogonal to `deletedAt`. */
  isActive: boolean;
  /** Soft-delete marker; non-null means deleted (restorable), null means live. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * The orderings GET /api/services accepts — SERVICE_SORTS on the server (BO
 * header sorting, 20 October 2026). `nameAsc` is the default, the menu order
 * the catalogue always had. Harga and Durasi rank by the LOW end of what their
 * cells print (a flat service's own value, or the cheapest / shortest ACTIVE
 * variant), with a service that has none last in both directions.
 */
export type ServiceSort =
  | "nameAsc"
  | "nameDesc"
  | "priceAsc"
  | "priceDesc"
  | "durationAsc"
  | "durationDesc";

/** Query parameters accepted by GET /api/services. All optional. */
export interface ServiceListQuery {
  page?: number;
  limit?: number;
  categoryId?: string;
  /** "Every addon" — the addon picker's list. */
  serviceType?: ServiceType;
  /**
   * WHICH KELOMPOK LAYANAN — grooming / hotel / pickup-delivery
   * (29 September 2026).
   *
   * Matches a MAIN service's own `serviceKind` and an ADD-ON's `serviceKinds`
   * list alike, and an add-on that declares no kinds matches every value —
   * "offered with everything" is what an empty list means there. Added for the
   * membership benefit form's cascading picker, where choosing a kelompok
   * narrows the services offered below it.
   */
  serviceKind?: string;
  /** Only services offered at that branch, `allBranches` ones included. */
  branchId?: string;
  /** Available at ANY of these cabang (12 Oct 2026). */
  branchIds?: string[];
  isActive?: boolean;
  /**
   * Where the work is done. `in_store` includes a service with no location
   * stored — one priced before the field existed was a shop service.
   */
  location?: ServiceLocation;
  /**
   * Services that can be sold for this animal: priced regardless of species,
   * or with a variant for this one.
   */
  petType?: PetOptionId;
  /** Free-text over name / code. */
  search?: string;
  includeDeleted?: boolean;
  /** A SERVICE_SORTS name; the server defaults to `nameAsc`. */
  sort?: ServiceSort;
}

/** One variant as the form sends it — the same shape, price as typed. */
export interface ServiceVariantInput {
  petType?: PetOptionId | null;
  sizeCategory?: PetSize | null;
  furType?: PetFurType | null;
  zoneId?: string | null;
  choices?: VariantChoice[];
  price: string;
  /**
   * Required: a variant service has no service-level duration. Null only on a
   * HOTEL service, which bills by the night (21 November 2026).
   */
  durationMin: number | null;
  /** Omitted = on. */
  isActive?: boolean;
}

/**
 * Body of POST /api/services. `name`, `code` and
 * `serviceLocations` are required; `tenantId` and `createdBy` come from the
 * session.
 *
 * `price` MUST be sent as a string. A numeric one is a 400 — see the Service
 * type. It is required unless `hasVariants` is true, and FORBIDDEN when it is:
 * a service is priced flat or per variant, never both.
 *
 * `durationMin` FOLLOWS THE PRICE: required on a flat service, forbidden when
 * `hasVariants` is true — each variant then carries its own.
 */
export interface CreateServiceInput {
  name: string;
  code: string;
  durationMin?: number;
  billingUnit?: ServiceBillingUnit;
  serviceKind?: ServiceKind | null;
  /** An add-on's kinds — empty is every kind. */
  serviceKinds?: ServiceKind[];
  serviceLocations: ServiceLocation[];
  price?: string;
  image?: MediaAsset | null;
  salesAccountId?: string | null;
  salesSubAccountId?: string | null;
  categoryId?: string | null;
  description?: string | null;
  hasVariants?: boolean;
  variantAxes?: VariantAxisKey[];
  variants?: ServiceVariantInput[];
  sessions?: string[];
  /** See `Service.sessionWeights`. `[]` = split evenly. */
  sessionWeights?: number[];
  /** See `Service.sessionTimes`. */
  sessionTimes?: (string | null)[];
  /** See `Service.roomTypeIds`. */
  roomTypeIds?: string[];
  /** Jenis hewan (species ids) a hotel service takes; empty = every kind (23 November 2026). */
  petTypeIds?: string[];
  allBranches?: boolean;
  branchIds?: string[];
  serviceType?: ServiceType;
  addonServiceIds?: string[];
  included?: string[];
  pickupDeliveryAvailable?: boolean;
  taxExempt?: boolean;
  isActive?: boolean;
}

/**
 * Body of PATCH /api/services/:id — every field optional, but the backend
 * rejects an empty body.
 *
 * The variant fields may be sent in any combination: the server reads the
 * stored document for whichever half a patch leaves out before deciding whether
 * the result is a valid flat-priced or variant-priced service.
 */
export interface UpdateServiceInput {
  name?: string;
  code?: string;
  image?: MediaAsset | null;
  salesAccountId?: string | null;
  salesSubAccountId?: string | null;
  categoryId?: string | null;
  price?: string;
  /** A flat service's minutes. Refused beside `hasVariants: true`. */
  durationMin?: number;
  billingUnit?: ServiceBillingUnit;
  serviceKind?: ServiceKind | null;
  /** An add-on's kinds — empty is every kind. */
  serviceKinds?: ServiceKind[];
  description?: string | null;
  hasVariants?: boolean;
  variantAxes?: VariantAxisKey[];
  variants?: ServiceVariantInput[];
  sessions?: string[];
  /** See `Service.sessionWeights`. `[]` = split evenly. */
  sessionWeights?: number[];
  /** See `Service.sessionTimes`. */
  sessionTimes?: (string | null)[];
  /** See `Service.roomTypeIds`. */
  roomTypeIds?: string[];
  /** Jenis hewan (species ids) a hotel service takes; empty = every kind (23 November 2026). */
  petTypeIds?: string[];
  allBranches?: boolean;
  branchIds?: string[];
  serviceType?: ServiceType;
  addonServiceIds?: string[];
  commissionable?: boolean;
  soldSeparately?: boolean;
  included?: string[];
  serviceLocations?: ServiceLocation[];
  pickupDeliveryAvailable?: boolean;
  taxExempt?: boolean;
  isActive?: boolean;
}

/**
 * Which of the four lists a pet option belongs to — named after the pet field
 * that stores it. Mirrors PET_OPTION_TYPES in petOption.model.js.
 */
export type PetOptionType = "species" | "breed" | "size" | "furType";

/**
 * One word in a tenant's vocabulary for an animal, as GET /api/pet-options
 * returns it (14 September 2026).
 *
 * THERE IS NO `code` (25 September 2026). Everything that named an option —
 * a pet, a service variant's axis, a key of `sizeNominal`, a booking's frozen
 * `petSize`, and a breed's own `speciesId` — holds its `_id`. `label` is the
 * only word, and it is free to change; render it with
 * `usePetOptions().label(type, id)` rather than anything stored.
 */
export interface PetOption {
  _id: string;
  tenantId: string;
  type: PetOptionType;
  /**
   * LEGACY, AND ONLY EVER READ (25 September 2026). The field is gone from the
   * schema; documents written before that day still carry it, so `.lean()`
   * hands it back and `usePetOptions().label` tries it as a fallback. Nothing
   * sends it and nothing new has one.
   */
  code?: string;
  label: string;
  /**
   * WHICH ANIMAL A BREED IS FOR (18 September 2026) — a `species` option's
   * `_id` (a code until 25 September 2026). Only a breed carries one; null
   * means the shop has not said, and the breed is offered for every animal.
   */
  speciesId?: string | null;
  /**
   * A SIZE'S WEIGHT RANGE in kg, `[min, max)` — min included, max excluded.
   * Only a `size` carries one; null means none stated, and a null max with a
   * min is open-ended ("≥ min").
   */
  minWeightKg?: number | null;
  maxWeightKg?: number | null;
  /** Position within its list, ascending — sizes go smallest first. */
  sortOrder: number;
  /**
   * Still offered. A retired option is refused for a NEW choice, but a pet or a
   * variant that already holds it keeps it and saves unchanged.
   */
  isActive: boolean;
  createdBy: string | null;
  /** Soft-delete marker; refused by the API while a live pet or service uses the code. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Query parameters accepted by GET /api/pet-options. Reading needs a session
 * and no permission — every screen that records an animal reads this list.
 */
export interface PetOptionListQuery {
  page?: number;
  limit?: number;
  type?: PetOptionType;
  /** Omit for both states. */
  isActive?: boolean;
  /** Free text over the label. */
  search?: string;
  includeDeleted?: boolean;
}

/**
 * Body of POST /api/pet-options. `sortOrder` defaults to the end of the list.
 *
 * NO `code`: the server stopped deriving one on 25 September 2026, and the Joi
 * schema strips anything it does not name — which is how `speciesCode` went on
 * being sent and silently dropped for two days.
 */
export interface CreatePetOptionInput {
  type: PetOptionType;
  label: string;
  /** Only on a `breed` — see `PetOption.speciesId`. */
  speciesId?: string | null;
  /** Only on a `size` — see `PetOption.minWeightKg`. */
  minWeightKg?: number | null;
  maxWeightKg?: number | null;
  sortOrder?: number;
  isActive?: boolean;
}

/**
 * Body of PATCH /api/pet-options/:id. No `type`: which list an option belongs
 * to is settled when it is created. The label IS freely editable — every
 * document that names an option holds its `_id`, so renaming rewrites nothing.
 */
export interface UpdatePetOptionInput {
  label?: string;
  speciesId?: string | null;
  minWeightKg?: number | null;
  maxWeightKg?: number | null;
  sortOrder?: number;
  isActive?: boolean;
}

/**
 * One TAHAPAN on the tenant's list, as GET /api/service-steps returns it
 * (14 September 2026) — what a service's `sessions` pick from.
 *
 * SERVICES STORE THE NAME, not this id: `Service.sessions` is still `string[]`
 * and a booking still copies the name onto each turn. Renaming a step rewrites
 * the services of its line (`renamedServiceCount`), never a booking.
 */
export interface ServiceStep {
  _id: string;
  tenantId: string;
  /* No kind: ONE LIST PER TENANT, every service picks from it (22 Sep 2026). */
  name: string;
  /** The lowercased name the list is unique on — "Mandi" and "mandi" are one step. */
  nameKey: string;
  /** Position in the picker, ascending. */
  sortOrder: number;
  /** Retired steps cannot be added to a service; a service holding one keeps it. */
  isActive: boolean;
  /** Estimasi in minutes; null when not filled in (22 November 2026). */
  estimateMinutes?: number | null;
  /** Jam default (hotel), "HH:mm" — prefills a hotel step's time; null = none. */
  hotelTime?: string | null;
  /** Catatan — optional free text (22 November 2026). */
  note?: string | null;
  /**
   * Dipakai di (23 November 2026). Missing on a step stored before the field —
   * read it through `stepUsedIn`, which treats that as every kind.
   */
  usedIn?: ServiceKind[];
  createdBy: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Live services listing this step. Present on list reads. */
  serviceCount?: number;
  /** On a PATCH that renamed it: how many services were rewritten. */
  renamedServiceCount?: number;
}

/**
 * An antar-jemput distance band, per tenant, as /api/zones returns it
 * (17 September 2026).
 *
 * THE RANGE IS HALF-OPEN — `[minKm, maxKm)`: "1–3" holds 1 up to 2.999, not 3,
 * so the next zone may start at exactly 3. No two live zones of a tenant
 * overlap; the server answers 409 naming the zone hit.
 */
export interface Zone {
  _id: string;
  tenantId: string;
  name: string;
  /** The lowercased name the list is unique on. */
  nameKey: string;
  description: string | null;
  /** Inclusive, in km. */
  minKm: number;
  /** Exclusive, in km. Always above `minKm`. */
  maxKm: number;
  createdBy: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * A hotel room type, as /api/hotel-room-types returns it (21 November 2026).
 * `numbered` holds units with codes; `zone` holds up to `capacity` animals.
 */
export type HotelRoomTypeMode = "numbered" | "zone";

export interface HotelRoomUnit {
  _id?: string;
  code: string;
  underRepair: boolean;
}

export interface HotelRoomType {
  _id: string;
  tenantId: string;
  branchId: string;
  name: string;
  petTypeIds: string[];
  mode: HotelRoomTypeMode;
  units: HotelRoomUnit[];
  petsPerUnit: number;
  capacity: number;
  closed: boolean;
  facilities: string | null;
  isActive: boolean;
  /** Animals it can take on one night, with nothing booked. */
  usableCapacity: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HotelRoomTypeListQuery {
  page?: number;
  limit?: number;
  search?: string;
  branchId?: string;
  branchIds?: string[];
  isActive?: boolean;
}

export interface HotelRoomTypeInput {
  branchId: string;
  name: string;
  petTypeIds: string[];
  mode: HotelRoomTypeMode;
  units?: HotelRoomUnit[];
  petsPerUnit?: number;
  capacity?: number;
  closed?: boolean;
  facilities?: string | null;
  isActive?: boolean;
}

export interface ZoneListQuery {
  page?: number;
  limit?: number;
  search?: string;
  includeDeleted?: boolean;
}

export interface CreateZoneInput {
  name: string;
  description?: string | null;
  minKm: number;
  maxKm: number;
}

export type UpdateZoneInput = Partial<CreateZoneInput>;

/** Query parameters accepted by GET /api/service-steps (`services:read`). */
export interface ServiceStepListQuery {
  page?: number;
  limit?: number;
  isActive?: boolean;
  search?: string;
  includeDeleted?: boolean;
}

/**
 * Body of POST /api/service-steps (`services:update` — so the Tahapan card can
 * add a missing step on the spot). 409 when the list already has the name.
 */
export interface CreateServiceStepInput {
  /** ≤ 60 characters — what a booking turn can hold. */
  name: string;
  sortOrder?: number;
  isActive?: boolean;
  estimateMinutes?: number | null;
  hotelTime?: string | null;
  note?: string | null;
  usedIn?: ServiceKind[];
}

/** Body of PATCH /api/service-steps/:id. No `businessLineId`. */
export interface UpdateServiceStepInput {
  name?: string;
  sortOrder?: number;
  isActive?: boolean;
  estimateMinutes?: number | null;
  hotelTime?: string | null;
  note?: string | null;
  usedIn?: ServiceKind[];
}

/**
 * A `species` option CODE. These four were closed unions mirroring enums on
 * pet.model.js; since 14 September 2026 the lists are tenant data
 * (`petoptions`), so any string the tenant has made an option is legal. The
 * names are kept so a reader still sees WHICH list a field draws from.
 *
 * ⚠️ ALMOST NOTHING USES THESE ANY MORE (25 September 2026). A service
 * variant's axes, `bookings.petSize` and the `sizeNominal` keys all moved to
 * `PetOptionId`, along with the pet itself. What is left is an invoice line's
 * `petSpecies`, which is a SNAPSHOT of a word rather than a pointer.
 *
 * Prefer `PetOptionId` for anything that names a row. These four remain for the
 * few places that store a word as it was at the time.
 */
export type PetSpecies = string;

/** A `breed` option code. `domestic` is the seeded mixed-breed answer. */
export type PetBreed = string;

/** A `furType` option code. */
export type PetFurType = string;

/** A `size` option code. */
export type PetSize = string;

/**
 * A pet-option's `_id` — what a PET stores for its species, breed, size and
 * coat since 25 September 2026.
 *
 * ─── WHY A PET AND A VARIANT DISAGREE ──────────────────────────────────────
 *
 * The four lists have a CRUD screen behind them now, and a code is the wrong
 * key for a pet to hold: it is a second identity for a row that already has
 * one, and holding it made the code immutable for everybody. An id survives any
 * edit the settings screen offers.
 *
 * A SERVICE VARIANT KEPT ITS CODES, and so did every frozen fact — a booking's
 * `petSize`, an invoice line's `petSpecies`, a `sizeNominal` key. A price grid
 * is the tenant's own vocabulary; the rest are HISTORY, which is allowed to
 * outlive the row it was copied from. The server resolves a pet's ids back to
 * codes wherever those meet (`PetRepository#findVariantFactsByIds`), so nothing
 * on this side has to.
 *
 * `usePetOptions().label()` and `.code()` accept either and resolve both, so a
 * screen showing a pet and a variant side by side needs one helper.
 */
export type PetOptionId = string;

/**
 * `unknown` is a REAL value, not a missing one: a rescue arrives unsexed and
 * "nobody has checked yet" is the honest answer. Mirrors PET_SEXES.
 */
export type PetSex = "male" | "female" | "unknown";

/**
 * A pet, as returned by GET /api/pets. An animal one of the tenant's customers
 * brings in.
 *
 * TWO LIFECYCLE AXES, unlike Customer's one. `isActive: false` means the animal
 * is no longer in the tenant's care — it passed away, or was rehomed — while its
 * history stays true. `deletedAt` means the record should never have existed: a
 * duplicate, a typo saved twice. Conflating them would force a shop to delete a
 * dead pet to stop it appearing in a booking dropdown, taking its grooming
 * history with it.
 *
 * `customerId` is set at creation and never changed — see UpdatePetInput.
 */
/** How the shop handles this animal. Tags are normalised: lowercase, hyphens. */
export interface PetPreferences {
  text: string | null;
  tags: string[];
}

/**
 * `severe` IS THE ONE THAT RAISES A RED WARNING on the booking form. That is the
 * whole reason allergies are a list with a severity rather than a paragraph — a
 * sentence cannot be asked which of the things in it is dangerous.
 */
export type PetAllergySeverity = "severe" | "mild";

export interface PetAllergy {
  name: string;
  severity: PetAllergySeverity;
  note: string | null;
}

export interface PetCondition {
  name: string;
  foundAt: string | null;
  note: string | null;
}

/**
 * Dose and frequency are SEPARATE, because the reader is somebody about to board
 * the animal overnight and hand it a tablet. "1 tablet" and "twice a day" answer
 * two different questions, and one string is where the second goes missing.
 */
export interface PetMedication {
  name: string;
  dose: string | null;
  frequency: string | null;
  since: string | null;
}

/**
 * `nextDueAt` is STORED, not derived — intervals differ by vaccine and by vet.
 * `givenAt` is REQUIRED (BO, 27 Dec 2026 — "next due only" was refused).
 */
export interface PetVaccination {
  type: string;
  givenAt: string;
  nextDueAt: string | null;
}

/**
 * What the owner wrote about the pet in the Pawship app (27 Dec 2026, SPEK
 * P1). Written only by the integration API; staff see it read-only.
 */
export interface PetAppProfile {
  personality: string[];
  loves: string[];
  careful: string[];
  food: { main: string | null; portion: string | null; times: string[]; treats: string | null };
  walks: string[];
  medsTime: string | null;
  note: string | null;
  updatedAt: string | null;
}

/** PUT /pets/:id/app-profile — the whole profile, without the server's stamp. */
export type UpdatePetAppProfileInput = Omit<PetAppProfile, "updatedAt">;

export interface PetMedical {
  allergies: PetAllergy[];
  conditions: PetCondition[];
  medications: PetMedication[];
  vaccinations: PetVaccination[];
  /** Who to ring when something goes wrong. A name with no number is unusable. */
  vet: { clinicName: string | null; phone: string | null };
}

/**
 * One thing that happened to an animal — FR-5's timeline.
 *
 * ONE FLAT SHAPE FOR EVERY SOURCE, not three named buckets, so a fourth source
 * (hotel stays, when that module exists) appears without a new shape to render.
 */
export interface PetTimelineEntry {
  kind: "booking" | "pos" | "invoice";
  at: string;
  /** What was done — the service name. */
  title: string;
  /** The document number a human reads off a note. */
  reference: string | null;
  amount: string | null;
  bookingId?: string;
  status?: BookingStatus;
  durationMin?: number | null;
  groomerName?: string | null;
  /**
   * THE INTERNAL ONE ONLY. The timeline is what a groomer reads before touching
   * an animal it has not met; a message written for the owner about one visit
   * would turn a handling history into a mailbox.
   */
  internalNotes?: string | null;
}

/**
 * The three figures above the timeline.
 *
 * THEY IGNORE THE LIST'S FILTER, deliberately: "terakhir dilayani" has one
 * answer, and a version that moved when somebody narrowed the list to
 * grooming-only would be answering a different question from the one its label
 * asks.
 */
export interface PetTimeline {
  summary: {
    lastServedAt: string | null;
    /** Visits, not rows — a bath and a nail trim on one booking is one visit. */
    visitCount: number;
    topGroomerName: string | null;
  };
  entries: PetTimelineEntry[];
}

export interface Pet {
  _id: string;
  tenantId: string;
  customerId: string;
  /** `PET-0001` — server-issued; null for pets registered before the series. */
  code?: string | null;
  name: string;
  /** An option's `_id`, not its code — see `PetOptionId`. */
  species: PetOptionId;
  sex: PetSex;
  breed: PetOptionId | null;
  furType: PetOptionId | null;
  size: PetOptionId | null;
  /**
   * THE TENANT'S WORD FOR EACH OF THE FOUR, resolved by the server on every
   * read (25 September 2026).
   *
   * A code degraded to something readable when the client could not resolve it;
   * an id degrades to nothing, so the label rides along and a row renders
   * correctly from the response alone — the same argument `petSpeciesLabel` on
   * an invoice line makes. `null` when the field is unset, or when the option
   * has been hard-deleted since: a pet is not worth hiding over a word.
   */
  speciesLabel: string | null;
  breedLabel: string | null;
  furTypeLabel: string | null;
  sizeLabel: string | null;
  /*
    `speciesCode`, `breedCode`, `furTypeCode` AND `sizeCode` ARE GONE
    (25 September 2026). They rode along beside the labels for one day, so the
    browser could price a variant while a variant's axes were still keyed by
    code. Those axes hold pet-option ids now — as do `bookings.petSize` and the
    `sizeNominal` keys — so `utils/serviceVariant.ts` compares `pet.species` to
    `variant.petType` directly and there is nothing left to resolve.
  */
  /** ISO date. The birth date, never an age — an age is wrong the day after it is written. */
  birthDate: string | null;
  weightKg: number | null;
  color: string | null;
  microchipNo: string | null;
  /** A general description of the animal — appearance, personality. */
  description: string | null;
  /** Staff-facing only — what a groomer needs to know before touching the animal. */
  internalNotes: string | null;
  /**
   * How the shop handles this animal — FR-5.
   *
   * `text` is read; `tags` are FILTERED. "Suka dimandiin pertama" is a sentence,
   * `galak` is a question the pet list can answer.
   */
  preferences: PetPreferences;
  /** The medical file — see `PetMedical`. */
  medical: PetMedical;
  /**
   * Clothing measurements (23 Dec 2026) — also read and written by the
   * customer app. Old pets have no key, so it is optional here.
   */
  clothingSize?: PetClothingSize;
  photo: MediaAsset | null;
  /** From the owner's app — null until they save it. Absent on older reads. */
  appProfile?: PetAppProfile | null;
  /** The public share link's slug (`pawship.id/<slug>`), when the app made one. */
  shareSlug?: string | null;
  /** Still in the tenant's care. See the two-axes note above. */
  isActive: boolean;
  /** Soft-delete marker; non-null means deleted (restorable), null means live. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Query parameters accepted by GET /api/pets. All optional. */
export interface PetListQuery {
  page?: number;
  limit?: number;
  /** The filter this endpoint exists for — one customer's animals. */
  customerId?: string;
  /** A species option's `_id` — see `PetOptionId`. */
  species?: PetOptionId;
  /** `true` for a booking picker, which wants only pets still in the tenant's care. */
  isActive?: boolean;
  /**
   * Free-text over the name and the breed's WORD.
   *
   * The breed half is resolved server-side: a pet stores a breed's id, so the
   * term is matched against the option labels first and the pets filtered by
   * what comes back.
   */
  search?: string;
  /**
   * One tag, matched exactly — "which animals need two people on a Saturday".
   *
   * NOT a substring: `galak` and `galak-sama-anak` are different answers, and a
   * shop that filtered one and got both would stop trusting the filter.
   */
  tag?: string;
  /** Include soft-deleted pets (default false on the backend). */
  includeDeleted?: boolean;
  /** One of the server's closed `PET_SORTS`; omitted means `newest`. */
  sort?: PetSort;
}

/**
 * Orderings accepted by GET /api/pets — the server's closed `PET_SORTS`, which
 * the Hewan table's headers ask for (BO, 20 October 2026).
 *
 * `age*` orders by `birthDate`, which the Umur column is derived from:
 * `ageDesc` is OLDEST first (earliest birth date), `ageAsc` youngest first.
 * `weight*` orders by `weightKg`. In all four a pet with no birth date / no
 * weight comes LAST, whichever the direction.
 */
export type PetSort =
  | "newest"
  | "nameAsc"
  | "nameDesc"
  | "ageAsc"
  | "ageDesc"
  | "weightAsc"
  | "weightDesc";

/** Body of PATCH /api/pets/:id/preferences. */
export interface UpdatePetPreferencesInput {
  text?: string | null;
  /** Sent as typed; the server normalises `#Galak`, `Galak` and `galak` to one. */
  tags?: string[];
}

/**
 * Body of PATCH /api/pets/:id/medical.
 *
 * THE WHOLE FILE, EVERY TIME. A partial patch cannot express "empty this list":
 * an absent key would mean "leave it alone", and no form can reliably tell the
 * two apart.
 */
export interface UpdatePetMedicalInput {
  allergies?:
    (Omit<PetAllergy, "note"> & { note?: string | null }[]) | PetAllergy[];
  conditions?: PetCondition[];
  medications?: PetMedication[];
  vaccinations?: PetVaccination[];
  vet?: { clinicName?: string | null; phone?: string | null };
}

/** Query for GET /api/pets/:id/timeline. */
export interface PetTimelineQuery {
  kind?: "all" | "booking" | "pos" | "invoice";
  dateFrom?: string;
  dateTo?: string;
}

/**
 * Body of POST /api/pets. `customerId`, `name` and `species` are required;
 * `tenantId` and `createdBy` are derived from the session, never sent from here.
 * `sex` defaults to "unknown" on the server when omitted.
 */
export interface CreatePetInput {
  customerId: string;
  name: string;
  /** An option's `_id` — see `PetOptionId`. */
  species: PetOptionId;
  sex?: PetSex;
  breed?: PetOptionId | null;
  furType?: PetOptionId | null;
  size?: PetOptionId | null;
  birthDate?: string | null;
  weightKg?: number | null;
  color?: string | null;
  microchipNo?: string | null;
  description?: string | null;
  internalNotes?: string | null;
  photo?: MediaAsset | null;
  isActive?: boolean;
}

/**
 * Body of PATCH /api/pets/:id — every field optional, but the backend rejects an
 * empty body (send only what changed, at least one field).
 *
 * `customerId` IS DELIBERATELY ABSENT. Reassigning an animal to another owner
 * would silently move its bookings, invoices and grooming history under a
 * different name; the API strips the key. A rehomed pet is registered again under
 * the new owner and the old record retired with `isActive: false`.
 */
export interface UpdatePetInput {
  name?: string;
  species?: PetOptionId;
  sex?: PetSex;
  breed?: PetOptionId | null;
  furType?: PetOptionId | null;
  size?: PetOptionId | null;
  birthDate?: string | null;
  weightKg?: number | null;
  color?: string | null;
  microchipNo?: string | null;
  description?: string | null;
  internalNotes?: string | null;
  photo?: MediaAsset | null;
  isActive?: boolean;
  /** Merged onto the stored one by the server: send only what changed. */
  clothingSize?: Partial<PetClothingSize>;
}

/** The clothing sizes the shop sells — mirrors CLOTHING_SIZES on the backend. */
export const CLOTHING_SIZES = ["XS", "S", "M", "L", "XL", "2L", "3L", "4L", "5L", "6L", "7L"] as const;
export type ClothingSize = (typeof CLOTHING_SIZES)[number];

export interface PetClothingSize {
  chestCm: number | null;
  neckCm: number | null;
  backCm: number | null;
  usualSize: ClothingSize | null;
}

/**
 * How a tenant works with a supplier — the COOPERATION MODEL, which decides
 * whether goods arriving create a debt.
 *
 *   beli_putus  — bought outright. The goods are the tenant's on arrival, so the
 *                 receipt creates a payable and posts to the ledger.
 *   konsinyasi  — consigned. The goods sit in the warehouse but belong to the
 *                 supplier until they sell, so there is NO payable on receipt.
 *   both        — the vendor does either, decided per receipt.
 *
 * Snake_case because these are Indonesian business terms and the backend enum
 * stores them verbatim (see supplier.model.js).
 */
export type SupplierType = "beli_putus" | "konsinyasi" | "both";

/**
 * The vendor's LEGAL FORM — "tipe pemasok" on the form, and a different axis
 * from `SupplierType` above, which is easy to conflate because both are read
 * aloud as "tipe supplier":
 *
 *   SupplierType       — the COOPERATION model. What arriving goods do to the
 *                        ledger (beli_putus / konsinyasi / both).
 *   SupplierEntityType — WHO the vendor is. A registered company or a private
 *                        individual.
 *
 * They vary independently, so neither predicts the other. `null` on a supplier
 * means "not recorded", which is what every vendor registered before the field
 * existed genuinely is — the backend does NOT default it to "perusahaan", and
 * neither should a screen.
 */
export type SupplierEntityType = "perusahaan" | "perorangan";

/**
 * A supplier category as it comes back ATTACHED to a supplier — the id stays
 * where it was and this arrives beside it.
 *
 * NOT `SupplierCategory` with fields omitted: the attachment is a label, so the
 * API sends only what a label needs. A screen wanting `isActive` fetches the
 * category itself.
 */
export interface SupplierCategoryRef {
  _id: string;
  name: string;
}

/**
 * A vendor's postal address — "Alamat Pembayaran", where an invoice and a
 * payment advice go.
 *
 * AN OBJECT, not the single free-text line it replaced, because of what the
 * parts are FOR: a shipping integration needs the postcode alone and a tax
 * report groups by province, and neither can be recovered from
 * "Jl. Rungkut Industri 21, Surabaya" without guessing.
 *
 * EVERY PART IS NULLABLE, including `street` — a vendor known only by its city
 * is a real record. `country` has no default; "Indonesia" would be an assertion
 * nobody made.
 */
export interface SupplierAddress {
  street: string | null;
  city: string | null;
  postalCode: string | null;
  province: string | null;
  country: string | null;
}

/**
 * The contact person AT the supplier — "Penanggung jawab".
 *
 * An object rather than four flat keys: `name` and `phone` are read as a pair on
 * every screen that chases a short delivery, and grouping them makes "is a PIC
 * recorded at all" one question instead of four.
 *
 * A PLAIN NAME, NEVER A PawCRM USER — this person works for the vendor.
 * `phone` is stored in E.164 like every other number on a supplier.
 */
export interface SupplierPic {
  name: string | null;
  email: string | null;
  address: string | null;
  phone: string | null;
}

/**
 * One of the vendor's bank accounts — where a payment to them is actually sent.
 *
 * `_id` IS PRESENT AND STABLE, unlike the two objects above: these are
 * addressable ROWS. A form edits and removes individual lines, and identifying
 * one by its position in the array breaks the moment somebody reorders it.
 *
 * NOT NORMALIZED THE WAY A PHONE NUMBER IS. The bank's own formatting IS the
 * form — "123 4567 890" is how it is printed on a statement — and rewriting it
 * is how a transfer goes to the wrong place. Render it exactly as stored.
 */
export interface SupplierBankAccount {
  _id: string;
  accountNumber: string;
  accountHolder: string;
  bankName: string;
}

/**
 * A bank-account row as SENT to the API — no `_id`, because the server owns it.
 *
 * The whole list is replaced on every save (see `UpdateSupplierInput`), so a row
 * the client just added and one it is keeping look identical on the wire.
 */
export interface SupplierBankAccountInput {
  accountNumber: string;
  accountHolder: string;
  bankName: string;
}

/**
 * A vendor the tenant buys from, as returned by /api/suppliers.
 *
 * FIELD NAMES FOLLOW THE BACKEND, not the older prototype types in
 * types/purchasing.ts: `type` (not `supplierType`) and `pic` (not `picName`).
 * The prototype shapes were written before the API existed; this is the one the
 * server actually speaks.
 *
 * TWO INDEPENDENT LIFECYCLE AXES, and conflating them is the mistake to avoid:
 *   isActive: false  — still buying from them? No. The record and its history
 *                      stand, it just drops out of the purchasing pickers.
 *   deletedAt        — the record was removed (soft). Restorable.
 * A supplier can be either, both, or neither.
 *
 * `isActive` is optional because suppliers created before the field existed do
 * not carry it, and a missing flag means active — the backend applies the same
 * rule when it filters and when it refuses a receipt. Read it through
 * `isSupplierActive()` rather than testing it directly.
 *
 * EVERY FIELD ADDED AFTER LAUNCH IS OPTIONAL FOR THE SAME REASON, and it is not
 * defensive typing — it is what the API actually returns. Mongoose applies a
 * path default when a DOCUMENT IS WRITTEN, not when one is read, and these reads
 * are `.lean()`: a supplier stored before `code` and `whatsapp` existed comes
 * back with no such keys at all. Typing them as required would promise a `null`
 * the server never sends, and the first `supplier.code.trim()` on an old vendor
 * would throw.
 *
 * So `?? null` / `?? false` at the point of use, exactly as `isSupplierActive`
 * does. The one field that is genuinely computed per read — `category` — follows
 * the same rule so a caller holding a supplier from an older cached response is
 * not forced to fabricate it.
 */
export interface Supplier {
  _id: string;
  tenantId: string;
  name: string;
  /**
   * The tenant's OWN code for the vendor — "ID Supplier" on the form.
   *
   * CLIENT-SUPPLIED, not generated: it is usually the account number the vendor
   * already appears under in whatever the tenant is migrating off. Unique per
   * tenant when present, uppercased by the server, and `null` for the many
   * suppliers nobody ever coded.
   */
  code?: string | null;
  /**
   * Which supplier category this vendor is filed under, or `null` when
   * ungrouped. Points at a `categories` document with `kind: "supplier"` — the
   * API refuses a product category's id with a 400.
   */
  categoryId?: string | null;
  /**
   * The resolved label for `categoryId`, attached by the API so a list does not
   * make one request per row.
   *
   * `null` FOR AN UNGROUPED SUPPLIER, and also for the rare grouped one whose
   * category was deleted out from under it — read `categoryId` to tell those
   * two apart.
   */
  category?: SupplierCategoryRef | null;
  /** The vendor's legal form. `null` means not recorded — see the type. */
  entityType?: SupplierEntityType | null;
  /**
   * Whether purchases from this vendor go on account (credit) rather than being
   * paid at the counter — "akun hutang" on the form.
   *
   * RECORDED, NOT DERIVED. It cannot be read off `type` (a consignment vendor
   * still has a payable, born at the point of sale) nor off `paymentTermDays`
   * (0 is both a cash vendor and an on-account vendor with COD terms).
   */
  /**
   * WHERE THIS VENDOR'S DEBT LANDS IN THE LEDGER — the two posting overrides.
   *
   * `payableAccountId` is the LIABILITY account their debt is credited to; null
   * means the seeded 2101. `advanceAccountId` is the ASSET account a prepayment
   * to them sits in.
   *
   * THESE ARE POSTED AGAINST, not decorative: a goods receipt credits the first,
   * a purchase return debits it, and an invoice payment debits it. All three
   * read the same field, because a debt created in one account and settled in
   * another never nets to zero.
   */
  payableAccountId?: string | null;
  advanceAccountId?: string | null;
  /**
   * WHICH BRANCHES may choose this vendor — "Dipakai di cabang".
   *
   * `allBranches: true` is not sugar for "every id listed": it keeps meaning
   * every branch as new ones open. When it is true `branchIds` is `[]`, and the
   * API enforces that pairing, so there is exactly one representation of "all".
   *
   * DEFAULTS TO TRUE, unlike the equivalent on a user, because the risk points
   * the other way: a user accidentally granted every branch is an escalation,
   * while a supplier scoped to none has silently vanished from every purchasing
   * screen. Absent means true, for the suppliers stored before the field.
   */
  allBranches?: boolean;
  branchIds?: string[];
  /** Where a payment to this vendor is sent. Empty when none is recorded. */
  bankAccounts?: SupplierBankAccount[];
  /**
   * The contact person AT the vendor. Always present as an OBJECT — the API
   * defaults it to four nulls rather than to null, so `supplier.pic.name` never
   * throws on a vendor nobody has filled in.
   */
  pic: SupplierPic;
  /**
   * The business line — "No telp bisnis". STORED IN E.164 ("+6281234567890")
   * from the day the normalizer shipped; suppliers registered before it still
   * hold whatever was typed ("031-8877-221"), so render it, never parse it.
   * Applies equally to `whatsapp`, `fax` and `picPhone`.
   */
  phone: string | null;
  /**
   * The WhatsApp line — a separate number from `phone` rather than a flag on
   * it, because the landline on the invoice is routinely not the sales rep's
   * handset.
   */
  whatsapp?: string | null;
  fax?: string | null;
  /** Always stored WITH a scheme, so it is safe to use as an href directly. */
  website?: string | null;
  email: string | null;
  /**
   * The billing address. Always present as an object, for the reason `pic` is —
   * `supplier.address.city` must not throw on a vendor with no address.
   */
  address: SupplierAddress;
  /** Indonesian taxpayer number, needed on a faktur pajak. */
  npwp: string | null;
  notes: string | null;
  type: SupplierType;
  /** Days from invoice date to due date. 0 means payable on receipt. */
  paymentTermDays: number;
  /** Absent on records written before the field existed — absent means active. */
  isActive?: boolean;
  createdBy: string | null;
  /** Soft-delete marker; non-null means deleted (restorable), null means live. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Whether a vendor is still bought from.
 *
 * `!== false`, NOT `=== true`: a supplier stored before `isActive` shipped has no
 * such field, and treating the absence as "deactivated" would grey out and hide
 * every vendor a tenant already had. Absent and true are the same answer, which
 * is exactly what the backend's `$ne: false` filter says.
 */
export function isSupplierActive(
  supplier: Pick<Supplier, "isActive">,
): boolean {
  return supplier.isActive !== false;
}

/**
 * The orderings `GET /api/suppliers` accepts — SUPPLIER_SORTS in the model.
 *
 * `paymentTerm*` orders by the stored term; `receiptCount*` and `outstanding*`
 * by the Penerimaan and Sisa utang figures, which the server sums for those
 * orderings only, with the same definitions as `GET /goods-receipts/summary`
 * and `GET /purchase-invoices/outstanding` (BO header sorting, 19 October 2026).
 */
export type SupplierSort =
  | "newest"
  | "oldest"
  | "nameAsc"
  | "nameDesc"
  | "paymentTermAsc"
  | "paymentTermDesc"
  | "receiptCountAsc"
  | "receiptCountDesc"
  | "outstandingAsc"
  | "outstandingDesc";

/** Query parameters accepted by GET /api/suppliers. All optional. */
export interface SupplierListQuery {
  page?: number;
  limit?: number;
  type?: SupplierType;
  /**
   * Narrow to one supplier category. An id, not a name — a label is renamed
   * from its own screen and a filter keyed on the old spelling would quietly
   * return nothing. Omit for every category.
   */
  categoryId?: string;
  /** Free-text over name / code / pic / phone / npwp. */
  search?: string;
  /** Narrow by activity. Omit for both — the management list wants both. */
  isActive?: boolean;
  /** Include soft-deleted suppliers (default false on the backend). */
  includeDeleted?: boolean;
  /**
   * Which ordering to page through. A NAME, not a field plus a direction — the
   * API accepts a closed list, so a client cannot ask for an ordering with no
   * index behind it. Omitted means `newest`, which is what the API defaults to
   * anyway.
   */
  sort?: SupplierSort;
}

/**
 * Body of POST /api/suppliers. `name` and `type` are both required — the backend
 * refuses to infer the cooperation model, because it decides whether an arrival
 * creates a debt. `tenantId` and `createdBy` come from the session, never here.
 */
export interface CreateSupplierInput {
  name: string;
  type: SupplierType;
  /**
   * REQUIRED, both of them, and this is the one breaking change in the shape.
   *
   * `code` is unique per tenant and the server uppercases it (may 409).
   * `paymentTermDays` is demanded rather than defaulted for the reason `type`
   * is: 0 is a real, deliberate term (cash on delivery) AND what an unanswered
   * field would silently become, so the client has to say which it means.
   */
  code: string;
  paymentTermDays: number;
  /** Must name a `kind: "supplier"` category, or the API answers 400. */
  categoryId?: string | null;
  entityType?: SupplierEntityType | null;
  /**
   * Posting overrides. Each must be a LIVE account of this tenant and of the
   * right type — liability for the payable, asset for the advance — or the API
   * answers 400 naming the field.
   */
  payableAccountId?: string | null;
  advanceAccountId?: string | null;
  /**
   * Send both halves together. `allBranches: true` with a non-empty `branchIds`
   * is accepted but the ids are DROPPED; `allBranches: false` with an empty list
   * is a 400, because a supplier available in no branch has silently vanished
   * from every purchasing screen.
   */
  allBranches?: boolean;
  branchIds?: string[];
  /** The WHOLE list — sending it replaces what is stored. */
  bankAccounts?: SupplierBankAccountInput[];
  /**
   * Every part optional; `null` for the whole object clears it. A partial PIC is
   * a real record — somebody who knows only a name has recorded something
   * useful.
   */
  pic?: Partial<SupplierPic> | null;
  /**
   * Phone-shaped fields are NORMALIZED SERVER-SIDE to E.164, so any of
   * "0812-3456-7890", "+62 812 3456 7890" or "62812 3456 7890" may be sent and
   * all three come back as "+6281234567890". Send what the user typed; do not
   * pre-format. A value the server cannot read is a 400 naming the field.
   */
  phone?: string | null;
  whatsapp?: string | null;
  fax?: string | null;
  /** The scheme is optional — the server prepends `https://` when it is absent. */
  website?: string | null;
  email?: string | null;
  /**
   * Every part optional; `null` for the whole object clears it. A partial patch
   * MERGES, exactly as `pic` does.
   */
  address?: Partial<SupplierAddress> | null;
  npwp?: string | null;
  notes?: string | null;
  isActive?: boolean;
}

/**
 * Body of PATCH /api/suppliers/:id — every field optional, but the backend
 * rejects an empty body (send only what changed). A nullable field set to
 * `null`/"" clears it; `type`, `paymentTermDays`, `isActive` and `allBranches`
 * refuse null, since each always has a meaningful value. `entityType`,
 * `categoryId` and the two account overrides DO take null — each is genuinely
 * unknown or deliberately unset. `code` takes neither: see below.
 */
export interface UpdateSupplierInput {
  name?: string;
  type?: SupplierType;
  /**
   * NOT NULLABLE, unlike every other optional string here. It is required on
   * create, and a field that cannot be omitted on the way in must not be
   * clearable on the way back — otherwise "required" would only hold for
   * suppliers nobody has edited since. OMITTING it is still fine, which is what
   * keeps a supplier stored before `code` existed editable at all.
   */
  code?: string;
  categoryId?: string | null;
  entityType?: SupplierEntityType | null;
  payableAccountId?: string | null;
  advanceAccountId?: string | null;
  allBranches?: boolean;
  branchIds?: string[];
  bankAccounts?: SupplierBankAccountInput[];
  /**
   * A PARTIAL PATCH MERGES INTO THE STORED OBJECT — the server flattens it to
   * dot paths, so `{ pic: { name: "x" } }` changes the name and leaves the
   * email, address and phone alone. `null` for the whole object clears every
   * part.
   */
  pic?: Partial<SupplierPic> | null;
  phone?: string | null;
  whatsapp?: string | null;
  fax?: string | null;
  website?: string | null;
  email?: string | null;
  /**
   * Every part optional; `null` for the whole object clears it. A partial patch
   * MERGES, exactly as `pic` does.
   */
  address?: Partial<SupplierAddress> | null;
  npwp?: string | null;
  notes?: string | null;
  paymentTermDays?: number;
  isActive?: boolean;
}

/**
 * One supplier's row in GET /api/purchase-invoices/outstanding — what is still
 * owed to them.
 *
 * Money is a decimal STRING, like everywhere else in this API: a rupiah total
 * that has been through a float is a total that disagrees with its own rows.
 * A supplier owed nothing is ABSENT rather than present with zeros, so consumers
 * key by `supplierId` and read a miss as zero.
 */
export interface SupplierOutstandingRow {
  supplierId: string;
  /** Null when the vendor was soft-deleted since — the debt still stands. */
  supplierName: string | null;
  invoiceCount: number;
  outstanding: string;
  /**
   * The LATE subset of the two figures above, summed in the same pass and as of
   * the same instant.
   *
   * A supplier who owes something but is late on none of it is present with
   * zeros here — presence in `items` means "has a debt", and these two columns
   * describe that debt. That is not in tension with a supplier owing nothing
   * being absent entirely: the row exists because there is a debt at all.
   */
  overdueInvoiceCount: number;
  overdueOutstanding: string;
  /**
   * The NOT-YET-LATE subset falling due within the summary's `horizonDays`,
   * summed in the same pass and as of the same instant.
   *
   * Disjoint from the overdue columns above: the server cuts both buckets at one
   * `now`, so an invoice is in one or the other and never in both. The two can
   * therefore be added together without counting a bill twice.
   */
  dueSoonInvoiceCount: number;
  dueSoonOutstanding: string;
}

/**
 * GET /api/purchase-invoices/summary — the three cards over the Pembelian ›
 * Ringkasan tab.
 *
 * TWO HALVES THAT ANSWER DIFFERENT QUESTIONS, the same split the sales summary
 * makes on the other side of the ledger:
 *
 *   `outstanding`, `overdue`, `dueSoon` — BALANCES. What is owed today, narrowed
 *   only by the cabang scope. A bill raised in July is still owed while a screen
 *   shows September, so a period must not touch these.
 *
 *   `paid` — A FLOW. What actually left inside the period, counted by
 *   `payments.at` (the day the money moved) rather than by when it was typed in.
 *
 * `period` IS THE RANGE THE SERVER RESOLVED, in the tenant's timezone, and null
 * when no dates were asked for. Caption from `fromDate` / `toDate`, never by
 * formatting the instants in the browser.
 *
 * NOTE THE DATES MEAN SOMETHING ELSE HERE than on the invoice list: there they
 * bound `invoiceDate` (when the vendor issued the bill), here they bound the
 * payments.
 */
export interface PayablesSummary {
  asOf: string;
  period: {
    from: string | null;
    to: string | null;
    fromDate: string | null;
    toDate: string | null;
  } | null;
  outstanding: {
    amount: string;
    invoiceCount: number;
    /** How many vendors are still owed anything — the aggregation's row count. */
    supplierCount: number;
  };
  overdue: { amount: string; invoiceCount: number };
  dueSoon: { amount: string; invoiceCount: number; horizonDays: number };
  paid: {
    amount: string;
    paymentCount: number;
    /** Distinct bills that received one — three instalments on one bill is one. */
    invoiceCount: number;
  };
  /** Bills RAISED in the period, by invoice date — value, not payments. */
  invoiced: { amount: string; invoiceCount: number };
}

export interface SupplierOutstandingSummary {
  items: SupplierOutstandingRow[];
  totalOutstanding: string;
  totalInvoices: number;
  /**
   * What is already late, across the whole book.
   *
   * THE REASON TO PREFER THIS ENDPOINT over counting `?overdue=true`: that filter
   * answers with a count through `pagination.total` and nothing else, so the
   * rupiah figure could only be had by paging every overdue invoice and adding
   * them up — which is a fan-out, and still wrong past the first page. Always
   * ≤ `totalOutstanding`; both come from one aggregation over one filtered set.
   */
  totalOverdueOutstanding: string;
  totalOverdueInvoices: number;
  /**
   * What falls due within `horizonDays` and is NOT yet late — "how much cash does
   * this week need", across the whole book.
   *
   * THE SAME REASON TO PREFER THIS ENDPOINT applies here and more so: `?dueSoon=`
   * answers with rows and a count, so a client summing a page would be showing a
   * lower bound as if it were a total. Overdue + due-soon is always
   * ≤ `totalOutstanding`; all three come from one aggregation over one filtered
   * set at one instant.
   */
  totalDueSoonOutstanding: string;
  totalDueSoonInvoices: number;
  /**
   * The window the due-soon figures were computed with, in days.
   *
   * Read it rather than hardcoding 7 in a caption: the default lives on the
   * server, and a screen repeating a constant of its own would keep saying "7
   * hari" the day that default changes.
   */
  horizonDays: number;
}

/**
 * One supplier's row in GET /api/goods-receipts/summary — what has been bought
 * from them.
 *
 * `purchased` is EX-TAX: it is what was debited to inventory, so it ties out
 * against the stock side. What the vendor was billed is that plus `taxTotal`.
 */
export interface SupplierPurchaseRow {
  supplierId: string;
  supplierName: string | null;
  receiptCount: number;
  purchased: string;
  taxTotal: string;
  lastReceiptDate: string | null;
}

export interface SupplierPurchaseSummary {
  items: SupplierPurchaseRow[];
  totalPurchased: string;
  totalReceipts: number;
}

/**
 * One supplier's row in GET /api/product-batches/consignment-summary — their
 * goods still sitting in the tenant's warehouses.
 *
 * NOT A DEBT, unlike `SupplierOutstandingRow`: consigned stock belongs to the
 * supplier until it sells, so nothing here is owed yet. The two read side by
 * side are a consignment vendor's whole position — what has been billed, and
 * what is still on the shelf waiting to be.
 */
export interface SupplierConsignmentRow {
  supplierId: string;
  supplierName: string | null;
  /** Distinct lots still holding stock. */
  lotCount: number;
  /** Distinct products across those lots. */
  productCount: number;
  qtyRemaining: string;
  /** `qtyRemaining × costPerUnit` — what the supplier will invoice as it sells. */
  value: string;
}

export interface SupplierConsignmentSummary {
  items: SupplierConsignmentRow[];
  totalValue: string;
  totalLots: number;
}

/** What kind of arrival a delivery was — the per-receipt half of `SupplierType`. */
export type PurchaseType = "beli_putus" | "konsinyasi";

/**
 * One row of GET /api/goods-receipts — a delivery, without its lines.
 *
 * MONEY IS A DECIMAL STRING, never a number: `JSON.parse` would have lost
 * precision before any client code ran, and these are the figures a tenant
 * reconciles a supplier's invoice against.
 *
 * `total` is EX-TAX (what was debited to inventory); `grandTotal` is what the
 * supplier is owed, derived server-side rather than stored so a third total
 * cannot disagree with the two it came from. The list projects the lines away,
 * so `itemCount` stands in for them.
 */
/**
 * `pending` — filed, goods not confirmed on the shelf, nothing posted.
 * `received` — confirmed; stock, lots and the ledger are posted.
 */
/**
 * pending → partial → received, or closed short from partial (14 October 2026:
 * receiving is per line and may take several events).
 */
export type GoodsReceiptStatus = "pending" | "partial" | "received" | "closed";

/** Where one line of a receipt stands. */
export type GoodsReceiptLineStatus =
  "pending" | "partial" | "received" | "cancelled";

/** `invoice`: the lines were copied from a supplier invoice and cannot change. */
export type GoodsReceiptOrigin = "manual" | "invoice";

/** A list filter: a status, or `open` — pending and partial, still expected. */
export type GoodsReceiptStatusFilter = GoodsReceiptStatus | "open";

export interface GoodsReceiptListRow {
  _id: string;
  receiptNumber: string;
  status: GoodsReceiptStatus;
  supplierId: string;
  supplierName: string | null;
  warehouseId: string;
  warehouseName: string | null;
  /**
   * WHICH BOOKS this delivery was posted against — the warehouse's default
   * branch, or the session's when the warehouse serves every branch.
   *
   * NOT A SYNONYM FOR `warehouseId`. A branch may receive at its own warehouse
   * AND at the shared central one, so "what did this shop buy" spans warehouses
   * rather than naming one. Frozen when the delivery posted, so a warehouse
   * moved between branches since does not restate a closed period — the journal
   * entry and the purchase invoice hold the same value for the same reason.
   *
   * Server-resolved, never sent: a client that could name it could post a
   * delivery into another branch's books.
   */
  branchId: string;
  /**
   * The branch's name, resolved by the server over the page's DISTINCT branch
   * ids — most tenants receive into one or two, so a page of twenty deliveries
   * is a one-id lookup rather than twenty.
   *
   * NULL IS A REAL ANSWER: a delivery written before `branchId` existed carries
   * neither until the backfill has run, and a branch closed since is still named
   * (a delivery posted there did happen). A label may be null; the id it labels
   * may not.
   */
  branchName: string | null;
  receiptDate: string;
  purchaseType: PurchaseType;
  total: string;
  taxAmount: string;
  grandTotal: string;
  itemCount: number;
  invoiceId: string | null;
  notes: string | null;
  createdAt: string;
}

/**
 * The orderings `GET /api/goods-receipts` accepts — GOODS_RECEIPT_SORTS in the
 * model.
 *
 * `newest` / `oldest` key on `receiptDate`, the day the goods arrived, never the
 * day the row was typed. The number orderings are how you walk a sequence rather
 * than a calendar — see the model. `itemCount*` and `value*` (header sorting,
 * 19 October 2026) order by the Item and Nilai columns — the line count and
 * `grandTotal` — which the server computes for those orderings alone.
 */
export type GoodsReceiptSort =
  | "newest"
  /** Last input first — the list default (15 Nov 2026). */
  | "createdNewest"
  | "oldest"
  | "numberDesc"
  | "numberAsc"
  | "itemCountDesc"
  | "itemCountAsc"
  | "valueDesc"
  | "valueAsc";

/**
 * Query parameters accepted by GET /api/goods-receipts. All optional.
 *
 * NO `includeDeleted`, though the endpoint validates one. There is no `DELETE
 * /goods-receipts/:id` — a posted receipt is immutable — so the flag can never
 * change what comes back, and a filter that cannot alter a result is worse than
 * an absent one: somebody eventually builds a toggle for it.
 */
export interface GoodsReceiptListQuery {
  status?: GoodsReceiptStatusFilter;
  page?: number;
  limit?: number;
  /** Free-text over receipt number / notes. */
  search?: string;
  supplierId?: string;
  warehouseId?: string;
  /**
   * WHICH BOOKS, and not a synonym for `warehouseId`: a branch may receive at
   * its own warehouse AND at the shared central one, so "what did this shop buy
   * in March" spans warehouses rather than naming one. The two narrow along
   * different axes and combine.
   */
  branchId?: string;
  purchaseType?: PurchaseType;
  /**
   * Has the supplier's bill been filed against this delivery yet?
   *
   * A TRI-STATE: omit for either, which is what the ordinary list wants.
   * `false` is what the file-an-invoice picker asks for, and it must be asked of
   * the SERVER — filtering a page on `invoiceId === null` drops rows the server
   * already counted, so page 2 of "belum difakturkan" can come back empty while
   * unbilled deliveries sit on page 3.
   */
  invoiced?: boolean;
  /** ISO dates bounding `receiptDate` (inclusive), never `createdAt`. */
  dateFrom?: string;
  dateTo?: string;
  /**
   * Which ordering to page through. A NAME, not a field plus a direction — the
   * API accepts a closed list, so a client cannot ask for an ordering with no
   * index behind it. Omitted means `newest`, which is what the API defaults to
   * anyway.
   */
  sort?: GoodsReceiptSort;
}

/**
 * One line of GET /api/goods-receipts/:id — what physically arrived.
 *
 * `name` IS THE SNAPSHOT taken the day the goods landed; `productName` is what
 * the product is called today. They differ exactly when somebody renamed it
 * since, which is the case a reader most needs to see both halves of — so both
 * are kept rather than one being resolved into the other.
 *
 * `batchId` names the lot this line created, `null` when the goods carry none.
 * The lot's OWN code and expiry are not on this payload; the detail screen
 * resolves them through `productBatchService.getById` — see ReceiptDetail.
 */
export interface GoodsReceiptDetailItem {
  itemId: string;
  productId: string;
  /** The product name as it was when the delivery arrived. */
  name: string;
  productSku: string | null;
  /** Today's name. Null when the product has been deleted since. */
  productName: string | null;
  /** The unit received IN — a line reading "8" without "kg" gets miscounted. */
  productUnit: string | null;
  /** Receiving a line of this product needs an expiry date when it has no lot. */
  productHasExpiry?: boolean;
  batchId: string | null;
  /** Lot details typed at filing, or on the first receiving of the line. */
  supplierBatchCode?: string | null;
  expiryDate?: string | null;
  /** ORDERED — what the receipt (and its invoice) bills. */
  qty: string;
  costPerUnit: string;
  subtotal: string;
  /** Arrived and posted so far. */
  receivedQty: string;
  receivedSubtotal: string;
  /** Given up when the receipt was closed short. "0" otherwise. */
  cancelledQty: string;
  /** Still expected: qty − received − cancelled. */
  outstandingQty: string;
  receiveStatus: GoodsReceiptLineStatus;
  invoiceItemId?: string | null;
  /**
   * Σ of every SUBMITTED purchase return against this line. Drafts do not count:
   * one has moved no stock, and counting it would show a line as spent while the
   * goods are still on the shelf.
   */
  returnedQty: string;
  /**
   * `receivedQty − returnedQty` — what may still be sent back.
   *
   * ADVISORY, and the distinction matters. The server re-reads this inside the
   * submit and refuses an over-claim regardless of what a form was shown, so a
   * screen may use it to cap an input but must never use it to decide the request
   * will succeed. Two drafts can each claim the same remainder; the second to
   * submit is refused.
   */
  remainingQty: string;
  /**
   * On a receipt made from an invoice: the INVOICE line's qty — what was
   * ordered. Null otherwise. Progress against it is shown on the invoice.
   */
  orderedQty?: string | null;
}

/** One line of a receiving event: how far the line moved. */
export interface GoodsReceiptEventLine {
  itemId: string;
  productId: string;
  name: string | null;
  /** For a close: ordered → what it was cut down to. */
  qtyBefore: string;
  qtyAfter: string;
  qtyDelta: string;
  valueDelta: string;
}

/** One receiving event — goods received / corrected, or the close. */
export interface GoodsReceiptEvent {
  eventId: string;
  type: "receive" | "close";
  at: string;
  lines: GoodsReceiptEventLine[];
  valueDelta: string;
  taxDelta: string;
  journalEntryId: string | null;
  notes: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
}

/**
 * GET /api/goods-receipts/:id — one delivery, with its lines and their labels.
 *
 * NAMED `…Detail` RATHER THAN `GoodsReceipt` because `types/purchasing.ts`
 * already owns that name for the prototype store, which the payables and returns
 * screens still run on. Two different shapes under one name would be resolved by
 * import order, which is not a thing anybody should have to reason about.
 *
 * `invoiceId` IS NULL UNTIL THE SUPPLIER'S BILL IS FILED through
 * POST /api/purchase-invoices, and permanently null for consignment. It is NOT
 * the debt: a `beli_putus` receipt credits `2101 Utang Usaha` the moment it
 * posts. What the invoice adds is the vendor's own document number and a due
 * date. A screen that reads a null here as "nothing is owed" is wrong.
 */
export interface GoodsReceiptDetail {
  _id: string;
  receiptNumber: string;
  status: GoodsReceiptStatus;
  /** When the goods were confirmed on the shelf; null while pending. */
  receivedAt: string | null;
  supplierId: string;
  supplierName: string | null;
  warehouseId: string;
  warehouseName: string | null;
  /** WHICH BOOKS — see `GoodsReceiptListRow.branchId`. Server-resolved. */
  branchId: string;
  /** The branch's name — see `GoodsReceiptListRow.branchName`. May be null. */
  branchName: string | null;
  /** Who keyed it in. Null when that user has been deleted since. */
  createdByName: string | null;
  receiptDate: string;
  purchaseType: PurchaseType;
  origin: GoodsReceiptOrigin;
  items: GoodsReceiptDetailItem[];
  /** EX-TAX — the ORDERED value. */
  total: string;
  taxAmount: string;
  /** `total + taxAmount`. Derived server-side so a third total cannot disagree. */
  grandTotal: string;
  /** What the ledger holds so far — the receiving progress in rupiah. */
  receivedTotal: string;
  receivedTax: string;
  /** Receiving history, oldest first. */
  events: GoodsReceiptEvent[];
  closedAt: string | null;
  closedByName: string | null;
  invoiceId: string | null;
  /** The linked invoice's number. Null with no invoice, or one unreadable. */
  invoiceNumber?: string | null;
  /** Null on a consignment receipt: nothing was bought, so nothing was posted. */
  journalEntryId: string | null;
  notes: string | null;
  createdAt: string;
}

/** One delivered line, as a client sends it. Money and qty are decimal strings. */
export interface CreateGoodsReceiptItemInput {
  productId: string;
  /** How much arrived with this save (0..qty). Absent = not received yet. */
  receivedQty?: string;
  /** Strictly positive — a receipt records goods ARRIVING. */
  qty: string;
  /**
   * REQUIRED on every line, both purchase types. On `beli_putus` it is the price
   * on the invoice; on `konsinyasi` there was no purchase, so an admin types the
   * agreed value in. Zero is legitimate (a free sample is a real delivery).
   */
  costPerUnit: string;
  /**
   * THEIR code — the batch number printed on the carton. Optional, always.
   *
   * There is no `batchCode` here and sending one is a 400: the lot's own code
   * is generated by the server and unique across the tenant, because a code a
   * client could choose is a code two lots could end up sharing — and a scanned
   * label has to name one lot.
   */
  supplierBatchCode?: string;
  /** Required when the product `hasExpiry`, and on every `konsinyasi` line. */
  expiryDate?: string;
  /**
   * The lot ALREADY ON THE SHELF that these goods join — the second van
   * carrying the batch the first one brought.
   *
   * MUTUALLY EXCLUSIVE with `supplierBatchCode` and `expiryDate`, and the API
   * refuses the pair rather than preferring one: those two DESCRIBE a lot,
   * which mints it, where this NAMES one, which adds to it. Sent together, one
   * physical batch would end up as two rows with two expiry dates to keep in
   * step — and retagging an existing lot would rewrite the recall trail of the
   * delivery that opened it.
   *
   * The lot must hold this product at this receipt's warehouse; the server
   * checks and names the offending code if not.
   */
  batchId?: string;
}

/**
 * POST /api/goods-receipts (and /preview — the same body, deliberately).
 *
 * THE WRITE SURFACE IS NARROW ON PURPOSE. A client sends what a person reading a
 * surat jalan can see. `receiptNumber`, per-line `name`, `subtotal`, `total`,
 * `invoiceId` and `journalEntryId` are all computed by the server and appear
 * nowhere here — a `total` accepted from a client would be a receipt whose lines
 * need not sum to it, and the difference posts into the ledger unexplained.
 */
export interface CreateGoodsReceiptInput {
  supplierId: string;
  warehouseId: string;
  /** Defaults to now. When the goods ARRIVED, not when the row was written. */
  receiptDate?: string;
  purchaseType: PurchaseType;
  /** FORBIDDEN on `konsinyasi` — nothing was bought, so there is no input VAT. */
  taxAmount?: string;
  notes?: string;
  items: CreateGoodsReceiptItemInput[];
  /**
   * File the supplier's invoice in the same save — its lines are COPIED from
   * this receipt, so the two documents say the same thing. Beli putus only.
   */
  invoice?: {
    /** The VENDOR'S number — optional; ours is allocated by the server. */
    supplierInvoiceNumber?: string;
    invoiceDate?: string;
    notes?: string;
  };
}

/**
 * What receiving a pending delivery adds — `POST /goods-receipts/:id/receive`.
 * The lines are not sent: what is received is exactly what was filed.
 *
 * THE SUPPLIER'S BILL MOVED HERE from the create body: a bill is filed against
 * goods that have arrived. Optional — the faktur may follow days later through
 * POST /purchase-invoices. Absent is not "no debt": a `beli_putus` receipt
 * credits Utang Usaha when it posts either way. Forbidden on `konsinyasi`.
 */
/** One line of a receiving: its NEW TOTAL received quantity. */
export interface ReceiveGoodsReceiptLineInput {
  itemId: string;
  /** Join a lot already on the shelf instead of describing a new one. */
  batchId?: string | null;
  /** The total now on the shelf. Below the current value = a correction. */
  receivedQty: string;
  /** Only read for a line that has no lot yet. */
  expiryDate?: string | null;
  supplierBatchCode?: string | null;
}

export interface ReceiveGoodsReceiptInput {
  /** ISO. When the goods were confirmed on the shelf; defaults to now. */
  receivedAt?: string;
  /** Omitted: every line is received in full. */
  lines?: ReceiveGoodsReceiptLineInput[];
  notes?: string;
  invoice?: {
    /** The VENDOR'S own number — optional. Unique per vendor when given. */
    supplierInvoiceNumber?: string;
    /** Defaults to `receivedAt`. What the payment terms are counted from. */
    invoiceDate?: string;
    notes?: string;
  };
}

/**
 * One line of a posting a purchasing preview would write.
 *
 * `accountCode` and `accountName` arrive resolved, matching the stock-movement
 * preview. They used to be absent, and `ReceiptPreviewJournal` guessed each
 * line's account from its position and its nulls — which was wrong, because
 * BOTH `debit` AND `credit` ARE ALWAYS PRESENT on these two endpoints, one of
 * them `"0"`. (The stock-movement preview nulls the unused side; these do not.
 * Read the amount, never the null.) The guess labelled every row of a purchase
 * as the payable. Server-side labels removed the guess and the shim with it.
 */
export interface ReceiptJournalLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: string;
  credit: string;
}

/** One line as the preview echoes it back — priced, but not yet a document. */
export interface GoodsReceiptPreviewItem {
  productId: string;
  name: string;
  qty: string;
  costPerUnit: string;
  subtotal: string;
}

/**
 * POST /api/goods-receipts/preview — what receiving WOULD do, writing nothing.
 *
 * Worth an endpoint of its own more than anywhere else in the system, because a
 * posted receipt cannot be edited: it sets the cost basis every later sale of
 * these goods is costed at, and the only correction is a purchase return.
 *
 * `receiptNumber` IS ADVISORY — peeked, not allocated. Two clerks previewing at
 * the same moment see the same value and a concurrent post makes it stale. Safe
 * as a "this will be GR-260806-004" hint, never as a number to store or to show
 * as though it were already assigned.
 */
export interface GoodsReceiptPreview {
  receiptNumber: string;
  supplierName: string;
  warehouseName: string;
  purchaseType: PurchaseType;
  items: GoodsReceiptPreviewItem[];
  total: string;
  taxAmount: string;
  grandTotal: string;
  /** The ledger rows that would be written, including lots that would be created. */
  movements: PreviewMovementRow[];
  /** The new weighted average per product, WITH the working. */
  hppAvg: PreviewHpp[];
  /** The exact lines that would be posted. `[]` for a consignment delivery. */
  journal: ReceiptJournalLine[];
}

/* ------------------------------------------------- purchase invoices (utang) */

/**
 * Where a payable stands. AUTO-COMPUTED server-side from `paidAmount` against
 * `total` and never accepted from a client — "outstanding AP" is defined as
 * `status !== "paid"`, so a status somebody could type would be a wrong number
 * on the one report this collection exists to produce.
 */
export type InvoiceStatus = "unpaid" | "partial" | "paid";

/**
 * How a supplier was paid. The value decides which account is CREDITED, which is
 * the only reason it is an enum: `cash` hits 1101 Kas, everything else hits
 * 1102 Bank.
 *
 * `giro` is the one approximation — a post-dated cheque clears later and
 * strictly belongs in a clearing liability, but no such account exists in the
 * seeded chart. The method is recorded so those entries can be reclassified when
 * one does.
 */
export type PaymentMethod = "cash" | "transfer" | "qris" | "giro";

/**
 * One row of GET /api/purchase-invoices — a supplier bill, without its payments.
 *
 * NOT THE DEBT ITSELF. A `beli_putus` goods receipt credits `2101 Utang
 * Supplier` the moment it posts, so the payable exists before any invoice is
 * filed. This document adds the vendor's own number, the date they issued it,
 * and the due date derived from their payment terms.
 *
 * `outstandingAmount` AND `isOverdue` ARE DERIVED SERVER-SIDE and must not be
 * recomputed here. `outstandingAmount` is `total - paidAmount` in exact minor
 * units; `isOverdue` is `status !== "paid" && dueDate < now`, evaluated against
 * ONE instant for the whole page so two invoices due at the same moment cannot
 * land on opposite sides of it. A client redoing either arithmetic is how the
 * banner above a table ends up disagreeing with the rows beneath it.
 *
 * The list projects `payments` away; `paymentCount` stands in for them.
 */
export interface PurchaseInvoiceListRow {
  _id: string;
  /**
   * OUR number — `FB-2026-10-0001`, allocated by the server (16 October 2026).
   * Bills filed before then carry the supplier's number here.
   */
  invoiceNumber: string;
  /** The SUPPLIER'S number from their document — optional. */
  supplierInvoiceNumber?: string | null;
  supplierId: string;
  /** Null when the vendor was soft-deleted since; the bill still stands. */
  supplierName: string | null;
  /**
   * WHOSE BOOKS this bill posts to — the receiving warehouse's default branch,
   * or the session's when that warehouse serves every branch. Frozen when the
   * invoice was filed, so moving a warehouse between branches later cannot
   * restate a closed period.
   */
  branchId: string;
  /** The branch's name, resolved server-side. Null if it was hard-deleted. */
  branchName: string | null;
  /** Null while a manual invoice has no goods receipt yet. */
  goodsReceiptId: string | null;
  /** A goods receipt has been made from it — its lines can no longer change. */
  locked: boolean;
  /** Received goods value + PPN posted so far — the payment ceiling. */
  receivedAmount: string;
  /** What may be paid now: received less returned less paid. */
  payableAmount: string;
  /**
   * What submitted returns to the supplier took off the bill (15 November
   * 2026). "0" when none; optional only so an older response parses.
   */
  returnedAmount?: string;
  itemCount?: number;
  /**
   * WHERE THE GOODS LANDED — copied from the delivery when the bill was filed,
   * so the list can be FILTERED by it: an index cannot span two collections.
   * The copy cannot drift, because a posted goods receipt is immutable.
   *
   * NOT A SYNONYM FOR `branchId`. A branch may receive at its own warehouse AND
   * at the shared central one, so neither filter can be derived from the other.
   *
   * NULL ON A BILL FILED BEFORE THE FIELD EXISTED and not yet backfilled — such
   * a bill matches no warehouse filter at all. See
   * `src/seeds/backfillInvoiceWarehouses.js` in the backend.
   */
  warehouseId: string | null;
  /** The warehouse's name. Null if it was hard-deleted, or the id is null. */
  warehouseName: string | null;
  /** When the supplier ISSUED the bill — what `dueDate` is counted from. */
  invoiceDate: string;
  /** `invoiceDate + supplier.paymentTermDays`, frozen when the bill was filed. */
  dueDate: string;
  /** Goods value, ex-tax. Reconciles exactly with the goods receipt's total. */
  subtotal: string;
  taxAmount: string;
  /**
   * Σ "biaya lain" posted straight to an expense account (16 October 2026, BO)
   * — NOT in `subtotal`, which stays the goods. "0" when none. Optional only
   * so a response from before the field parses.
   */
  expenseCharges?: string;
  /** `subtotal + taxAmount + expenseCharges` — what the supplier is owed in full. */
  total: string;
  paidAmount: string;
  /** `total - returnedAmount - paidAmount`. Derived, never stored. */
  outstandingAmount: string;
  /** `status !== "paid"` AND past due, as of the server's clock. */
  isOverdue: boolean;
  status: InvoiceStatus;
  paymentCount: number;
  notes: string | null;
  createdAt: string;
}

/**
 * One payment against one invoice.
 *
 * `journalEntryId` IS NEVER NULL, unlike every other journal reference in this
 * API: a payment moves cash, and cash that moved without a double entry behind
 * it is money the books cannot account for. It is also the only route to
 * correcting a mistake — a payment cannot be edited or deleted, so a wrong one
 * is fixed by reversing the entry it posted.
 */
export interface PurchaseInvoicePayment {
  /** The payment's own id — NOT `_id`; it is a domain identifier. */
  paymentId: string;
  /** When the money actually MOVED, which is what the ledger entry is dated by. */
  at: string;
  amount: string;
  /** Null for a payment recorded against a Kas & Bank account (no method). */
  method: PaymentMethod | null;
  /** The Kas & Bank account it left, when recorded that way. */
  cashAccountName?: string | null;
  /** Bank reference, giro number or QRIS transaction id. */
  ref: string | null;
  byUserId: string | null;
  /** Null when that user has been deleted since. */
  byUserName: string | null;
  journalEntryId: string;
  /**
   * The bukti kas/bank number (`BBK/CBS/2609/0001`). `paymentId` is the cash
   * transaction's id, so the row opens `/dashboard/finance/transactions/:id` —
   * which is where a supplier payment is now changed or cancelled.
   *
   * Optional (and null on migrated history) because older payloads lack it.
   */
  paymentNumber?: string | null;
  /** Set when the payment was cancelled. The row stays; it no longer counts. */
  voidedAt?: string | null;
  isVoided?: boolean;
  voidReason?: string | null;
  /** The entry that reversed it, when cancelled. */
  reversalJournalEntryId?: string | null;
  /** The entries' human numbers, beside their ids. */
  journalEntryNumber?: string | null;
  reversalJournalEntryNumber?: string | null;
  /** "backoffice" for everything recorded on this screen. */
  recordedVia?: string | null;
}

/**
 * GET /api/purchase-invoices/:id — one bill, with its payments and their labels.
 *
 * `journalEntryId` on the INVOICE (as opposed to on a payment) is null on
 * everything the API writes today, and that is the design rather than a gap: the
 * payable was posted by the goods receipt, so an entry here would double it. A
 * screen must not read the null as "nothing was posted".
 */
/** One return to the supplier, as listed under a purchase invoice's total. */
export interface PurchaseInvoiceReturnRef {
  _id: string;
  returnNumber: string;
  returnDate: string | null;
  totalAmount: string;
}

export interface PurchaseInvoiceDetail extends Omit<
  PurchaseInvoiceListRow,
  "paymentCount"
> {
  /** The FIRST receipt — the link that locks the invoice. */
  goodsReceiptNumber: string | null;
  goodsReceiptStatus: GoodsReceiptStatus | null;
  /**
   * Every receipt of the invoice, oldest first. A manual invoice's goods may
   * arrive over several days, one receipt each (16 October 2026).
   */
  goodsReceipts?: PurchaseInvoiceReceiptRef[];
  /**
   * The submitted returns to the supplier on this bill's receipts, oldest
   * first — what `returnedAmount` adds up (15 November 2026).
   */
  returns?: PurchaseInvoiceReturnRef[];
  /**
   * The bill's own discount (folded into HPP) and its "biaya lain" — each charge
   * either folded into HPP too (`goods`) or posted to an expense account.
   */
  invoiceDiscount?: PurchaseDiscount | null;
  otherCharges?: PurchaseInvoiceCharge[];
  /**
   * The entry that posted the expense charges (`Dr beban / Cr utang`), made
   * when the invoice is locked. Null with no expense charge, or before then.
   */
  chargesJournalEntryId?: string | null;
  /** Σ qty × typed price, and Σ line discounts. Null on bills before discounts. */
  grossSubtotal?: string | null;
  itemDiscount?: string | null;
  /** Who filed the bill. Null when that user has been deleted since. */
  createdByName: string | null;
  payments: PurchaseInvoicePayment[];
  journalEntryId: string | null;
  items: PurchaseInvoiceItem[];
}

/**
 * Where one "biaya lain" goes (16 October 2026, BO): `goods` is split across
 * the lines by value and lands in HPP; `expense` is posted straight to an
 * expense account and added to the bill AFTER PPN.
 */
export type PurchaseChargeAllocation = "goods" | "expense";

/** One "biaya lain" as the server presents it. Old charges read as `goods`. */
export interface PurchaseInvoiceCharge {
  label: string;
  amount: string;
  allocation?: PurchaseChargeAllocation;
  /** The expense account — set only on an `expense` charge. */
  accountId?: string | null;
  accountCode?: string | null;
  accountName?: string | null;
}

/** One "biaya lain" as sent. `accountId` is required on an `expense` charge. */
export interface PurchaseInvoiceChargeInput {
  label: string;
  amount: string;
  allocation?: PurchaseChargeAllocation;
  accountId?: string;
}

/** One billed line. The same lines as the goods receipt. */
export interface PurchaseInvoiceItem {
  invoiceItemId: string;
  productId: string;
  name: string;
  /**
   * The lot this line bills, on a bill made from receipts — the same product
   * in two batches is two lines (16 October 2026). Null otherwise.
   */
  batchId?: string | null;
  batchCode?: string | null;
  batchExpiryDate?: string | null;
  productSku: string | null;
  productName: string | null;
  productUnit: string | null;
  productHasExpiry?: boolean;
  qty: string;
  costPerUnit: string;
  subtotal: string;
  cancelledQty: string | null;
  /**
   * Null until a goods receipt exists. Summed over every receipt of the
   * invoice and every batch of the line.
   */
  receivedQty: string | null;
  /**
   * Still to come: `qty − cancelledQty − receivedQty` (16 October 2026). What
   * the next receipt made from the invoice may pick.
   */
  remainingQty?: string;
  /**
   * Of `remainingQty`, what an OPEN (pending/partial) receipt already expects
   * (26 December 2026). It arrives on that receipt, so a new receipt made from
   * the invoice may pick only `remainingQty − heldQty`.
   */
  heldQty?: string;
  /** The open receipts holding `heldQty`, by number. */
  heldBy?: string[];
  /** Where the line stands across every receipt of the invoice. */
  receiveStatus?: InvoiceLineReceiveStatus;
  /**
   * The price as TYPED (16 October 2026). `costPerUnit` is the NET unit cost
   * after the line's discount and its share of the bill's discount and charges.
   */
  listPrice?: string;
  discount?: PurchaseDiscount | null;
  allocatedDiscount?: string | null;
  allocatedCharges?: string | null;
}

/** A discount as typed, with what it came to. */
export interface PurchaseDiscount {
  mode: InvoiceDiscountMode;
  value: string;
  resolvedAmount: string;
}

/** How far one invoice line has arrived, across all its receipts. */
export type InvoiceLineReceiveStatus = "pending" | "partial" | "received";

/** One receipt made from (or billed by) an invoice — one delivery day. */
export interface PurchaseInvoiceReceiptRef {
  _id: string;
  receiptNumber: string;
  receiptDate: string | null;
  status: GoodsReceiptStatus;
  /** The receipt's own note. Null when none was written. */
  notes?: string | null;
}

/**
 * One invoice line PICKED onto a receipt made from the invoice: how much
 * ARRIVED in this batch, and its lot. The same invoice line may be picked
 * several times, one per batch; `qty` absent takes the rest of it. The receipt
 * is received in full when made, so there is no separate received count.
 */
export interface ReceiptFromInvoiceItemInput {
  invoiceItemId: string;
  qty?: string;
  batchId?: string;
  expiryDate?: string;
  supplierBatchCode?: string;
}

/** One line of a manual invoice. */
export interface PurchaseInvoiceLineInput {
  invoiceItemId?: string;
  productId: string;
  qty: string;
  /** The price per unit AS TYPED, before discounts and charges. */
  costPerUnit: string;
  discount?: { mode: InvoiceDiscountMode; value: string } | null;
}

/** A manual invoice — filed before any goods. Also the edit body. */
export interface ManualPurchaseInvoiceInput {
  supplierId: string;
  warehouseId: string;
  /** The VENDOR'S number — optional; ours is allocated by the server. */
  supplierInvoiceNumber?: string;
  invoiceDate?: string;
  taxAmount?: string;
  notes?: string;
  /** The bill's own discount; null clears it on an edit. */
  invoiceDiscount?: { mode: InvoiceDiscountMode; value: string } | null;
  /** "Biaya lain" — replaced whole on an edit. */
  otherCharges?: PurchaseInvoiceChargeInput[];
  items: PurchaseInvoiceLineInput[];
}

/** One row of a receipt's / invoice's merged history. */
export interface PurchaseActivityEntry {
  _id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  at: string;
  actorName: string | null;
  metadata: Record<string, unknown>;
}

/**
 * Query parameters accepted by GET /api/purchase-invoices. All optional.
 *
 * `outstanding` and `overdue` ARE THE AP REPORT and are expressed server-side so
 * every consumer asks the question identically: outstanding is `status != paid`,
 * overdue is that plus a due date already past. An explicit `status` wins over
 * both. Recomputing either from a page of rows would make the screen's filter
 * and the server's count disagree.
 *
 * NO `includeDeleted`, though the endpoint validates one: nothing writes
 * `deletedAt` and no route removes an invoice, so the flag cannot change a
 * result — and a filter that cannot alter anything is worse than an absent one.
 */
export interface PurchaseInvoiceListQuery {
  page?: number;
  limit?: number;
  /** Free-text over invoice number / notes. */
  search?: string;
  supplierId?: string;
  branchId?: string;
  /** Several cabang — sent as repeated params, `$in` on the server. */
  branchIds?: string[];
  /**
   * WHERE THE GOODS LANDED. Combines with `branchId` rather than being implied
   * by it — the shared central warehouse serves every branch, so neither can be
   * derived from the other.
   */
  warehouseId?: string;
  goodsReceiptId?: string;
  /** false: manual invoices with no goods receipt yet. */
  linked?: boolean;
  status?: InvoiceStatus;
  outstanding?: boolean;
  overdue?: boolean;
  /**
   * Outstanding, NOT yet late, and due within the server's horizon.
   *
   * Not expressible with `dueBefore`, which bounds only the far end of the window
   * and so always carries the overdue invoices along with it. This is the exact
   * complement of `overdue`, cut at the server's own clock — which is why the
   * window is not a parameter here: the count and the rupiah total beside these
   * rows come from the outstanding summary, and two places to state a window are
   * two chances to state it differently.
   */
  dueSoon?: boolean;
  /**
   * ISO dates bounding `invoiceDate` — the day the SUPPLIER issued the bill,
   * never `createdAt`. `dateTo` covers the whole day it names.
   */
  dateFrom?: string;
  dateTo?: string;
  /**
   * Upper bound on `dueDate` — "what falls due before X", the planning horizon.
   * Unlike `dateTo` this is NOT pushed to end of day: callers pass an instant
   * they computed, not a date a human typed.
   */
  dueBefore?: string;
  /**
   * Which ordering to page through. A NAME, not a field plus a direction — the
   * API accepts a closed list, so a client cannot ask for an ordering with no
   * index behind it. Omitted means `newest`, which is what the API defaults to
   * anyway.
   */
  sort?: PurchaseInvoiceSort;
}

/**
 * The orderings `GET /api/purchase-invoices` accepts — PURCHASE_INVOICE_SORTS in
 * the model.
 *
 * TWO DATE AXES, which is why this is not the usual newest/oldest pair.
 * `newest` / `oldest` key on `invoiceDate` — the day the supplier issued the
 * bill. `dueSoonest` / `dueLatest` key on `dueDate` — the day we have to pay,
 * which is the question a payables screen exists for.
 *
 * Named after the axis rather than a direction, matching the batch list's
 * `expirySoonest`: on a date that means a deadline, "ascending" is not what
 * anybody calls it.
 *
 * Header sorting (19 October 2026) added Faktur (`number*`), Total, Dibayar
 * (`paid*`) and Sisa (`outstanding*`, computed by the server as
 * `total − paidAmount`).
 */
export type PurchaseInvoiceSort =
  | "newest"
  /** Last input first — the list default (15 Nov 2026). */
  | "createdNewest"
  | "oldest"
  | "dueSoonest"
  | "dueLatest"
  | "numberAsc"
  | "numberDesc"
  | "totalDesc"
  | "totalAsc"
  | "paidDesc"
  | "paidAsc"
  | "outstandingDesc"
  | "outstandingAsc";

/**
 * POST /api/purchase-invoices — file the supplier's bill against a delivery.
 *
 * THE WRITE SURFACE IS DELIBERATELY NARROW: a client sends only what a person
 * holding the vendor's paperwork can read off it. `dueDate`, `total`,
 * `paidAmount`, `status`, `payments` and `branchId` are all derived or stamped
 * by the server and appear nowhere here — a `dueDate` from a client would let a
 * clerk grant themselves terms the supplier never agreed to.
 *
 * `subtotal` AND `taxAmount` MUST MATCH THE RECEIPT to the minor unit. The
 * payable was already posted at the receipt's numbers, so a difference would be
 * a price variance nothing booked — the server refuses it with a message quoting
 * both figures. Prefill from the receipt rather than asking a human to retype.
 */
export interface CreatePurchaseInvoiceInput {
  supplierId: string;
  /**
   * The deliveries being billed — one or more (up to 50) of one supplier, all
   * of one cabang and one gudang (16 October 2026, BO). Their lines are merged
   * per product onto the invoice.
   */
  goodsReceiptIds?: string[];
  /** The OLD single-receipt shape, still accepted. New callers send the array. */
  goodsReceiptId?: string;
  /** The VENDOR'S number — optional; ours is allocated by the server. */
  supplierInvoiceNumber?: string;
  /** Defaults to now. The date the supplier ISSUED the bill. */
  invoiceDate?: string;
  /** Optional now — the amounts are copied from the receipt. */
  subtotal?: string;
  taxAmount?: string;
  notes?: string;
  /**
   * "Biaya lain" — EXPENSE ONLY on this path: the goods are already valued at
   * the receipts' prices, so nothing may be folded into HPP here.
   */
  otherCharges?: PurchaseInvoiceChargeInput[];
}

/**
 * One supplier's consignment debt — GET /api/consignment-settlements/outstanding.
 *
 * Money is decimal strings. `sold` is what the shop owes the consignor for the
 * units that have SOLD (units × harga setor); `settled` is what has been paid
 * ("disetor") so far; `outstanding` is the difference. Only suppliers with
 * activity appear, sorted by `outstanding` descending.
 */
export interface ConsignmentOutstandingRow {
  supplierId: string;
  supplierName: string;
  sold: string;
  settled: string;
  outstanding: string;
}

export interface ConsignmentOutstanding {
  items: ConsignmentOutstandingRow[];
  totals: { sold: string; settled: string; outstanding: string };
}

/** One payment to a consignor — GET /api/consignment-settlements. */
export interface ConsignmentSettlement {
  _id: string;
  number: string;
  supplierId: string;
  supplierName: string;
  amount: string;
  at: string;
  accountName?: string | null;
  ref?: string | null;
  notes?: string | null;
}

export interface ConsignmentSettlementListQuery {
  supplierId?: string;
  page?: number;
  limit?: number;
}

/**
 * POST /api/consignment-settlements — "Setor" to a consignor.
 *
 * The payment-account pair (`method` + `channelId`) is EXACTLY what
 * `RecordPaymentInput` sends. NOT IDEMPOTENT: callers lock submit for the whole
 * flight. The server answers 400 when `amount` exceeds what is outstanding.
 */
export interface CreateConsignmentSettlementInput {
  supplierId: string;
  branchId?: string;
  amount: string;
  at?: string;
  method: PaymentMethod;
  channelId: string;
  ref?: string;
  notes?: string;
}

/**
 * POST /api/purchase-invoices/:id/payments — pay a supplier.
 *
 * NOT IDEMPOTENT: a double-submitted form records the money leaving twice, on
 * two irreversible journal entries. Callers lock their submit control for the
 * whole flight.
 *
 * Overpayment is REFUSED rather than absorbed, and there is no `notes` field —
 * the model carries only `ref`, the string this row will be reconciled against
 * on a bank statement.
 */
export interface RecordPaymentInput {
  /** Strictly positive, never more than what may be paid now. */
  amount: string;
  /**
   * The Kas & Bank account the money LEFT (15 October 2026) — what the back
   * office picks, the same shape as the receivables payment. Send this, OR
   * the older `method` + `channelId` pair; never both.
   */
  accountId?: string;
  method?: PaymentMethod;
  channelId?: string;
  at?: string;
  ref?: string;
}

/**
 * A return's lifecycle. `draft` is still being keyed and has moved nothing;
 * `submitted` has reversed the stock and the ledger.
 */
export type PurchaseReturnStatus = "draft" | "submitted";

/**
 * One row of GET /api/purchase-returns — a delivery sent back, without its lines.
 *
 * `items` IS PROJECTED AWAY by the server and replaced with `itemCount`, as on
 * the receipt list. Read one return to get its lines.
 *
 * THERE IS NO `notes`. This type used to declare one; the collection has never
 * had the field, so it was always `undefined` at runtime. A return explains
 * itself per line, in `items[].reason` — one return commonly carries two damaged
 * cartons and one wrong SKU, and a single note at the top would have to be a lie
 * about one of them.
 */
export interface PurchaseReturnListRow {
  _id: string;
  returnNumber: string;
  returnDate: string;
  status: PurchaseReturnStatus;
  supplierId: string;
  supplierName: string | null;
  warehouseId: string;
  warehouseName: string | null;
  /** The delivery this reverses. */
  originalReceiptId: string;
  originalReceiptNumber: string | null;
  totalAmount: string;
  itemCount: number;
  createdAt: string;
}

/**
 * One line of a return, as GET /api/purchase-returns/:id returns it.
 *
 * EVERYTHING BUT `qty` AND `reason` IS THE SERVER'S, copied from the receipt line
 * `originalReceiptItemId` names. That is the point of tracing at all: `costPerUnit`
 * is what the delivery ACTUALLY charged, which is the figure the weighted average
 * has to be reversed at, and a client able to type it could restate the cost basis
 * every future sale is costed at.
 */
export interface PurchaseReturnItem {
  /** The `goodsreceipts.items[].itemId` this line reverses. Also its identity. */
  originalReceiptItemId: string;
  productId: string;
  productSku: string | null;
  /** Null when the product has been deleted since. */
  productName: string | null;
  productUnit: string | null;
  /** The lot the goods leave from. Null is the ordinary case. */
  batchId: string | null;
  /** OURS — what the label on the carton in the storeroom reads. */
  batchCode: string | null;
  /** THEIRS — what the supplier's own paperwork calls these goods. */
  supplierBatchCode: string | null;
  batchExpiryDate: string | null;
  /** Stored POSITIVE — the stock ledger owns the sign. */
  qty: string;
  /** What that delivery charged for one unit. Never today's average. */
  costPerUnit: string;
  subtotal: string;
  /** Free text, ≤ 255 chars. Read by the SUPPLIER, so not an enum. */
  reason: string;
}

/**
 * GET /api/purchase-returns/:id — one return, with its lines and their labels.
 *
 * `journalEntryId` IS NULL FOR THREE DIFFERENT REASONS and a screen must not
 * collapse them: the return is still a draft and nothing has posted; the goods
 * came in on `konsinyasi`, so there was never a debt to discharge; or the
 * returned value came to zero, which the ledger correctly declines to post.
 */
export interface PurchaseReturnDetail extends Omit<
  PurchaseReturnListRow,
  "itemCount"
> {
  items: PurchaseReturnItem[];
  journalEntryId: string | null;
  /** Who opened the return. Null when that user has been deleted since. */
  createdByName: string | null;
  updatedAt: string;
}

/** Query parameters accepted by GET /api/purchase-returns. All optional. */
export interface PurchaseReturnListQuery {
  page?: number;
  limit?: number;
  /** Matches the return number — what a human recognises a return by. */
  search?: string;
  supplierId?: string;
  warehouseId?: string;
  /** The delivery being reversed — how a receipt finds its own returns. */
  originalReceiptId?: string;
  status?: PurchaseReturnStatus;
  /** ISO dates bounding `returnDate` — the day the goods went back. */
  dateFrom?: string;
  dateTo?: string;
  /**
   * Which ordering to page through. A NAME, not a field plus a direction — the
   * API accepts a closed list, so a client cannot ask for an ordering with no
   * index behind it. Omitted means `newest`, which is what the API defaults to
   * anyway.
   */
  sort?: PurchaseReturnSort;
}

/**
 * The orderings `GET /api/purchase-returns` accepts — PURCHASE_RETURN_SORTS in
 * the model.
 *
 * `newest` / `oldest` key on `returnDate`, the day the goods physically went
 * back, never the day the row was typed. The number orderings walk a sequence —
 * the return number is ours, sequential, and what the supplier quotes on their
 * credit note. There is no ordering by value or by status; see the model.
 */
export type PurchaseReturnSort =
  "createdNewest" | "newest" | "oldest" | "numberDesc" | "numberAsc";

/** One line going back, as a client sends it. Three fields, and that is the design. */
export interface PurchaseReturnItemInput {
  originalReceiptItemId: string;
  /** Strictly positive, and never more than the line's `remainingQty`. */
  qty: string;
  /** Required on every line. Free text — the supplier reads it. */
  reason: string;
}

/**
 * POST /api/purchase-returns — open a DRAFT against a delivery. 201.
 *
 * MOVES NOTHING. The draft exists so a storekeeper can list what is going back
 * while holding the damaged carton, and somebody with the authority to reduce a
 * supplier's payable closes it afterwards. The return NUMBER is allocated here
 * regardless, because a clerk on the phone to a vendor needs one to quote.
 *
 * `supplierId` and `warehouseId` are NOT sent: goods go back to whoever delivered
 * them, out of wherever they landed, and both are read off the receipt.
 *
 * AT LEAST ONE ITEM, unlike a stock opname — a return is never opened empty,
 * because it is raised in response to something already in the room.
 */
export interface CreatePurchaseReturnInput {
  originalReceiptId: string;
  /** Defaults to now. When the goods PHYSICALLY went back. */
  returnDate?: string;
  items: PurchaseReturnItemInput[];
}

/**
 * PATCH /api/purchase-returns/:id — edit a draft.
 *
 * `items` REPLACES the stored array wholesale, so removing a line is sending the
 * list without it and emptying the return is a delete rather than an edit.
 *
 * `returnDate` is optional; omitting it leaves the stored date alone rather than
 * clearing it. `originalReceiptId` is not accepted at all — repointing a return
 * would silently revalue every line at costs from a different arrival.
 */
export interface UpdatePurchaseReturnInput {
  returnDate?: string;
  items: PurchaseReturnItemInput[];
}

/** One line of the return, echoed back by the preview — priced, but not yet posted. */
export interface PurchaseReturnPreviewItem {
  originalReceiptItemId: string;
  productId: string;
  batchId: string | null;
  qty: string;
  costPerUnit: string;
  subtotal: string;
  reason: string;
}

/**
 * POST /api/purchase-returns/:id/preview — what submitting WOULD do, writing
 * nothing.
 *
 * WORTH AN ENDPOINT MORE THAN ALMOST ANYWHERE ELSE, because the submit cannot be
 * undone and moves two things at once: the stock leaves, and the weighted-average
 * cost every future sale of the SURVIVING stock is costed at moves with it.
 * `hppAvg` shows the before, the after and the working.
 *
 * GATED ON `purchaseReturns:submit`, NOT `read` — it answers "what does this do
 * to my margins and my payable", and a role that may not close a return has no
 * business asking. A screen must hide the panel for such a role rather than
 * showing them a 403.
 *
 * Every refusal the submit would make, this makes too.
 */
export interface PurchaseReturnPreview {
  returnId: string;
  returnNumber: string;
  originalReceiptId: string;
  originalReceiptNumber: string | null;
  /** `konsinyasi` posts no journal at all — the goods were never bought. */
  purchaseType: PurchaseType;
  items: PurchaseReturnPreviewItem[];
  totalAmount: string;
  /** The rows that would be written, and the lots they would draw from. */
  movements: PreviewMovementRow[];
  /** The new weighted average per product, WITH the working. Empty when the goods had no cost. */
  hppAvg: PreviewHpp[];
  /** `Dr 2101 / Cr 1201`. `[]` for a consignment return, and for one worth nothing. */
  journal: ReceiptJournalLine[];
}

/**
 * The actor (and branch) references the audit-log list endpoint populates.
 *
 * The backend returns `userId`/`branchId` as populated subdocuments — a small
 * display projection, never the whole user/branch — so the screen can show WHO
 * acted and WHERE without a second lookup. `fullName` is the user model's name
 * field (there is no separate `name`). Either can be null: an action done by the
 * system (an import script — shown as "Sistem"), or an action with no branch
 * context (see auditLog.model.js).
 */
export interface AuditLogActor {
  _id: string;
  fullName: string;
  email: string;
}

export interface AuditLogBranchRef {
  _id: string;
  name: string;
}

/**
 * One immutable audit-trail record, as returned by GET /api/audit-logs.
 *
 * The trail answers "who did what, from where, and when" for security-sensitive
 * events (login, failed_login, account_locked, logout_all today; sensitive
 * business events later). It is READ-ONLY — records are appended by the backend
 * and never edited or deleted, so there is no `deletedAt` and no mutation input
 * type. `action` and `entityType` are an open vocabulary of lowercase slugs, not
 * a fixed enum. `metadata` is free-form context whose shape varies by action
 * (`{ reason }`, `{ lockedUntil }`, `{ revokedCount }`, …).
 */
export interface AuditLog {
  _id: string;
  tenantId: string;
  /** The actor; populated to a display projection, or null for a system action ("Sistem"). */
  userId: AuditLogActor | null;
  /** The branch context, populated; null for tenant-level actions. */
  branchId: AuditLogBranchRef | null;
  action: string;
  entityType: string;
  entityId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/** Query parameters accepted by GET /api/audit-logs. All optional. */
export interface AuditLogListQuery {
  page?: number;
  limit?: number;
  /** One action, or several comma-separated, e.g. "invoice_void,invoice_update". */
  action?: string;
  /** Narrow to one kind of target, e.g. "user" / "session". */
  entityType?: string;
  /** Narrow to one actor. */
  userId?: string;
  /** Free-text over the document numbers in metadata. */
  search?: string;
}

/** Narrows an ApiResponse to its success branch. */
export function isApiSuccess<T>(
  response: ApiResponse<T>,
): response is ApiSuccess<T> {
  return response.success === true;
}

/**
 * One product a supplier still has sitting in the warehouse.
 *
 * The row behind `SupplierConsignmentRow.productCount` — the summary says how
 * many, this says which. Both come from the same lots; only the grouping
 * differs.
 */
export interface ConsignmentProductRow {
  supplierId: string;
  /** Null when the vendor was soft-deleted since. The goods are still there. */
  supplierName: string | null;
  productId: string;
  sku: string | null;
  name: string;
  unit: string;
  /** Distinct lots of this product still holding stock. */
  lotCount: number;
  qtyRemaining: string;
  /** `qtyRemaining × costPerUnit` — what the supplier invoices as it sells. */
  value: string;
  /**
   * The soonest expiry across this product's lots.
   *
   * NULL IS THE ORDINARY CASE for dry goods and is not "expires today" — it
   * changes what the conversation with the vendor is about, so the absence is
   * rendered rather than substituted with a date.
   */
  nearestExpiry: string | null;
}

export interface ConsignmentProductsResult {
  items: ConsignmentProductRow[];
  totalValue: string;
  totalLots: number;
}

/* ============================================================================
   Customer invoices — receivables (AR)
   ========================================================================== */

/**
 * Where a receivable stands. AUTO-COMPUTED server-side from `paidAmount` against
 * `total` and never accepted from a client.
 *
 * `void` IS THE ONE VALUE THE PAYABLE DOES NOT HAVE, and its absence there is
 * not an oversight: a supplier's bill is their document, so we never cancel one.
 * A sale can be voided, and the debt it raised has to go with it — which is why
 * "outstanding AR" is `unpaid | partial` rather than the payable's `!== "paid"`.
 */
export type CustomerInvoiceStatus = "unpaid" | "partial" | "paid" | "void";

/**
 * How a customer paid. `edc` where the payable has `giro`, and the difference is
 * real rather than cosmetic: a shop is handed a card at the counter and hands a
 * post-dated cheque to a vendor. The value decides which channel types may be
 * offered — the server checks `method` against the channel's own `type`.
 */
export type CustomerPaymentMethod = "cash" | "transfer" | "qris" | "edc";

/**
 * WHO RAISED THE DEBT. Read-only on every endpoint — who created a document is
 * not a client's to declare.
 *
 * `pos_bridge` is every receivable in the system today: the till issues one
 * automatically when a cashier settles with the Piutang method, inside the sale's
 * own transaction. `manual` is what PCR-030's create form will write.
 */
export type CustomerInvoiceSource =
  "manual" | "pos_bridge" | "shopee_import" | "tiktok_import";

/** One payment against one receivable, as the detail read returns it. */
export interface CustomerInvoicePayment {
  /**
   * This payment's own identity, and THE LEDGER'S IDEMPOTENCY KEY — its journal
   * entry carries it as `source.id`. Keyed on the invoice instead, the ledger
   * would reject the second instalment as a duplicate of the first.
   */
  paymentId: string;
  /**
   * THE HUMAN-FACING NUMBER — `PMT-2026-0001`. `paymentId` is the key a link and
   * the ledger's idempotency are built from; this is the label a shop reads back
   * to a customer or writes on a bank reconciliation sheet.
   *
   * NULL ON A PAYMENT RECORDED BEFORE THIS FIELD EXISTED. Nothing backfills
   * one — a screen showing this falls back to the amount for those rows.
   */
  paymentNumber: string | null;
  /** The day the money MOVED, which is what dates the journal entry. */
  at: string;
  amount: string;
  /** Null on a payment booked straight to a Kas & Bank account. */
  method: CustomerPaymentMethod | null;
  channelId: string | null;
  /**
   * Where the money landed, by name: the channel's, or — on a payment booked
   * straight to an account — the account's. Null when the channel was retired
   * since; the payment still arrived there.
   */
  channelName: string | null;
  /** The Kas & Bank account the entry debited. */
  cashAccountId?: string | null;
  cashAccountName?: string | null;
  /**
   * A till payment whose shift is already CLOSED (18 November 2026):
   * cancelling it sends the money back as its own BKK on the day chosen, from
   * the account chosen, and the closed shift's report does not change.
   */
  drawerClosed?: boolean;
  /** Cancelled after its shift closed — the money went back as `cancelRefundId`. */
  cancelledAfterClose?: boolean;
  cancelRefundId?: string | null;
  /** The PMT behind a Shopee payment. Such a payment is cancelled, never edited. */
  marketplaceSettlement?: { id: string; number: string } | null;
  ref: string | null;
  byUserId: string | null;
  byUserName: string | null;
  journalEntryId: string;
  /**
   * `JE-2026-08-0412` — what the ledger is actually filed under, and what a
   * person can quote.
   *
   * BESIDE THE ID, NEVER INSTEAD OF IT. The number is the LABEL;
   * `/dashboard/finance/journal-entries/:id` is addressed by ID, so a link
   * needs both. Null only when the entry could not be resolved (hard-deleted by
   * a repair script) — the link still works, the label degrades.
   */
  journalEntryNumber: string | null;

  /**
   * WHETHER THIS PAYMENT STILL COUNTS. Derived server-side from `voidedAt` so
   * every consumer reads one definition of "active" — the same one `paidAmount`
   * was computed against.
   *
   * A cancelled payment is MARKED, NEVER REMOVED: it posted an immutable ledger
   * entry, and deleting the row would leave that entry pointing at a document
   * nobody can look up. Render it struck through, not hidden.
   */
  isVoided: boolean;
  voidedAt: string | null;
  voidedBy: string | null;
  /** Why it was cancelled. The only record of it — required when cancelling. */
  voidReason: string | null;
  /** The entry that UNDID it, beside the one that made it. */
  reversalJournalEntryId: string | null;
  reversalJournalEntryNumber: string | null;
  /**
   * Where the money was taken — at the till or keyed in the back office.
   *
   * Since "POS hanya channel" a till sale carries its payments as rows too, so
   * a settled cash sale no longer has an empty history. Optional because older
   * payloads lack it.
   */
  recordedVia?: CashTransactionRecordedVia;
  /** The channel's MDR taken off this payment. "0.0000" on cash and transfer. */
  mdrAmount?: string;
  /** How many times it was changed (Fase 5). 0 on an untouched payment. */
  revisionCount?: number;
}

/**
 * One row of GET /api/customer-invoices — a receivable, without its payments.
 *
 * `outstandingAmount` AND `isOverdue` ARE DERIVED SERVER-SIDE and must not be
 * recomputed here. `outstandingAmount` is `total - paidAmount` in exact minor
 * units; `isOverdue` folds in "not settled and not void", which a bare date
 * comparison would miss — `dueDate` keeps its value after payment, so a
 * calendar-only test would report every invoice ever paid late as still
 * outstanding. Both are evaluated against ONE instant for the whole page.
 *
 * The list projects `payments` away; `paymentCount` stands in for them.
 */
export interface CustomerInvoiceListRow {
  _id: string;
  /** Allocated by us, unlike the payable's — this is our document. */
  invoiceNumber: string;
  /**
   * NULL ON A WALK-IN. Since every till sale raises a faktur — not only a credit
   * one — most of these rows are cash sales with nobody attached: a customer
   * bought a bag of feed and left, and a record of a sale is not a claim on
   * anybody.
   *
   * A DEBT ALWAYS HAS A DEBTOR, though: the server refuses a credit sale with no
   * customer, so a row with anything outstanding always carries one.
   */
  customerId: string | null;
  /**
   * Null in TWO different situations, and the id above tells them apart: no id
   * at all is a walk-in, an id whose lookup came back empty is a customer
   * somebody deleted — and in the second case the debt still stands.
   */
  customerName: string | null;
  /**
   * WHOSE BOOKS carry this debt — the SALE's branch, not the session's. A
   * receivable belongs where the revenue was recognised.
   */
  branchId: string;
  branchName: string | null;
  /** The sale that created it, when one did. Null for a manual invoice. */
  posTransactionId: string | null;
  source: CustomerInvoiceSource;
  /** The marketplace order behind a `shopee_import` invoice. */
  externalRef?: {
    marketplace: "shopee" | "tiktok";
    storeId: string;
    orderNo: string;
    /** TikTok: `tokopedia` or `tiktok_shop`. */
    channel?: string | null;
  } | null;
  /**
   * Detail read only, `shopee_import` only: the store's name, whether Shopee
   * has since cancelled the order, and the payout that settled it.
   */
  marketplace?: {
    /** Which marketplace, and (TikTok) which app the order came from. */
    marketplace?: "shopee" | "tiktok";
    channel?: string | null;
    storeName: string | null;
    needsAction: "cancelled_after_invoice" | null;
    settlementNumber: string | null;
    settlementId: string | null;
  } | null;
  invoiceDate: string;
  dueDate: string;
  total: string;
  paidAmount: string;
  outstandingAmount: string;
  status: CustomerInvoiceStatus;
  isOverdue: boolean;
  paymentCount: number;
  notes: string | null;
  /**
   * THE PESANAN THIS FAKTUR FULFILS (3 December 2026) — set by "Jadikan faktur".
   * Optional: absent on every faktur written before Pesanan existed.
   */
  salesOrderId?: string | null;
  salesOrderNumber?: string | null;
  /**
   * The order's deposit, applied as a payment when it became this faktur
   * (`deposit_applied`: Dr 2106 / Cr 1103). Its `amount` IS PART OF
   * `paidAmount`, but it is NOT a `payments[]` row — the cash was counted when
   * the deposit was taken. `reversedAt` is set when the faktur was cancelled.
   */
  depositApplied?: CustomerInvoiceDepositApplied | null;
}

/** See `CustomerInvoiceListRow.depositApplied`. */
export interface CustomerInvoiceDepositApplied {
  amount: string;
  journalEntryId: string | null;
  /** "JU/2612/0004" — on the detail read only. */
  journalEntryNumber?: string | null;
  at: string;
  reversedAt: string | null;
}

/**
 * The branch's FAKTUR settings for a printed faktur and its kwitansi — its own
 * set since 22 Oktober 2026, apart from the struk's, logo included
 * (`utils/receiptHeader.js` → `invoiceBrandingOf` on the server).
 *
 * The TENANT name is left to the sheet, which falls back to the legal name: a
 * hidden one is `showTenantName: false`, and `tenantName` is only the branch's
 * override (null = use the tenant's own). The BRANCH name comes resolved — ""
 * when hidden. `logoUrl` and `headerText` are "" when unset.
 */
export interface InvoicePrintHeader {
  showTenantName: boolean;
  tenantName: string | null;
  branchName: string;
  logoUrl: string;
  headerText: string;
  /** The faktur's closing note — bank details. "" prints nothing. Optional: older API. */
  footerNote?: string;
}

/** GET /api/customer-invoices/:id — the row, plus its payments and labels. */
export interface CustomerInvoiceDetail extends Omit<
  CustomerInvoiceListRow,
  "paymentCount"
> {
  /** Optional: an API older than 20 Oktober 2026 does not send it. */
  printHeader?: InvoicePrintHeader;
  /** Trips of this bill's home bookings nobody has billed — the edit offers them (11 October 2026). */
  owedTrips?: {
    tripId: string;
    name: string;
    amount: string;
    discount?: TripFeeDiscount | null;
    petNames: string[];
  }[];
  /** Who raised it. Null for a till-born invoice, or a user deleted since. */
  createdByName: string | null;
  payments: CustomerInvoicePayment[];
  /** The entry that RECOGNISED the debt — the sale's revenue entry. */
  journalEntryId: string | null;
  /**
   * WHAT WAS BILLED — and where it comes from depends on who raised the invoice.
   *
   * A HAND-RAISED invoice STORES these. A TILL-BORN one does not: two records of
   * one basket are free to disagree, and the one a cashier can still void is not
   * the one the invoice would be holding. The detail read JOINS them from the
   * sale instead — the same way it resolves `customerName` — so this arrives
   * populated either way and one table renders both.
   *
   * The join is detail-only: the LIST read never carries lines, for either kind.
   */
  items: CustomerInvoiceItem[];
  invoiceDiscount: InvoiceDiscount | null;
  /** Pakai poin (Loyalti B2) on a hand-raised faktur; null when none. */
  pointsRedeemed?: PosPointsRedeemed | null;
  /**
   * The breakdown behind `total`, stored on a hand-raised invoice and joined from
   * the sale on a till-born one. Null only where neither exists — an invoice
   * written before the field, or one whose sale has gone.
   */
  totals: CustomerInvoiceTotals | null;
  /**
   * ONGKIR, PACKAGING — the additive charges a till sale can carry and a
   * hand-raised invoice has no concept of. Absent on a manual invoice.
   *
   * ITEMISED rather than one lump: "biaya lain Rp 25.000" on a bill explains
   * nothing, and the customer who paid it asked what it was for.
   */
  otherCharges?: Array<{ label: string; amount: string }>;
  /**
   * HOW THE COUNTER SETTLED THE SALE — present only on a till-born invoice.
   *
   * DELIBERATELY NOT `payments[]`, and the distinction is load-bearing. Those
   * rows mean "money collected against this debt, each with its own reversible
   * entry", and the screen offers a Batalkan button over them. A till sale's
   * settlement lines were posted inside the sale's SINGLE revenue entry, so a row
   * there would offer to reverse an entry that does not exist — and would make
   * every cash sale unvoidable, since a sale whose invoice has taken a payment
   * cannot be voided.
   *
   * The channel's name and type are the SALE's snapshot, not a lookup: a retired
   * channel's history stays readable as it was.
   */
  posSettlement?: {
    transactionNumber: string | null;
    paidAt: string | null;
    payments: Array<{
      channelId: string | null;
      channelName: string;
      channelType: string;
      amount: string;
      /** Cash only, and only when more was tendered than the bill. */
      change: string | null;
      reference: string | null;
    }>;
    /** What walked out unpaid and became this invoice. "0.0000" on a paid sale. */
    credit: string | null;
  };
  /** Where the goods left from. Null when nothing shipped. */
  warehouseId: string | null;
  channel: InvoiceChannel;
  /**
   * When the invoice itself was unwound, and why.
   *
   * DISTINCT FROM `payments[].voidedAt`, which cancels one RECEIPT. These mean
   * the whole document was cancelled: goods back on the shelf, both journal
   * entries reversed. Null on every invoice that still stands.
   */
  voidedAt: string | null;
  voidReason: string | null;
  /**
   * EVERY ledger entry this invoice raised — its issuance, its cost half, and a
   * reversal of each if it was voided.
   *
   * THE INVOICE NAMES THEM, rather than the entries naming the invoice, and that
   * asymmetry is forced: an invoice's number is allocated AFTER its entries are
   * posted — deliberately, so a failed issue burns none — so the number cannot
   * appear in their descriptions and the ledger's search box cannot answer
   * "which entries belong to this invoice".
   */
  journalEntries: InvoiceJournalEntry[];
  /**
   * WHAT THIS INVOICE DID TO THE SHELF.
   *
   * Stock leaves when the invoice is ISSUED, not when it is paid — which
   * surprises people, and until this nothing on the screen said so.
   *
   * EMPTY for an invoice that shipped nothing, and the card does not appear: a
   * "Dampak stok" heading over nothing invites the reader to wonder what broke.
   */
  stockImpact: InvoiceStockImpact[];
  /**
   * WHAT THIS CUSTOMER OWES ALTOGETHER, and how much room is left on their
   * ceiling — every live receivable, not just this invoice.
   *
   * ON THIS PAYLOAD rather than fetched from `GET /pos/customers/:id/credit`,
   * which is gated on a CASHIER's grant. The people who read this screen hold
   * `customerInvoices:read` and usually not that one, so fetching it there would
   * 403 for exactly the readers it is for.
   *
   * NULL when the customer has since been deleted — a receivable against
   * somebody removed is still a receivable, so the card goes rather than the
   * page.
   */
  credit: CustomerCreditStatus | null;
  /**
   * THE APPOINTMENTS THIS BILL COVERS — PCR-035.
   *
   * BOTH KINDS TOGETHER: an appointment pulled in by PCR-034 and a shadow one
   * raised because a service was typed with an animal on it are the same fact to
   * whoever is reading the bill — work that has to happen. `origin` says which
   * is which.
   *
   * Empty on an invoice that bills only goods.
   */
  bookings: InvoiceBooking[];
  /**
   * The customer's phone as stored, and the same number in `wa.me` form — the
   * digits with no `+` — for the WhatsApp button. Both null on a walk-in, a
   * deleted customer, or a number the server cannot read as one.
   */
  customerPhone?: string | null;
  customerWhatsApp?: string | null;
  /**
   * The unguessable name this invoice answers to at `/invoice/:token` — the
   * customer's own copy, no login. The WhatsApp button links it. Null on an
   * invoice raised before links existed, until the backend backfill has run.
   */
  publicToken?: string | null;
  /**
   * Every edit of this invoice, oldest first. Empty on one never edited — see
   * `UpdateCustomerInvoiceInput`.
   */
  revisions?: Array<{
    at: string;
    by: string | null;
    previousTotal: string;
    total: string;
  }>;
}

/**
 * GET /public/invoices/:token — one invoice as its CUSTOMER sees it, no session.
 *
 * AN ALLOWLIST, not the detail payload: only what the printed faktur shows. No
 * ids of any kind, no cost of goods, no journal entries, no credit position.
 * `payments` holds only those that still count, so it carries no `isVoided`.
 */
export interface PublicCustomerInvoice {
  invoiceNumber: string;
  status: CustomerInvoiceStatus;
  invoiceDate: string;
  dueDate: string;
  customerName: string | null;
  branchName: string | null;
  printHeader?: InvoicePrintHeader;
  items: Array<
    Pick<
      CustomerInvoiceItem,
      "name" | "sku" | "petName" | "qty" | "unitPrice" | "lineTotal"
    >
  >;
  totals: Pick<
    CustomerInvoiceTotals,
    | "subtotal"
    | "itemDiscount"
    | "invoiceDiscount"
    | "dpp"
    | "tax"
    | "grandTotal"
  > | null;
  otherCharges: Array<{ label: string; amount: string }>;
  total: string;
  paidAmount: string;
  outstandingAmount: string;
  payments: Array<
    Pick<
      CustomerInvoicePayment,
      "paymentNumber" | "at" | "amount" | "channelName"
    >
  >;
  notes: string | null;
  voidReason: string | null;
  /** The shop's name for the header, and its footer note — usually where to pay. */
  /**
   * Who is billing, and where to pay. `legalName` and `taxId` since
   * 22 September 2026 — the sheet prints the legal name and falls back to
   * `name`; both are null for a shop that gave neither.
   */
  tenant: {
    name: string;
    legalName?: string | null;
    taxId?: string | null;
  };
}

/**
 * One appointment an invoice covers, as the execution panel draws it.
 *
 * ONE ANIMAL, ONE MAIN SERVICE — the same pair a `Booking` is, cut down to what
 * a bill needs to show about the work behind it.
 */
export interface InvoiceBooking {
  /** The home-grooming trip it rides, or null (11 October 2026). */
  homeTripId?: string | null;
  _id: string;
  bookingNumber: string | null;
  /**
   * `invoice_adhoc` means the invoice RAISED it — the service was typed in and
   * nobody had booked it. `booking` means it existed first and was billed here.
   * Inferring this from anything else would be wrong the moment somebody bills a
   * real appointment.
   */
  origin: BookingOrigin;
  scheduledAt: string | null;
  petId: string | null;
  /**
   * RESOLVED ON READ, unlike `items[].petName` on the invoice line. This panel
   * is a day sheet — it should show the animal's current name — while the line
   * is a record of what was agreed.
   */
  petName: string | null;
  status: BookingStatus;
  /** The main service and the add-ons ticked under it. */
  service: {
    serviceId: string | null;
    name: string;
    price: string;
    /**
     * This line's part of "Diskon seluruh booking" — inside the invoice line's
     * discount, not beside it (15 September 2026). Null when there is none;
     * optional only because older fixtures lack it.
     */
    bookingShare?: string | null;
    addons: {
      serviceId: string | null;
      name: string;
      price: string;
      bookingShare?: string | null;
    }[];
  };
  /** The first person on the first live session, or null when nobody is. */
  groomerUserId: string | null;
  /** Never null — an unfilled slot resolves to "Belum ditentukan" server-side. */
  groomerName: string;
}

/** One product this invoice moved off the shelf. */
export interface InvoiceStockImpact {
  productId: string;
  /** Null when the product has since been deleted — the figures still print. */
  name: string | null;
  /** Negative for goods leaving. */
  qty: string;
  /**
   * The shelf before and after, over the WHOLE ledger rather than this page.
   *
   * Both null when the balance could not be computed — a guess there would be a
   * confident pair of numbers nobody can reconcile.
   */
  before: string | null;
  after: string | null;
}

/** One posting inside a ledger entry, with its account named. */
export interface InvoiceJournalLine {
  accountId: string;
  /** Null when the account has since been deleted. The figures still print. */
  code: string | null;
  name: string | null;
  debit: string;
  credit: string;
  memo: string | null;
}

/** One ledger entry an invoice raised, as the detail screen lists it. */
export interface InvoiceJournalEntry {
  _id: string;
  entryNumber: string;
  date: string | null;
  description: string | null;
  /** What it actually debited and credited. */
  lines: InvoiceJournalLine[];
  /** `invoice` for the issuance half, `invoice_cogs` for the cost half. */
  sourceType: string | null;
  /** True when this entry UNDOES another — set only on a reversal. */
  isReversal: boolean;
  /**
   * True when the entry belongs to the SALE that raised this receivable rather
   * than to the invoice itself.
   *
   * A till-born invoice posts no entries of its own: the sale posted them, and
   * they cover the WHOLE sale — cash part included — not just the amount left on
   * account. Presenting them as the invoice's own would invite somebody to read
   * a Rp 500.000 entry as the total of a Rp 181.000 bill.
   */
  belongsToSale: boolean;
}

/** What an invoice line sells. */
/**
 * `membership` JOINED THE LIST ON 29 SEPTEMBER 2026 — a package billed as a line
 * of its own. It holds no stock, has its own accounts (credited to the unearned
 * liability until the bill is paid), and mints a CARD when the money arrives.
 *
 * IT CANNOT BE ADDED OR RE-PRICED IN THE INVOICE EDITOR, and does not need to
 * be: the editor only offers products and services in its picker, and a KEPT
 * line is sent back by `fromIndex` for the server to re-read rather than
 * re-priced in the browser. Widening this type is what stops it claiming the
 * server can only ever send two kinds.
 */
export type InvoiceItemKind = "product" | "service" | "membership";

/** How a discount was typed. `amount` is a rupiah figure, not a percentage. */
export type InvoiceDiscountMode = "percent" | "amount";

/**
 * Where the ORDER came from — did a human type this invoice, or did it sync in
 * from a marketplace.
 *
 * NOT "how did the customer reach us". A first pass filled this with
 * `offline`/`whatsapp`/`instagram`, which answers a different question than the
 * PRD asks — the split a shop selling across Tokopedia and Shopee needs is
 * typed-vs-synced, not phoned-vs-messaged.
 *
 * Named marketplaces are deliberately absent until the sync module that would
 * write them exists.
 */
export type InvoiceChannel = "manual" | "marketplace";

/**
 * A discount as STORED: what was typed, and what it actually took off.
 *
 * `resolvedAmount` IS THE AUTHORITY. `mode` and `value` only record the intent —
 * changing a quantity after a nominal discount must not rescale it, which is why
 * the amount is stored rather than re-derived.
 */
export interface InvoiceDiscount {
  mode: InvoiceDiscountMode;
  value: string;
  resolvedAmount: string;
  /**
   * WHERE IT CAME FROM (29 September 2026). `membership` means a benefit on the
   * animal's card paid for part or all of it — priced by the server from the
   * card's frozen plan, not typed by anybody. `promo` (Promo V1): a promo
   * contributed and no card did.
   */
  source?: "manual" | "membership" | "promo" | "voucher";
  membershipId?: string | null;
  benefitId?: string | null;
  /** Which option of the benefit (Promosi V1). */
  optionId?: string | null;
  /** Frozen onto the line so a reprinted bill can name it without a lookup. */
  benefitLabel?: string | null;
}

/** One line of an invoice, as stored. Prices are snapshots. */
export interface CustomerInvoiceItem {
  kind: InvoiceItemKind;
  refId: string;
  name: string;
  sku: string | null;
  qty: string;
  unitPrice: string;
  /**
   * THE CATALOGUE'S PRICE when `unitPrice` was typed over it with
   * `customerInvoices:setPrice` (13 October 2026); null otherwise.
   */
  listPrice?: string | null;
  /** The lots the goods left from, when somebody named them; empty for FEFO. */
  lots?: Array<{ batchId: string; batchCode: string | null; qty: string }>;
  discount: InvoiceDiscount | null;
  /**
   * HOW MUCH OF `discount` A MEMBERSHIP BENEFIT PAID FOR (29 September 2026) —
   * a PART of it, never beside it, exactly like the booking share.
   *
   * A line may carry a benefit AND a discount somebody typed on top of it, so
   * reading `discount.resolvedAmount` as "what the card gave" would overstate
   * the programme's cost every time both are present.
   */
  membershipDiscount?: string | null;
  /** Promo V1 — the promo's part of `discount` (channel "Faktur" only). */
  promoDiscount?: string | null;
  promos?: LinePromo[];
  /** The explicit promo choice — null = automatic, `[]` = none. */
  promoPick?: string[] | null;
  /** The card this line minted, once the bill was paid. Membership lines only. */
  membershipId?: string | null;
  /** `qty × unitPrice`, BEFORE this line's own discount. */
  lineTotal: string;
  /** The cost the consumed lots carried. Null on a service. */
  hppAtTime: string | null;
  /**
   * THIS LINE'S SLICE OF THE TAXABLE BASE AND OF THE TAX, frozen at issue.
   *
   * NULL ON EVERY INVOICE RAISED BEFORE THEY WERE STORED, and a screen shows
   * nothing there rather than a number it worked out itself. Re-deriving would
   * apply TODAY's tax rule to an invoice issued under the one in force at the
   * time — and could not be done per line anyway, because the allocation is
   * decided across every line at once with largest-remainder rounding.
   */
  dpp: string | null;
  tax: string | null;
  /**
   * THE APPOINTMENT BEHIND THIS LINE. Set two ways and there is no way to tell
   * them apart from here: an appointment pulled in by PCR-034, or a shadow one
   * PCR-035 raised because the line was typed with an animal on it. `bookings[]`
   * on the invoice carries `origin`, which is where that question is answered.
   *
   * Null on every product line, and on a service nobody attached an animal to.
   */
  bookingId: string | null;
  /** Set only on a home-grooming trip's fee line (11 October 2026). */
  homeTripId?: string | null;
  /**
   * THE MAIN SERVICE THIS LINE HANGS OFF, as a CATALOGUE service id — the till's
   * `parentServiceId` under the same name. Null on a main service, a product,
   * and an add-on billed on its own.
   *
   * RESOLVED BY THE SERVER, never sent: it files an add-on under the service on
   * the same animal that offers it. Optional because invoices raised before it
   * existed do not carry the key.
   */
  parentServiceId?: string | null;
  /** What a typed service line was priced on beyond the pet (17 September 2026). */
  variantChoices?: VariantChoiceSnapshot[];
  zone?: ZoneSnapshot | null;
  /** Whose animal the service is for. Null on a product line. */
  petId: string | null;
  /**
   * Its name AS AT ISSUE, snapshotted onto the line rather than resolved on
   * read — unlike `bookings[].petName`. A bill is a record of what was agreed,
   * and an animal renamed afterwards must not silently restate it.
   */
  petName: string | null;
  /** Who did the work, as at issue. Null when the slot was never filled. */
  groomerName: string | null;
  /**
   * The animal's species, RESOLVED ON READ — unlike `petName`, which is the
   * name as billed. A species is not something a bill agreed to; it labels the
   * group the line sits in. Null on a product line, or when the pet is gone.
   */
  petSpecies?: PetSpecies | null;
  /**
   * The species' WORD ("Kucing"), resolved on read beside `petSpecies`. Species
   * are tenant data now, and the public invoice page has no session to look the
   * code up with — so the server says it. Null when unresolvable; show the code.
   */
  petSpeciesLabel?: string | null;
  /**
   * The booking's number, RESOLVED ON READ for every line with a `bookingId` —
   * a till sale's too, whose bookings `bookings[]` does not carry. Null on a
   * line with no booking, or one deleted since.
   */
  bookingNumber?: string | null;
}

/** The money, frozen when the invoice was issued — or when the sale settled. */
export interface CustomerInvoiceTotals {
  subtotal: string;
  itemDiscount: string;
  /**
   * The basket-level discount. `cartDiscount` at the till, same figure — the
   * points spent included; `pointsDiscount` is their part.
   */
  invoiceDiscount: string;
  /** Pakai poin's part of `invoiceDiscount` (Loyalti B2). Absent on older bills. */
  pointsDiscount?: string | null;
  /** The taxable base, after both discounts. */
  dpp: string;
  tax: string;
  grandTotal: string;
  /**
   * Σ of the additive charges — till sales only, absent on a hand-raised
   * invoice. It cannot be left out of the recap: ongkir is part of what the
   * customer paid, so a total without it is one the rows above do not add up to.
   */
  otherCharges?: string | null;
  /**
   * The rate `tax` was charged at, as a percentage — frozen at issue so a line
   * can say "PPN 11%" after the tenant's setting has moved. Null on invoices
   * issued before it was stored, and on a till sale.
   */
  taxRate?: number | null;
}

/**
 * PATCH /api/customer-invoices/:id — the whole revised list of lines.
 *
 * `fromIndex` MARKS A KEPT LINE: the index of the stored line it continues. A
 * kept line keeps its frozen price, animal and booking; only `qty` and
 * `discount` move. A row without it is a new line, priced from the catalogue.
 * A stored line no row names is taken off.
 */
export interface UpdateInvoiceItemInput extends CreateInvoiceItemInput {
  fromIndex?: number;
}

export interface UpdateCustomerInvoiceInput {
  items: UpdateInvoiceItemInput[];
  /** Home-grooming trips to ADD, priced from each trip (11 October 2026). */
  homeTripIds?: string[];
  /** A discount on a trip ADDED by this edit; a kept trip row takes its row's. */
  tripDiscounts?: Array<{
    homeTripId: string;
    discount: TypedDiscountInput | null;
  }>;
  /** Absent keeps the typed discount; null removes it. */
  invoiceDiscount?: TypedDiscountInput | null;
  /** Pakai poin — absent keeps (re-capped), null or 0 removes. */
  pointsRedeem?: { points: number } | null;
  /** Absent keeps the stored charges; an array — even empty — replaces them. */
  otherCharges?: PosCharge[];
  dueDate?: string;
  /** Only read when the invoice shipped nothing before and now does. */
  warehouseId?: string;
  notes?: string | null;
}

/**
 * GET /customer-invoices/:id/till-correction — whether a till-born faktur can
 * be edited or cancelled, and how a cancellation would run (17 November 2026).
 */
export type TillCorrectionStatus =
  | { tillBorn: false }
  | {
      tillBorn: true;
      revised: boolean;
      shiftOpen: boolean;
      paidAmount: string;
      transactionNumber: string | null;
      canVoid: boolean;
      voidBlockedReason: string | null;
      canEdit: boolean;
      editBlockedReason: string | null;
    };

/** The actions an invoice's own activity log can hold. */
export type InvoiceActivityAction =
  | "invoice_create"
  | "invoice_update"
  | "invoice_payment_record"
  | "invoice_payment_void"
  | "invoice_void";

/** One entry of GET /api/customer-invoices/:id/activity. */
export interface InvoiceActivityEntry {
  _id: string;
  /** An open vocabulary server-side; unknown values render generically. */
  action: InvoiceActivityAction | string;
  at: string;
  /** Null when the user has since been deleted. */
  actorName: string | null;
  /** What the audit row recorded — amounts as decimal strings. */
  metadata: Record<string, unknown>;
  /**
   * True for the one entry read off the DOCUMENT rather than the trail: a till
   * invoice is never audited as created, so its creation is taken from its own
   * timestamps.
   */
  fromDocument: boolean;
}

/**
 * A discount as TYPED — what a client sends.
 *
 * There is deliberately no `resolvedAmount` here: it is computed server-side from
 * the basis, and a client able to send it could type "10%" while claiming it came
 * to Rp 900.000.
 */
export interface TypedDiscountInput {
  mode: InvoiceDiscountMode;
  value: string;
}

/**
 * One line a client asks for.
 *
 * NO PRICE AND NO NAME. Both are read from the catalogue server-side: a price a
 * client can set is a discount nobody approved, and a name a client can set is an
 * invoice saying something the catalogue never did.
 */
export interface CreateInvoiceItemInput {
  kind: InvoiceItemKind;
  refId: string;
  qty: string;
  discount?: TypedDiscountInput | null;
  /**
   * WHICH CARD AND WHICH BENEFIT (30 September 2026) — never what it is worth.
   *
   * The server reads the card, its frozen plan and the redemption ledger and
   * prices the benefit itself. A payload that could name its own benefit amount
   * could write a free invoice, so the amount is deliberately absent from this
   * shape; what the form quoted only ever drove its own preview.
   */
  benefit?: {
    /** A card the animal holds — or `packageRef`, a package on this same bill. */
    membershipId?: string;
    packageRef?: string;
    benefitId: string;
    optionId?: string | null;
  } | null;
  /**
   * A PACKAGE LINE (`kind: "membership"`, 19 November 2026). `refId` names the
   * plan; the card is issued with the bill, awaiting payment.
   *
   * `membershipStartDate` — absent = cover from the invoice date.
   * `packageRef` — the bill's own name for the line, so a benefit on another
   * line can spend it before the card exists.
   */
  membershipStartDate?: string;
  referralCode?: string;
  packageRef?: string;
  /**
   * PROMO V1 — WHICH promos, never their value. Absent = automatic (only
   * promos with "Faktur" ticked), `[]` = no promo.
   */
  promoIds?: string[] | null;
  /**
   * A PRICE TYPED OVER THE CATALOGUE'S (13 October 2026). Omitted bills the
   * catalogue's; a different figure is refused (403) without
   * `customerInvoices:setPrice`.
   */
  unitPrice?: string | null;
  /**
   * THE LOTS THE GOODS LEAVE FROM (13 October 2026) — the till's `lots`.
   * Omitted leaves it to FEFO; when sent, the shares add up to `qty`.
   */
  lots?: Array<{ batchId: string; qty: string }>;
  /**
   * WHOSE ANIMAL, on a service line — PCR-035, and the prerequisite for the rest
   * of it. A booking needs a pet, and a grooming typed straight onto an invoice
   * has none, so without this the service is billed and appears on no day sheet.
   *
   * REFUSED ON A PRODUCT LINE by the server: a collar has no grooming, and
   * accepting one would raise an appointment for a bag of food.
   */
  petId?: string;
  /** The "Dipilih staf" values a service line is priced on; an add-on inherits its main line's. */
  variantChoices?: VariantChoice[];
}

/**
 * POST /api/customer-invoices — raise one by hand.
 *
 * `warehouseId` is required only when the invoice carries a PRODUCT line; a bill
 * for grooming moves no stock. The server refuses if one is missing.
 *
 * `dueDate` and `termDays` are two ways of saying the same thing — send one, and
 * the server refuses a payload carrying both.
 */
export interface CreateCustomerInvoiceInput {
  /**
   * The home-grooming trips to bill (11 October 2026). Absent, every unbilled
   * trip of the pulled bookings comes along; a list is what the form chose.
   */
  homeTripIds?: string[];
  /** A discount per trip line, as a typed line would carry one (11 October 2026). */
  tripDiscounts?: Array<{
    homeTripId: string;
    discount: TypedDiscountInput | null;
  }>;
  /**
   * A pulled booking line's OWN discount, when the form changed it (12 October
   * 2026). The server adds the line's share of "Diskon seluruh booking".
   */
  bookingLineDiscounts?: Array<{
    bookingId: string;
    serviceId: string;
    discount: TypedDiscountInput | null;
  }>;
  /**
   * THE POTONGAN CHOSEN ON A PULLED BOOKING LINE (5 December 2026) — the
   * till's select. `benefit` absent = the booking's plan while it holds; null =
   * "Tanpa member"; a pick = that card. `promoIds` as on a typed line.
   */
  bookingLinePicks?: Array<{
    bookingId: string;
    serviceId: string;
    benefit?: CreateInvoiceItemInput["benefit"] | null;
    promoIds?: string[] | null;
  }>;
  customerId: string;
  branchId: string;
  warehouseId?: string;
  items: CreateInvoiceItemInput[];
  invoiceDiscount?: TypedDiscountInput | null;
  /** Pakai poin (Loyalti B2) — the points this faktur spends. */
  pointsRedeem?: { points: number } | null;
  /**
   * Ongkir, packaging — the till's `otherCharges`, same shape. Each amount is
   * positive; added after the discounts and taxed like a line.
   */
  otherCharges?: PosCharge[];
  invoiceDate?: string;
  dueDate?: string;
  termDays?: number;
  channel?: InvoiceChannel;
  notes?: string | null;
}

/**
 * Query parameters accepted by GET /api/customer-invoices. All optional.
 *
 * `outstanding`, `overdue` and `dueSoon` ARE THE AR TRIAGE and are expressed
 * server-side so every consumer asks the question identically. Recomputing any of
 * them from a page of rows would make the screen's filter and the server's count
 * disagree the moment there is a second page — the failure mode that looks like
 * working software.
 *
 * `overdue` and `dueSoon` are cut at the same instant, so nothing falls into
 * both and nothing falls between them.
 */
export interface CustomerInvoiceListQuery {
  page?: number;
  /** Up to 200 on this list — twice the API-wide ceiling. */
  limit?: number;
  /**
   * Free text over the invoice number, the notes AND the customer's name. The
   * name half is resolved server-side into customer ids, not joined per row.
   */
  search?: string;
  customerId?: string;
  /** The SCOPE — whose books. Also narrows the belum-lunas / overdue cards. */
  branchId?: string;
  /** The filter panel's cabang, any of them. ANDed with `branchId`. */
  branchIds?: string[];
  /** Where the goods left from. A scope, like `branchId`. */
  warehouseId?: string;
  /** The filter panel's gudang, any of them. ANDed with `warehouseId`; also a scope. */
  warehouseIds?: string[];
  /** Who raised the invoice — the panel's Kasir / Admin. */
  createdBy?: string[];
  status?: CustomerInvoiceStatus;
  /** Any of these, OR'd. `overdue` is outstanding AND past due. */
  statuses?: CustomerInvoiceStatusFilter[];
  /**
   * A named period over `invoiceDate`, resolved in the TENANT's timezone. Never
   * sent beside `dateFrom` / `dateTo` — the server refuses both at once.
   */
  period?: InvoicePeriod;
  source?: CustomerInvoiceSource;
  /** The filter panel's Sumber, any of them, OR'd. ANDed with `source`. */
  sources?: CustomerInvoiceSource[];
  /**
   * The Sumber filter narrowed to e-commerce STORES (6 Nov 2026) — matches
   * `externalRef.storeId`, OR'd with `sources`.
   */
  storeIds?: string[];
  /** `status ∈ {unpaid, partial}` — excludes `void`, which owes nothing. */
  outstanding?: boolean;
  overdue?: boolean;
  /** Outstanding, NOT yet late, due within `horizonDays`. */
  dueSoon?: boolean;
  /** The due-soon window, in days. No effect without `dueSoon`. */
  horizonDays?: number;
  /** ISO dates bounding `invoiceDate`. `dateTo` covers the whole day it names. */
  dateFrom?: string;
  dateTo?: string;
  /**
   * `total…` orders by what was BILLED; `outstanding…` by what is still OWED,
   * derived in the pipeline with a void invoice counted as owing nothing.
   */
  sort?:
    | "createdNewest"
    | "dueSoonest"
    | "dueLatest"
    | "newest"
    | "oldest"
    | "totalHighest"
    | "totalLowest"
    | "outstandingHighest"
    | "outstandingLowest"
    | "numberAsc"
    | "numberDesc";
}

/** What the list's Status filter may ask for — a status, or lateness. */
export type CustomerInvoiceStatusFilter = CustomerInvoiceStatus | "overdue";

/** The periods the server can resolve by name, in the tenant's timezone. */
export type InvoicePeriod = "today" | "week" | "month";

/** One card: a rupiah figure and how many invoices it came from. */
export interface CustomerInvoiceSummaryFigure {
  amount: string;
  invoiceCount: number;
}

/**
 * GET /api/customer-invoices/summary — the four cards over the list.
 *
 * TWO HALVES, ANSWERING DIFFERENT QUESTIONS:
 *
 *   `revenue`, `collected` — what the TABLE adds up to, under the list's whole
 *   filter. Void invoices are matched but count as neither. `collected` is
 *   `paidAmount`, so a cash sale the till booked as paid counts.
 *
 *   `outstanding`, `overdue` — what is OWED, narrowed only by the branch and
 *   warehouse scope. A July debt is still owed while the table shows September.
 *
 * `period` IS THE RANGE THE SERVER RESOLVED, in the tenant's timezone — null when
 * the query had no dates at all. `fromDate` / `toDate` are that range as the
 * tenant's CALENDAR DAYS (`yyyy-mm-dd`): caption from those, never by formatting
 * the instants in the browser, which names the wrong day west of the tenant.
 */
export interface CustomerInvoiceListSummary {
  asOf: string;
  period: {
    from: string | null;
    to: string | null;
    fromDate: string | null;
    toDate: string | null;
  } | null;
  /** Before PPN and ongkir: what the rows put into the laba rugi's pendapatan. */
  revenue: CustomerInvoiceSummaryFigure;
  /**
   * The laba rugi's Total pendapatan for the period and cabang, returns and
   * hand-posted revenue included. Only with `ledger: true`; null otherwise.
   */
  ledgerRevenue?: { amount: string } | null;
  collected: CustomerInvoiceSummaryFigure;
  outstanding: CustomerInvoiceSummaryFigure;
  overdue: CustomerInvoiceSummaryFigure;
}

/**
 * The axes `GET /api/customer-invoices/summary/breakdown/:axis` can split a
 * period's omzet by — the Ringkasan tab's three panels.
 *
 *   category     — the catalogue category on the product or service each invoice
 *                  LINE sold (`products.categoryId` / `services.categoryId`).
 *   businessLine — the lini usaha on those same rows (`businessLineId`).
 *   customerType — the Kategori pelanggan on the customer the INVOICE was raised
 *                  for (`customers.customerTypeId`).
 */
export type RevenueBreakdownAxis = "category" | "businessLine" | "customerType";

/**
 * GET /api/customer-invoices/summary/breakdown/:axis — where the period's omzet
 * came from. The Ringkasan tab's bars.
 *
 * TAKES THE LIST'S OWN FILTER, exactly as `/summary` does, so every panel and
 * the Omzet card above them answer one question. `period` is echoed back for the
 * same reason it is there.
 *
 * `basis` IS WHAT THE BARS ADD UP TO, and it is not the same for every axis:
 *
 *   "invoice" — `total` sums exactly to the Omzet card. Only `customerType`,
 *               because a customer's category belongs to the whole document.
 *   "line"    — the invoice LINES after their own discounts, which is SHORT of
 *               the omzet: an invoice-level discount, the other charges (ongkir,
 *               packaging) and the tax belong to no single catalogue row and are
 *               deliberately not split across them.
 *
 * A GROUP WITH `id: null` IS THE UNNAMED BUCKET — a service with no category, a
 * customer with no type, or a master row hard-deleted since. `name` is null when
 * the record itself could not be read; both are the screen's to label, because
 * inventing a name here would make them the same thing.
 */
export interface RevenueBreakdown {
  asOf: string;
  period: CustomerInvoiceListSummary["period"];
  axis: RevenueBreakdownAxis;
  basis: "invoice" | "line";
  /** Σ of every group's amount, as a decimal string. */
  total: string;
  /** Largest first — the order the bars are drawn in, decided by the server. */
  groups: Array<{
    id: string | null;
    name: string | null;
    amount: string;
    /** Null on the `customerType` axis, which counts documents instead. */
    lineCount: number | null;
    /** Null on the two line axes, which count lines. */
    invoiceCount: number | null;
  }>;
}

/**
 * GET /api/customer-invoices/filter-options — the values that actually appear on
 * this tenant's invoices, labelled. Gated on `customerInvoices:read` only.
 */
export interface CustomerInvoiceFilterOptions {
  branches: Array<{ _id: string; name: string }>;
  /**
   * `branchId` — the gudang's OWN cabang (its master record), null when none is
   * named. `branchIds` — every cabang it has actually billed under.
   */
  warehouses: Array<{
    _id: string;
    name: string;
    branchId: string | null;
    branchIds: string[];
  }>;
  creators: Array<{ _id: string; name: string }>;
  /** E-commerce stores that have billed — the Sumber filter's "Shopee – <toko>". */
  stores?: Array<{ _id: string; name: string; marketplace: string }>;
}

/** One customer's debt, from GET /api/customer-invoices/outstanding. */
export interface CustomerOutstandingRow {
  customerId: string;
  customerName: string | null;
  invoiceCount: number;
  outstanding: string;
  overdueInvoiceCount: number;
  overdueOutstanding: string;
  dueSoonInvoiceCount: number;
  dueSoonOutstanding: string;
}

/**
 * GET /api/customer-invoices/outstanding — the AR summary.
 *
 * SUMMED IN THE DATABASE, so it covers the whole book rather than the page on
 * screen. A client adding up its own rows would show a lower bound presented as a
 * total the moment there were two pages.
 *
 * `horizonDays` IS ECHOED BACK: a panel captioned "7 hari ke depan" reads the
 * number its figures were computed with rather than repeating a constant that
 * could drift from the server's.
 */
export interface CustomerOutstandingSummary {
  items: CustomerOutstandingRow[];
  totalOutstanding: string;
  totalInvoices: number;
  totalOverdueOutstanding: string;
  totalOverdueInvoices: number;
  totalDueSoonOutstanding: string;
  totalDueSoonInvoices: number;
  horizonDays: number;
  /**
   * WHAT CAME IN THIS MONTH — the third stat card (PCR-033).
   *
   * COLLECTIONS, NOT ORIGINATIONS. Beside "Total piutang" and "Lewat jatuh
   * tempo" it completes one sentence: owed, late, collected. Read as invoices
   * RAISED this month it would answer a sales question on a collection screen.
   *
   * `from`/`to` are the SERVER's month, cut in the TENANT's timezone. Caption
   * the card from them rather than from the browser's clock, which sits in a
   * different zone from the tenant's more often than not.
   */
  collectedThisMonth: {
    amount: string;
    paymentCount: number;
    from: string;
    to: string;
  };
}

/**
 * POST /api/customer-invoices/:id/payments — money arriving.
 *
 * ONE SHAPE FOR DP, CICILAN AND PELUNASAN. There is deliberately no `kind` and no
 * "settle in full" flag: the status is derived from what has been paid, so a
 * caller settling an invoice sends `outstandingAmount` and the server works out
 * what that means.
 *
 * NOT IDEMPOTENT. There is no idempotency key, so a double-submitted form records
 * the money arriving twice on two irreversible entries — callers lock their
 * submit control for the whole flight. Overpayment is REFUSED rather than
 * absorbed (400), and a concurrent payment loses a compare-and-swap (409); both
 * are worth showing verbatim, because both tell the user what to do next.
 */
/**
 * POST /api/customer-invoices/:id/payments/:paymentId/void — undo a receipt.
 *
 * THE REASON IS THE WHOLE BODY, and it is required: six months later it is the
 * only thing that explains a reversing entry in the ledger.
 *
 * THERE IS NO AMOUNT. A cancellation undoes the payment as recorded, in full — a
 * partial undo is a different, smaller payment, which is cancel-then-record.
 * There is no edit-in-place either, for the same reason: changing an amount
 * would restate cash that has already been reported.
 */
export interface VoidCustomerPaymentInput {
  reason: string;
  /** A till payment whose shift is closed: where the money goes back from, and when. */
  refundAccountId?: string;
  refundAt?: string;
}

export interface RecordCustomerPaymentInput {
  /** Strictly positive, and never more than `outstandingAmount`. */
  amount: string;
  /**
   * The Kas & Bank account the money landed in — what the back office sends
   * (BO, 22 Sep 2026). Kas or bank, and so BKM or BBM, comes from the account.
   * No method: outside the till there is no method to pick.
   */
  accountId?: string;
  /**
   * THE OLDER SHAPE, still accepted: a payment channel and the method it must
   * agree with. Exactly one of `accountId` or `channelId` is sent.
   */
  method?: CustomerPaymentMethod;
  channelId?: string;
  /** Defaults to now. The day the money MOVED, which dates the ledger entry. */
  at?: string;
  ref?: string;
}

/* ============================================================================
   Cash transactions — Transaksi Keuangan (/api/cash-transactions)
   ========================================================================== */

/**
 * WHAT A MOVEMENT OF MONEY WAS FOR. One collection holds every numbered bukti
 * kas/bank: receipts against an invoice, payments to a supplier or a groomer,
 * the till's payments, and the two kinds a person records by hand here —
 * `expense` and `other_income`.
 *
 * `pos_refund` is money handed back on a till return. It is read-only on every
 * screen: the return owns it.
 */
export type CashTransactionKind =
  | "customer_payment"
  | "supplier_payment"
  | "commission_payment"
  | "expense"
  | "other_income"
  | "pos_refund"
  /** What is left of a membership card, handed back. Read-only; the card owns it. */
  | "membership_refund"
  /**
   * A Pesanan's deposit (in) and its refund on cancel (out) — 3 December 2026.
   * Read-only here: the order owns them, the server refuses edit/cancel.
   */
  | "order_deposit"
  | "order_deposit_refund";

export type CashTransactionDirection = "in" | "out";

/** `void` is the API's word; every screen says "dibatalkan". */
export type CashTransactionStatus = "posted" | "void";

/** Where it was keyed in — the till or the back office. Not a kind. */
export type CashTransactionRecordedVia = "backoffice" | "pos";

export type CashTransactionSort =
  | "newest"
  /** Last input first — the list default (15 Nov 2026). */
  | "createdNewest"
  | "oldest"
  | "amountHighest"
  | "amountLowest";

export type CashTransactionDocumentType =
  | "customer_invoice"
  | "purchase_invoice"
  | "pos_return"
  | "pet_membership"
  /** A Pesanan — `order_deposit` / `order_deposit_refund` (3 December 2026). */
  | "sales_order";

/**
 * One account line of an `expense` / `other_income` — what the money became.
 * Null `businessLineId` is the shared bucket ("Bersama").
 */
export interface CashTransactionLine {
  accountId: string;
  accountCode: string | null;
  accountName: string | null;
  amount: string;
  businessLineId: string | null;
  businessLineName: string | null;
  /**
   * Which sub akun of `accountId` this line was booked to, with its code and
   * name. Null (Belum Dipetakan) when the account has none or the line predates
   * them. `allocationId` / `allocationName` mirror the first and last for old
   * readers — prefer the `subAccount*` fields.
   */
  subAccountId?: string | null;
  subAccountCode?: string | null;
  subAccountName?: string | null;
  /** @deprecated Mirror of `subAccountId`. */
  allocationId?: string | null;
  /** @deprecated Mirror of `subAccountName`. */
  allocationName?: string | null;
  memo: string | null;
}

/**
 * One edit, kept (Fase 5). `before` is what the transaction said until then;
 * `journalEntryId` is the entry that was current before the edit and
 * `reversalJournalEntryId` the entry that undid it.
 */
export interface CashTransactionRevision {
  at: string;
  by: string | null;
  byName: string | null;
  reason: string | null;
  before: {
    at: string;
    amount: string;
    /** Absent on revisions recorded before 20 September 2026. */
    cashAccountId?: string | null;
    cashAccountName?: string | null;
    channelId: string | null;
    channelName: string | null;
    ref: string | null;
    note: string | null;
  };
  journalEntryId: string | null;
  journalEntryNumber: string | null;
  reversalJournalEntryId: string | null;
  reversalJournalEntryNumber: string | null;
}

/**
 * One numbered movement of money — a SOURCE DOCUMENT, not a second ledger.
 *
 * Every one posts a journal entry; changing or cancelling one posts a reversal
 * and never edits the old entry. Money fields are decimal strings.
 */
export interface CashTransaction {
  _id: string;
  /**
   * `BKM/CBS/2609/0001` (cash in) · `BKK/…` (cash out) · `BBM/…` (bank in) ·
   * `BBK/…` (bank out) · legacy `PMT-2026-0001` · null on migrated history.
   * NEVER CHANGES ON EDIT, which is why an edit may not move cash ↔ bank.
   */
  number: string | null;
  direction: CashTransactionDirection;
  kind: CashTransactionKind;
  recordedVia: CashTransactionRecordedVia;
  status: CashTransactionStatus;
  isVoided: boolean;
  branchId: string;
  branchName: string | null;
  at: string;
  amount: string;
  /** The channel's MDR. Masuk bersih = `netAmount`. */
  mdrAmount: string;
  netAmount: string;
  /**
   * At the till only: what the customer handed over and the change given back.
   * `amount` is what stayed. Null on everything recorded in the back office.
   */
  tenderedAmount?: string | null;
  changeAmount?: string | null;
  /**
   * WHERE THE MONEY SAT — the ledger account, on every row that has one.
   *
   * Since 20 September 2026 a back-office transaction names an ACCOUNT and has
   * no channel at all; a till payment fills this in from its channel's account,
   * so the Akun Kas/Bank column is about the same thing on every row.
   * `cashAccountName` falls back to the channel's name for history written
   * before the field existed.
   */
  cashAccountId: string | null;
  cashAccountCode: string | null;
  cashAccountName: string | null;
  /**
   * THE OTHER SIDE — what the money was for, opposite the kas/bank account.
   *
   * An array because one transaction can name several: an expense typed by hand
   * carries a line per account. A document payment has exactly one entry, and a
   * row whose accounts have since been deleted has none.
   */
  counterAccounts: Array<{ id: string; code: string; name: string }>;
  /** The till's button, where there was one. Null on anything typed by hand. */
  channelId: string | null;
  channelType: PaymentChannelType | null;
  channelName: string | null;
  method: string | null;
  ref: string | null;
  note: string | null;
  document: {
    type: CashTransactionDocumentType;
    id: string;
    number: string | null;
  } | null;
  party: {
    type: CashTransactionPartyType | null;
    id: string | null;
    name: string | null;
  } | null;
  commission: {
    groomerUserId: string;
    /**
     * The booking this payment settled — one commission, one payment, since
     * 21 September 2026. Null on the per-groomer payouts written before.
     */
    bookingId?: string | null;
    periods: string[];
    recordCount: number;
  } | null;
  /** The PMT behind a Shopee payment. Such a payment is cancelled, never edited. */
  marketplaceSettlement?: { id: string; number: string } | null;
  /** Only `expense` / `other_income`. */
  lines: CashTransactionLine[] | null;
  /**
   * Every line sits on another of the shop's own kas/bank accounts: money moved
   * inside the shop, whatever `kind` says.
   */
  isTransfer?: boolean;
  /** Σ of such lines. Set on a transfer that also paid a fee, too. Null otherwise. */
  transferAmount?: string | null;
  posTransactionId: string | null;
  shiftId: string | null;
  /**
   * The Biaya Tetap this transaction was recorded from — sent by the detail
   * endpoint only (absent from list rows). Null when it did not come from one.
   */
  fixedCostId?: string | null;
  fixedCostName?: string | null;
  /** The schedule has since been deleted; its name is still history. */
  fixedCostDeleted?: boolean;
  journalEntryId: string | null;
  journalEntryNumber: string | null;
  voidedAt: string | null;
  voidedBy: string | null;
  voidedByName: string | null;
  voidReason: string | null;
  reversalJournalEntryId: string | null;
  reversalJournalEntryNumber: string | null;
  /**
   * Single read only: a till payment whose shift is already closed. It cannot
   * be edited — cancel it and record it again (BO, 18 November 2026).
   */
  drawerClosed?: boolean;
  revisions: CashTransactionRevision[];
  /** Migrated history whose journal was not rebuilt — read-only. */
  legacy: boolean;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Σ of POSTED transactions over the whole filter, not the page. `in` and `out`
 * are what crossed the shop's edge, so neither holds a transfer: it has its own.
 */
export interface CashTransactionTotals {
  in: { amount: string; count: number };
  out: { amount: string; count: number };
  transfer?: { amount: string; count: number };
}

/** An account a line may not name, and the sentence why. */
export interface BlockedCounterAccount {
  accountId: string;
  code: string;
  name: string;
  reason: string;
}

export interface CashTransactionListResponse extends PageResult<CashTransaction> {
  totals: CashTransactionTotals;
}

/** One channel's movement over a filter. Σ of POSTED transactions only. */
export interface CashTransactionChannelTotals {
  /** `null` is migrated history, recorded before the field existed. */
  channelId: string | null;
  in: { amount: string; count: number };
  out: { amount: string; count: number };
}

/**
 * GET /api/cash-transactions/summary — the Kas & Bank table.
 *
 * A CHANNEL WITH NO MOVEMENT IS ABSENT, not present with zeros: key by
 * `channelId` and read a miss as zero. That is what keeps the response short on
 * a tenant with a long list of channels.
 */
export interface CashTransactionChannelSummary {
  channels: CashTransactionChannelTotals[];
}

/**
 * WHICH REGISTER A TRANSACTION'S OTHER SIDE CAME FROM — `PARTY_TYPES` on the
 * server. A party with no type is a name somebody typed: a landlord, PLN, an
 * advertiser, none of which a shop keeps a record of.
 */
export type CashTransactionPartyType = "customer" | "supplier" | "user";

/** GET /api/cash-transactions. `kind` goes out comma-joined. */
export interface CashTransactionListQuery {
  page?: number;
  /** ≤ 100; default 20 server-side. */
  limit?: number;
  sort?: CashTransactionSort;
  dateFrom?: string;
  dateTo?: string;
  direction?: CashTransactionDirection;
  kind?: CashTransactionKind | CashTransactionKind[];
  branchId?: string;
  /** Several cabang (12 Oct 2026). */
  branchIds?: string[];
  channelId?: string;
  /** The kas/bank account the money moved through — matches `cashAccountId`. */
  accountId?: string;
  /** Transfers only. */
  transfer?: boolean;
  status?: CashTransactionStatus;
  partyId?: string;
  documentType?: CashTransactionDocumentType;
  documentId?: string;
  recordedVia?: CashTransactionRecordedVia;
  shiftId?: string;
  /** Number, party name, ref, note, document number. */
  search?: string;
}

export interface CashTransactionLineInput {
  accountId: string;
  amount: string;
  businessLineId?: string | null;
  /** Must name a live sub akun OF `accountId` — the server checks the pairing. */
  subAccountId?: string | null;
  memo?: string;
}

/** POST /api/cash-transactions — the two kinds a person records by hand. */
export interface CreateCashTransactionInput {
  kind: "expense" | "other_income";
  branchId: string;
  at?: string;
  /**
   * The Kas & Bank ACCOUNT the money moves through — active, and filed under
   * `accountCategory: "cash_bank"`. Replaced `channelId` on 20 September 2026:
   * a channel is the button a cashier presses, and this form is the back
   * office's. Its `cashType` decides the BKM/BKK or BBM/BBK series.
   */
  accountId: string;
  ref?: string;
  note?: string;
  /**
   * WHO THE MONEY CAME FROM OR WENT TO, in one of two shapes.
   *
   * `partyType` + `partyId` name a row in one of the three registers, and the
   * server snapshots its name — that is the pair the picker sends, and the two
   * must arrive together or not at all. `partyName` alone is the escape hatch
   * for somebody no register holds: PLN, the landlord, an ad platform.
   */
  partyType?: CashTransactionPartyType;
  partyId?: string;
  partyName?: string;
  cashflowType?: CashflowType;
  /** 1–20 lines; their sum is the amount. */
  lines: CashTransactionLineInput[];
}

/**
 * PATCH /api/cash-transactions/:id — at least one of at/amount/accountId/
 * channelId/ref/note/lines, and never `accountId` and `channelId` together.
 * `amount` is refused on expense/other_income (send `lines`), and `lines` on
 * every other kind.
 */
export interface UpdateCashTransactionInput {
  at?: string;
  amount?: string;
  /** Moves the cash side to another Kas & Bank account. Refused on a till row. */
  accountId?: string;
  /** Re-points a row that HAS a channel at a different one. */
  channelId?: string;
  ref?: string;
  note?: string;
  lines?: CashTransactionLineInput[];
  reason?: string;
}

/** POST /api/cash-transactions/:id/void — 1–200 chars. */
export interface CancelCashTransactionInput {
  reason: string;
  /**
   * A till payment whose shift is closed (18 November 2026): the Kas & Bank
   * account the money goes back from (default the one it came in to) and the
   * day it left (default today). Ignored for anything else.
   */
  refundAccountId?: string;
  refundAt?: string;
}

/* ─────────────────────────────────────────────────────────────────────────────
   HOME GROOMING TRIP (10 October 2026)
   ───────────────────────────────────────────────────────────────────────── */

/**
 * The groomer's journey to a house and back — `scheduled → otw_customer →
 * arrived_customer → otw_store → arrived_store`, one step at a time, with
 * `cancelled` reachable from any rung before the end. NOT the booking's status
 * and NOT antar-jemput: it bills nothing.
 */
export type HomeTripStatus =
  | "scheduled"
  | "otw_customer"
  | "arrived_customer"
  | "otw_store"
  | "arrived_store"
  | "cancelled";

/** The trip as a booking carries it — enough to draw the timeline. */
export interface BookingHomeTrip {
  _id: string;
  status: HomeTripStatus;
  performerUserId: string | null;
  zoneName: string | null;
  distanceKm: number | null;
  /** The trip has a fee of its own, billed apart from the grooming (11 October 2026). */
  hasFee?: boolean;
  /** A basket or an invoice already holds that fee. */
  feeBilled?: boolean;
  history: { status: HomeTripStatus; at: string; byName: string | null }[];
}

/** One call on one customer's house, as a trip holds it. */
export interface HomeTripStop {
  customerId: string;
  customerName: string | null;
  destination: TripPoint | null;
  zoneName: string | null;
  distanceKm: number | null;
  sequence: number;
}

/** One step in a trip's trail. */
export interface HomeTripHistoryRow {
  status: HomeTripStatus;
  /** The word on its button: "Berangkat", "Sampai di rumah"… */
  label: string;
  at: string;
  by: string | null;
  byName: string | null;
}

/** GET /api/home-trips[/:id] — the trip with names and the bookings it covers. */
export interface HomeTrip {
  _id: string;
  groupId: string;
  branchId: string;
  customerId: string;
  customerName: string | null;
  /** Null means "the groomer on the booking". */
  performerUserId: string | null;
  performerName: string | null;
  status: HomeTripStatus;
  statusLabel: string;
  /** The one rung the buttons may move it to; null at the end. */
  nextStatus: HomeTripStatus | null;
  nextLabel: string | null;
  scheduledAt: string | null;
  origin: TripPoint | null;
  /** The FIRST stop's address — a trip has one stop today. See `stops`. */
  destination: TripPoint | null;
  zoneName: string | null;
  distanceKm: number | null;
  /**
   * THE CUSTOMERS THIS TRIP CALLS ON, in order (11 October 2026). One today; the
   * flat `customerId` / `destination` / `zoneName` above are its first, for every
   * screen written when a trip had one.
   */
  stops: HomeTripStop[];
  history: HomeTripHistoryRow[];
  bookings: {
    _id: string;
    bookingNumber: string | null;
    petName: string | null;
    serviceName: string | null;
    status: BookingStatus;
  }[];
  /**
   * WHAT THE JOURNEY COSTS — the trip's own snapshot (11 October 2026), billed
   * as a line of its own. Null when the zone costs nothing.
   */
  fee: HomeTripFee | null;
  billing:
    | { state: "unbilled" }
    | {
        state: "billed";
        via: "pos" | "invoice";
        at: string;
        bookingId: string | null;
        bookingNumber: string | null;
      };
}

export type BookingVisitTrip =
  | {
      state: "unbilled";
      key: string;
      name: string;
      amount: string;
      discount?: TripFeeDiscount | null;
      zoneName: string | null;
      petNames: string[];
      tripId: string;
    }
  | {
      state: "billed";
      carrierBookingNumber: string | null;
      carrierPetName: string | null;
    };

/**
 * A HOME-GROOMING TRIP LEFT BEHIND (11 October 2026) — owed, with every booking
 * of it already billed. `GET /bookings/bridge-trips`; pulled on its own.
 */
export interface OrphanTrip {
  tripId: string;
  name: string;
  amount: string;
  discount?: TripFeeDiscount | null;
  zoneName: string | null;
  scheduledAt: string | null;
  petNames: string[];
  bookingNumbers: string[];
}

export interface PosItemVisitFee {
  /** Every animal riding the trip — Cilang, Coco. */
  petNames: string[];
  zoneName: string | null;
  distanceKm: number | null;
  unit: "per_visit" | "per_pet" | null;
  homeTripId: string | null;
}

export interface HomeTripFee {
  name: string;
  amount: string;
  zoneName: string | null;
  distanceKm: number | null;
  /** "road" — driven; "straight" — the crow's line, when the road could not be measured. */
  distanceSource?: "road" | "straight";
  unit: "per_visit" | "per_pet" | null;
  /** The trip's own discount, set on its page (12 October 2026). */
  discount?: TripFeeDiscount | null;
  /** `amount` less the discount. */
  netAmount?: string;
}

/** A trip fee's own discount, resolved against the fee. */
export interface TripFeeDiscount {
  mode: "percent" | "amount";
  value: string;
  resolvedAmount: string;
}

export interface HomeTripListQuery {
  page?: number;
  limit?: number;
  branchId?: string;
  groupId?: string;
  status?: HomeTripStatus;
  performerUserId?: string;
  /** Only the caller's own trips. */
  mine?: boolean;
  scheduledFrom?: string;
  scheduledTo?: string;
}
