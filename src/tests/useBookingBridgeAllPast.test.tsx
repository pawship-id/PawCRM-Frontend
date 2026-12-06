import { renderHook, waitFor } from "@testing-library/react";

import { useBookingBridge } from "@/features/booking/hooks/useBookingBridge";
import { bookingService } from "@/services/booking.service";

jest.mock("@/services/booking.service");

const mocked = bookingService as jest.Mocked<typeof bookingService>;

/*
  THE TILL REACHES BACK LIKE FAKTUR BARU (4 December 2026): every unbilled
  booking up to today, not today's alone.
*/
it("asks for every unbilled booking up to today", async () => {
  mocked.bridge.mockResolvedValue([]);
  mocked.bridgeTrips.mockResolvedValue([]);

  renderHook(() => useBookingBridge("cust-1"));

  await waitFor(() =>
    expect(mocked.bridge).toHaveBeenCalledWith("cust-1", undefined, undefined, true),
  );
});
