import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithAuth } from "./helpers/renderWithAuth";

import {
  customerFormToPayload,
  customerToForm,
  emptyCustomerForm,
} from "@/features/customers/components/CustomerFormFields";
import {
  PetAppProfileCard,
  appProfileDraftToPayload,
  hasAppProfileContent,
} from "@/features/pets/components/PetAppProfileCard";
import { petService } from "@/services/pet.service";
import type { Customer, Pet } from "@/types/api";

jest.mock("@/lib/swal", () => ({ swalToast: jest.fn() }));
jest.mock("@/services/pet.service", () => ({ petService: { updateAppProfile: jest.fn() } }));
const mockedPets = petService as jest.Mocked<typeof petService>;

/** Customer & pet data from the Pawship website (27 Dec 2026). */

describe("customerFormToPayload — addressDetail", () => {
  it("leaves the parts out when none was ever given", () => {
    expect(customerFormToPayload({ ...emptyCustomerForm(), name: "Sarah" })).not.toHaveProperty("addressDetail");
  });

  it("sends the parts, blanks as null", () => {
    const form = emptyCustomerForm();
    form.name = "Sarah";
    form.addressDetail = { ...form.addressDetail, street: " Jl. Kertajaya 10 ", city: "Surabaya" };
    expect(customerFormToPayload(form).addressDetail).toEqual({
      street: "Jl. Kertajaya 10",
      district: null,
      city: "Surabaya",
      province: null,
      postalCode: null,
      recipientName: null,
      recipientPhone: null,
    });
  });

  it("sends null when a customer's parts were emptied", () => {
    const customer = {
      name: "Sarah",
      kind: "individual",
      addressDetail: { street: "Jl. A", district: null, city: null, province: null, postalCode: null, country: "ID", recipientName: null, recipientPhone: null },
    } as unknown as Customer;
    const form = customerToForm(customer);
    form.addressDetail = { ...form.addressDetail, street: "" };
    expect(customerFormToPayload(form).addressDetail).toBeNull();
  });
});

describe("PetAppProfileCard", () => {
  const pet = (appProfile: Pet["appProfile"]) => ({ name: "Mochi", appProfile }) as unknown as Pet;

  it("draws nothing for a pet the owner never described", () => {
    expect(hasAppProfileContent(null)).toBe(false);
    const { container } = renderWithAuth(<PetAppProfileCard pet={pet(null)} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the owner's careful tags and note; no Ubah without onSaved", () => {
    renderWithAuth(
      <PetAppProfileCard
        pet={pet({
          personality: ["Zoomies"],
          loves: [],
          careful: ["Dryer"],
          food: { main: "Royal Canin", portion: "1/2 cup", times: ["07:00"], treats: null },
          walks: ["17:00"],
          medsTime: null,
          note: "Takut blower",
          updatedAt: null,
        })}
      />,
    );
    expect(screen.getByText("Dari app pemilik")).toBeInTheDocument();
    expect(screen.getByText("Dryer")).toBeInTheDocument();
    expect(screen.getByText("Takut blower")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  const filled = {
    personality: ["😴 Lazy"],
    loves: [],
    careful: ["Dryer"],
    food: { main: "Royal Canin", portion: null, times: ["07:00"], treats: null },
    walks: [],
    medsTime: null,
    note: "Takut blower",
    updatedAt: null,
  };

  it("lets staff edit it (BO) and sends the whole profile, emoji kept", async () => {
    const user = userEvent.setup();
    const onSaved = jest.fn();
    mockedPets.updateAppProfile.mockResolvedValue(pet(filled));
    renderWithAuth(<PetAppProfileCard pet={{ ...pet(filled), _id: "p1" } as Pet} onSaved={onSaved} />);

    await user.click(screen.getByRole("button", { name: "Ubah" }));
    await user.clear(screen.getByLabelText("Hati-hati"));
    await user.type(screen.getByLabelText("Hati-hati"), "Dryer, Potong kuku");
    await user.type(screen.getByLabelText("Jam jalan-jalan"), "17:00, 07:30");
    await user.click(screen.getByRole("button", { name: "Simpan profil dari app" }));

    expect(mockedPets.updateAppProfile).toHaveBeenCalledWith("p1", {
      personality: ["😴 Lazy"],
      loves: [],
      careful: ["Dryer", "Potong kuku"],
      food: { main: "Royal Canin", portion: null, times: ["07:00"], treats: null },
      walks: ["17:00", "07:30"],
      medsTime: null,
      note: "Takut blower",
    });
    expect(onSaved).toHaveBeenCalled();
  });

  it("hides Ubah from a role without pets:update", () => {
    renderWithAuth(<PetAppProfileCard pet={pet(filled)} onSaved={jest.fn()} />, {
      isSuperAdmin: false,
      permissions: [{ feature: "pets", actions: ["read"] }],
    });
    expect(screen.queryByRole("button", { name: "Ubah" })).not.toBeInTheDocument();
  });

  it("refuses a time that is not HH:mm and too many tags, before calling the server", () => {
    const base = {
      careful: "a, b, c, d, e, f, g, h, i",
      personality: "",
      loves: "",
      foodMain: "",
      foodPortion: "",
      foodTimes: "7pm",
      foodTreats: "",
      walks: "",
      medsTime: "25:00",
      note: "",
    };
    const result = appProfileDraftToPayload(base);
    expect(result.payload).toBeNull();
    expect(result.errors).toEqual({
      careful: "Maksimal 8 isian.",
      foodTimes: "Pakai format jam 24, mis. 07:00, 18:30.",
      medsTime: "Pakai format jam 24, mis. 08:00.",
    });
  });
});
