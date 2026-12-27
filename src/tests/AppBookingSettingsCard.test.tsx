import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AppBookingSettingsCard } from "@/features/integrations/components/AppBookingSettingsCard";
import { appBookingErrors } from "@/features/integrations/hooks/useAppBookingSettings";
import { swalToast } from "@/lib/swal";
import { tenantService } from "@/services/tenant.service";
import type { AppBookingSettings, Tenant } from "@/types/api";

import { renderWithAuth } from "./helpers/renderWithAuth";

jest.mock("@/services/tenant.service");
jest.mock("@/lib/swal", () => ({ swalToast: jest.fn() }));

const tenants = tenantService as jest.Mocked<typeof tenantService>;

const tenant = (appBooking?: AppBookingSettings) =>
  ({ _id: "t1", name: "Pawship", settings: { hotelMode: "numbered", ...(appBooking ? { appBooking } : {}) } }) as unknown as Tenant;

beforeEach(() => {
  jest.resetAllMocks();
  tenants.me.mockResolvedValue(tenant());
});

const step = () => screen.findByLabelText(/Jarak antar jam mulai/);
const lead = () => screen.findByLabelText(/Jeda minimum booking/);

describe("AppBookingSettingsCard", () => {
  it("shows the server defaults for a business that never saved", async () => {
    renderWithAuth(<AppBookingSettingsCard />);

    expect(await step()).toHaveValue("30");
    expect(await lead()).toHaveValue("120");
    expect(screen.queryByRole("button", { name: "Simpan pengaturan" })).not.toBeInTheDocument();
  });

  it("saves BOTH numbers together", async () => {
    tenants.me.mockResolvedValue(tenant({ slotStepMin: 30, leadTimeMin: 60 }));
    tenants.updateSettings.mockResolvedValue(tenant({ slotStepMin: 15, leadTimeMin: 60 }));
    const user = userEvent.setup();
    renderWithAuth(<AppBookingSettingsCard />);

    const field = await step();
    await user.clear(field);
    await user.type(field, "15");
    await user.click(screen.getByRole("button", { name: "Simpan pengaturan" }));

    expect(tenants.updateSettings).toHaveBeenCalledWith({
      appBooking: { slotStepMin: 15, leadTimeMin: 60 },
    });
    expect(swalToast).toHaveBeenCalled();
  });

  it("refuses to save a step outside 5–120", async () => {
    const user = userEvent.setup();
    renderWithAuth(<AppBookingSettingsCard />);

    const field = await step();
    await user.clear(field);
    await user.type(field, "2");

    expect(screen.getByText("Isi 5–120 menit.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Simpan pengaturan" })).toBeDisabled();
  });

  it("hides Simpan from a role without tenants:update", async () => {
    renderWithAuth(<AppBookingSettingsCard />, { isSuperAdmin: false, permissions: [] });

    expect(await step()).toBeDisabled();
    expect(screen.getByText(/hanya bisa melihat/)).toBeInTheDocument();
  });
});

describe("appBookingErrors", () => {
  it("accepts a lead time of 0 but not an empty one", () => {
    expect(appBookingErrors({ slotStepMin: "30", leadTimeMin: "0" })).toEqual({});
    expect(appBookingErrors({ slotStepMin: "30", leadTimeMin: "" }).leadTimeMin).toBeDefined();
    expect(appBookingErrors({ slotStepMin: "30", leadTimeMin: "3000" }).leadTimeMin).toBeDefined();
  });
});
