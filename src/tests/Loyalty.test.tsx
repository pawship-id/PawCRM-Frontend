import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithAuth } from "./helpers/renderWithAuth";
import { CustomerLoyaltySection, LoyaltySettingsScreen } from "@/features/loyalty";
import { loyaltyDraftErrors } from "@/features/loyalty/hooks/useLoyaltySettings";
import { swalToast } from "@/lib/swal";
import { loyaltyService } from "@/services/loyalty.service";
import type { LoyaltySettings, LoyaltySummary } from "@/types/loyalty";

jest.mock("@/lib/swal", () => ({ swalToast: jest.fn() }));
jest.mock("next/navigation", () => ({
  usePathname: () => "/dashboard/promotion/loyalty",
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("@/services/loyalty.service", () => ({
  loyaltyService: {
    getSettings: jest.fn(),
    updateSettings: jest.fn(),
    listCustomers: jest.fn(),
    summary: jest.fn(),
    entries: jest.fn(),
    adjust: jest.fn(),
  },
}));

const mocked = loyaltyService as jest.Mocked<typeof loyaltyService>;

const SETTINGS: LoyaltySettings = {
  enabled: false,
  purchase: { pointsPerAmount: 1, amount: 100, includeMembershipPackages: false, channels: ["pos", "invoice"] },
  redeem: { enabled: true, pointValue: 1, minPoints: 0, maxPercentOfBill: 100 },
};

const summary = (over: Partial<LoyaltySummary> = {}): LoyaltySummary => ({
  customerId: "c1",
  enabled: true,
  balance: 1200,
  balanceValue: "1200",
  pointValue: 1,
  earnedLifetime: 1500,
  earnedThisMonth: 300,
  earnedThisYear: 1500,
  period: { month: "2026-12", year: 2026 },
  updatedAt: null,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe("Loyalti › Pengaturan", () => {
  it("saves the whole rule book after switching the program on", async () => {
    const user = userEvent.setup();
    mocked.getSettings.mockResolvedValue(SETTINGS);
    mocked.updateSettings.mockImplementation(async (s) => s);
    renderWithAuth(<LoyaltySettingsScreen />);

    await user.click(await screen.findByRole("checkbox", { name: /Program loyalti aktif/ }));
    await user.click(screen.getByRole("button", { name: "Simpan pengaturan loyalti" }));

    expect(mocked.updateSettings).toHaveBeenCalledWith({ ...SETTINGS, enabled: true });
    await waitFor(() => expect(swalToast).toHaveBeenCalledWith("Pengaturan loyalti tersimpan"));
  });

  it("refuses an empty or out-of-range number", () => {
    const base = {
      enabled: true,
      pointsPerAmount: "1",
      amount: "100",
      includeMembershipPackages: false,
      channels: [] as ("pos" | "invoice")[],
      redeemEnabled: true,
      pointValue: "1",
      minPoints: "0",
      maxPercentOfBill: "100",
    };
    expect(loyaltyDraftErrors(base)).toEqual({});
    expect(loyaltyDraftErrors({ ...base, amount: "", maxPercentOfBill: "150" })).toEqual({
      amount: expect.any(String),
      maxPercentOfBill: expect.any(String),
    });
  });
});

describe("Profil pelanggan › Poin", () => {
  it("shows the balance and ledger, and a correction that would go below 0 is stopped before asking", async () => {
    const user = userEvent.setup();
    mocked.summary.mockResolvedValue(summary());
    mocked.entries.mockResolvedValue({
      items: [
        {
          id: "e1", type: "earn", reason: "purchase", label: "Belanja", points: 1500,
          occurredAt: "2026-12-20T03:00:00.000Z", ref: null, petId: null, reversalOf: null, note: null,
          createdBy: { kind: "system", name: "Sistem" },
        },
      ],
      pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
    });
    renderWithAuth(<CustomerLoyaltySection customerId="c1" customerName="Sarah" />);

    expect(await screen.findByText("1.200")).toBeInTheDocument();
    expect(screen.getByText("+1.500")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Koreksi poin" }));
    await user.click(screen.getByRole("combobox", { name: /Jenis koreksi/ }));
    await user.click(await screen.findByRole("option", { name: "Kurangi poin" }));
    await user.type(screen.getByLabelText(/Jumlah poin/), "5000");
    await user.type(screen.getByLabelText(/Alasan/), "Salah input");
    await user.click(screen.getByRole("button", { name: "Simpan koreksi" }));

    expect(await screen.findByText(/tidak bisa dikurangi/)).toBeInTheDocument();
    expect(mocked.adjust).not.toHaveBeenCalled();
  });

  it("sends a correction with its reason and shows the new balance", async () => {
    const user = userEvent.setup();
    mocked.summary.mockResolvedValue(summary());
    mocked.entries.mockResolvedValue({ items: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 0 } });
    mocked.adjust.mockResolvedValue(summary({ balance: 1700 }));
    renderWithAuth(<CustomerLoyaltySection customerId="c1" customerName="Sarah" />);

    await user.click(await screen.findByRole("button", { name: "Koreksi poin" }));
    await user.type(screen.getByLabelText(/Jumlah poin/), "500");
    await user.type(screen.getByLabelText(/Alasan/), "Poin belanja kemarin belum masuk");
    await user.click(screen.getByRole("button", { name: "Simpan koreksi" }));

    expect(mocked.adjust).toHaveBeenCalledWith("c1", { points: 500, note: "Poin belanja kemarin belum masuk" });
    await waitFor(() => expect(swalToast).toHaveBeenCalledWith(expect.stringContaining("1.700")));
  });

  it("hides Koreksi poin from a role that may only read", async () => {
    mocked.summary.mockResolvedValue(summary());
    mocked.entries.mockResolvedValue({ items: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 0 } });
    renderWithAuth(<CustomerLoyaltySection customerId="c1" customerName="Sarah" />, {
      isSuperAdmin: false,
      permissions: [{ feature: "loyaltyPoints", actions: ["read"] }],
    });
    expect(await screen.findByText("Riwayat poin")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Koreksi poin" })).not.toBeInTheDocument();
  });
});
