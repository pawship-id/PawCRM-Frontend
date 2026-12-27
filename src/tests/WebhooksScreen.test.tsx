import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithAuth } from "./helpers/renderWithAuth";
import { WebhooksScreen } from "@/features/integrations";
import { webhookDraftErrors } from "@/features/integrations/components/WebhookCard";
import { swalToast } from "@/lib/swal";
import { apiClientService } from "@/services/apiClient.service";
import type { ApiClient, WebhookDelivery } from "@/types/integration";

jest.mock("@/lib/swal", () => ({ swalToast: jest.fn() }));
jest.mock("next/navigation", () => ({ usePathname: () => "/dashboard/settings/integrations/webhooks" }));
jest.mock("@/services/apiClient.service", () => ({
  apiClientService: {
    list: jest.fn(),
    setWebhook: jest.fn(),
    removeWebhook: jest.fn(),
    rotateWebhookSecret: jest.fn(),
    testWebhook: jest.fn(),
    webhookDeliveries: jest.fn(),
    redeliverWebhook: jest.fn(),
  },
}));

const mocked = apiClientService as jest.Mocked<typeof apiClientService>;
const URL_ = "https://api.pawship.id/webhooks/buloo";

function client(over: Partial<ApiClient> = {}): ApiClient {
  return {
    id: "c1",
    name: "App customer Pawship",
    environment: "live",
    keyDisplay: "bul_live_ab12cd34…",
    status: "active",
    lastUsedAt: null,
    lastUsedIp: null,
    rateLimitPerMin: 120,
    createdBy: "u1",
    createdByName: "Fina",
    createdAt: "2026-12-23T03:00:00.000Z",
    revokedAt: null,
    webhook: null,
    ...over,
  };
}

const configured = () =>
  client({
    webhook: {
      url: URL_,
      events: ["booking.status_changed", "booking.rescheduled", "membership.changed"],
      active: true,
      secretCreatedAt: "2026-12-24T01:00:00.000Z",
      updatedAt: "2026-12-24T01:00:00.000Z",
    },
  });

function delivery(over: Partial<WebhookDelivery> = {}): WebhookDelivery {
  return {
    id: "d1",
    apiClientId: "c1",
    eventId: "evt_abc",
    type: "booking.status_changed",
    status: "failed",
    attempts: 6,
    nextAttemptAt: null,
    lastAttemptAt: "2026-12-24T02:00:00.000Z",
    lastStatus: 500,
    lastError: "Server tujuan menjawab HTTP 500",
    lastDurationMs: 120,
    deliveredAt: null,
    createdAt: "2026-12-24T01:00:00.000Z",
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mocked.list.mockResolvedValue([client()]);
  mocked.webhookDeliveries.mockResolvedValue({
    items: [],
    pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
  });
});

/** Pengaturan › Integrasi › Webhook (A6, 24 Dec 2026). */
describe("WebhooksScreen", () => {
  it("saves a new webhook and shows the secret once", async () => {
    const user = userEvent.setup();
    mocked.setWebhook.mockResolvedValue({ client: configured(), secret: "whsec_once" });
    renderWithAuth(<WebhooksScreen />);

    await user.type(await screen.findByLabelText(/URL penerima/), URL_);
    await user.click(screen.getByRole("checkbox", { name: /Membership berubah/ }));
    await user.click(screen.getByRole("button", { name: "Simpan webhook" }));

    expect(mocked.setWebhook).toHaveBeenCalledWith("c1", {
      url: URL_,
      // Every event starts ticked (customer & pet ones included since 27 Dec 2026);
      // only Membership was unticked.
      events: [
        "booking.status_changed",
        "booking.rescheduled",
        "customer.updated",
        "customer.removed",
        "pet.created",
        "pet.updated",
        "pet.archived",
        "pet.unarchived",
      ],
      active: true,
    });
    const dialog = await screen.findByRole("dialog", { name: "Secret webhook" });
    expect(within(dialog).getByText("whsec_once")).toBeInTheDocument();
  });

  it("does not save without a URL", async () => {
    const user = userEvent.setup();
    renderWithAuth(<WebhooksScreen />);

    await user.click(await screen.findByRole("button", { name: "Simpan webhook" }));

    expect(screen.getByText("Isi URL yang menerima kiriman.")).toBeInTheDocument();
    expect(mocked.setWebhook).not.toHaveBeenCalled();
  });

  it("sends a test and says what the receiver answered", async () => {
    const user = userEvent.setup();
    mocked.list.mockResolvedValue([configured()]);
    mocked.testWebhook.mockResolvedValue(delivery({ type: "ping", status: "delivered", lastStatus: 200, lastError: null }));
    renderWithAuth(<WebhooksScreen />);

    await user.click(await screen.findByRole("button", { name: /Kirim tes/ }));

    await waitFor(() => expect(swalToast).toHaveBeenCalledWith("Tes terkirim — server tujuan menjawab 200"));
  });

  it("rotates the secret after a confirmation", async () => {
    const user = userEvent.setup();
    mocked.list.mockResolvedValue([configured()]);
    mocked.rotateWebhookSecret.mockResolvedValue({ client: configured(), secret: "whsec_new" });
    renderWithAuth(<WebhooksScreen />);

    await user.click(await screen.findByRole("button", { name: /Buat ulang secret/ }));
    const confirm = await screen.findByRole("dialog", { name: "Buat ulang secret" });
    await user.click(within(confirm).getByRole("button", { name: "Buat ulang secret" }));

    expect(await screen.findByText("whsec_new")).toBeInTheDocument();
  });

  it("lists deliveries with their error and resends one", async () => {
    const user = userEvent.setup();
    mocked.webhookDeliveries.mockResolvedValue({
      items: [delivery()],
      pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
    });
    mocked.redeliverWebhook.mockResolvedValue(delivery({ status: "delivered", lastStatus: 200 }));
    renderWithAuth(<WebhooksScreen />);

    expect(await screen.findByText("Server tujuan menjawab HTTP 500")).toBeInTheDocument();
    expect(screen.getByText("evt_abc")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Kirim ulang" }));

    expect(mocked.redeliverWebhook).toHaveBeenCalledWith("d1");
    await waitFor(() => expect(swalToast).toHaveBeenCalledWith("Terkirim ulang"));
  });

  it("is read-only without apiClients:manage", async () => {
    mocked.list.mockResolvedValue([configured()]);
    mocked.webhookDeliveries.mockResolvedValue({
      items: [delivery()],
      pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
    });
    renderWithAuth(<WebhooksScreen />, {
      isSuperAdmin: false,
      permissions: [{ feature: "apiClients", actions: ["read"] }],
    });

    expect(await screen.findByLabelText(/URL penerima/)).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Kirim tes/ })).not.toBeInTheDocument();
    expect(await screen.findByText("Server tujuan menjawab HTTP 500")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Kirim ulang" })).not.toBeInTheDocument();
  });

  it("tells the user to make a key first", async () => {
    mocked.list.mockResolvedValue([client({ status: "revoked" })]);
    renderWithAuth(<WebhooksScreen />);

    expect(await screen.findByText(/Belum ada API key aktif/)).toBeInTheDocument();
  });
});

describe("webhookDraftErrors", () => {
  it("wants an http(s) URL and at least one event", () => {
    expect(webhookDraftErrors({ url: URL_, events: ["membership.changed"], active: true })).toEqual({});
    expect(webhookDraftErrors({ url: "ftp://x", events: [], active: true })).toEqual({
      url: "URL harus diawali https://",
      events: "Pilih minimal satu event.",
    });
  });
});
