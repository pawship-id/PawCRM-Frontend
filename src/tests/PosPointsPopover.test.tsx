import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { PosPointsPopover } from "@/features/pos/components/PosPointsPopover";

const INFO = { balance: 60000, maxPoints: 50000, pointValue: 1, minPoints: 1000 };

describe("PosPointsPopover — Pakai poin di kasir (Loyalti B2)", () => {
  it("menampilkan saldo dan batas, lalu menerapkan poin yang diketik", async () => {
    const onApply = jest.fn();
    render(<PosPointsPopover info={INFO} value={null} onApply={onApply} />);

    await userEvent.click(screen.getByRole("button", { name: "Pakai poin" }));
    expect(screen.getByText(/Saldo/)).toHaveTextContent("Saldo 60.000 poin · maks. 50.000 untuk tagihan ini");

    await userEvent.type(screen.getByRole("textbox"), "20000");
    await userEvent.click(screen.getByRole("button", { name: "Terapkan" }));
    expect(onApply).toHaveBeenCalledWith(20000);
  });

  it("menolak di atas batas dan di bawah minimal; Pakai maks. memakai batasnya", async () => {
    const onApply = jest.fn();
    render(<PosPointsPopover info={INFO} value={null} onApply={onApply} />);
    await userEvent.click(screen.getByRole("button", { name: "Pakai poin" }));

    const input = screen.getByRole("textbox");
    await userEvent.type(input, "60000");
    expect(screen.getByRole("alert")).toHaveTextContent("Isi 0–50.000 poin");
    expect(screen.getByRole("button", { name: "Terapkan" })).toBeDisabled();

    await userEvent.clear(input);
    await userEvent.type(input, "500");
    expect(screen.getByRole("alert")).toHaveTextContent("Minimal 1.000 poin");

    await userEvent.click(screen.getByRole("button", { name: "Pakai maks." }));
    expect(onApply).toHaveBeenCalledWith(50000);
  });

  it("Hapus melepas poin yang sudah dipakai", async () => {
    const onApply = jest.fn();
    render(
      <PosPointsPopover info={INFO} value={{ points: 5000, pointValue: 1, amount: "5000.0000" }} onApply={onApply} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Pakai poin" }));
    await userEvent.click(screen.getByRole("button", { name: "Hapus" }));
    expect(onApply).toHaveBeenCalledWith(0);
  });
});
