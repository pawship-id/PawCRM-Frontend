import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithAuth } from "./helpers/renderWithAuth";
import { ApiClientsScreen } from "@/features/integrations";
import { apiClientService } from "@/services/apiClient.service";
import type { ApiClient } from "@/types/integration";

jest.mock("@/lib/swal", () => ({ swalToast: jest.fn() }));
jest.mock("next/navigation", () => ({ usePathname: () => "/dashboard/settings/integrations" }));
jest.mock("@/services/apiClient.service", () => ({
  apiClientService: { list: jest.fn(), create: jest.fn(), revoke: jest.fn(), logs: jest.fn() },
}));

const mocked = apiClientService as jest.Mocked<typeof apiClientService>;

function client(over: Partial<ApiClient> = {}): ApiClient {
  return {
    id: "c1",
    name: "App customer Pawship",
    environment: "test",
    keyDisplay: "bul_test_ab12cd34…",
    status: "active",
    lastUsedAt: null,
    lastUsedIp: null,
    rateLimitPerMin: 120,
    createdBy: "u1",
    createdByName: "Fina",
    createdAt: "2026-12-23T03:00:00.000Z",
    revokedAt: null,
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mocked.list.mockResolvedValue([client()]);
});

/** Pengaturan › Integrasi (A2, 23 Dec 2026). */
describe("ApiClientsScreen", () => {
  it("lists keys by prefix only", async () => {
    renderWithAuth(<ApiClientsScreen />);

    expect(await screen.findByText("App customer Pawship")).toBeInTheDocument();
    expect(screen.getByText("bul_test_ab12cd34…")).toBeInTheDocument();
    expect(screen.getByText("oleh Fina")).toBeInTheDocument();
    expect(screen.getByText("Belum pernah")).toBeInTheDocument();
  });

  it("shows a new key once, after it is created", async () => {
    const user = userEvent.setup();
    mocked.create.mockResolvedValue({ client: client({ id: "c2", environment: "live" }), key: "bul_live_ffff0000_secret" });
    renderWithAuth(<ApiClientsScreen />);

    await user.click(await screen.findByRole("button", { name: "Buat API key" }));
    const dialog = await screen.findByRole("dialog", { name: "Buat API key" });
    await user.type(within(dialog).getByLabelText(/Nama key/), "App customer");
    await user.click(within(dialog).getByRole("button", { name: "Buat API key" }));

    await waitFor(() => expect(mocked.create).toHaveBeenCalledWith({ name: "App customer", environment: "live" }));
    const shown = await screen.findByRole("dialog", { name: "API key sudah dibuat" });
    expect(shown).toHaveTextContent("bul_live_ffff0000_secret");
    expect(shown).toHaveTextContent("tidak bisa dilihat lagi");
    expect(mocked.list).toHaveBeenCalledTimes(2);

    await user.click(within(shown).getByRole("button", { name: "Sudah saya simpan" }));
    await waitFor(() => expect(screen.queryByText("bul_live_ffff0000_secret")).not.toBeInTheDocument());
  });

  it("asks before revoking", async () => {
    const user = userEvent.setup();
    mocked.revoke.mockResolvedValue(client({ status: "revoked" }));
    renderWithAuth(<ApiClientsScreen />);

    await user.click(await screen.findByRole("button", { name: "Cabut" }));
    const dialog = await screen.findByRole("dialog", { name: "Cabut API key" });
    expect(mocked.revoke).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Cabut API key" }));

    await waitFor(() => expect(mocked.revoke).toHaveBeenCalledWith("c1"));
  });

  it("hides create and revoke from a read-only role", async () => {
    renderWithAuth(<ApiClientsScreen />, {
      isSuperAdmin: false,
      permissions: [{ feature: "apiClients", actions: ["read"] }],
    });

    expect(await screen.findByText("App customer Pawship")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Buat API key" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cabut" })).not.toBeInTheDocument();
  });
});
