import { render, screen } from "@testing-library/react";

import { InvoicePointsRow } from "@/features/sales/components/InvoicePointsRow";
import { splitInvoiceDiscount } from "@/features/sales/pointsDiscount";

const INFO = { balance: 12000, maxPoints: 8000, pointValue: 1, minPoints: 0 };

describe("InvoicePointsRow — Pakai poin di faktur (Loyalti B2)", () => {
  it("is hidden when the program does not run for this customer and nothing was spent", () => {
    const { container } = render(
      <dl>
        <InvoicePointsRow info={null} value={null} discount="0.0000" onApply={jest.fn()} />
      </dl>,
    );
    expect(container.textContent).toBe("");
  });

  it("shows the trigger and what the points take off", () => {
    render(
      <dl>
        <InvoicePointsRow
          info={INFO}
          value={{ points: 5000, pointValue: 1, amount: "5000" }}
          discount="5000.0000"
          onApply={jest.fn()}
        />
      </dl>,
    );
    expect(screen.getByText("Pakai poin")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pakai poin" })).toBeInTheDocument();
    expect(screen.getByText(/−Rp\s?5\.000/)).toBeInTheDocument();
  });
});

describe("splitInvoiceDiscount", () => {
  it("splits the typed discount from the points", () => {
    expect(splitInvoiceDiscount({ invoiceDiscount: "30000.0000", pointsDiscount: "20000.0000" })).toEqual({
      typed: "10000.0000",
      points: "20000.0000",
    });
  });

  it("reads an older bill as all typed", () => {
    expect(splitInvoiceDiscount({ invoiceDiscount: "5000.0000" }).points).toBe("0.0000");
  });
});
