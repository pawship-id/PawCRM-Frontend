import { MovementBadge } from "@/features/inventory/components/MovementBadge";
import type { MovementType } from "@/types/inventory";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithAuth } from "./helpers/renderWithAuth";
import { StockCardScreen } from "@/features/inventory";
import { productService } from "@/services/product.service";
import { warehouseService } from "@/services/warehouse.service";
import { stockMovementService } from "@/services/stockMovement.service";
import { productBatchService } from "@/services/productBatch.service";
import { ApiError } from "@/services/api-error";
import { csvToXlsx, saveBlob } from "@/utils/xlsx";
import type { PageResult, Warehouse } from "@/types/api";
import type {
  Product,
  ProductBatch,
  StockMovement,
  StockMovementPage,
} from "@/types/inventory";

/**
 * The workbook writer, mocked. This screen owns the hand-off to it, not the
 * file it produces — that belongs to `xlsx.test.ts`, and loading the real
 * 500 KB SheetJS build in every suite that merely offers an export button is
 * what made the parallel run start timing out in unrelated places.
 */
jest.mock("@/utils/xlsx", () => ({
  csvToXlsx: jest.fn(async () => new Blob(["workbook"])),
  saveBlob: jest.fn(),
}));

/**
 * The stock card, against mocked services.
 *
 * WHAT THESE TESTS ARE FOR. The screen now renders what the API computes rather
 * than deriving it, so the cases that matter are the seams where a value could
 * be dropped or quietly recomputed:
 *
 *  1. the balance, the lot code and the author come STRAIGHT from the row —
 *     nothing here may reintroduce a client-side derivation;
 *  2. the period tiles come from a SEPARATE request, and must not be summed
 *     from the page;
 *  3. the lot tab is a different permission from the ledger;
 *  4. the export obeys the filters and surfaces its own failure.
 *
 * The Radix selects are deliberately not driven — jsdom cannot do their pointer
 * protocol, and what they set is filter state that goes straight to the query.
 */
const WAREHOUSE = "wh1";
/** A second shelf, so "which warehouse did it pick" is a real question. */
const OTHER_WAREHOUSE = "wh2";
const PRODUCT = "p1";

function product(overrides: Partial<Product> = {}): Product {
  return {
    _id: PRODUCT,
    isConsignment: false,
    isPreorder: false,
    sku: "RC-3KG",
    name: "Royal Canin Adult 3kg",
    productType: "standalone",
    parentId: null,
    variantAxes: [],
    variantAttributes: null,
    bundleConfig: null,
    barcode: null,
    minStock: 5,
    hasExpiry: true,
    categoryId: "c1",
    unit: "sak",
    sellPrice: "250000.0000",
    hppAvg: "200000.0000",
    isActive: true,
    deletedAt: null,
    stockByWarehouse: [{ warehouseId: WAREHOUSE, qty: "100.0000" }],
    ...overrides,
  };
}

function warehouse(
  id: string = WAREHOUSE,
  name = "Gudang Pusat",
): Warehouse {
  return {
    _id: id,
    tenantId: "t1",
    name,
    defaultBranchId: null,
    address: null,
    location: { lat: null, lng: null, source: "manual" },
    picName: null,
    picPhone: null,
    isActive: true,
    isDefault: true,
    deletedAt: null,
    createdAt: "",
    updatedAt: "",
  };
}

function movement(overrides: Partial<StockMovement> = {}): StockMovement {
  return {
    _id: "m1",
    tenantId: "t1",
    warehouseId: WAREHOUSE,
    branchId: null,
    productId: PRODUCT,
    movementType: "receipt",
    qty: "10.0000",
    hppAtTime: "200000.0000",
    batchId: null,
    destinationWarehouseId: null,
    bundleSourceId: null,
    reference: { type: "goods_receipt", id: "gr1" },
    createdBy: null,
    notes: null,
    lineNotes: null,
    createdAt: "2026-08-01T02:00:00.000Z",
    updatedAt: "2026-08-01T02:00:00.000Z",
    balanceAfter: "100.0000",
    batchCode: null,
    supplierBatchCode: null,
    batchExpiryDate: null,
    createdByName: null,
    warehouseName: "Gudang Pusat",
    destinationWarehouseName: null,
    productName: null,
    productSku: null,
    productUnit: null,
    // Null for a goods receipt: that collection does not exist in the backend
    // yet, so there is no number to resolve. Only opname rows carry one.
    referenceNo: null,
    ...overrides,
  };
}

function batch(overrides: Partial<ProductBatch> = {}): ProductBatch {
  return {
    _id: "b1",
    tenantId: "t1",
    warehouseId: WAREHOUSE,
    productId: PRODUCT,
    receiptId: null,
    batchCode: "RC-B26-0455",
    supplierBatchCode: null,
    expiryDate: "2026-12-31T00:00:00.000Z",
    initialQty: "100.0000",
    qtyRemaining: "100.0000",
    costPerUnit: "200000.0000",
    isConsignment: false,
    createdBy: null,
    createdAt: "",
    updatedAt: "",
    productName: "Royal Canin Adult 3kg",
    productSku: "RC-3KG",
    productUnit: "sak",
    productSellPrice: null,
    warehouseName: "Gudang Pusat",
    ...overrides,
  };
}

function ledgerPage(
  items: StockMovement[],
  overrides: Partial<StockMovementPage> = {},
): StockMovementPage {
  return {
    items,
    pagination: { page: 1, limit: 50, total: items.length, totalPages: 1 },
    openingBalance: null,
    ...overrides,
  };
}

function batchPage(items: ProductBatch[]): PageResult<ProductBatch> {
  return {
    items,
    pagination: { page: 1, limit: 100, total: items.length, totalPages: 1 },
  };
}

/**
 * The four calls the screen makes on mount, all resolving.
 *
 * `productService.list` is spied even though nothing here calls it any more —
 * that is the point. The picker it used to fill paged the whole catalogue on
 * mount, and the assertion that it stays untouched is what pins the change.
 */
function mockHappyPath(
  movements: StockMovement[],
  batches: ProductBatch[],
  page: Partial<StockMovementPage> = {},
) {
  jest
    .spyOn(warehouseService, "list")
    .mockResolvedValue(
      {
        items: [warehouse(), warehouse(OTHER_WAREHOUSE, "Gudang Cabang")],
        pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
      } as never,
    );
  jest.spyOn(productService, "list").mockResolvedValue({
    items: [product()],
    pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
  } as never);
  jest.spyOn(productService, "getById").mockResolvedValue(product());
  jest
    .spyOn(stockMovementService, "list")
    .mockResolvedValue(ledgerPage(movements, page));
  jest.spyOn(stockMovementService, "summary").mockResolvedValue({
    totalIn: "30.0000",
    totalOut: "-12.0000",
    net: "18.0000",
    movementCount: 7,
  });
  jest
    .spyOn(productBatchService, "list")
    .mockResolvedValue(batchPage(batches));
}

afterEach(() => jest.restoreAllMocks());

/**
 * The table once its first answer has landed. `DataTable` renders its header
 * from the first frame — with a spinner row while nothing has arrived — so the
 * table merely EXISTING no longer means the rows are in.
 */
async function findLoadedTable() {
  return waitFor(() => {
    expect(screen.queryByText(/^Memuat/)).not.toBeInTheDocument();
    return screen.getByRole("table");
  });
}

describe("StockCardScreen", () => {
  /**
   * The pair arrives from the route now: the product as a segment, the
   * warehouse as `?warehouseId=` read by the page and handed down.
   */
  describe("the pair it reads", () => {
    /**
     * The ids here are deliberately NOT the fixtures' warehouse. That is what
     * the default-selection effect picks, so passing it would pass whether or
     * not the prop is read at all — the test would prove nothing and look like
     * it proved everything.
     */
    it("opens on the pair the props name, not on the first warehouse", async () => {
      mockHappyPath([movement()], []);

      renderWithAuth(<StockCardScreen productId="p9" warehouseId="wh9" />);

      await waitFor(() =>
        expect(stockMovementService.list).toHaveBeenCalledWith(
          expect.objectContaining({ productId: "p9", warehouseId: "wh9" }),
        ),
      );
    });

    /**
     * A link may name only the product: the index does exactly that from its
     * "semua gudang" view, where the row's figure is a total no card can show.
     *
     * IT OPENS ON THE LARGEST HOLDING, not on the first warehouse in the list —
     * the closest single answer to the total that was clicked. The fixture's
     * second warehouse deliberately holds more, so picking the first would pass
     * on a screen that had ignored the stock entirely.
     */
    it("opens on the largest holding when no warehouse is named", async () => {
      mockHappyPath([movement()], []);
      jest.spyOn(productService, "getById").mockResolvedValue(
        product({
          stockByWarehouse: [
            { warehouseId: WAREHOUSE, qty: "4.0000" },
            { warehouseId: OTHER_WAREHOUSE, qty: "40.0000" },
          ],
        }),
      );

      renderWithAuth(<StockCardScreen productId={PRODUCT} />);

      await waitFor(() =>
        expect(stockMovementService.list).toHaveBeenCalledWith(
          expect.objectContaining({
            warehouseId: OTHER_WAREHOUSE,
            productId: PRODUCT,
          }),
        ),
      );
    });

    // With nothing to go on — the product unreadable, `products:read` being its
    // own grant — some shelf's ledger beats a screen that never loads.
    it("falls back to the first warehouse when the product cannot be read", async () => {
      mockHappyPath([movement()], []);
      jest
        .spyOn(productService, "getById")
        .mockRejectedValue(new ApiError("Tidak boleh baca produk.", 403));

      renderWithAuth(<StockCardScreen productId={PRODUCT} />);

      await waitFor(() =>
        expect(stockMovementService.list).toHaveBeenCalledWith(
          expect.objectContaining({
            warehouseId: WAREHOUSE,
            productId: PRODUCT,
          }),
        ),
      );
    });

    /**
     * THE WHOLE POINT OF THE SPLIT, as one assertion. This screen used to page
     * the catalogue on mount to fill a product dropdown — five requests, capped
     * at 500 products. The product is a route segment now, so the catalogue is
     * never read here at all.
     */
    it("never pages the catalogue", async () => {
      mockHappyPath([movement()], []);

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

      await waitFor(() => expect(stockMovementService.list).toHaveBeenCalled());
      expect(productService.list).not.toHaveBeenCalled();
    });
  });

  it("renders the balance the API computed, without recomputing it", async () => {
    mockHappyPath(
      [
        movement({ _id: "newest", qty: "10.0000", balanceAfter: "100.0000" }),
        movement({
          _id: "older",
          qty: "-5.0000",
          movementType: "pos_sale",
          balanceAfter: "90.0000",
        }),
      ],
      [],
    );

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    await findLoadedTable();
    const rows = screen.getAllByRole("row");
    // rows[0] is the header. Each figure is the server's, attached to its own
    // row — not derived from an on-hand quantity fetched elsewhere.
    expect(within(rows[1]).getByText(/^100/)).toBeInTheDocument();
    expect(within(rows[2]).getByText(/^90/)).toBeInTheDocument();
  });

  it("shows what open pesanan hold on this shelf, and what is left", async () => {
    mockHappyPath([movement()], []);
    jest.spyOn(productService, "getById").mockResolvedValue(
      product({
        stockByWarehouse: [
          { warehouseId: WAREHOUSE, qty: "100.0000", reserved: "30.0000", available: "70.0000" },
        ],
      }),
    );

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    expect(await screen.findByText("Dipesan pelanggan")).toBeInTheDocument();
    expect(await screen.findByText(/^30 sak$/)).toBeInTheDocument();
    expect(screen.getByText(/^tersedia 70$/)).toBeInTheDocument();
  });

  it("warns when pesanan hold more than the shelf", async () => {
    mockHappyPath([movement()], []);
    jest.spyOn(productService, "getById").mockResolvedValue(
      product({
        stockByWarehouse: [
          { warehouseId: WAREHOUSE, qty: "2.0000", reserved: "5.0000", available: "-3.0000" },
        ],
      }),
    );

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    expect(await screen.findByText(/kurang untuk pesanan/)).toBeInTheDocument();
  });

  it("reads dipesan 0 on a shelf nobody ordered from", async () => {
    mockHappyPath([movement()], []);

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    expect(await screen.findByText(/^0 sak$/)).toBeInTheDocument();
    expect(screen.getByText(/^tersedia 100$/)).toBeInTheDocument();
  });

  it("keeps the balance under a filter that hides newer rows", async () => {
    // The old client-side anchor could not survive this and blanked the column.
    mockHappyPath(
      [movement({ movementType: "pos_sale", balanceAfter: "88.0000" })],
      [],
    );

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    expect(await screen.findByText(/^88/)).toBeInTheDocument();
  });

  it("shows the lot code and the author the row carries", async () => {
    mockHappyPath(
      [
        movement({
          batchId: "b1",
          batchCode: "RC-B26-0455",
          createdByName: "Budi Santoso",
        }),
      ],
      [],
    );

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    // Both used to be impossible: the lot code was joined from the batch tab's
    // data, and there was no author column at all.
    expect(await screen.findByText("RC-B26-0455")).toBeInTheDocument();
    expect(screen.getByText("Budi Santoso")).toBeInTheDocument();
  });

  it("names the document a row points at, and falls back to its type", async () => {
    mockHappyPath(
      [
        movement({
          _id: "from-opname",
          movementType: "opname_diff",
          reference: { type: "stock_opname", id: "o1" },
          referenceNo: "OPN-2026-0007",
        }),
        movement({ _id: "by-hand", reference: { type: "manual_adjustment", id: null } }),
      ],
      [],
    );

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    // The sheet's own number, so a reader can look the count up. The type stays
    // beside it — the number alone does not say what kind of document it is.
    expect(await screen.findByText("OPN-2026-0007")).toBeInTheDocument();
    expect(screen.getByText("Stok opname")).toBeInTheDocument();
    // Nothing to name, so the type is all there is — never the raw ObjectId.
    expect(screen.getByText("Penyesuaian manual")).toBeInTheDocument();
  });

  it("attributes an unauthored movement to the system, not to nobody", async () => {
    mockHappyPath([movement({ createdByName: null })], []);

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    // Null is the API's answer for a row a background process posted — a POS
    // sync, an opname's own difference rows.
    expect(await screen.findByText("sistem")).toBeInTheDocument();
  });

  it("reads the ledger for the selected product and warehouse, never the whole tenant", async () => {
    mockHappyPath([movement()], []);

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    await waitFor(() =>
      expect(stockMovementService.list).toHaveBeenCalledWith(
        expect.objectContaining({
          page: 1,
          productId: PRODUCT,
          warehouseId: WAREHOUSE,
        }),
      ),
    );
  });

  /**
   * The controls moved into one panel, the products page's shape. These pin the
   * two things that shape can get wrong — a field that queries while it is
   * being composed, and a badge that stops being worth reading once the
   * triggers are hidden — plus the ordering, which LEFT the panel for the
   * column headers (19 October 2026) and must not come back through Reset.
   */
  describe("the filter panel", () => {
    /** Opens the one filter panel and returns it. */
    async function openFilters(user: ReturnType<typeof userEvent.setup>) {
      await user.click(screen.getByRole("button", { name: "Filter" }));
      return screen.findByRole("dialog");
    }

    it("puts the type and the date range behind one button", async () => {
      const user = userEvent.setup();
      mockHappyPath([movement()], []);

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();

      expect(
        screen.queryByRole("button", { name: "Tipe pergerakan" }),
      ).not.toBeInTheDocument();

      const panel = await openFilters(user);
      expect(
        within(panel).getByRole("button", { name: "Tipe pergerakan" }),
      ).toBeInTheDocument();
      // The range renders as a FIELD here — two plain inputs, no popover with a
      // second Terapkan inside the panel's own.
      expect(
        within(panel).getByLabelText("Tanggal dari"),
      ).toBeInTheDocument();
    });

    it("holds the type as a draft until Terapkan", async () => {
      const user = userEvent.setup();
      mockHappyPath([movement()], []);

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();
      const calls = jest.mocked(stockMovementService.list).mock.calls.length;

      const panel = await openFilters(user);
      await user.click(
        within(panel).getByRole("button", { name: "Tipe pergerakan" }),
      );
      await user.click(screen.getByRole("option", { name: "Penyesuaian" }));

      // Composing a query does not query — the whole reason for a panel.
      expect(
        jest.mocked(stockMovementService.list).mock.calls,
      ).toHaveLength(calls);

      await user.click(within(panel).getByRole("button", { name: "Terapkan" }));

      await waitFor(() =>
        expect(stockMovementService.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ movementType: "adjustment" }),
        ),
      );
    });

    it("has no Urutkan — the ledger sorts from its headers", async () => {
      const user = userEvent.setup();
      mockHappyPath([movement()], []);

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();

      const panel = await openFilters(user);
      expect(
        within(panel).queryByRole("button", { name: "Urutkan" }),
      ).not.toBeInTheDocument();
    });

    it("leaves a header-chosen order alone on Reset", async () => {
      const user = userEvent.setup();
      mockHappyPath([movement()], []);

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();

      await user.click(screen.getByRole("button", { name: "Kode batch internal" }));
      await waitFor(() =>
        expect(stockMovementService.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ sort: "batchAsc" }),
        ),
      );

      // Narrow, then Reset: the filter clears, the ordering stays — a button in
      // a filter panel must not re-sort a table ordered from its headers.
      let panel = await openFilters(user);
      await user.click(
        within(panel).getByRole("button", { name: "Tipe pergerakan" }),
      );
      await user.click(screen.getByRole("option", { name: "Penyesuaian" }));
      await user.click(within(panel).getByRole("button", { name: "Terapkan" }));
      await waitFor(() =>
        expect(stockMovementService.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ movementType: "adjustment", sort: "batchAsc" }),
        ),
      );

      panel = await openFilters(user);
      await user.click(within(panel).getByRole("button", { name: "Reset" }));
      await waitFor(() =>
        expect(stockMovementService.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ movementType: undefined, sort: "batchAsc" }),
        ),
      );
    });
  });

  /**
   * Header sorting (BO, 19 October 2026). Every click is an API ordering the
   * server pages through — the ledger is paged, so nothing is re-sorted here.
   */
  describe("sorting from the headers", () => {
    it("opens newest-first, marked on the Waktu header", async () => {
      mockHappyPath([movement()], []);

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();

      // Stated rather than omitted: every page of a walk has to agree.
      expect(stockMovementService.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: "newest" }),
      );
      expect(
        screen.getByRole("columnheader", { name: "Waktu" }),
      ).toHaveAttribute("aria-sort", "descending");
    });

    it.each([
      ["Waktu", "oldest"],
      ["Kode batch internal", "batchAsc"],
      ["Saldo", "balanceDesc"],
      ["HPP saat itu", "hppDesc"],
    ])("asks the server for %s → %s", async (header, sort) => {
      const user = userEvent.setup();
      mockHappyPath([movement()], []);

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();

      await user.click(screen.getByRole("button", { name: header }));

      await waitFor(() =>
        expect(stockMovementService.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ sort, page: 1 }),
        ),
      );
    });

    it("flips a column on the second click", async () => {
      const user = userEvent.setup();
      mockHappyPath([movement()], []);

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();

      await user.click(screen.getByRole("button", { name: "Saldo" }));
      await findLoadedTable();
      await user.click(screen.getByRole("button", { name: "Saldo" }));

      await waitFor(() =>
        expect(stockMovementService.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ sort: "balanceAsc" }),
        ),
      );
    });

    it("never offers Referensi, Tipe, Masuk / keluar or Diinput oleh as a sort", async () => {
      mockHappyPath([movement()], []);

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();

      // Referensi: its label spans several documents. The other three: BO's
      // call (19 October 2026).
      for (const name of ["Referensi", "Tipe", "Masuk / keluar", "Diinput oleh"]) {
        expect(
          screen.getByRole("columnheader", { name }),
        ).not.toHaveAttribute("aria-sort");
        expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
      }
    });

    it("keeps the sort out of the Filter badge", async () => {
      const user = userEvent.setup();
      mockHappyPath([movement()], []);

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();

      await user.click(screen.getByRole("button", { name: "Saldo" }));
      await findLoadedTable();

      expect(screen.getByRole("button", { name: "Filter" })).toHaveTextContent(
        /^Filter$/,
      );
    });

    /**
     * "Saldo awal plus every row equals the last balance" holds only for rows
     * in time order, so the footer exists for the two chronological sorts only
     * — hidden even if a figure arrived, so a re-sort never leaves the last
     * page's opening balance under rows it no longer describes.
     */
    it("hides the opening balance when the whole card fits one page", async () => {
      mockHappyPath([movement()], [], { openingBalance: "0.0000" });

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();

      expect(screen.queryByText(/^Saldo sebelum baris/)).not.toBeInTheDocument();
    });

    it("shows the opening balance for the chronological orders only", async () => {
      const user = userEvent.setup();
      mockHappyPath([movement()], [], {
        openingBalance: "90.0000",
        pagination: { page: 1, limit: 50, total: 120, totalPages: 3 },
      });

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();

      expect(
        screen.getByText("Saldo sebelum baris terakhir di halaman ini"),
      ).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Waktu" }));
      await findLoadedTable();
      // Oldest-first: the page's oldest row is now its FIRST.
      expect(
        screen.getByText("Saldo sebelum baris pertama di halaman ini"),
      ).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "HPP saat itu" }));
      await findLoadedTable();
      expect(screen.queryByText(/^Saldo sebelum baris/)).not.toBeInTheDocument();
    });

    it("dims the rows on screen during a re-sort instead of blanking the table", async () => {
      const user = userEvent.setup();
      mockHappyPath([movement({ createdByName: "Budi Santoso" })], []);

      renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
      await findLoadedTable();

      // The next page never answers, so the screen is caught mid-reload.
      jest
        .mocked(stockMovementService.list)
        .mockReturnValue(new Promise(() => {}));
      await user.click(screen.getByRole("button", { name: "Saldo" }));

      expect(screen.getByText("Budi Santoso")).toBeInTheDocument();
      expect(screen.queryByText("Memuat kartu stok…")).not.toBeInTheDocument();
    });
  });

  it("searches the ledger by note and lot code, debounced into the query", async () => {
    const user = userEvent.setup();
    mockHappyPath([movement()], []);

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
    await findLoadedTable();

    await user.type(screen.getByLabelText("Cari pergerakan"), "B26");

    await waitFor(() =>
      expect(stockMovementService.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "B26" }),
      ),
    );
  });

  it("narrows the lot tab with the same box, since lot codes are its content", async () => {
    const user = userEvent.setup();
    mockHappyPath([movement()], []);

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
    await findLoadedTable();

    await user.type(screen.getByLabelText("Cari pergerakan"), "B26");

    // One box, two endpoints. Leaving this one out made the search look broken
    // on the one tab where lot codes are the whole content.
    await waitFor(() =>
      expect(productBatchService.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "B26" }),
      ),
    );
  });

  it("says why the lot tab is empty when the search only matched a note", async () => {
    const user = userEvent.setup();
    // The ledger matches a note; the lot endpoint matches the CODE only, so it
    // truthfully returns nothing.
    mockHappyPath([movement()], []);

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
    await findLoadedTable();

    await user.type(screen.getByLabelText("Cari pergerakan"), "rusak");
    await user.click(await screen.findByRole("button", { name: /Batch \/ FEFO/ }));

    // Without naming the search this reads as "this product has no lots" — a
    // different and alarming claim.
    expect(
      await screen.findByText(/Tidak ada batch dengan kode "rusak"/),
    ).toBeInTheDocument();
  });

  it("offers no Muat ulang — a read nobody else can write to does not go stale", async () => {
    mockHappyPath([movement()], []);

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
    await findLoadedTable();

    expect(
      screen.queryByRole("button", { name: /muat ulang/i }),
    ).not.toBeInTheDocument();
  });

  it("takes the period tiles from the summary endpoint, not from the page", async () => {
    mockHappyPath([movement()], []);

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    // 30 in and 12 out across 7 movements, while the page holds one row of 10.
    // Summing the page would report the page, which grows as the user pages.
    expect(await screen.findByText("+30")).toBeInTheDocument();
    expect(screen.getByText("−12")).toBeInTheDocument();
    expect(screen.getByText(/7 pergerakan/)).toBeInTheDocument();
  });

  it("pages by jumping, and asks the server for the page it jumped to", async () => {
    mockHappyPath([movement()], [], {
      pagination: { page: 1, limit: 50, total: 120, totalPages: 3 },
    });

    const user = userEvent.setup();
    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    await user.click(await screen.findByRole("button", { name: "Halaman 3" }));

    // Page-jumping was impossible while the balance was reconstructed by walking
    // backwards from the newest row.
    await waitFor(() =>
      expect(stockMovementService.list).toHaveBeenCalledWith(
        expect.objectContaining({ page: 3 }),
      ),
    );
  });

  /**
   * The server still streams CSV; the BUTTON now saves a typed `.xlsx`. A CSV
   * carries no types, so every quantity and date in it is text the recipient's
   * Excel re-guesses on open, differently depending on their locale.
   *
   * `@/utils/xlsx` is MOCKED, and deliberately: what this screen owns is the
   * hand-off — the right filters out, the server's CSV in, the right column
   * types along with it. Whether that produces a valid workbook is
   * `xlsx.test.ts`'s job, and loading the real 500 KB writer in every suite that
   * merely offers an export button is what made the parallel run start timing
   * out elsewhere.
   */
  it("exports the filters, and hands the server's CSV to the workbook writer", async () => {
    mockHappyPath([movement()], []);

    const csv = "Waktu,Tipe,Saldo\r\n2026-08-14T00:00:00.000Z,adjustment,12\r\n";
    // jsdom's Blob implements no `text()`, which browsers have had since 2019.
    // Polyfilled on the instance rather than worked around in the component.
    const blob = Object.assign(new Blob([csv], { type: "text/csv" }), {
      text: () => Promise.resolve(csv),
    }) as Blob;

    const exportCall = jest
      .spyOn(stockMovementService, "export")
      .mockResolvedValue({ blob, filename: "kartu-stok.csv" });

    const user = userEvent.setup();
    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    await user.click(
      await screen.findByRole("button", { name: /Export \.xlsx/ }),
    );

    await waitFor(() =>
      expect(exportCall).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: PRODUCT,
          warehouseId: WAREHOUSE,
        }),
      ),
    );

    // The CSV the server sent, plus the types that turn its numeric columns into
    // numbers the recipient can sum.
    await waitFor(() => expect(csvToXlsx).toHaveBeenCalled());
    expect(csvToXlsx).toHaveBeenCalledWith(
      csv,
      expect.objectContaining({
        types: expect.objectContaining({ Saldo: "number" }),
      }),
    );
    expect(saveBlob).toHaveBeenCalledWith(expect.anything(), "kartu-stok.xlsx");
  });

  it("surfaces an export failure instead of saving an error as a file", async () => {
    mockHappyPath([movement()], []);
    jest
      .spyOn(stockMovementService, "export")
      .mockRejectedValue(new ApiError("Forbidden", 403));

    const user = userEvent.setup();
    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    await user.click(
      await screen.findByRole("button", { name: /Export \.xlsx/ }),
    );

    // A plain anchor to the endpoint would have downloaded a file containing
    // {"success":false}, which is the worst possible outcome.
    expect(await screen.findByText("Forbidden")).toBeInTheDocument();
  });

  it("switches to the lot tab and numbers the live lots in FEFO order", async () => {
    mockHappyPath([], [batch({ _id: "b1", batchCode: "RC-B26-0455" })]);

    const user = userEvent.setup();
    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    await user.click(
      await screen.findByRole("button", { name: /Batch \/ FEFO/ }),
    );

    const table = await findLoadedTable();
    expect(within(table).getByText("Urutan FEFO")).toBeInTheDocument();
    expect(within(table).getByText("RC-B26-0455")).toBeInTheDocument();
  });

  it("hides the lot tab from a role without productBatches:read", async () => {
    mockHappyPath([movement()], []);

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />, {
      isSuperAdmin: false,
      permissions: [
        { feature: "stockMovements", actions: ["read"] },
        { feature: "products", actions: ["read"] },
        { feature: "warehouses", actions: ["read"] },
      ],
    });

    await findLoadedTable();
    expect(
      screen.queryByRole("button", { name: /Batch \/ FEFO/ }),
    ).not.toBeInTheDocument();
    // And it must not have asked for the data either.
    expect(productBatchService.list).not.toHaveBeenCalled();
  });

  it("surfaces a ledger failure rather than rendering an empty card", async () => {
    mockHappyPath([], []);
    jest
      .spyOn(stockMovementService, "list")
      .mockRejectedValue(new ApiError("Forbidden", 403));

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    // An empty table would read as "nothing ever moved here", which is a very
    // different statement from "you may not look".
    expect(await screen.findByText("Forbidden")).toBeInTheDocument();
  });

  // The ledger's notes under the table and beside Export are gone (BO, 19
  // October 2026); the card says nothing it does not need to.
  it("shows no note under the ledger or beside Export", async () => {
    mockHappyPath([movement()], []);

    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);
    await findLoadedTable();

    expect(screen.queryByText(/tidak bisa diubah/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Export mengikuti filter/)).not.toBeInTheDocument();
  });
});

/**
 * Every movement type the ledger can return must render.
 *
 * The bug these were written for: `pos_void` was added to the backend enum in
 * Fase 8 and never taught to the frontend, so `MovementBadge` destructured
 * `undefined` and the stock card CRASHED the moment a voided sale appeared on
 * it. `tsc` could not catch it — the union was missing the value too, so the
 * label Record was complete for the union it knew about, and the gap only
 * existed between the two codebases.
 */
/**
 * A row of either list opens its detail — the movement with its cabang, lot, expiry and document, the lot with
 * its stock and value. Read from what the screen already loaded, so nothing here asks the API for more.
 */
describe("StockCardScreen — the detail of a row", () => {
  const EXPIRY = "2028-09-15T00:00:00.000Z";

  it("opens a movement with its lot, expiry and the document it belongs to", async () => {
    mockHappyPath(
      [
        movement({
          _id: "m9",
          movementType: "opening_balance",
          qty: "8.0000",
          balanceAfter: "8.0000",
          hppAtTime: "5000.0000",
          batchId: "b1",
          batchCode: "RC-B26-0455",
          supplierBatchCode: "NATURAL:15/09/2028",
          batchExpiryDate: EXPIRY,
          reference: { type: "opening_balance", id: "ob1" },
          createdByName: "Budi Santoso",
          lineNotes: "Estimasi",
        }),
      ],
      [batch({ _id: "b1", batchCode: "RC-B26-0455", supplierBatchCode: "NATURAL:15/09/2028", expiryDate: EXPIRY })],
    );

    const user = userEvent.setup();
    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    const row = (await screen.findByText("Budi Santoso")).closest("tr") as HTMLElement;
    await user.click(row);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Detail pergerakan stok")).toBeInTheDocument();
    expect(within(dialog).getByText("NATURAL:15/09/2028")).toBeInTheDocument();
    // 8 × 5.000: shown as an aid, from the HPP the row carries.
    expect(within(dialog).getByText("Rp 40.000")).toBeInTheDocument();
    expect(within(dialog).getByText("Estimasi")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Buka dokumen" })).toHaveAttribute(
      "href",
      "/dashboard/inventory/opening-stock/ob1",
    );
    expect(within(dialog).getByText(/15 September 2028/)).toBeInTheDocument();
  });

  it("opens from the keyboard too", async () => {
    mockHappyPath([movement({ createdByName: "Budi Santoso" })], []);

    const user = userEvent.setup();
    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    const row = (await screen.findByText("Budi Santoso")).closest("tr") as HTMLElement;
    row.focus();
    await user.keyboard("{Enter}");

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("opens a lot, and offers its own history", async () => {
    mockHappyPath(
      [],
      [batch({ _id: "b1", batchCode: "RC-B26-0455", supplierBatchCode: "SUP-1", expiryDate: EXPIRY, qtyRemaining: "60.0000", costPerUnit: "1000.0000" })],
    );

    const user = userEvent.setup();
    renderWithAuth(<StockCardScreen productId={PRODUCT} warehouseId={WAREHOUSE} />);

    await user.click(await screen.findByRole("button", { name: /Batch \/ FEFO/ }));
    const row = (await screen.findByText("RC-B26-0455")).closest("tr") as HTMLElement;
    await user.click(row);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Detail batch")).toBeInTheDocument();
    expect(within(dialog).getByText("SUP-1")).toBeInTheDocument();
    // 60 × 1.000 left.
    expect(within(dialog).getByText("Rp 60.000")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Lihat pergerakan batch ini" }));
    await waitFor(() =>
      expect(stockMovementService.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "RC-B26-0455" }),
      ),
    );
  });
});

describe("MovementBadge — every type the backend can send", () => {
  it("renders every member of MovementType", () => {
    const TYPES: MovementType[] = [
      "receipt",
      "pos_sale",
      "pos_void",
      "opname_diff",
      "purchase_return",
      "customer_return",
      "transfer_out",
      "transfer_in",
      "bundle_consume",
      "adjustment",
      "opening_balance",
    ];

    TYPES.forEach((type) => {
      const { unmount } = renderWithAuth(<MovementBadge type={type} />);
      // A missing entry throws on destructure rather than rendering blank, so
      // reaching this line at all is the assertion.
      unmount();
    });
  });

  it("names a void apart from a customer return", () => {
    renderWithAuth(<MovementBadge type="pos_void" />);

    // Conflating the two would make "what do customers actually bring back"
    // unanswerable, and that number is how a shop notices a bad product.
    expect(screen.getByText("Batal penjualan")).toBeInTheDocument();
  });
});
