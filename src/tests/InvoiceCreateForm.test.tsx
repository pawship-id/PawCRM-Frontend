import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Swal from "sweetalert2";

import { InvoiceCreateForm } from "@/features/sales";
import { customerInvoiceService } from "@/services/customerInvoice.service";
import { customerService } from "@/services/customer.service";
import { branchService } from "@/services/branch.service";
import { warehouseService } from "@/services/warehouse.service";
import { productService } from "@/services/product.service";
import { productBatchService } from "@/services/productBatch.service";
import { serviceService } from "@/services/service.service";
import { tenantService } from "@/services/tenant.service";
import { bookingService } from "@/services/booking.service";
import { petService } from "@/services/pet.service";
import { ApiError } from "@/services/api-error";
import { variantOptionService } from "@/services/variantOption.service";
import { zoneService } from "@/services/zone.service";
import { membershipService } from "@/services/membership.service";

import {
  BUILT_IN_VARIANT_OPTIONS,
  makeVariantOption,
  primeVariantOptions,
} from "./helpers/variantOptions";
import { petOptionFields } from "./helpers/petOptions";

jest.mock("@/services/variantOption.service");
jest.mock("@/services/zone.service");

const push = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

jest.mock("sweetalert2", () => ({
  __esModule: true,
  default: { fire: jest.fn().mockResolvedValue({ isConfirmed: true }) },
}));

/* No grants by default — `setPrice` is switched on by the tests that need it. */
let mockGrants: { feature: string; actions: string[] }[] = [];
jest.mock("@/features/auth", () => ({
  useAuth: () => ({
    user: { allBranches: true, branchAccess: [] },
    permissions: mockGrants,
    isSuperAdmin: false,
  }),
}));

beforeEach(() => {
  mockGrants = [];
});

/**
 * The form that raises an invoice by hand.
 *
 * WHAT IS ASSERTED THROUGHOUT IS THE REQUEST BODY, because what this form sends
 * is more constrained than what it shows: prices and names are read from the
 * catalogue server-side, so a payload carrying either would mean a client could
 * discount a sale without approval.
 */
const page = <T,>(items: T[]) => ({
  items,
  pagination: { page: 1, limit: 100, total: items.length, totalPages: 1 },
});

const BRANCH = { _id: "br1", name: "Cabang Pusat", code: "PST" };
const WAREHOUSE = {
  _id: "wh1",
  name: "Gudang Pusat",
  defaultBranchId: "br1",
  isActive: true,
};
const CENTRAL = {
  _id: "wh0",
  name: "Gudang Pusat Bersama",
  defaultBranchId: null,
  isActive: true,
};
const OTHER = {
  _id: "wh2",
  name: "Gudang Cabang Lain",
  defaultBranchId: "br2",
  isActive: true,
};
const PRODUCT = {
  _id: "p1",
  name: "Kalung Nylon",
  sku: "KLG",
  sellPrice: "100000",
};
const SERVICE = { _id: "s1", name: "Grooming", price: "150000" };

function mockLookups(overrides: { warehouses?: unknown[] } = {}) {
  jest
    .spyOn(customerService, "list")
    .mockResolvedValue(page([{ _id: "c1", name: "Bu Sari" }]) as never);
  jest.spyOn(branchService, "list").mockResolvedValue(page([BRANCH]) as never);
  jest
    .spyOn(warehouseService, "list")
    .mockResolvedValue(page(overrides.warehouses ?? [WAREHOUSE]) as never);
  jest
    .spyOn(productService, "list")
    .mockResolvedValue(page([PRODUCT]) as never);
  // The stock under a product line's SKU — ten at Gudang Pusat, none elsewhere.
  jest.spyOn(productService, "getById").mockResolvedValue({
    ...PRODUCT,
    stockByWarehouse: [{ warehouseId: "wh1", qty: "10.0000" }],
  } as never);
  // The same figure through the batch read the form now uses — one request for
  // every line, never one `getById` per product.
  jest.spyOn(productService, "stock").mockImplementation(
    async (productIds: string[]) =>
      ({
        items: productIds.map((productId) => ({
          productId,
          stockByWarehouse:
            productId === "p1" ? [{ warehouseId: "wh1", qty: "10.0000" }] : [],
        })),
      }) as never,
  );
  jest
    .spyOn(serviceService, "list")
    .mockResolvedValue(page([SERVICE]) as never);
  // The booking panel mounts as soon as a customer is chosen. Stubbed empty so
  // these cases stay about the form rather than about the bridge.
  jest.spyOn(bookingService, "bridge").mockResolvedValue([] as never);
  // PCR-035 — the animals a service line can be billed against.
  jest
    .spyOn(petService, "list")
    .mockResolvedValue(page([{ _id: "pet1", name: "Miko" }]) as never);
  jest.spyOn(tenantService, "me").mockResolvedValue({
    settings: { taxRate: 11, priceIncludesTax: true },
  } as never);
}

/**
 * Opens a labelled picker and chooses the option matching `option`.
 *
 * The trigger is a `button`, not a `combobox` — `FilterTrigger` says why: a
 * div-with-role would be ignored by assistive tech, so the shell is a real
 * button and the popover carries the options.
 */
async function pick(field: RegExp, option: RegExp) {
  await userEvent.click(await screen.findByRole("button", { name: field }));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

/**
 * Opens "+ Tambah barang atau jasa", ticks one item on the tab it lives on, and
 * adds it — the same dialog the stock documents open.
 */
async function addItem(name: RegExp, tab: "Barang" | "Jasa" = "Barang") {
  await userEvent.click(
    screen.getByRole("button", { name: /tambah barang atau jasa/i }),
  );
  const dialog = await screen.findByRole("dialog");
  if (tab === "Jasa") {
    await userEvent.click(within(dialog).getByRole("tab", { name: /^Jasa/ }));
  }
  await userEvent.click(await within(dialog).findByRole("checkbox", { name }));
  await userEvent.click(
    within(dialog).getByRole("button", { name: /^tambahkan/i }),
  );
}

/** Fills the header and adds one product line — the shortest valid invoice. */
async function fillMinimal() {
  await pick(/^Pelanggan$/i, /Bu Sari/);
  await pick(/^Cabang$/i, /Cabang Pusat/);
  await pick(/^Gudang$/i, /Gudang Pusat/);
  await addItem(/Kalung Nylon/);
}

const submit = () =>
  userEvent.click(screen.getByRole("button", { name: /^simpan faktur$/i }));

const sent = () =>
  (customerInvoiceService.create as jest.Mock).mock.calls[0][0];

beforeEach(() => {
  primeVariantOptions(variantOptionService.list, zoneService.list);
  push.mockClear();
  (Swal.fire as jest.Mock).mockClear();
  mockLookups();
  jest.spyOn(customerInvoiceService, "create").mockResolvedValue({
    _id: "inv1",
    invoiceNumber: "INV/PST/2608/0001",
  } as never);
});

afterEach(() => jest.restoreAllMocks());

/**
 * The header's customer picker, as the mockup draws it: the phone beside each
 * name, so two customers called Budi can be told apart before one is billed.
 */
describe("the customer picker", () => {
  // The form opens on the first 100; typing asks the server, which matches
  // over every customer — stood in for here by a filter over the two.
  const CUSTOMERS = [
    { _id: "c1", name: "Budi Santoso", phone: "0812-1000-16" },
    { _id: "c2", name: "Budi Wijaya", phone: "0812-1000-17" },
  ];

  beforeEach(() => {
    jest
      .spyOn(customerService, "list")
      .mockImplementation((async (query: { search?: string } = {}) =>
        page(
          CUSTOMERS.filter(
            (one) =>
              !query.search ||
              one.name.includes(query.search) ||
              one.phone.includes(query.search),
          ),
        )) as never);
  });

  it("shows each phone, finds a customer by it, and keeps it on the trigger", async () => {
    render(<InvoiceCreateForm />);

    await userEvent.click(
      await screen.findByRole("button", { name: /^Pelanggan$/i }),
    );
    expect(
      screen.getByRole("option", { name: /Budi Santoso.*0812-1000-16/ }),
    ).toBeInTheDocument();

    await userEvent.type(
      screen.getByRole("textbox", { name: /cari pelanggan/i }),
      "1000-17",
    );
    const match = await screen.findByRole("option", { name: /Budi Wijaya/ });
    expect(
      screen.queryByRole("option", { name: /Budi Santoso/ }),
    ).not.toBeInTheDocument();

    await userEvent.click(match);
    expect(customerService.list).toHaveBeenCalledWith(
      expect.objectContaining({ search: "1000-17", isActive: true }),
    );
    expect(
      screen.getByRole("button", { name: /^Pelanggan$/i }),
    ).toHaveTextContent("Budi Wijaya — 0812-1000-17");
  });

  /*
    OPEN, THEN SCROLLED UNTIL THE TRIGGER IS BEHIND DashboardShell's HEADER.
    The list hangs below the trigger, so from there on it could only be painted
    over the navbar — it closes instead. jsdom has no layout, so the trigger's
    position is supplied.
  */
  it("closes once the page scrolls its trigger behind the header", async () => {
    render(<InvoiceCreateForm />);

    const trigger = await screen.findByRole("button", {
      name: /^Pelanggan$/i,
    });
    await userEvent.click(trigger);
    const rect = jest.spyOn(trigger, "getBoundingClientRect");

    // Still clear of the 56px header: a scroll leaves it open.
    rect.mockReturnValue({ top: 100, bottom: 144 } as DOMRect);
    fireEvent.scroll(document);
    expect(
      screen.getByRole("option", { name: /Budi Santoso/ }),
    ).toBeInTheDocument();

    rect.mockReturnValue({ top: 0, bottom: 44 } as DOMRect);
    fireEvent.scroll(document);
    await waitFor(() =>
      expect(
        screen.queryByRole("option", { name: /Budi Santoso/ }),
      ).not.toBeInTheDocument(),
    );
  });
});

/**
 * "+ Tambah barang atau jasa" — the dialog the stock documents already open,
 * with a Jasa tab beside the product picker.
 */
/**
 * The Pajak column beside Diskon — each line's slice of the invoice's PPN, drawn
 * as the detail page draws it. The lookups here charge 11%, inclusive.
 */
describe("the tax column", () => {
  it("shows the rate and the tax carried inside an inclusive price", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();

    expect(
      screen.getByRole("columnheader", { name: "Pajak" }),
    ).toBeInTheDocument();
    expect(screen.getByText("PPN 11%")).toBeInTheDocument();
    expect(screen.getByText(/^termasuk /)).toBeInTheDocument();
  });

  it("reads Non-PPN when the tenant charges no tax", async () => {
    jest.spyOn(tenantService, "me").mockResolvedValue({
      settings: { taxRate: 0, priceIncludesTax: true },
    } as never);

    render(<InvoiceCreateForm />);
    await fillMinimal();

    expect(screen.getByText("Non-PPN")).toBeInTheDocument();
    expect(screen.queryByText(/^PPN /)).not.toBeInTheDocument();
  });
});

/*
  THE CAMERA DECODER, replaced: jsdom has no camera and no video frames. The
  stand-in records the callback the dialog hands it, so a test can "show" the
  camera a code, and records whether the stream was stopped.
*/
jest.mock("@zxing/browser", () => ({
  BrowserMultiFormatReader: class {
    decodeFromConstraints(...args: unknown[]) {
      mockCamera.callback = args[2] as MockCameraCallback;
      return Promise.resolve({
        stop: () => {
          mockCamera.stopped = true;
        },
      });
    }
  },
}));

type MockCameraCallback = (result?: { getText: () => string }) => void;
const mockCamera: { callback: MockCameraCallback | null; stopped: boolean } = {
  callback: null,
  stopped: false,
};

/** A product the scanner may put on a bill. */
const SCANNED = {
  ...PRODUCT,
  productType: "standalone",
  isActive: true,
  barcode: "8991234500123",
};

/**
 * Scanning a barcode straight onto the bill — a counter scanner typing into
 * the field, or the camera. Decided 12 Sep 2026: both, and no picker between
 * the scan and the row.
 */
describe("scanning a barcode", () => {
  it("adds the scanned product, and one more of it on a second scan", async () => {
    jest
      .spyOn(productService, "getByBarcode")
      .mockResolvedValue(SCANNED as never);
    render(<InvoiceCreateForm />);

    const field = await screen.findByRole("textbox", { name: /scan barcode/i });

    // A scanner types the code and ends it with Enter.
    await userEvent.type(field, "8991234500123{Enter}");
    expect(
      await screen.findByRole("button", { name: /Hapus Kalung Nylon/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: /jumlah kalung nylon/i }),
    ).toHaveValue("1");
    expect(field).toHaveValue("");

    await userEvent.type(field, "8991234500123{Enter}");
    await waitFor(() =>
      expect(
        screen.getByRole("textbox", { name: /jumlah kalung nylon/i }),
      ).toHaveValue("2"),
    );
    expect(
      screen.getAllByRole("button", { name: /Hapus Kalung Nylon/ }),
    ).toHaveLength(1);
    expect(productService.getByBarcode).toHaveBeenCalledWith("8991234500123");
    // The Enter the scanner sends did not submit the invoice.
    expect(customerInvoiceService.create).not.toHaveBeenCalled();
  });

  it("says why a code cannot be billed, and adds nothing", async () => {
    jest
      .spyOn(productService, "getByBarcode")
      .mockRejectedValueOnce(new ApiError("No product with barcode '000'", 404))
      .mockResolvedValueOnce({ ...SCANNED, productType: "bundle" } as never)
      .mockResolvedValueOnce({ ...SCANNED, isActive: false } as never);
    // Not a lot code either — both lookups have been asked before "no match".
    jest
      .spyOn(productBatchService, "lookup")
      .mockRejectedValue(new ApiError("No batch carries that code", 404));
    render(<InvoiceCreateForm />);

    const field = await screen.findByRole("textbox", { name: /scan barcode/i });

    await userEvent.type(field, "000{Enter}");
    expect(
      await screen.findByText(
        "Kode 000 tidak cocok dengan barcode produk maupun kode batch mana pun.",
      ),
    ).toBeInTheDocument();

    await userEvent.type(field, "111{Enter}");
    expect(
      await screen.findByText(/Kalung Nylon adalah paket \(bundle\)/),
    ).toBeInTheDocument();

    await userEvent.type(field, "222{Enter}");
    expect(
      await screen.findByText(/Kalung Nylon sudah nonaktif/),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("button", { name: /Hapus Kalung Nylon/ }),
    ).not.toBeInTheDocument();
  });

  /**
   * A LOT LABEL — the code Cetak label batch prints. Not a product barcode, so
   * the field falls through to the lot lookup; the lot names its product, and
   * that product goes on the bill. Invoices carry no lot: stock is drawn FEFO
   * when the invoice posts, as at the till.
   */
  describe("a batch label", () => {
    const LOT = {
      _id: "lot1",
      productId: "p1",
      warehouseId: "wh1",
      warehouseName: "Gudang Pusat",
      batchCode: "KLG-B26-0001",
      qtyRemaining: "5",
      expiryDate: null,
    };

    beforeEach(() => {
      jest
        .spyOn(productService, "getByBarcode")
        .mockRejectedValue(new ApiError("No product with barcode", 404));
      jest.spyOn(productService, "getById").mockResolvedValue(SCANNED as never);
    });

    /** The header a lot has to agree with: Cabang Pusat, Gudang Pusat. */
    async function chooseWarehouse() {
      await pick(/^Cabang$/i, /Cabang Pusat/);
      await pick(/^Gudang$/i, /Gudang Pusat/);
    }

    it("adds the lot's product when the invoice's warehouse holds it", async () => {
      jest.spyOn(productBatchService, "lookup").mockResolvedValue(LOT as never);
      render(<InvoiceCreateForm />);
      await chooseWarehouse();

      await userEvent.type(
        screen.getByRole("textbox", { name: /scan barcode/i }),
        "KLG-B26-0001{Enter}",
      );

      expect(
        await screen.findByRole("button", { name: /Hapus Kalung Nylon/ }),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Kalung Nylon (batch KLG-B26-0001) masuk ke faktur."),
      ).toBeInTheDocument();
      expect(productBatchService.lookup).toHaveBeenCalledWith("KLG-B26-0001");
      expect(productService.getById).toHaveBeenCalledWith("p1");
    });

    /*
      A LOT LIVES AT ONE WAREHOUSE. With none chosen there is nothing to compare
      it with; with another chosen, billing it would cut stock from a shelf the
      carton never left.
    */
    it("refuses a lot with no warehouse chosen, or from another one", async () => {
      jest.spyOn(productBatchService, "lookup").mockResolvedValue({
        ...LOT,
        warehouseId: "wh2",
        warehouseName: "Gudang Cabang Lain",
      } as never);
      render(<InvoiceCreateForm />);

      const field = await screen.findByRole("textbox", {
        name: /scan barcode/i,
      });
      await userEvent.type(field, "KLG-B26-0001{Enter}");
      expect(await screen.findByText(/^Pilih gudang dulu/)).toBeInTheDocument();

      await chooseWarehouse();
      await userEvent.type(field, "KLG-B26-0001{Enter}");
      expect(
        await screen.findByText(
          "Batch KLG-B26-0001 ada di Gudang Cabang Lain, bukan di Gudang Pusat.",
        ),
      ).toBeInTheDocument();

      expect(productService.getById).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("button", { name: /Hapus Kalung Nylon/ }),
      ).not.toBeInTheDocument();
    });

    it("refuses an expired lot", async () => {
      jest.spyOn(productBatchService, "lookup").mockResolvedValue({
        ...LOT,
        expiryDate: "2020-01-31T00:00:00.000Z",
      } as never);
      render(<InvoiceCreateForm />);
      await chooseWarehouse();

      await userEvent.type(
        screen.getByRole("textbox", { name: /scan barcode/i }),
        "KLG-B26-0001{Enter}",
      );

      expect(
        await screen.findByText(/Batch KLG-B26-0001 sudah kedaluwarsa/),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Hapus Kalung Nylon/ }),
      ).not.toBeInTheDocument();
    });

    /*
      THE CARTON IS IN SOMEBODY'S HAND, so a lot the books call empty still puts
      its product on — and says so, because the shelf and the books disagree.
    */
    it("still adds the product from a lot recorded empty, and says so", async () => {
      jest
        .spyOn(productBatchService, "lookup")
        .mockResolvedValue({ ...LOT, qtyRemaining: "0" } as never);
      render(<InvoiceCreateForm />);
      await chooseWarehouse();

      await userEvent.type(
        screen.getByRole("textbox", { name: /scan barcode/i }),
        "KLG-B26-0001{Enter}",
      );

      expect(
        await screen.findByRole("button", { name: /Hapus Kalung Nylon/ }),
      ).toBeInTheDocument();
      expect(screen.getByText(/tercatat habis/)).toBeInTheDocument();
    });

    /*
      THE LABEL'S QR (18 Oct 2026) names the product several ways — see
      lib/batchLabel.ts. A counter scanner types it with the newlines dropped,
      which is the shape these cases send.
    */
    const qr = (fields: Record<string, string>) =>
      [
        "BULOO",
        ...Object.entries(fields).map(([key, value]) => `${key}:${value}`),
      ].join("");

    async function scanLabel(fields: Record<string, string>) {
      render(<InvoiceCreateForm />);
      await chooseWarehouse();
      await userEvent.type(
        screen.getByRole("textbox", { name: /scan barcode/i }),
        `${qr(fields)}{Enter}`,
      );
    }

    it("reads the lot off a label's QR, and bills its product", async () => {
      jest.spyOn(productBatchService, "lookup").mockResolvedValue(LOT as never);

      await scanLabel({
        SKU: "KLG",
        BC: "8991234500123",
        BATCH: "KLG-B26-0001",
        EXP: "2027-01-31",
      });

      expect(
        await screen.findByText(
          "Kalung Nylon (batch KLG-B26-0001) masuk ke faktur.",
        ),
      ).toBeInTheDocument();
      expect(productBatchService.lookup).toHaveBeenCalledWith("KLG-B26-0001");
    });

    it("refuses an expired lot on a QR rather than billing it by barcode", async () => {
      jest.spyOn(productBatchService, "lookup").mockResolvedValue({
        ...LOT,
        expiryDate: "2020-01-31T00:00:00.000Z",
      } as never);

      await scanLabel({ BC: "8991234500123", BATCH: "KLG-B26-0001" });

      expect(
        await screen.findByText(/Batch KLG-B26-0001 sudah kedaluwarsa/),
      ).toBeInTheDocument();
      expect(productService.getByBarcode).not.toHaveBeenCalled();
    });

    it("falls back to the barcode when the label's lot is gone", async () => {
      jest
        .spyOn(productBatchService, "lookup")
        .mockRejectedValue(new ApiError("No batch carries that code", 404));
      jest
        .spyOn(productService, "getByBarcode")
        .mockResolvedValue(SCANNED as never);

      await scanLabel({ BC: "8991234500123", BATCH: "KLG-B26-0001" });

      expect(
        await screen.findByText("Kalung Nylon masuk ke faktur."),
      ).toBeInTheDocument();
      expect(productService.getByBarcode).toHaveBeenCalledWith("8991234500123");
    });

    it("finds the product by SKU on a label with nothing else", async () => {
      jest.spyOn(productBatchService, "lookup");
      jest
        .spyOn(productService, "list")
        .mockResolvedValue(page([SCANNED]) as never);

      await scanLabel({ SKU: "KLG" });

      expect(
        await screen.findByText("Kalung Nylon masuk ke faktur."),
      ).toBeInTheDocument();
      expect(productBatchService.lookup).not.toHaveBeenCalled();
    });
  });

  describe("with the camera", () => {
    beforeEach(() => {
      mockCamera.callback = null;
      mockCamera.stopped = false;
      // jsdom has no `mediaDevices`; a secure browser context does.
      Object.defineProperty(window.navigator, "mediaDevices", {
        configurable: true,
        value: { getUserMedia: jest.fn() },
      });
    });

    afterEach(() => {
      Object.defineProperty(window.navigator, "mediaDevices", {
        configurable: true,
        value: undefined,
      });
    });

    /*
      THE DECODER REPORTS A CODE ON EVERY FRAME it can see it. Two frames of one
      barcode in a row are one scan, not two bags.
    */
    it("adds what the camera reads once, and stops the camera on close", async () => {
      jest
        .spyOn(productService, "getByBarcode")
        .mockResolvedValue(SCANNED as never);
      render(<InvoiceCreateForm />);

      await userEvent.click(
        await screen.findByRole("button", { name: /scan pakai kamera/i }),
      );
      const dialog = await screen.findByRole("dialog");
      await waitFor(() => expect(mockCamera.callback).not.toBeNull());

      act(() => {
        mockCamera.callback?.({ getText: () => "8991234500123" });
        mockCamera.callback?.({ getText: () => "8991234500123" });
      });

      expect(
        await within(dialog).findByText("Kalung Nylon masuk ke faktur."),
      ).toBeInTheDocument();
      expect(productService.getByBarcode).toHaveBeenCalledTimes(1);

      await userEvent.click(
        within(dialog).getByRole("button", { name: "Selesai" }),
      );

      expect(mockCamera.stopped).toBe(true);
      expect(
        screen.getByRole("textbox", { name: /jumlah kalung nylon/i }),
      ).toHaveValue("1");
    });

    it("explains when the browser cannot open a camera", async () => {
      Object.defineProperty(window.navigator, "mediaDevices", {
        configurable: true,
        value: undefined,
      });
      render(<InvoiceCreateForm />);

      await userEvent.click(
        await screen.findByRole("button", { name: /scan pakai kamera/i }),
      );

      expect(
        await within(await screen.findByRole("dialog")).findByText(
          /lewat HTTPS/,
        ),
      ).toBeInTheDocument();
    });
  });
});

describe("adding lines through the dialog", () => {
  /*
    EVERY ACTIVE SERVICE, NOT THE FIRST 100 (12 October 2026). The Jasa tab
    searches what the form loaded, so a service on page two was unfindable.
  */
  it("offers a service from past the first page", async () => {
    jest.spyOn(serviceService, "list").mockImplementation((async (
      query: { page?: number } = {},
    ) => ({
      items:
        (query.page ?? 1) === 1
          ? [SERVICE]
          : [{ _id: "s2", name: "Mandi Kutu", price: "80000" }],
      pagination: {
        page: query.page ?? 1,
        limit: 100,
        total: 101,
        totalPages: 2,
      },
    })) as never);
    render(<InvoiceCreateForm />);

    await userEvent.click(
      await screen.findByRole("button", { name: /tambah barang atau jasa/i }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("tab", { name: /^Jasa/ }));

    expect(
      await within(dialog).findByRole("checkbox", { name: /Mandi Kutu/ }),
    ).toBeInTheDocument();
    expect(serviceService.list).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2, limit: 100 }),
    );
  });

  it("adds a product and a service in one pass", async () => {
    render(<InvoiceCreateForm />);

    await userEvent.click(
      await screen.findByRole("button", { name: /tambah barang atau jasa/i }),
    );
    const dialog = await screen.findByRole("dialog");

    await userEvent.click(
      await within(dialog).findByRole("checkbox", { name: /Kalung Nylon/ }),
    );
    await userEvent.click(within(dialog).getByRole("tab", { name: /^Jasa/ }));
    await userEvent.click(
      within(dialog).getByRole("checkbox", { name: /Grooming/ }),
    );

    // Ticks on the other tab are kept, and counted on it.
    expect(
      within(dialog).getByRole("tab", { name: "Barang (1)" }),
    ).toBeInTheDocument();

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Tambahkan 2 item" }),
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Hapus Kalung Nylon/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Hapus Grooming/ }),
    ).toBeInTheDocument();
  });

  /*
    A SECOND ROW OF ONE PRODUCT is a quantity somebody meant to type, so it is
    not offered again — as on every stock document. A SERVICE is: two cats get
    two groomings.
  */
  it("hides a product already on the bill but offers a service again", async () => {
    render(<InvoiceCreateForm />);
    await screen.findByRole("button", { name: /tambah barang atau jasa/i });

    await addItem(/Kalung Nylon/);
    await addItem(/Grooming/, "Jasa");

    await userEvent.click(
      screen.getByRole("button", { name: /tambah barang atau jasa/i }),
    );
    const dialog = await screen.findByRole("dialog");

    expect(
      await within(dialog).findByText(
        /semua produk yang cocok sudah ditambahkan/i,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("checkbox", { name: /Kalung Nylon/ }),
    ).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("tab", { name: /^Jasa/ }));
    expect(
      within(dialog).getByRole("checkbox", { name: /Grooming/ }),
    ).toBeInTheDocument();
  });
});

/**
 * PCR-035 — a service line can name the animal it is for.
 *
 * WHAT THIS IS ACTUALLY FOR is not the label on the invoice. Naming the animal
 * is what lets the SERVER raise a booking for the work: a grooming billed with
 * no pet reaches no day sheet, nobody is assigned, and the only record that the
 * work is owed is a line on a bill the customer takes home.
 */
describe("the animal a service is for", () => {
  /** Header, then one SERVICE line — the shortest bill that can carry a pet. */
  async function fillService() {
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await addItem(/Grooming/, "Jasa");
  }

  it("sends the pet on the service line", async () => {
    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().items[0]).toMatchObject({ kind: "service", petId: "pet1" });
  });

  /*
    REQUIRED, AND THE FORM SAYS SO BEFORE THE SERVER HAS TO. A grooming billed
    with no animal reaches no day sheet: nobody is assigned, and the only record
    that the work is owed is a line on a bill the customer took home. The server
    refuses it too — this is a courtesy over that refusal, not the rule itself.
  */
  it("will not issue a service line with no animal", async () => {
    render(<InvoiceCreateForm />);
    await fillService();

    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeDisabled();
    expect(screen.getByText(/belum dipilih hewannya/i)).toBeInTheDocument();
    expect(customerInvoiceService.create).not.toHaveBeenCalled();
  });

  it("unblocks once the animal is chosen", async () => {
    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeEnabled();
  });

  /*
    ─── A SERVICE PRICED BY THE ANIMAL, ON A FORM THAT PICKS ONE SECOND ───────

    The line snapshotted `service.price` when it was ADDED, and a variant-priced
    service has none — the axes it varies by are the pet's own facts, and the
    animal is chosen afterwards. So the row read Rp 0 and the save came back
    `items[0].unitPrice is not a valid amount`, about a field the person filling
    the form never touched. The figure has to be re-derived when the pet changes.
  */
  it("prices a variant service once the animal is chosen", async () => {
    jest.spyOn(serviceService, "list").mockResolvedValue(
      page([
        {
          _id: "s1",
          name: "Grooming",
          price: null,
          hasVariants: true,
          variantAxes: ["sizeCategory"],
          variants: [
            { sizeCategory: "opt-size-kecil", price: "120000" },
            { sizeCategory: "opt-size-besar", price: "140000" },
          ],
        },
      ]) as never,
    );
    jest
      .spyOn(petService, "list")
      .mockResolvedValue(
        page([
          { _id: "pet1", name: "Miko", ...petOptionFields({ size: "Besar" }) },
        ]) as never,
      );

    render(<InvoiceCreateForm />);
    await fillService();

    /* No animal yet — a dash, not "Rp 0", which reads as free. The Pajak cell
       dashes too while there is no price to tax, so each is named by its
       column: Item, Hewan, Harga, Jumlah, Diskon, Pajak, Total. */
    const cells = within(
      await screen.findByRole("row", { name: /Grooming/ }),
    ).getAllByRole("cell");
    expect(cells[2]).toHaveTextContent("—");
    expect(cells[5]).toHaveTextContent("—");

    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    /*
      Miko is large — 140.000, not the 120.000 of the first variant. It appears
      in the row and again in the recap below, which is the point: the total is
      built from the same figure.
    */
    expect(await screen.findAllByText("Rp 140.000")).not.toHaveLength(0);
    expect(screen.queryByText("Rp 120.000")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeEnabled();
  });

  /*
    AND IT BLOCKS BY NAMING THE MISSING FACT, rather than letting the save come
    back with a message about `unitPrice`.
  */
  it("blocks, naming the animal's missing fact, when it cannot be priced", async () => {
    jest.spyOn(serviceService, "list").mockResolvedValue(
      page([
        {
          _id: "s1",
          name: "Grooming",
          price: null,
          hasVariants: true,
          variantAxes: ["sizeCategory"],
          variants: [{ sizeCategory: "opt-size-kecil", price: "120000" }],
        },
      ]) as never,
    );
    jest
      .spyOn(petService, "list")
      .mockResolvedValue(
        page([{ _id: "pet1", name: "Miko", ...petOptionFields({}) }]) as never,
      );

    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeDisabled();
    /*
      THE BLOCKED SAVE'S OWN SENTENCE. "Lengkapi ukuran Miko" now appears twice —
      here and in the row's note below — so this asserts the half only this one
      carries.
    */
    expect(
      await screen.findByText(/ditentukan dari situ/i),
    ).toBeInTheDocument();
  });

  /*
    AND THE ROW SAYS IT TOO (16 September 2026, on request). The blocked Simpan
    names the missing fact at the head of the form; somebody reading the line
    sees a dash in Harga and Rp 0 in Total with nothing to explain either. The
    note sits under the animal — the field that answers it — and carries the same
    way out the booking form and the till offer.
  */
  it("says under the animal why the price is a dash, and links to that pet", async () => {
    jest.spyOn(serviceService, "list").mockResolvedValue(
      page([
        {
          _id: "s1",
          name: "Grooming",
          price: null,
          hasVariants: true,
          variantAxes: ["sizeCategory"],
          variants: [{ sizeCategory: "opt-size-kecil", price: "120000" }],
        },
      ]) as never,
    );
    jest
      .spyOn(petService, "list")
      .mockResolvedValue(
        page([{ _id: "pet1", name: "Miko", ...petOptionFields({}) }]) as never,
      );

    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    const row = within(await screen.findByRole("row", { name: /Grooming/ }));

    /*
      THE LINK IS THE WHOLE NOTE: it names the animal and the missing field, and
      opens that pet in A NEW TAB so the half-built invoice survives the detour.
    */
    expect(
      row.getByRole("link", { name: /lengkapi ukuran miko/i }),
    ).toHaveAttribute("href", "/dashboard/pets/pet1/edit");
  });

  /*
    AND IT NOTICES WHEN THE FACT IS FILLED IN (16 September 2026, on request).
    The link opens that pet in another tab, so the answer arrives somewhere this
    form cannot see. Coming back re-reads the animals and re-prices the rows,
    without the reload that would throw the half-built invoice away.
  */
  it("prices the row on the way back from the pet's form, with no reload", async () => {
    jest.spyOn(serviceService, "list").mockResolvedValue(
      page([
        {
          _id: "s1",
          name: "Grooming",
          price: null,
          hasVariants: true,
          variantAxes: ["sizeCategory"],
          variants: [{ sizeCategory: "opt-size-kecil", price: "120000" }],
        },
      ]) as never,
    );
    const pets = jest
      .spyOn(petService, "list")
      .mockResolvedValue(
        page([{ _id: "pet1", name: "Miko", ...petOptionFields({}) }]) as never,
      );

    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    expect(
      within(await screen.findByRole("row", { name: /Grooming/ })).getByRole(
        "link",
        { name: /lengkapi ukuran miko/i },
      ),
    ).toBeInTheDocument();

    /* Miko's size is filled in in the other tab, and this one comes forward. */
    pets.mockResolvedValue(
      page([
        { _id: "pet1", name: "Miko", ...petOptionFields({ size: "Kecil" }) },
      ]) as never,
    );
    fireEvent(document, new Event("visibilitychange"));

    await waitFor(() =>
      expect(
        within(screen.getByRole("row", { name: /Grooming/ })).queryByRole(
          "link",
          { name: /lengkapi/i },
        ),
      ).not.toBeInTheDocument(),
    );

    const row = within(screen.getByRole("row", { name: /Grooming/ }));
    expect(row.getAllByText("Rp 120.000").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeEnabled();
  });

  /*
    ONE ANSWER AT A TIME. A service priced by two facts names the first one
    missing; filling that in leaves the row still unpriced, and a note that
    simply disappeared would read as "done" over a dash. It names the NEXT one.
  */
  it("names the next missing fact once the first one is filled in", async () => {
    jest.spyOn(serviceService, "list").mockResolvedValue(
      page([
        {
          _id: "s1",
          name: "Grooming",
          price: null,
          hasVariants: true,
          variantAxes: ["sizeCategory", "furType"],
          variants: [
            {
              sizeCategory: "opt-size-kecil",
              furType: "short",
              price: "120000",
            },
          ],
        },
      ]) as never,
    );
    const pets = jest
      .spyOn(petService, "list")
      .mockResolvedValue(
        page([{ _id: "pet1", name: "Miko", ...petOptionFields({}) }]) as never,
      );

    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    expect(
      within(await screen.findByRole("row", { name: /Grooming/ })).getByRole(
        "link",
        { name: /lengkapi ukuran miko/i },
      ),
    ).toBeInTheDocument();

    /* The size is answered; the coat is not. */
    pets.mockResolvedValue(
      page([
        { _id: "pet1", name: "Miko", ...petOptionFields({ size: "Kecil" }) },
      ]) as never,
    );
    fireEvent(document, new Event("visibilitychange"));

    await waitFor(() =>
      expect(
        within(screen.getByRole("row", { name: /Grooming/ })).getByRole(
          "link",
          {
            name: /lengkapi jenis bulu miko/i,
          },
        ),
      ).toBeInTheDocument(),
    );
  });

  /*
    A SWITCHED-OFF VARIANT HAS A PRICE, so it never read as unpriced — and the
    save went out to be refused (13 September 2026). It blocks in its own words.
  */
  it("blocks a switched-off variant with its own sentence, not as unpriced", async () => {
    jest.spyOn(serviceService, "list").mockResolvedValue(
      page([
        {
          _id: "s1",
          name: "Grooming",
          price: null,
          hasVariants: true,
          variantAxes: ["sizeCategory"],
          variants: [
            {
              sizeCategory: "opt-size-besar",
              price: "140000",
              durationMin: 90,
              isActive: false,
            },
          ],
        },
      ]) as never,
    );
    jest
      .spyOn(petService, "list")
      .mockResolvedValue(
        page([
          { _id: "pet1", name: "Miko", ...petOptionFields({ size: "Besar" }) },
        ]) as never,
      );

    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeDisabled();
    expect(
      await screen.findByText(/varian grooming untuk miko sedang nonaktif/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Varian nonaktif")).toBeInTheDocument();
    expect(screen.queryByText(/belum punya harga/i)).not.toBeInTheDocument();
  });

  /*
    A DIFFERENT JOB, SAID DIFFERENTLY. "Ada baris jasa yang belum dipilih
    hewannya" in front of an empty dropdown is an instruction nobody can follow —
    the pet has to be registered first, which is a different screen.
  */
  it("says to register a pet when the customer has none", async () => {
    jest.spyOn(petService, "list").mockResolvedValue(page([]) as never);

    render(<InvoiceCreateForm />);
    await fillService();

    expect(await screen.findByText(/belum punya hewan/i)).toBeInTheDocument();
  });

  /*
    THE RULE IS ABOUT SERVICES ONLY. A bill for goods must not be held up by a
    field it does not have — the server refuses a pet on a product line anyway.
  */
  it("does not block an invoice of only products", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();

    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeEnabled();
  });

  it("asks only for that customer's animals", async () => {
    render(<InvoiceCreateForm />);
    await fillService();

    await waitFor(() => expect(petService.list).toHaveBeenCalled());
    expect(petService.list).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: "c1" }),
    );
  });

  /*
    NO COLUMN AT ALL on a bill for goods. A column of dashes on an invoice for
    two bags of food is a question the reader never asked — and a product line
    cannot carry a pet anyway: the server refuses one, because a collar has no
    grooming.
  */
  it("shows no animal column on an invoice of only products", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();

    expect(
      screen.queryByRole("columnheader", { name: /^Hewan$/i }),
    ).not.toBeInTheDocument();
  });

  /*
    THE CHECK booking.service.js CALLS THE ONE THAT MATTERS MOST, met here before
    the server has to. A pet picked under the previous customer would raise a
    booking against somebody else's animal — refused, but only after the whole
    form was filled in.
  */
  it("drops the animal when the customer changes", async () => {
    jest.spyOn(customerService, "list").mockResolvedValue(
      page([
        { _id: "c1", name: "Bu Sari" },
        { _id: "c2", name: "Pak Budi" },
      ]) as never,
    );

    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    await pick(/^Pelanggan$/i, /Pak Budi/);

    /*
      AND THE FORM IS BLOCKED AGAIN, which is the half that matters. Clearing the
      field on its own would just move the problem: a service line silently
      reverting to "no animal" and issuing anyway is the exact case the required
      rule exists to stop.
    */
    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeDisabled();
    expect(screen.getByText(/belum dipilih hewannya/i)).toBeInTheDocument();
  });

  /*
    AND ONLY WHEN IT ACTUALLY CHANGES. Re-picking the same customer must not
    throw the choice away — the handler returns early, and this is what keeps
    that early return from being deleted as redundant.
  */
  it("keeps the animal when the same customer is re-picked", async () => {
    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().items[0].petId).toBe("pet1");
  });
});

/*
  ADD-ONS (14 September 2026). A main service's row offers its add-ons once the
  animal is chosen; a tick puts the add-on on the bill directly under the row, on
  the same animal and priced for it. Nothing is sent as a parent — the server
  files the add-on under its service from the catalogue.
*/
describe("add-ons under a service", () => {
  const MAIN = {
    _id: "s1",
    name: "Grooming",
    price: "150000",
    serviceType: "main",
    addonServiceIds: ["a1", "a2"],
  };
  const PARFUM = {
    _id: "a1",
    name: "Parfum",
    price: "25000",
    serviceType: "addon",
    addonServiceIds: [],
  };
  /* Priced for a LARGE animal only — Miko is small. */
  const SISIR = {
    _id: "a2",
    name: "Sisir Bulu",
    price: null,
    hasVariants: true,
    variantAxes: ["sizeCategory"],
    variants: [{ sizeCategory: "opt-size-besar", price: "40000" }],
    serviceType: "addon",
    addonServiceIds: [],
  };

  beforeEach(() => {
    jest
      .spyOn(serviceService, "list")
      .mockResolvedValue(page([PARFUM, MAIN, SISIR]) as never);
    jest.spyOn(petService, "list").mockResolvedValue(
      page([
        { _id: "pet1", name: "Miko", ...petOptionFields({ size: "Kecil" }) },
        { _id: "pet2", name: "Coco", ...petOptionFields({ size: "Besar" }) },
      ]) as never,
    );
  });

  async function fillService() {
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await addItem(/^Grooming/, "Jasa");
  }

  /** Opens the add-on dialog on the Grooming row and returns it. */
  async function openAddons() {
    await userEvent.click(
      screen.getByRole("button", { name: /^Add-on untuk Grooming/ }),
    );
    return screen.findByRole("dialog");
  }

  async function tick(addon: RegExp) {
    const dialog = await openAddons();
    await userEvent.click(
      within(dialog).getByRole("checkbox", { name: addon }),
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Simpan add-on" }),
    );
  }

  it("lists add-ons after the main services in the dialog, labelled", async () => {
    render(<InvoiceCreateForm />);
    await userEvent.click(
      await screen.findByRole("button", { name: /tambah barang atau jasa/i }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("tab", { name: /^Jasa/ }));

    expect(
      within(dialog)
        .getAllByRole("checkbox")
        .map((box) => box.getAttribute("id")),
    ).toEqual(["pick-service-s1", "pick-service-a1", "pick-service-a2"]);
    expect(within(dialog).getAllByText("Add-on")).toHaveLength(2);
  });

  it("offers the add-ons only once the animal is chosen", async () => {
    render(<InvoiceCreateForm />);
    await fillService();

    expect(
      screen.getByRole("button", { name: /^Add-on untuk Grooming/ }),
    ).toBeDisabled();
    expect(screen.getByText("Pilih hewan dulu")).toBeInTheDocument();

    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    expect(
      screen.getByRole("button", { name: /^Add-on untuk Grooming/ }),
    ).toBeEnabled();
  });

  it("puts a ticked add-on under its service, on its animal, and sends no parent", async () => {
    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    const dialog = await openAddons();
    /* Nobody can price the comb-out for Miko, so it cannot be ticked. */
    expect(
      within(dialog).getByRole("checkbox", { name: /Sisir Bulu/ }),
    ).toBeDisabled();
    await userEvent.click(
      within(dialog).getByRole("checkbox", { name: /Parfum/ }),
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Simpan add-on" }),
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const rows = screen.getAllByRole("row").map((row) => row.textContent ?? "");
    const groomingAt = rows.findIndex((text) => text.startsWith("Grooming"));
    expect(rows[groomingAt + 1]).toContain("Parfum");
    expect(
      within(screen.getByRole("row", { name: /Parfum/ })).getByText("Miko"),
    ).toBeInTheDocument();

    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().items).toEqual([
      { kind: "service", refId: "s1", qty: "1", discount: null, petId: "pet1" },
      { kind: "service", refId: "a1", qty: "1", discount: null, petId: "pet1" },
    ]);
  });

  it("moves an add-on to its service's new animal, re-priced", async () => {
    jest.spyOn(serviceService, "list").mockResolvedValue(
      page([
        MAIN,
        {
          ...SISIR,
          variants: [
            { sizeCategory: "opt-size-kecil", price: "30000" },
            { sizeCategory: "opt-size-besar", price: "40000" },
          ],
        },
      ]) as never,
    );

    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);
    await tick(/Sisir Bulu/);

    expect(
      within(screen.getByRole("row", { name: /Sisir Bulu/ })).getAllByText(
        "Rp 30.000",
      ),
    ).not.toHaveLength(0);

    await pick(/^Hewan untuk Grooming$/i, /Coco/);

    const row = screen.getByRole("row", { name: /Sisir Bulu/ });
    expect(within(row).getByText("Coco")).toBeInTheDocument();
    expect(within(row).getAllByText("Rp 40.000")).not.toHaveLength(0);
  });

  /* A DRAFT UNTIL SAVED — Batal leaves the bill exactly as it was. */
  it("puts nothing on the bill when the dialog is cancelled", async () => {
    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    const dialog = await openAddons();
    await userEvent.click(
      within(dialog).getByRole("checkbox", { name: /Parfum/ }),
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Batal" }),
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("row", { name: /Parfum/ }),
    ).not.toBeInTheDocument();
  });

  it("reopens with what the bill carries, and takes off what is unticked", async () => {
    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);
    await tick(/Parfum/);

    const dialog = await openAddons();
    const parfum = within(dialog).getByRole("checkbox", { name: /Parfum/ });
    expect(parfum).toBeChecked();

    await userEvent.click(parfum);
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Simpan add-on" }),
    );

    expect(
      screen.queryByRole("row", { name: /Parfum/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add-on untuk Grooming" }),
    ).toBeInTheDocument();
  });

  it("takes its add-ons off with the service", async () => {
    render(<InvoiceCreateForm />);
    await fillService();
    await pick(/^Hewan untuk Grooming$/i, /Miko/);
    await tick(/Parfum/);

    await userEvent.click(
      screen.getByRole("button", { name: /^Hapus Grooming$/ }),
    );

    expect(
      screen.queryByRole("row", { name: /Parfum/ }),
    ).not.toBeInTheDocument();
  });
});

/*
  OTHER CHARGES (14 September 2026) — ongkir and the like, under Diskon faktur as
  at the till. Typed straight into a row with nothing to confirm: it counts
  toward the total as it is typed, and is sent itemised.
*/
describe("other charges", () => {
  const addRow = () =>
    userEvent.click(
      screen.getByRole("button", { name: "+ Tambah biaya lain" }),
    );

  const totalShows = (amount: string) =>
    expect(
      within(screen.getByText(/^Total tagihan$/i).closest("div")!).getByText(
        amount,
      ),
    ).toBeInTheDocument();

  it("counts a charge toward the total as it is typed, and sends it", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await addRow();
    await userEvent.type(screen.getByLabelText("Nama biaya 1"), "Ongkos kirim");
    await userEvent.type(screen.getByLabelText("Nominal biaya 1"), "20000");

    // 100.000 on a price that already includes tax, + 20.000 ongkir.
    totalShows("Rp 120.000");

    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().otherCharges).toEqual([
      { label: "Ongkos kirim", amount: "20000" },
    ]);
  });

  it("adds the next charge straight away, with nothing to confirm", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await addRow();
    await userEvent.type(screen.getByLabelText("Nama biaya 1"), "Ongkos kirim");
    await userEvent.type(screen.getByLabelText("Nominal biaya 1"), "20000");
    await addRow();
    await userEvent.type(screen.getByLabelText("Nama biaya 2"), "Packaging");
    await userEvent.type(screen.getByLabelText("Nominal biaya 2"), "5000");

    totalShows("Rp 125.000");
  });

  /* In Indonesian "10.000" is ten thousand — a dot must not make it ten. */
  it("keeps the amount to digits", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await addRow();
    await userEvent.type(screen.getByLabelText("Nominal biaya 1"), "10.000");

    expect(screen.getByLabelText("Nominal biaya 1")).toHaveValue("10000");
  });

  it("will not save a charge with an amount but no name", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await addRow();
    await userEvent.type(screen.getByLabelText("Nominal biaya 1"), "20000");

    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeDisabled();
    expect(screen.getByText(/Beri nama biaya lain/)).toBeInTheDocument();
  });

  it("ignores a row left blank, and takes a row back off", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await addRow();
    await addRow();
    await userEvent.type(screen.getByLabelText("Nama biaya 2"), "Ongkos kirim");
    await userEvent.type(screen.getByLabelText("Nominal biaya 2"), "20000");

    await userEvent.click(
      screen.getByRole("button", { name: "Hapus biaya lain 2" }),
    );
    totalShows("Rp 100.000");
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent()).not.toHaveProperty("otherCharges");
  });
});

/*
  STOCK UNDER A PRODUCT LINE'S SKU (14 September 2026) — at the warehouse the
  header chose. That is the `productstocks` row the save is refused against: one
  per product per warehouse, already the sum of the product's batches there.
*/
describe("stock under a product line", () => {
  const productRow = () => screen.getByRole("row", { name: /Kalung Nylon/ });

  it("shows what the chosen warehouse holds", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();

    expect(
      await within(productRow()).findByText("Tersedia 10"),
    ).toBeInTheDocument();
    expect(productService.stock).toHaveBeenCalledWith(["p1"]);
  });

  it("asks for a warehouse before it can say", async () => {
    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await addItem(/Kalung Nylon/);

    expect(
      within(productRow()).getByText("Pilih gudang untuk melihat stok"),
    ).toBeInTheDocument();
  });

  it("says when the line wants more than the warehouse holds", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await userEvent.clear(screen.getByLabelText(/^Jumlah Kalung Nylon$/i));
    await userEvent.type(screen.getByLabelText(/^Jumlah Kalung Nylon$/i), "12");

    expect(
      await within(productRow()).findByText("Tersedia 10 · kurang 2"),
    ).toBeInTheDocument();
  });

  it("follows the warehouse without asking again — none held at another", async () => {
    mockLookups({ warehouses: [WAREHOUSE, CENTRAL] });

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await pick(/^Gudang$/i, /^Gudang Pusat$/);
    await addItem(/Kalung Nylon/);
    expect(
      await within(productRow()).findByText("Tersedia 10"),
    ).toBeInTheDocument();

    await pick(/^Gudang$/i, /Gudang Pusat Bersama/);

    expect(within(productRow()).getByText("Tersedia 0 · kurang 1")).toBeInTheDocument();
    expect(productService.stock).toHaveBeenCalledTimes(1);
  });
});

describe("what the form sends", () => {
  it("sends the line, and no price with it", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().items).toEqual([
      { kind: "product", refId: "p1", qty: "1", discount: null },
    ]);
    // Untouched, the price is the catalogue's — the server reads it there.
    expect(sent().items[0]).not.toHaveProperty("unitPrice");
    expect(sent().items[0]).not.toHaveProperty("name");
  });

  it("sends a price typed over the catalogue's, with customerInvoices:setPrice", async () => {
    mockGrants = [
      { feature: "customerInvoices", actions: ["create", "setPrice"] },
    ];
    render(<InvoiceCreateForm />);
    await fillMinimal();

    const row = screen.getByRole("row", { name: /Kalung Nylon/ });
    await userEvent.click(
      within(row).getByRole("button", { name: /Ubah harga Kalung Nylon/i }),
    );
    const price = within(row).getByLabelText(/^Harga Kalung Nylon$/i);
    await userEvent.clear(price);
    await userEvent.type(price, "90000{Enter}");

    // The catalogue's price stays on the row, struck through above the typed one.
    expect(within(row).getByText("Rp 100.000")).toHaveClass("line-through");
    expect(within(row).queryByText("Harga diubah")).not.toBeInTheDocument();
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().items[0]).toMatchObject({ refId: "p1", unitPrice: "90000" });
  });

  it("goes to the new invoice and toasts its number", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await submit();

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/dashboard/sales/invoice/inv1"),
    );
  });

  it("sends a line discount as typed, not as resolved", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await userEvent.type(screen.getByLabelText(/^Diskon Kalung Nylon$/i), "10");
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().items[0].discount).toEqual({ mode: "percent", value: "10" });
    expect(sent().items[0].discount).not.toHaveProperty("resolvedAmount");
  });

  /*
    A GROOMING BILL SHIPS NOTHING, so no warehouse is sent — and none is
    demanded. Sending one would claim goods left a shelf that nothing came off.
  */
  /*
    `manual` IS THE DEFAULT, and it is the PRD's word: every invoice raised on
    this form was typed by somebody. `marketplace` is for orders that sync in
    once that module exists.
  */
  /*
    BOOKINGS GO AS IDS, never as lines. The server reads each booking's own
    frozen prices, its animal and its groomer — a client that could send those
    could bill a grooming at a price nobody quoted, against somebody else's pet.
  */
  it("sends chosen bookings as ids", async () => {
    jest.spyOn(bookingService, "bridge").mockResolvedValue([
      {
        _id: "bk1",
        bookingNumber: "BK-260828-001",
        petName: "Miko",
        service: {
          serviceId: "svc1",
          name: "Grooming",
          price: "150000",
          addons: [],
        },
        groomerName: "Rina",
      },
    ] as never);

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await userEvent.click(await screen.findByRole("checkbox"));
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().bookingIds).toEqual(["bk1"]);
    // No prices, no names, no pet ids — only which bookings.
    expect(sent().items).toEqual([]);
  });

  it("leaves bookingIds out entirely when none was chosen", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent()).not.toHaveProperty("bookingIds");
  });

  it("sends the channel, defaulting to manual", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().channel).toBe("manual");
  });

  it("omits the warehouse when nothing is a product", async () => {
    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await addItem(/Grooming/, "Jasa");
    // A service names its animal (PCR-035), or the form will not submit at all.
    await pick(/^Hewan untuk Grooming$/i, /Miko/);
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent()).not.toHaveProperty("warehouseId");
  });
});

describe("choosing the lots a product leaves from", () => {
  beforeEach(() => {
    jest
      .spyOn(productService, "list")
      .mockResolvedValue(page([{ ...PRODUCT, hasExpiry: true }]) as never);
    jest.spyOn(customerInvoiceService, "lots").mockResolvedValue({
      hasExpiry: true,
      lots: [
        {
          _id: "lotA",
          batchCode: "KLG-A",
          supplierBatchCode: null,
          expiryDate: null,
          qtyRemaining: "1",
        },
        {
          _id: "lotB",
          batchCode: "KLG-B",
          supplierBatchCode: null,
          expiryDate: null,
          qtyRemaining: "5",
        },
      ],
    });
  });

  it("is automatic (FEFO) until picked, and sends no lots", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();

    expect(
      screen.getByRole("button", { name: /^Batch Kalung Nylon$/ }),
    ).toHaveTextContent("Otomatis (FEFO)");
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().items[0]).not.toHaveProperty("lots");
  });

  it("sends the lots picked, starting from FEFO's own split", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await userEvent.clear(screen.getByLabelText(/^Jumlah Kalung Nylon$/i));
    await userEvent.type(screen.getByLabelText(/^Jumlah Kalung Nylon$/i), "2");

    await userEvent.click(
      screen.getByRole("button", { name: /^Batch Kalung Nylon$/ }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(customerInvoiceService.lots).toHaveBeenCalledWith("p1", "wh1");
    await userEvent.click(
      await within(dialog).findByRole("button", { name: /Tambah batch/ }),
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: /^Simpan batch$/ }),
    );

    expect(
      screen.getByRole("button", { name: /^Batch Kalung Nylon$/ }),
    ).toHaveTextContent("KLG-A ×1, KLG-B ×1");
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().items[0].lots).toEqual([
      { batchId: "lotA", qty: "1" },
      { batchId: "lotB", qty: "1" },
    ]);
  });
});

describe("what the form shows", () => {
  it("shows the catalogue price, read-only without customerInvoices:setPrice", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();

    // Two of them at qty 1 — the unit price and the line total. Nudged to 2 so
    // the two columns carry DIFFERENT figures and each can be asserted for what
    // it is, rather than passing on whichever happened to match.
    await userEvent.clear(screen.getByLabelText(/^Jumlah Kalung Nylon$/i));
    await userEvent.type(screen.getByLabelText(/^Jumlah Kalung Nylon$/i), "2");

    const row = screen.getByRole("row", { name: /Kalung Nylon/ });
    expect(within(row).getByText("Rp 100.000")).toBeInTheDocument();
    expect(within(row).getByText("Rp 200.000")).toBeInTheDocument();
    // The price is TEXT for somebody without the grant: a price they could set
    // is a discount nobody approved.
    expect(within(row).queryByLabelText(/harga/i)).not.toBeInTheDocument();
  });

  it("adds up the total as lines are added", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await userEvent.clear(screen.getByLabelText(/^Jumlah Kalung Nylon$/i));
    await userEvent.type(screen.getByLabelText(/^Jumlah Kalung Nylon$/i), "3");

    const recap = screen.getByText(/^Total tagihan$/i).closest("div")!;
    expect(within(recap).getByText("Rp 300.000")).toBeInTheDocument();
  });

  /*
    THE INVOICE DISCOUNT IS MEASURED AFTER THE LINE ONES, which changes the
    answer — and the screen has to agree with the server about which.
  */
  it("measures the invoice discount against what the line discounts left", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();
    await userEvent.type(screen.getByLabelText(/^Diskon Kalung Nylon$/i), "10");
    await userEvent.type(screen.getByLabelText(/^Diskon faktur$/i), "10");

    // 100.000 − 10% = 90.000; then 10% of 90.000 = 9.000; total 81.000.
    const recap = screen.getByText(/^Total tagihan$/i).closest("div")!;
    expect(within(recap).getByText("Rp 81.000")).toBeInTheDocument();
  });

  /*
    THE RECAP COUNTS BOOKINGS. They are SENT as ids, but the server prices them
    identically to typed lines — so leaving them out of the preview left the
    recap reading Rp 0 with two groomings ticked, and would have understated
    every invoice discount that touched them.
  */
  it("adds pulled bookings into the recap, add-ons included", async () => {
    jest.spyOn(bookingService, "bridge").mockResolvedValue([
      {
        _id: "bk1",
        bookingNumber: "BK-260828-001",
        petName: "Cici",
        service: {
          serviceId: "svc1",
          name: "Grooming",
          price: "120000.0000",
          addons: [],
        },
        groomerName: "Rina",
      },
      {
        _id: "bk2",
        bookingNumber: "BK-260828-002",
        petName: "Cilang",
        service: {
          serviceId: "svc1",
          name: "Grooming",
          price: "120000.0000",
          // Billed as a line of its own, so it has to reach the total too.
          addons: [
            {
              itemId: "ad1",
              serviceId: "svc9",
              name: "Potong kuku",
              price: "20000.0000",
            },
          ],
        },
        groomerName: "Rina",
      },
    ] as never);

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);

    // A chosen booking leaves the panel, so the next one is always first.
    await userEvent.click((await screen.findAllByRole("checkbox"))[0]);
    await userEvent.click(await screen.findByRole("checkbox"));

    // Scoped to the Total row: with no discount the subtotal carries the same
    // figure, and a list-wide query would pass on whichever rendered first.
    const totalRow = screen.getByText(/^Total tagihan$/i).closest("div")!;
    expect(within(totalRow).getByText("Rp 260.000")).toBeInTheDocument();
  });

  /*
    A CHOSEN BOOKING MOVES INTO BARIS FAKTUR (17 September 2026): off the panel,
    onto the rows the total adds up — and back to the panel when removed.
  */
  it("moves a chosen booking into the rows, and back when removed", async () => {
    jest.spyOn(bookingService, "bridge").mockResolvedValue([
      {
        _id: "bk1",
        bookingNumber: "BK-260828-001",
        petName: "Cici",
        service: {
          serviceId: "svc1",
          name: "Grooming",
          price: "120000.0000",
          addons: [
            {
              itemId: "ad1",
              serviceId: "svc9",
              name: "Potong kuku",
              price: "20000.0000",
            },
          ],
        },
        groomerName: "Rina",
      },
    ] as never);

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await userEvent.click(await screen.findByRole("checkbox"));

    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    const row = screen.getByRole("row", { name: /Booking BK-260828-001/ });
    expect(within(row).getByText("Cici")).toBeInTheDocument();
    expect(
      screen.getByRole("row", { name: /Potong kuku/ }),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: /Hapus booking BK-260828-001/ }),
    );

    expect(
      screen.queryByRole("row", { name: /Booking BK-260828-001/ }),
    ).not.toBeInTheDocument();
    expect(await screen.findByRole("checkbox")).toBeInTheDocument();
  });

  /*
    THE HOME-VISIT FEE IS A TRIP ROW (11 October 2026): drawn once after the
    bookings while owed — not under the grooming that carries it — and not at
    all when another booking of the house already billed it.
  */
  it("draws an owed trip once as its own row, whichever bookings of it are chosen", async () => {
    const owed = {
      state: "unbilled",
      key: "bk1",
      name: "Biaya kunjungan · Zona B",
      amount: "70000.0000",
      zoneName: "Zona B",
      petNames: ["Cici", "Coco"],
      tripId: "trip-1",
    };
    jest.spyOn(bookingService, "bridge").mockResolvedValue([
      {
        _id: "bk1",
        bookingNumber: "BK-260828-001",
        petName: "Cici",
        service: {
          serviceId: "svc1",
          name: "Grooming",
          price: "120000.0000",
          addons: [
            {
              itemId: "fee1",
              serviceId: "svc-fee",
              name: "Biaya kunjungan · Zona B",
              price: "70000.0000",
              visitFee: {
                zoneId: "z-b",
                zoneName: "Zona B",
                distanceKm: 3.9,
                unit: "per_visit",
              },
            },
          ],
        },
        groomerName: "Rina",
        visitTrip: owed,
      },
      {
        _id: "bk2",
        bookingNumber: "BK-260828-002",
        petName: "Coco",
        service: {
          serviceId: "svc1",
          name: "Grooming",
          price: "120000.0000",
          addons: [],
        },
        groomerName: "Rina",
        visitTrip: owed,
      },
    ] as never);

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    const boxes = await screen.findAllByRole("checkbox");
    await userEvent.click(boxes[1]);
    await userEvent.click(await screen.findByRole("checkbox"));

    const trips = document.querySelectorAll("[data-invoice-trip]");
    expect(trips).toHaveLength(1);
    expect(trips[0]).toHaveTextContent("Perjalanan home grooming");
    expect(trips[0]).toHaveTextContent(
      "Biaya kunjungan · Zona B · Untuk Cici, Coco",
    );
    expect(
      screen.queryByRole("row", { name: /^Biaya kunjungan · Zona B Add-on/ }),
    ).not.toBeInTheDocument();
  });

  it("bills a trip left behind on its own — every booking of it already billed", async () => {
    jest.spyOn(bookingService, "bridge").mockResolvedValue([] as never);
    jest.spyOn(bookingService, "bridgeTrips").mockResolvedValue([
      {
        tripId: "trip-9",
        name: "Biaya kunjungan · Zona B",
        amount: "70000.0000",
        zoneName: "Zona B",
        scheduledAt: null,
        petNames: ["Cici", "Coco"],
        bookingNumbers: ["BK-261011-001", "BK-261011-002"],
      },
    ]);

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);

    const offered = (
      await screen.findAllByText("Perjalanan belum ditagih")
    )[0].closest("[data-orphan-trip]") as HTMLElement;
    await userEvent.click(within(offered).getByRole("checkbox"));

    expect(document.querySelectorAll("[data-invoice-trip]")).toHaveLength(1);
    expect(document.querySelector("[data-orphan-trip]")).toBeNull();

    await submit();
    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().homeTripIds).toEqual(["trip-9"]);
    expect(sent().bookingIds).toBeUndefined();
  });

  it("sends a discount typed on the trip's row", async () => {
    jest.spyOn(bookingService, "bridge").mockResolvedValue([
      {
        _id: "bk1",
        bookingNumber: "BK-260828-001",
        petName: "Cici",
        service: {
          serviceId: "svc1",
          name: "Grooming",
          price: "120000.0000",
          addons: [],
        },
        groomerName: "Rina",
        visitTrip: {
          state: "unbilled",
          key: "trip-1",
          name: "Biaya kunjungan · Zona B",
          amount: "70000.0000",
          zoneName: "Zona B",
          petNames: ["Cici"],
          tripId: "trip-1",
        },
      },
    ] as never);

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await userEvent.click(await screen.findByRole("checkbox"));
    await userEvent.type(
      screen.getByLabelText("Diskon Biaya kunjungan · Zona B"),
      "10",
    );
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().tripDiscounts).toEqual([
      { homeTripId: "trip-1", discount: { mode: "percent", value: "10" } },
    ]);
  });

  it("takes a trip off like the till's bin, offers it back, and sends only what the rows show", async () => {
    const owed = {
      state: "unbilled",
      key: "trip-1",
      name: "Biaya kunjungan · Zona B",
      amount: "70000.0000",
      zoneName: "Zona B",
      petNames: ["Cici"],
      tripId: "trip-1",
    };
    jest.spyOn(bookingService, "bridge").mockResolvedValue([
      {
        _id: "bk1",
        bookingNumber: "BK-260828-001",
        petName: "Cici",
        service: {
          serviceId: "svc1",
          name: "Grooming",
          price: "120000.0000",
          addons: [],
        },
        groomerName: "Rina",
        visitTrip: owed,
      },
    ] as never);

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await userEvent.click(await screen.findByRole("checkbox"));

    expect(document.querySelectorAll("[data-invoice-trip]")).toHaveLength(1);

    await userEvent.click(
      screen.getByRole("button", { name: /Hapus perjalanan/ }),
    );

    expect(document.querySelectorAll("[data-invoice-trip]")).toHaveLength(0);
    const offered = document.querySelector("[data-owed-trip]") as HTMLElement;
    expect(offered).toHaveTextContent("Biaya perjalanan belum ditagih");

    await submit();
    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().homeTripIds).toEqual([]);

    (customerInvoiceService.create as jest.Mock).mockClear();
    await userEvent.click(
      within(offered).getByRole("button", { name: /Tambahkan/ }),
    );

    expect(document.querySelectorAll("[data-invoice-trip]")).toHaveLength(1);
  });

  /*
    THE DISCOUNTS SPLIT AS THE BOOKING CARD SPLITS THEM: each line's own under
    Diskon, and the booking's share of "Diskon seluruh booking" once, on a
    "Diskon booking" row after its last line.
  */
  it("splits a pulled booking's discounts the way the card does", async () => {
    jest.spyOn(bookingService, "bridge").mockResolvedValue([
      {
        _id: "bk1",
        bookingNumber: "BK-260828-001",
        petName: "Mochi",
        service: {
          serviceId: "svc1",
          name: "Basic Grooming",
          price: "120000.0000",
          discount: {
            mode: "amount",
            value: "5000.0000",
            resolvedAmount: "5000.0000",
          },
          discountAmount: "9356.0000",
          addons: [
            {
              itemId: "ad1",
              serviceId: "svc9",
              name: "Extra Handling",
              price: "20000.0000",
              discount: {
                mode: "amount",
                value: "3000.0000",
                resolvedAmount: "3000.0000",
              },
              discountAmount: "3644.0000",
            },
          ],
        },
        groomerName: "Rina",
      },
    ] as never);

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await userEvent.click(await screen.findByRole("checkbox"));

    const main = screen.getByRole("row", { name: /Booking BK-260828-001/ });
    expect(within(main).getByText("−Rp 5.000")).toBeInTheDocument();
    const addon = screen.getByRole("row", { name: /Extra Handling/ });
    expect(within(addon).getByText("−Rp 3.000")).toBeInTheDocument();
    const share = screen.getByRole("row", { name: /^Diskon booking/ });
    expect(within(share).getByText("−Rp 5.000")).toBeInTheDocument();
  });

  /*
    AND THE INVOICE DISCOUNT REACHES THEM. A discount that applied only to typed
    lines would show one number on screen and bill another.
  */
  it("discounts booking lines like any other", async () => {
    jest.spyOn(bookingService, "bridge").mockResolvedValue([
      {
        _id: "bk1",
        bookingNumber: "BK-260828-001",
        petName: "Cici",
        service: {
          serviceId: "svc1",
          name: "Grooming",
          price: "100000.0000",
          addons: [],
        },
        groomerName: "Rina",
      },
    ] as never);

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await userEvent.click(await screen.findByRole("checkbox"));
    await userEvent.type(screen.getByLabelText(/^Diskon faktur$/i), "10");

    const totalRow = screen.getByText(/^Total tagihan$/i).closest("div")!;
    expect(within(totalRow).getByText("Rp 90.000")).toBeInTheDocument();
  });

  /* The note under the recap says what saving does (14 September 2026). */
  it("says the invoice saves as Belum Lunas, editable until the first payment", async () => {
    render(<InvoiceCreateForm />);
    expect(
      await screen.findByText(/tersimpan berstatus Belum Lunas/i),
    ).toBeInTheDocument();
  });

  /*
    THE RECAP HAS TO ADD UP. It ran Subtotal Rp 100.000 → Total Rp 111.000 with
    nothing between them, and the only clue where the difference came from was a
    sentence underneath — a caption is not an explanation of an arithmetic
    somebody is checking line by line.
  */
  it("shows the tax as its own row when it is added on top", async () => {
    jest.spyOn(tenantService, "me").mockResolvedValue({
      settings: { taxRate: 11, priceIncludesTax: false },
    } as never);

    render(<InvoiceCreateForm />);
    await fillMinimal();

    // `dl`, not `div`: "Total tagihan" sits in its own flex row, so the row is
    // the wrong scope for a sibling line.
    const recap = screen.getByText(/^Total tagihan$/i).closest("dl")!;
    expect(within(recap).getByText("PPN 11%")).toBeInTheDocument();
    expect(within(recap).getByText("Rp 11.000")).toBeInTheDocument();
    // 100.000 + 11.000, and the two visible rows account for the whole of it.
    expect(within(recap).getByText("Rp 111.000")).toBeInTheDocument();
  });

  /*
    NO ROW WHERE PRICES ALREADY INCLUDE THE TAX. There IS tax on such an invoice
    — it is simply inside the subtotal already — so a row reading "PPN Rp 0"
    would deny a tax that was charged.
  */
  /*
    A PPN ROW STANDS ON ITS BASE (14 September 2026, the BO mockup): Dasar
    pengenaan pajak directly above it, after both discounts, so the tax can be
    checked against what it was charged on.
  */
  it("shows the base the added tax was charged on, after the discounts", async () => {
    jest.spyOn(tenantService, "me").mockResolvedValue({
      settings: { taxRate: 11, priceIncludesTax: false },
    } as never);

    render(<InvoiceCreateForm />);
    await fillMinimal();
    await userEvent.type(screen.getByLabelText(/^Diskon Kalung Nylon$/i), "10");

    const recap = screen.getByText(/^Total tagihan$/i).closest("dl")!;
    // 100.000 − 10% = 90.000 taxed; 11% of it is 9.900.
    const base = within(recap)
      .getByText("Dasar pengenaan pajak")
      .closest("div")!;
    expect(within(base).getByText("Rp 90.000")).toBeInTheDocument();
    expect(within(recap).getByText("Rp 9.900")).toBeInTheDocument();
    expect(within(recap).getByText("Rp 99.900")).toBeInTheDocument();
  });

  it("shows no tax row when the price already includes it", async () => {
    render(<InvoiceCreateForm />);
    await fillMinimal();

    const recap = screen.getByText(/^Total tagihan$/i).closest("dl")!;
    expect(within(recap).queryByText(/^PPN/)).not.toBeInTheDocument();
    expect(
      within(recap).queryByText("Dasar pengenaan pajak"),
    ).not.toBeInTheDocument();
  });
});

describe("what the form refuses to submit", () => {
  /**
   * ONE REASON AT A TIME, and the FIRST unanswered question — somebody filling a
   * form top to bottom wants to know what to do next, not an inventory of
   * everything they have not reached.
   *
   * Asserted through "Belum bisa disimpan", not by searching the page for the
   * sentence: "Pilih pelanggan" is also the picker's own placeholder, and a bare
   * text query would pass on the placeholder while the bar said nothing.
   */
  it("names the first missing answer, and no more", async () => {
    render(<InvoiceCreateForm />);
    await screen.findByRole("button", { name: /^simpan faktur$/i });

    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeDisabled();
    expect(screen.getByText(/belum bisa disimpan/i)).toHaveTextContent(
      /pilih pelanggan dulu/i,
    );
    // Not also complaining about the branch and the lines it has not reached.
    expect(screen.getByText(/belum bisa disimpan/i)).not.toHaveTextContent(
      /cabang/i,
    );
  });

  /*
    A BOOKING IS A LINE. An invoice may be nothing but pulled groomings, and
    demanding a typed item as well would make the panel useless for the case it
    exists to serve.
  */
  it("lets a booking alone satisfy the form", async () => {
    jest.spyOn(bookingService, "bridge").mockResolvedValue([
      {
        _id: "bk1",
        bookingNumber: "BK-260828-001",
        petName: "Miko",
        service: {
          serviceId: "svc1",
          name: "Grooming",
          price: "150000",
          addons: [],
        },
        groomerName: "Rina",
      },
    ] as never);

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await userEvent.click(await screen.findByRole("checkbox"));

    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeEnabled();
  });

  it("asks for a warehouse once a product line exists", async () => {
    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await addItem(/Kalung Nylon/);

    expect(screen.getByText(/belum bisa disimpan/i)).toHaveTextContent(
      /pilih gudang/i,
    );
    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeDisabled();
  });
});

describe("the warehouse list", () => {
  /*
    A CENTRAL WAREHOUSE BELONGS TO NOBODY AND SERVES EVERYONE — the one shape a
    same-value filter would have wrongly excluded, and the same rule the server
    enforces when it pairs a branch with a shelf.
  */
  it("offers this branch's warehouses and the central ones, not another branch's", async () => {
    mockLookups({ warehouses: [WAREHOUSE, CENTRAL, OTHER] });
    render(<InvoiceCreateForm />);

    await pick(/^Cabang$/i, /Cabang Pusat/);
    await userEvent.click(screen.getByRole("button", { name: /^Gudang$/i }));

    expect(
      await screen.findByRole("option", { name: /Gudang Pusat$/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Bersama/ })).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: /Cabang Lain/ }),
    ).not.toBeInTheDocument();
  });
});

describe("when the server refuses", () => {
  /*
    A TOAST, NOT AN INLINE ALERT — a deliberate departure from ui-rules §9. This
    form is long: the refusals that matter here arrive while the cursor is in a
    table halfway down the page, where an alert pinned to the top is a message
    nobody sees.
  */
  it("toasts the reason, and keeps the form", async () => {
    jest
      .spyOn(customerInvoiceService, "create")
      .mockRejectedValue(
        new ApiError("Branch 'Cabang Pusat' has no code yet", 400),
      );

    render(<InvoiceCreateForm />);
    await fillMinimal();
    await submit();

    await waitFor(() => expect(Swal.fire).toHaveBeenCalled());
    const options = (Swal.fire as jest.Mock).mock.calls.at(-1)?.[0];
    expect(options).toMatchObject({
      icon: "error",
      title: "Branch 'Cabang Pusat' has no code yet",
      // 8s rather than 3: every refusal here carries an instruction.
      timer: 8000,
    });
    expect(push).not.toHaveBeenCalled();
  });

  it("unlocks the button so the form can be corrected and resubmitted", async () => {
    // The form stays mounted after a refusal, so a button locked forever is
    // worse than the error that locked it.
    jest
      .spyOn(customerInvoiceService, "create")
      .mockRejectedValue(new ApiError("Not enough stock", 400));

    render(<InvoiceCreateForm />);
    await fillMinimal();
    await submit();

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /^simpan faktur$/i }),
      ).toBeEnabled(),
    );
  });
});

/**
 * PRICED BEYOND THE PET (17 September 2026) — a "Dipilih staf" card the staff
 * answers on the row, and a zone measured from the branch's pin to the
 * customer's. The form previews; the server quotes again from the same answers.
 */
describe("a service priced beyond the pet", () => {
  const LOKASI_ID = "5a7f1f77bcf86cd7994391aa";
  const LOKASI = makeVariantOption({
    _id: "vo-lokasi",
    name: "Lokasi",
    source: "staff",
    axisKey: LOKASI_ID,
    sortOrder: 3,
    values: [
      { code: "di-toko", label: "Di Toko", sortOrder: 0, isActive: true },
      { code: "di-rumah", label: "Di Rumah", sortOrder: 1, isActive: true },
    ],
  });
  const ZONA_A = {
    _id: "z1",
    tenantId: "t1",
    name: "Zona A",
    nameKey: "zona a",
    description: null,
    minKm: 0,
    maxKm: 10,
    createdBy: null,
    deletedAt: null,
    createdAt: "2026-09-17T00:00:00.000Z",
    updatedAt: "2026-09-17T00:00:00.000Z",
  };
  const BRANCH_PIN = { lat: -6.2, lng: 106.8, source: "manual" };

  beforeEach(() => {
    primeVariantOptions(variantOptionService.list, zoneService.list, {
      cards: [...BUILT_IN_VARIANT_OPTIONS, LOKASI],
      zones: [ZONA_A],
    });
    jest
      .spyOn(branchService, "list")
      .mockResolvedValue(page([{ ...BRANCH, location: BRANCH_PIN }]) as never);
  });

  async function fillService(name: RegExp) {
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await addItem(name, "Jasa");
    await pick(new RegExp(`^Hewan untuk ${name.source}$`, "i"), /Miko/);
  }

  describe("by a staff card", () => {
    beforeEach(() => {
      jest.spyOn(serviceService, "list").mockResolvedValue(
        page([
          {
            _id: "s1",
            name: "Grooming Rumah",
            price: null,
            hasVariants: true,
            variantAxes: [LOKASI_ID],
            variants: [
              {
                choices: [{ optionId: LOKASI_ID, code: "di-toko" }],
                price: "120000",
              },
              {
                choices: [{ optionId: LOKASI_ID, code: "di-rumah" }],
                price: "175000",
              },
            ],
          },
        ]) as never,
      );
    });

    it("asks Lokasi on the row, and blocks until it is chosen", async () => {
      render(<InvoiceCreateForm />);
      await fillService(/Grooming Rumah/);

      const row = screen.getByRole("row", { name: /Grooming Rumah/ });
      expect(
        within(row).getByRole("combobox", { name: "Lokasi" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /^simpan faktur$/i }),
      ).toBeDisabled();
      expect(
        screen.getAllByText(/Pilih Lokasi untuk Grooming Rumah dulu/).length,
      ).toBeGreaterThan(0);
    });

    it("previews the chosen value's price and sends the choice", async () => {
      render(<InvoiceCreateForm />);
      await fillService(/Grooming Rumah/);

      await userEvent.click(screen.getByRole("combobox", { name: "Lokasi" }));
      await userEvent.click(
        await screen.findByRole("option", { name: "Di Rumah" }),
      );

      expect(await screen.findAllByText("Rp 175.000")).not.toHaveLength(0);
      expect(screen.queryByText("Rp 120.000")).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /^simpan faktur$/i }),
      ).toBeEnabled();

      await submit();

      await waitFor(() =>
        expect(customerInvoiceService.create).toHaveBeenCalled(),
      );
      expect(sent().items).toEqual([
        {
          kind: "service",
          refId: "s1",
          qty: "1",
          discount: null,
          petId: "pet1",
          variantChoices: [{ optionId: LOKASI_ID, code: "di-rumah" }],
        },
      ]);
    });

    it("puts the server's refusal about a card on that card", async () => {
      jest.spyOn(customerInvoiceService, "create").mockRejectedValue(
        new ApiError("Validation failed", 400, {
          details: [
            {
              field: "variantChoices",
              message: "Pilihan Lokasi untuk Grooming Rumah tidak dikenal",
              optionId: LOKASI_ID,
            } as never,
          ],
        }),
      );

      render(<InvoiceCreateForm />);
      await fillService(/Grooming Rumah/);
      await userEvent.click(screen.getByRole("combobox", { name: "Lokasi" }));
      await userEvent.click(
        await screen.findByRole("option", { name: "Di Toko" }),
      );
      await submit();

      const row = await screen.findByRole("row", { name: /Grooming Rumah/ });
      expect(
        await within(row).findByText(
          "Pilihan Lokasi untuk Grooming Rumah tidak dikenal",
        ),
      ).toBeInTheDocument();
    });
  });

  describe("by zone", () => {
    beforeEach(() => {
      jest.spyOn(serviceService, "list").mockResolvedValue(
        page([
          {
            _id: "s1",
            name: "Antar Jemput",
            price: null,
            hasVariants: true,
            variantAxes: ["zone"],
            variants: [{ zoneId: "z1", price: "30000" }],
          },
        ]) as never,
      );
    });

    it("blocks with the zone reason when the customer has no pin", async () => {
      render(<InvoiceCreateForm />);
      await fillService(/Antar Jemput/);

      const reason =
        "Koordinat alamat pelanggan belum diisi — harga Antar Jemput ditentukan dari zona";
      expect(
        within(screen.getByRole("row", { name: /Antar Jemput/ })).getByText(
          reason,
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /^simpan faktur$/i }),
      ).toBeDisabled();
      expect(screen.getByText(`${reason}.`)).toBeInTheDocument();
    });

    it("prices from the zone the customer's pin falls in, and says which", async () => {
      jest.spyOn(customerService, "list").mockResolvedValue(
        page([
          {
            _id: "c1",
            name: "Bu Sari",
            location: { lat: -6.21, lng: 106.8, source: "manual" },
          },
        ]) as never,
      );

      render(<InvoiceCreateForm />);
      await fillService(/Antar Jemput/);

      const row = screen.getByRole("row", { name: /Antar Jemput/ });
      expect(within(row).getByText(/^Zona A · 1,1\d* km$/)).toBeInTheDocument();
      expect(within(row).getAllByText("Rp 30.000")).not.toHaveLength(0);
      expect(
        screen.getByRole("button", { name: /^simpan faktur$/i }),
      ).toBeEnabled();
    });

    it("says the server's zone refusal on the line it names", async () => {
      jest.spyOn(customerService, "list").mockResolvedValue(
        page([
          {
            _id: "c1",
            name: "Bu Sari",
            location: { lat: -6.21, lng: 106.8, source: "manual" },
          },
        ]) as never,
      );
      jest.spyOn(customerInvoiceService, "create").mockRejectedValue(
        new ApiError("'Antar Jemput' is priced by zone", 400, {
          details: [
            {
              field: "items[0].refId",
              message:
                "Jarak pelanggan di luar semua zona (12 km) — harga Antar Jemput ditentukan dari zona",
              zoneReason: "outside_zones",
            } as never,
          ],
        }),
      );

      render(<InvoiceCreateForm />);
      await fillService(/Antar Jemput/);
      await submit();

      const row = await screen.findByRole("row", { name: /Antar Jemput/ });
      expect(await within(row).findByRole("alert")).toHaveTextContent(
        "Jarak pelanggan di luar semua zona (12 km)",
      );
    });
  });
});

/*
  ─── AN ANTAR-JEMPUT LINE ON A BILL (24 September 2026, on request) ──────────

  "Buat seperti yang di kasir, harus input dulu alamat." A ride row has no pet
  dropdown: one van carries several animals and drives between two doors, none
  of which fits in a cell beside a quantity and a price. The row shows a summary
  and a button; the questions live in a dialog.
*/
describe("an antar-jemput line", () => {
  const ARAH_ID = "5a7f1f77bcf86cd7994391d1";
  const ARAH = makeVariantOption({
    _id: "vo-arah",
    name: "Arah",
    source: "staff",
    axisKey: ARAH_ID,
    sortOrder: 4,
    values: [
      { code: "jemput", label: "Jemput", sortOrder: 0, isActive: true },
      { code: "antar", label: "Antar", sortOrder: 1, isActive: true },
    ],
  });
  const ZONA_A = {
    _id: "z1",
    tenantId: "t1",
    name: "Zona A",
    nameKey: "zona a",
    description: null,
    minKm: 0,
    maxKm: 5,
    createdBy: null,
    deletedAt: null,
    createdAt: "2026-09-24T00:00:00.000Z",
    updatedAt: "2026-09-24T00:00:00.000Z",
  };
  const BRANCH_PIN = { lat: -6.2, lng: 106.8, source: "manual" };
  const HOUSE = { lat: -6.209, lng: 106.8, source: "manual" };

  const fare = (code: string, price: string) => ({
    petType: null,
    sizeCategory: null,
    furType: null,
    zoneId: "z1",
    choices: [{ optionId: ARAH_ID, code }],
    price,
    isActive: true,
  });

  beforeEach(() => {
    primeVariantOptions(variantOptionService.list, zoneService.list, {
      cards: [...BUILT_IN_VARIANT_OPTIONS, ARAH],
      zones: [ZONA_A],
    });
    jest
      .spyOn(branchService, "list")
      .mockResolvedValue(
        page([
          { ...BRANCH, address: "Jl. Cabang 1", location: BRANCH_PIN },
        ]) as never,
      );
    jest.spyOn(customerService, "list").mockResolvedValue(
      page([
        {
          _id: "c1",
          name: "Bu Sari",
          address: "Jl. Kemang Raya 12",
          location: HOUSE,
        },
      ]) as never,
    );
    jest.spyOn(petService, "list").mockResolvedValue(
      page([
        { _id: "pet1", name: "Miko" },
        { _id: "pet2", name: "Bulan" },
      ]) as never,
    );
    jest.spyOn(serviceService, "list").mockResolvedValue(
      page([
        {
          _id: "s1",
          name: "Antar-Jemput",
          price: null,
          serviceKind: "pickup-delivery",
          billingUnit: "per_visit",
          hasVariants: true,
          variantAxes: ["zone", ARAH_ID],
          variants: [fare("jemput", "25000"), fare("antar", "30000")],
        },
      ]) as never,
    );
    jest.spyOn(bookingService, "list").mockResolvedValue(page([]) as never);
  });

  async function addRide() {
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await addItem(/Antar-Jemput/, "Jasa");
  }

  const openJourney = () =>
    userEvent.click(screen.getByRole("button", { name: /atur perjalanan/i }));

  const saveJourney = () =>
    userEvent.click(
      screen.getByRole("button", { name: /^simpan perjalanan$/i }),
    );

  it("asks for a journey instead of a pet, and will not save until it has one", async () => {
    render(<InvoiceCreateForm />);
    await addRide();

    const row = screen.getByRole("row", { name: /Antar-Jemput/ });
    /* No pet dropdown on a ride row — a van carries several animals. */
    expect(
      within(row).queryByRole("button", { name: /hewan untuk/i }),
    ).not.toBeInTheDocument();
    expect(
      within(row).getByRole("button", { name: /atur perjalanan/i }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/Atur perjalanan Antar-Jemput dulu/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeDisabled();
  });

  /*
    ⚠️ AND NOT BEFORE THE JOURNEY EXISTS EITHER (24 September 2026, on request).
    The row carries no `ride` until the dialog is saved, and that is exactly
    when the Arah select was still drawn — so an empty antar-jemput row asked
    for a direction on the row AND in the dialog, and announced the BILL's zone
    ("Koordinat alamat pelanggan belum diisi") about a pin its fare will never
    be measured from.
  */
  it("asks nothing on the row itself — no Arah, no bill zone", async () => {
    render(<InvoiceCreateForm />);
    await addRide();

    const row = screen.getByRole("row", { name: /Antar-Jemput/ });
    /* The Arah select — a `SelectField` labelled by the card's name. */
    expect(within(row).queryByLabelText(/^Arah$/)).not.toBeInTheDocument();
    /* No zone line either: the bill's is measured from a pin this fare will
       never use, and the journey's does not exist yet. */
    expect(within(row).queryByText(/^Zona /)).not.toBeInTheDocument();
    expect(within(row).queryByText(/Koordinat alamat/)).not.toBeInTheDocument();
    /* What it DOES offer is the one thing to do next, in the Hewan cell. */
    expect(
      within(row).getByRole("button", { name: /atur perjalanan/i }),
    ).toBeInTheDocument();
  });

  it("does not ask Arah twice — the direction answers it", async () => {
    render(<InvoiceCreateForm />);
    await addRide();
    await openJourney();

    const dialog = await screen.findByRole("dialog");
    /* The journey is not asked until somebody is in the van. */
    await userEvent.click(within(dialog).getByRole("button", { name: "Miko" }));

    expect(
      await within(dialog).findByRole("button", {
        name: "Jemput",
        pressed: true,
      }),
    ).toBeInTheDocument();
    /* Arah carries the price, but it is answered by the direction above — a
       select beside it would be two ways to disagree. */
    expect(within(dialog).queryByLabelText("Arah")).not.toBeInTheDocument();
  });

  it("fills the two ends from the direction and prices between them", async () => {
    render(<InvoiceCreateForm />);
    await addRide();
    await openJourney();

    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Miko" }));

    /* A pickup starts at the customer's door and finishes at the branch. */
    expect(
      await within(dialog).findByText("Jl. Kemang Raya 12"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Jl. Cabang 1")).toBeInTheDocument();

    await saveJourney();

    const row = await screen.findByRole("row", { name: /Antar-Jemput/ });
    expect(within(row).getAllByText("Rp 25.000")).not.toHaveLength(0);
    /* The zone of THIS journey — one km, house to branch — not the bill's. */
    expect(within(row).getByText(/^Zona A · 1(,\d+)? km$/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^simpan faktur$/i }),
    ).toBeEnabled();
  });

  /*
    THE "HEWAN" COLUMN SAYS THE ANIMALS AND NOTHING ELSE (24 September 2026, on
    request). The direction, the addresses and the linked bookings are all a tap
    away in the dialog; a column whose header asks one thing answering four made
    a two-line cell out of it.
  */
  it("names only the animals in the Hewan cell", async () => {
    render(<InvoiceCreateForm />);
    await addRide();
    await openJourney();

    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Miko" }));
    await saveJourney();

    const row = await screen.findByRole("row", { name: /Antar-Jemput/ });
    const cell = within(row).getByText("Miko");
    expect(cell).toBeInTheDocument();
    expect(within(row).queryByText(/Jemput ·/)).not.toBeInTheDocument();
    expect(
      within(row).queryByText("Jl. Kemang Raya 12"),
    ).not.toBeInTheDocument();
    /* The way back in stays under the name. */
    expect(
      within(row).getByRole("button", { name: /ubah perjalanan/i }),
    ).toBeInTheDocument();
  });

  /*
    A DISABLED BUTTON SAYS WHY. The animals in the van and the bookings it may
    fetch for are the CUSTOMER's, so there is nothing to ask until one is named
    — and a greyed button with no sentence beside it is how somebody presses it
    three times.
  */
  it("says to pick a customer first while there is none", async () => {
    render(<InvoiceCreateForm />);
    /* No customer picked — the form has to finish loading on its own. */
    await screen.findByRole("button", { name: /tambah barang atau jasa/i });
    await addItem(/Antar-Jemput/, "Jasa");

    const row = await screen.findByRole("row", { name: /Antar-Jemput/ });
    expect(
      within(row).getByRole("button", { name: /atur perjalanan/i }),
    ).toBeDisabled();
    expect(within(row).getByText("Pilih pelanggan dulu.")).toBeInTheDocument();
  });

  it("re-prices when the direction changes", async () => {
    render(<InvoiceCreateForm />);
    await addRide();
    await openJourney();

    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Miko" }));
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Antar" }),
    );
    await saveJourney();

    const row = await screen.findByRole("row", { name: /Antar-Jemput/ });
    expect(within(row).getAllByText("Rp 30.000")).not.toHaveLength(0);
  });

  it("carries several animals in one van", async () => {
    render(<InvoiceCreateForm />);
    await addRide();
    await openJourney();

    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Miko" }));
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Bulan" }),
    );
    await saveJourney();

    const row = await screen.findByRole("row", { name: /Antar-Jemput/ });
    expect(within(row).getByText("Miko, Bulan")).toBeInTheDocument();
    /* ONE row, charged once — a van is not billed per dog. */
    expect(within(row).getAllByText("Rp 25.000")).not.toHaveLength(0);
  });

  it("sends the van, the journey and no petId", async () => {
    render(<InvoiceCreateForm />);
    await addRide();
    await openJourney();

    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Miko" }));
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Bulan" }),
    );
    await saveJourney();
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    const body = sent();
    expect(body.items[0]).toMatchObject({
      kind: "service",
      refId: "s1",
      passengerPetIds: ["pet1", "pet2"],
      linkedBookingIds: [],
      trip: {
        leg: "pickup",
        origin: { address: "Jl. Kemang Raya 12", lat: -6.209, lng: 106.8 },
        destination: { address: "Jl. Cabang 1", lat: -6.2, lng: 106.8 },
      },
    });
    /* A RIDE HAS NO `petId` — its animals are the van's. */
    expect(body.items[0].petId).toBeUndefined();
  });

  it("holds the save while an end has no pin, and says which line", async () => {
    jest.spyOn(customerService, "list").mockResolvedValue(
      page([
        {
          _id: "c1",
          name: "Bu Sari",
          address: "Jl. Kemang Raya 12",
          location: { lat: null, lng: null, source: null },
        },
      ]) as never,
    );

    render(<InvoiceCreateForm />);
    await addRide();
    await openJourney();

    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Miko" }));

    expect(
      await within(dialog).findByText(/lengkapi titik lokasi asal dan tujuan/i),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /^simpan perjalanan$/i }),
    ).toBeDisabled();
  });

  /*
    ⚠️ A RIDE'S ADD-ONS ARE NOT BEHIND "Pilih hewan dulu" (24 September 2026, on
    request). An antar-jemput row has no `petId` — its animals are the van's —
    so a picker gated on the pet locked every ride's add-ons, over a cell that
    has no pet picker in it at all.
  */
  describe("add-ons on a journey", () => {
    const ADDON = {
      _id: "s2",
      name: "Kandang Jalan",
      serviceType: "addon",
      price: "15000",
    };

    beforeEach(() => {
      jest.spyOn(serviceService, "list").mockResolvedValue(
        page([
          {
            _id: "s1",
            name: "Antar-Jemput",
            price: null,
            serviceKind: "pickup-delivery",
            billingUnit: "per_visit",
            hasVariants: true,
            variantAxes: ["zone", ARAH_ID],
            variants: [fare("jemput", "25000"), fare("antar", "30000")],
            addonServiceIds: ["s2"],
          },
          ADDON,
        ]) as never,
      );
    });

    it("opens once the van has somebody in it, and names them", async () => {
      render(<InvoiceCreateForm />);
      await addRide();

      const row = screen.getByRole("row", { name: /Antar-Jemput/ });
      /* Nothing agreed yet — and it asks for a journey, not for a pet. */
      expect(
        within(row).getByRole("button", { name: /add-on untuk antar-jemput/i }),
      ).toBeDisabled();
      expect(within(row).getByText("Atur perjalanan dulu")).toBeInTheDocument();

      await openJourney();
      const dialog = await screen.findByRole("dialog");
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Miko" }),
      );
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Bulan" }),
      );
      await saveJourney();

      const addon = within(
        await screen.findByRole("row", { name: /Antar-Jemput/ }),
      ).getByRole("button", { name: /add-on untuk antar-jemput/i });
      expect(addon).toBeEnabled();

      await userEvent.click(addon);
      const picker = await screen.findByRole("dialog");
      expect(picker).toHaveTextContent("Untuk Miko, Bulan");
      expect(
        within(picker).getByRole("checkbox", { name: /Kandang Jalan/ }),
      ).toBeEnabled();
    });

    it("puts the add-on on the bill under its journey", async () => {
      render(<InvoiceCreateForm />);
      await addRide();
      await openJourney();

      let dialog = await screen.findByRole("dialog");
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Miko" }),
      );
      await saveJourney();

      await userEvent.click(
        within(
          await screen.findByRole("row", { name: /Antar-Jemput/ }),
        ).getByRole("button", { name: /add-on untuk antar-jemput/i }),
      );
      dialog = await screen.findByRole("dialog");
      await userEvent.click(
        within(dialog).getByRole("checkbox", { name: /Kandang Jalan/ }),
      );
      await userEvent.click(
        within(dialog).getByRole("button", { name: /^simpan add-on$/i }),
      );

      await submit();
      await waitFor(() =>
        expect(customerInvoiceService.create).toHaveBeenCalled(),
      );

      const [main, extra] = sent().items;
      expect(main).toMatchObject({ refId: "s1", passengerPetIds: ["pet1"] });
      /* THE ADD-ON CARRIES THE JOURNEY so its shadow booking lands on the right
         one — the server keys a line's booking by the direction too. */
      expect(extra).toMatchObject({
        refId: "s2",
        passengerPetIds: ["pet1"],
        trip: { leg: "pickup" },
      });
      /* …but never the links: the fare's multiplier is the main row's. */
      expect(extra.linkedBookingIds).toBeUndefined();
    });
  });

  it("multiplies a per_pet fare by the bookings the van serves", async () => {
    jest.spyOn(serviceService, "list").mockResolvedValue(
      page([
        {
          _id: "s1",
          name: "Antar-Jemput",
          price: null,
          serviceKind: "pickup-delivery",
          billingUnit: "per_pet",
          hasVariants: true,
          variantAxes: ["zone", ARAH_ID],
          variants: [fare("jemput", "25000"), fare("antar", "30000")],
        },
      ]) as never,
    );
    jest.spyOn(bookingService, "list").mockResolvedValue(
      page([
        {
          _id: "bk1",
          customerId: "c1",
          petId: "pet1",
          petName: "Miko",
          bookingNumber: "BK-260924-010",
          status: "confirmed",
          scheduledAt: "2026-09-24T04:00:00.000Z",
          service: { name: "Grooming" },
          tripLeg: null,
          trips: [],
        },
      ]) as never,
    );

    render(<InvoiceCreateForm />);
    await addRide();
    await openJourney();

    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Miko" }));
    await userEvent.click(
      within(dialog).getByRole("switch", { name: /tautkan ke booking/i }),
    );
    await userEvent.click(
      await within(dialog).findByRole("checkbox", { name: /BK-260924-010/ }),
    );
    await saveJourney();
    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().items[0].linkedBookingIds).toEqual(["bk1"]);
  });
});

/**
 * ─── BENEFIT MEMBERSHIP, AS ITS OWN SECTION (1 October 2026, on request) ────
 *
 * Applying and removing a benefit moved off the row and into one section under
 * Diskon faktur, because a per-row offer could only show what happened to match a row
 * already typed, which answered nothing for the other benefits a customer held.
 */
describe("Benefit membership on a faktur", () => {
  async function fillService() {
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await addItem(/Grooming/, "Jasa");
    await pick(/^Hewan untuk Grooming$/i, /Miko/);
  }

  const benefit = (over: Record<string, unknown> = {}) => ({
    id: "ben-1",
    label: "Gratis Grooming Lengkap",
    kind: "free_item",
    scope: {
      target: "service",
      serviceIds: [],
      productIds: [],
      categoryIds: [],
      serviceKinds: [],
    },
    quota: { total: null, perPeriod: null, period: null },
    usedTotal: 0,
    usedThisPeriod: 0,
    remainingTotal: null,
    remainingThisPeriod: null,
    nextAvailableAt: null,
    periodLabel: null,
    available: true,
    reason: null,
    ...over,
  });

  /*
    ECHOES BACK WHATEVER `ref` THE FORM SENT, rather than a fixed one: a row's
    key is the component's own bookkeeping, generated internally, and a static
    fixture could never guess it. This is what lets "Pakai" land on the real
    row the form is holding.
  */
  function primeBenefitQuote(benefits: unknown[]) {
    jest.spyOn(membershipService, "quote").mockImplementation((async (input: {
      lines: Array<{ ref: string | null; petId: string | null }>;
    }) => ({
      cards: [
        {
          id: "mem-1",
          number: "MBR-0007",
          petId: "pet1",
          planName: "Paket VIP",
          status: "active",
          benefits,
        },
      ],
      lines: input.lines.map((line) => ({
        ref: line.ref,
        petId: line.petId,
        candidates: [
          {
            membershipId: "mem-1",
            membershipNumber: "MBR-0007",
            planName: "Paket VIP",
            benefitId: "ben-1",
            benefitLabel: "Gratis Grooming Lengkap",
            kind: "free_item",
            discount: "150000.0000",
          },
        ],
        recommended: null,
      })),
    })) as never);
  }

  beforeEach(() => {
    primeBenefitQuote([benefit()]);
  });

  it("lists the benefit once a matching service line is typed", async () => {
    render(<InvoiceCreateForm />);
    await fillService();

    expect(
      await screen.findByRole("heading", { name: "Benefit membership" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Gratis Grooming Lengkap")).toBeInTheDocument();
  });

  it("applies it to the line from the section, not from the row", async () => {
    render(<InvoiceCreateForm />);
    await fillService();

    await userEvent.click(await screen.findByRole("button", { name: "Pakai" }));

    /* The section gets "Lepas"; the row shows the till's "Potongan" select
       (20 November 2026), set to the card's benefit. */
    expect(screen.getByRole("button", { name: "Lepas" })).toBeInTheDocument();
    expect(
      await screen.findByRole("combobox", { name: /Potongan untuk Grooming/ }),
    ).toBeInTheDocument();
  });

  it("takes it back off from the section, and the row's mark goes with it", async () => {
    render(<InvoiceCreateForm />);
    await fillService();
    await userEvent.click(await screen.findByRole("button", { name: "Pakai" }));

    await userEvent.click(await screen.findByRole("button", { name: "Lepas" }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Pakai" })).toBeInTheDocument(),
    );
  });

  it("sends only the membership and benefit ids, never the quoted amount", async () => {
    render(<InvoiceCreateForm />);
    await fillService();
    await userEvent.click(await screen.findByRole("button", { name: "Pakai" }));

    await submit();

    await waitFor(() =>
      expect(customerInvoiceService.create).toHaveBeenCalled(),
    );
    expect(sent().items[0].benefit).toEqual({
      membershipId: "mem-1",
      benefitId: "ben-1",
    });
  });

  it("says why a spent benefit cannot be used, without hiding it", async () => {
    primeBenefitQuote([
      benefit({ available: false, reason: "quota_exhausted" }),
    ]);

    render(<InvoiceCreateForm />);
    await fillService();

    expect(await screen.findByText("Jatah sudah habis")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pakai" })).toBeDisabled();
  });

  it("draws no section at all when the customer holds no card", async () => {
    jest
      .spyOn(membershipService, "quote")
      .mockResolvedValue({ cards: [], lines: [] } as never);

    render(<InvoiceCreateForm />);
    await fillService();

    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "Benefit membership" }),
      ).not.toBeInTheDocument(),
    );
  });

  /*
    ─── IN THE RECAP, APART FROM "DISKON BARIS" (1 October 2026, on request) ──

    The same split the till and the saved invoice's own recap show: a card's
    giveaway is not the same fact as a discount typed on a row, and folding the
    two into one "Diskon baris" figure answered a different question than the
    one it was labelled with.
  */
  it("keeps the applied benefit out of Diskon baris, in its own recap line", async () => {
    render(<InvoiceCreateForm />);
    await fillService();
    await userEvent.click(await screen.findByRole("button", { name: "Pakai" }));

    /* "Diskon baris" is always shown in this form (even at zero) — so the
       assertion is on its FIGURE, not on whether the row exists at all. */
    expect(await screen.findByText("Diskon membership")).toBeInTheDocument();
    expect(
      screen.getByText("Diskon baris").parentElement?.textContent,
    ).toContain("Rp 0");
    expect(
      screen.getByText("Diskon membership").parentElement?.textContent,
    ).toContain("Rp 150.000");
  });
});

/**
 * ─── NOTHING LEFT TO DISCOUNT (1 October 2026, on request, matching the till) ─
 *
 * Once a benefit or a typed discount has already taken a row — or the whole
 * bill — to nought, the discount control for it goes dead: the server floors a
 * discount at what is left anyway, so a live-looking control there invites a
 * click that changes nothing.
 */
describe("discount controls once there is nothing left to cut", () => {
  async function fillService() {
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await addItem(/Grooming/, "Jasa");
    await pick(/^Hewan untuk Grooming$/i, /Miko/);
  }

  function primeFullBenefit() {
    jest.spyOn(membershipService, "quote").mockImplementation(
      (async (input: { lines: Array<{ ref: string | null; petId: string | null }> }) => ({
        cards: [
          {
            id: "mem-1",
            number: "MBR-0007",
            petId: "pet1",
            planName: "Paket VIP",
            status: "active",
            benefits: [
              {
                id: "ben-1",
                label: "Gratis Grooming Lengkap",
                kind: "free_item",
                scope: {
                  target: "service",
                  serviceIds: [],
                  productIds: [],
                  categoryIds: [],
                  serviceKinds: [],
                },
                quota: { total: null, perPeriod: null, period: null },
                usedTotal: 0,
                usedThisPeriod: 0,
                remainingTotal: null,
                remainingThisPeriod: null,
                nextAvailableAt: null,
                periodLabel: null,
                available: true,
                reason: null,
              },
            ],
          },
        ],
        lines: input.lines.map((line) => ({
          ref: line.ref,
          petId: line.petId,
          candidates: [
            {
              membershipId: "mem-1",
              membershipNumber: "MBR-0007",
              planName: "Paket VIP",
              benefitId: "ben-1",
              benefitLabel: "Gratis Grooming Lengkap",
              kind: "free_item",
              // The whole Rp 150.000 line, same as "Grooming"'s price.
              discount: "150000.0000",
            },
          ],
          recommended: null,
        })),
      })) as never,
    );
  }

  it("dies on the row once a benefit takes it to nought", async () => {
    primeFullBenefit();
    render(<InvoiceCreateForm />);
    await fillService();
    await userEvent.click(await screen.findByRole("button", { name: "Pakai" }));

    await waitFor(() => {
      expect(screen.getByLabelText("Jenis diskon Grooming")).toBeDisabled();
      expect(screen.getByLabelText("Diskon Grooming")).toBeDisabled();
    });
  });

  /*
    THE EXCEPTION THAT MAKES THIS SAFE: a row at nought because SOMEBODY TYPED
    100% must stay editable — otherwise a discount just entered could never be
    taken back off.
  */
  it("stays alive when the row is at nought from its own typed discount", async () => {
    jest
      .spyOn(membershipService, "quote")
      .mockResolvedValue({ cards: [], lines: [] } as never);

    render(<InvoiceCreateForm />);
    await fillService();

    await userEvent.type(screen.getByLabelText("Diskon Grooming"), "100");

    expect(screen.getByLabelText("Diskon Grooming")).toBeEnabled();
    expect(screen.getByLabelText("Jenis diskon Grooming")).toBeEnabled();
  });

  it("dies on Diskon faktur once the whole bill is already at nought", async () => {
    primeFullBenefit();
    render(<InvoiceCreateForm />);
    await fillService();
    await userEvent.click(await screen.findByRole("button", { name: "Pakai" }));

    await waitFor(() => {
      expect(screen.getByLabelText("Jenis diskon faktur")).toBeDisabled();
      expect(screen.getByLabelText("Diskon faktur")).toBeDisabled();
    });
  });

  it("stays alive on Diskon faktur when it is itself what emptied the bill", async () => {
    jest
      .spyOn(membershipService, "quote")
      .mockResolvedValue({ cards: [], lines: [] } as never);

    render(<InvoiceCreateForm />);
    await fillService();

    await userEvent.type(screen.getByLabelText("Diskon faktur"), "100");

    expect(screen.getByLabelText("Diskon faktur")).toBeEnabled();
    expect(screen.getByLabelText("Jenis diskon faktur")).toBeEnabled();
  });
});

/**
 * "+ TAMBAH BIAYA LAIN" ABOVE BENEFIT MEMBERSHIP (1 October 2026, on request).
 *
 * It used to sit under the section — the thing that ADDS to the bill below the
 * thing that TAKES OFF it, in the one place on the form read as "what's left
 * after everything above".
 */
describe("where Biaya lain sits", () => {
  it("comes before Benefit membership in the recap", async () => {
    jest.spyOn(membershipService, "quote").mockResolvedValue({
      cards: [
        {
          id: "mem-1",
          number: "MBR-0007",
          petId: "pet1",
          planName: "Paket VIP",
          status: "active",
          benefits: [
            {
              id: "ben-1",
              label: "Gratis Grooming Lengkap",
              kind: "free_item",
              scope: {
                target: "service",
                serviceIds: [],
                productIds: [],
                categoryIds: [],
                serviceKinds: [],
              },
              quota: { total: null, perPeriod: null, period: null },
              usedTotal: 0,
              usedThisPeriod: 0,
              remainingTotal: null,
              remainingThisPeriod: null,
              nextAvailableAt: null,
              periodLabel: null,
              available: true,
              reason: null,
            },
          ],
        },
      ],
      lines: [],
    } as never);

    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await addItem(/Grooming/, "Jasa");
    await pick(/^Hewan untuk Grooming$/i, /Miko/);

    const addChargeButton = await screen.findByRole("button", {
      name: "+ Tambah biaya lain",
    });
    const benefitHeading = await screen.findByRole("heading", {
      name: "Benefit membership",
    });

    expect(
      addChargeButton.compareDocumentPosition(benefitHeading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

/*
  A PULLED BOOKING'S JATAH (5 December 2026, "samain kayak kasir"). A booking
  line is quoted like a typed row — with its `bookingId`, so the server pins
  the booking's plan — and gets the till's Potongan select, "sesuai booking",
  a total that already counts the card, and the pick sent beside the ids.
*/
describe("a pulled booking's membership benefit", () => {
  const jatah = {
    membershipId: "mem-1",
    membershipNumber: "MBR-0007",
    planName: "Paket VIP",
    benefitId: "ben-1",
    benefitLabel: "Jatah Grooming",
    label: "Jatah Grooming 1/3",
    kind: "quota",
    optionId: null,
    discount: "150000.0000",
  };

  beforeEach(() => {
    jest.spyOn(bookingService, "bridge").mockResolvedValue([
      {
        _id: "bk1",
        bookingNumber: "BK-260828-001",
        petId: "pet1",
        petName: "Miko",
        service: {
          serviceId: "svc1",
          name: "Grooming",
          price: "150000.0000",
          addons: [],
        },
        groomerName: "Rina",
      },
    ] as never);

    jest.spyOn(membershipService, "quote").mockImplementation((async (input: {
      lines: Array<{ ref: string | null; petId: string | null; bookingId?: string | null }>;
    }) => ({
      cards: [],
      lines: input.lines.map((line) => ({
        ref: line.ref,
        petId: line.petId,
        candidates: line.bookingId ? [jatah] : [],
        recommended: line.bookingId ? jatah : null,
        unavailable: [],
        bookingId: line.bookingId ?? null,
        fromBooking: Boolean(line.bookingId),
        plannedBenefit: line.bookingId
          ? { membershipId: "mem-1", benefitId: "ben-1", optionId: null }
          : null,
      })),
    })) as never);
  });

  async function pullBooking() {
    render(<InvoiceCreateForm />);
    await pick(/^Pelanggan$/i, /Bu Sari/);
    await pick(/^Cabang$/i, /Cabang Pusat/);
    await userEvent.click(await screen.findByRole("checkbox"));
  }

  it("asks the quote about the booking line, with its booking", async () => {
    await pullBooking();

    await waitFor(() =>
      expect(membershipService.quote).toHaveBeenCalledWith(
        expect.objectContaining({
          lines: [expect.objectContaining({ refId: "svc1", petId: "pet1", bookingId: "bk1" })],
        }),
      ),
    );
  });

  it("puts the booking's jatah on the row, says so, and counts it in the total", async () => {
    await pullBooking();

    expect(
      await screen.findByRole("combobox", { name: /Potongan untuk Grooming/ }),
    ).toHaveTextContent("Jatah Grooming 1/3");
    expect(screen.getByText("sesuai booking")).toBeInTheDocument();

    const totalRow = screen.getByText(/^Total tagihan$/i).closest("div")!;
    await waitFor(() => expect(within(totalRow).getByText("Rp 0")).toBeInTheDocument());
  });

  it("sends the pick beside the booking ids", async () => {
    await pullBooking();
    await screen.findByText("sesuai booking");

    await submit();

    await waitFor(() => expect(customerInvoiceService.create).toHaveBeenCalled());
    expect(sent().bookingLinePicks).toEqual([
      {
        bookingId: "bk1",
        serviceId: "svc1",
        benefit: { membershipId: "mem-1", benefitId: "ben-1" },
      },
    ]);
  });
});
