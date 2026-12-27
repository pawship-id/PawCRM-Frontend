import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderWithAuth } from "./helpers/renderWithAuth";
import { PetClothingSizeCard } from "@/features/pets/components/PetClothingSizeCard";
import { petService } from "@/services/pet.service";
import type { Pet } from "@/types/api";

jest.mock("@/lib/swal", () => ({ swalToast: jest.fn() }));
jest.mock("@/services/pet.service", () => ({ petService: { update: jest.fn() } }));

const mocked = petService as jest.Mocked<typeof petService>;
const pet = {
  _id: "p1",
  name: "Mochi",
  clothingSize: { chestCm: 38, neckCm: null, backCm: null, usualSize: "S" },
} as unknown as Pet;

beforeEach(() => jest.clearAllMocks());

/** Ukuran baju on the pet profile (23 Dec 2026). */
describe("PetClothingSizeCard", () => {
  it("reads the stored measurements, an empty one as a dash", () => {
    renderWithAuth(<PetClothingSizeCard pet={pet} onSaved={jest.fn()} />);
    expect(screen.getByText("38 cm")).toBeInTheDocument();
    expect(screen.getByText("S")).toBeInTheDocument();
    expect(screen.getAllByText("—")).toHaveLength(2);
  });

  it("saves the four fields, an emptied one as null", async () => {
    const user = userEvent.setup();
    const onSaved = jest.fn();
    mocked.update.mockResolvedValue(pet);
    renderWithAuth(<PetClothingSizeCard pet={pet} onSaved={onSaved} />);

    await user.click(screen.getByRole("button", { name: "Ubah" }));
    await user.clear(screen.getByLabelText(/Lingkar dada/));
    await user.type(screen.getByLabelText(/Lingkar leher/), "24,5");
    await user.click(screen.getByRole("button", { name: "Simpan ukuran baju" }));

    await waitFor(() =>
      expect(mocked.update).toHaveBeenCalledWith("p1", {
        clothingSize: { chestCm: null, neckCm: 24.5, backCm: null, usualSize: "S" },
      }),
    );
    expect(onSaved).toHaveBeenCalledWith(pet);
  });

  it("refuses a measurement that is not a number", async () => {
    const user = userEvent.setup();
    renderWithAuth(<PetClothingSizeCard pet={pet} onSaved={jest.fn()} />);

    await user.click(screen.getByRole("button", { name: "Ubah" }));
    await user.type(screen.getByLabelText(/Panjang punggung/), "abc");
    await user.click(screen.getByRole("button", { name: "Simpan ukuran baju" }));

    expect(await screen.findByText("Isi angka 0–300 cm.")).toBeInTheDocument();
    expect(mocked.update).not.toHaveBeenCalled();
  });

  it("has no Ubah for a role that may not edit pets", () => {
    renderWithAuth(<PetClothingSizeCard pet={pet} onSaved={jest.fn()} />, {
      isSuperAdmin: false,
      permissions: [{ feature: "pets", actions: ["read"] }],
    });
    expect(screen.queryByRole("button", { name: "Ubah" })).not.toBeInTheDocument();
  });
});
