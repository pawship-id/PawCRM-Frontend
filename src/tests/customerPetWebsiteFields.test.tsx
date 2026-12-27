import { render, screen } from "@testing-library/react";

import {
  customerFormToPayload,
  customerToForm,
  emptyCustomerForm,
} from "@/features/customers/components/CustomerFormFields";
import { PetAppProfileCard, hasAppProfileContent } from "@/features/pets/components/PetAppProfileCard";
import type { Customer, Pet } from "@/types/api";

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
    const { container } = render(<PetAppProfileCard pet={pet(null)} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the owner's careful tags and note, read-only", () => {
    render(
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
});
