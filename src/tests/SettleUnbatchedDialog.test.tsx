import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { SettleUnbatchedDialog } from "@/features/inventory";
import { stockMovementService } from "@/services/stockMovement.service";
import type { UnbatchedStockRow } from "@/types/inventory";

jest.mock("@/services/stockMovement.service");
jest.mock("@/lib/swal", () => ({ swalToast: jest.fn() }));

const mockedMovements = stockMovementService as jest.Mocked<
  typeof stockMovementService
>;

/** Pawship RCBSH:KITTEN400 at Surabaya Timur, 26 Des 2026. */
const row = (overrides: Partial<UnbatchedStockRow> = {}): UnbatchedStockRow => ({
  productId: "p1",
  warehouseId: "w1",
  warehouseName: "Surabaya Timur",
  sku: "RCBSH:KITTEN400",
  name: "Royal Canin British Short Hair Kitten 400g",
  unit: "pcs",
  isActive: true,
  qty: "-3.0000",
  hppAvg: "100000.0000",
  value: "-300000.0000",
  lots: [
    {
      _id: "b1",
      batchCode: "RCBSHKITTEN400-270713-2",
      supplierBatchCode: null,
      expiryDate: "2027-07-13T00:00:00.000Z",
      qtyRemaining: "3.0000",
    },
  ],
  ...overrides,
});

describe("SettleUnbatchedDialog", () => {
  beforeEach(() => {
    mockedMovements.settleUnbatched.mockResolvedValue([]);
  });

  it("closes an unbatched −3 from the lot, the whole balance by default", async () => {
    const onSaved = jest.fn();
    const onClose = jest.fn();
    render(<SettleUnbatchedDialog row={row()} onClose={onClose} onSaved={onSaved} />);

    expect(screen.getByText(/tidak ada jurnal/i)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Jumlah/ })).toHaveValue("3");

    await userEvent.click(screen.getByRole("button", { name: "Pindahkan stok" }));

    await waitFor(() =>
      expect(mockedMovements.settleUnbatched).toHaveBeenCalledWith({
        warehouseId: "w1",
        productId: "p1",
        batchId: "b1",
        qty: "3",
        notes: undefined,
      }),
    );
    expect(onSaved).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("refuses more than the unbatched balance before sending", async () => {
    render(<SettleUnbatchedDialog row={row()} onClose={jest.fn()} onSaved={jest.fn()} />);

    const qty = screen.getByRole("textbox", { name: /Jumlah/ });
    await userEvent.clear(qty);
    await userEvent.type(qty, "4");
    await userEvent.click(screen.getByRole("button", { name: "Pindahkan stok" }));

    expect(await screen.findByText(/Paling banyak 3 pcs\./, { selector: "p" })).toBeInTheDocument();
    expect(mockedMovements.settleUnbatched).not.toHaveBeenCalled();
  });

  it("offers no move when no lot holds stock, and says what happens instead", () => {
    render(
      <SettleUnbatchedDialog
        row={row({ lots: [] })}
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    expect(screen.getByText(/tertutup otomatis/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pindahkan stok" })).toBeNull();
  });
});
