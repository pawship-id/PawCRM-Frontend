import { screen } from "@testing-library/react";

import { PosCart } from "@/features/pos/components/PosCart";
import type { PosTransaction } from "@/types/api";
import type { PosShortage } from "@/types/salesOrder";

import { renderWithAuth } from "./helpers/renderWithAuth";

/**
 * PESANAN (3 December 2026): a basket short of TERSEDIA says so on each short
 * line and above Bayar, before the cashier presses it.
 */
const cart = {
  _id: "cart-1",
  status: "active",
  customer: null,
  items: [
    {
      kind: "product",
      refId: "p1",
      name: "Royal Canin 2kg",
      sku: "RC-2",
      qty: "3.0000",
      unitPrice: "200000.0000",
      discount: null,
      lineTotal: "600000.0000",
    },
    {
      kind: "product",
      refId: "p2",
      name: "Kalung",
      sku: "KL-1",
      qty: "1.0000",
      unitPrice: "50000.0000",
      discount: null,
      lineTotal: "50000.0000",
    },
  ],
  otherCharges: [],
  cartDiscount: null,
  note: null,
  runningTotals: {
    subtotal: "650000.0000",
    itemDiscount: "0.0000",
    cartDiscount: "0.0000",
    otherCharges: "0.0000",
    net: "650000.0000",
  },
} as unknown as PosTransaction;

const SHORT: PosShortage = {
  productId: "p1",
  name: "Royal Canin 2kg",
  wanted: "3.0000",
  physical: "2.0000",
  reserved: "1.0000",
  available: "1.0000",
  missing: "2.0000",
};

const open = (shortages: PosShortage[]) =>
  renderWithAuth(
    <PosCart
      cart={cart}
      busy={false}
      error={null}
      shortages={shortages}
      onQtyChange={jest.fn()}
      onRemove={jest.fn()}
      onItemDetails={jest.fn()}
      onLinePrice={jest.fn()}
      onCartDiscount={jest.fn()}
      onCharges={jest.fn()}
      onHold={jest.fn()}
      onCheckout={jest.fn()}
      onNote={jest.fn()}
      onPickCustomer={jest.fn()}
      onClearCustomer={jest.fn()}
    />,
  );

describe("PosCart — a basket short of stock", () => {
  it("marks only the short line, and warns above Bayar", () => {
    open([SHORT]);

    expect(screen.getAllByText("Tersedia 1 · kurang 2")).toHaveLength(1);
    expect(
      screen.getByText("Stok tersedia kurang 2."),
    ).toBeInTheDocument();
    expect(screen.getByText(/Transaksi disimpan sebagai/)).toBeInTheDocument();
  });

  it("names each product when several are short", () => {
    open([SHORT, { ...SHORT, productId: "p2", name: "Whiskas 1kg", missing: "1.0000" }]);

    expect(
      screen.getByText("Stok tersedia kurang: Royal Canin 2kg 2, Whiskas 1kg 1."),
    ).toBeInTheDocument();
  });

  it("says nothing when nothing is short", () => {
    open([]);

    expect(screen.queryByText(/kurang \d/)).toBeNull();
    expect(screen.queryByText(/disimpan sebagai/)).toBeNull();
  });
});
