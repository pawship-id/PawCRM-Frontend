import { act, renderHook } from "@testing-library/react";

import { usePosCart, type CartTransportChoice } from "@/features/pos/hooks/usePosCart";
import { posService } from "@/services/pos.service";
import { ApiError } from "@/services/api-error";
import type { PosTransaction } from "@/types/api";

jest.mock("@/services/pos.service");

const mockedPos = posService as jest.Mocked<typeof posService>;

/**
 * PULLING A BOOKING INTO A BASKET KEPT ON THE DEVICE (4 December 2026).
 *
 * A `local-…` basket was sent to the server as it was and refused by the id
 * check — the booking never landed, under a toast that said it had. The basket
 * is moved to the server first now, and the device copy dropped.
 */
const localCart = {
  _id: "local-abc",
  customerId: "cust-1",
  customer: { _id: "cust-1", name: "Rina" },
  items: [
    {
      kind: "product",
      refId: "prod-1",
      qty: "2.0000",
      unitPrice: "10000.0000",
      lineTotal: "20000.0000",
      discount: null,
      bookingId: null,
    },
  ],
  cartDiscount: null,
  otherCharges: [],
  note: "titip",
} as unknown as PosTransaction;

const serverCart = { ...localCart, _id: "srv-1" } as PosTransaction;

function deviceTransports() {
  const local = {
    createCart: jest.fn().mockResolvedValue(localCart),
    updateCart: jest.fn().mockResolvedValue(localCart),
    discard: jest.fn().mockResolvedValue(undefined),
  };
  const choice: CartTransportChoice = { pick: () => local };
  return { local, choice };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedPos.createCart.mockResolvedValue({ ...serverCart, items: [] } as PosTransaction);
  mockedPos.updateCart.mockResolvedValue(serverCart);
  mockedPos.pullBookings.mockResolvedValue({
    ...serverCart,
    bookingIds: ["bk-1"],
  } as PosTransaction);
});

async function withLocalBasket() {
  const { local, choice } = deviceTransports();
  const hook = renderHook(() => usePosCart(choice));
  act(() => hook.result.current.open(localCart));
  return { hook, local };
}

it("moves a device basket to the server before pulling", async () => {
  const { hook, local } = await withLocalBasket();

  let refused: string | null = "unset";
  await act(async () => {
    refused = await hook.result.current.pullBookings(["bk-1"]);
  });

  expect(refused).toBeNull();
  expect(mockedPos.createCart).toHaveBeenCalledWith({ customerId: "cust-1" });
  const [, moved] = mockedPos.updateCart.mock.calls[0];
  expect(moved.items?.[0]).toMatchObject({ kind: "product", refId: "prod-1" });
  expect(moved.note).toBe("titip");
  expect(mockedPos.pullBookings).toHaveBeenCalledWith("srv-1", ["bk-1"]);
  expect(local.discard).toHaveBeenCalledWith("local-abc");
  expect(hook.result.current.cart?._id).toBe("srv-1");
});

it("answers with the refusal instead of resolving quietly", async () => {
  mockedPos.pullBookings.mockRejectedValueOnce(
    new ApiError("Bad", 400, { reason: "Booking itu dibuat untuk cabang lain." }),
  );
  const { hook } = await withLocalBasket();

  let refused: string | null = null;
  await act(async () => {
    refused = await hook.result.current.pullBookings(["bk-1"]);
  });

  expect(refused).toBe("Booking itu dibuat untuk cabang lain.");
});
