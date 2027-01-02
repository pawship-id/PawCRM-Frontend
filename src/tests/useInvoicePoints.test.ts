import { act, renderHook, waitFor } from "@testing-library/react";

import { useInvoicePoints, useInvoicePointsCap } from "@/features/sales/hooks/useInvoicePoints";
import { customerInvoiceService } from "@/services/customerInvoice.service";

jest.mock("@/services/customerInvoice.service", () => ({
  customerInvoiceService: { pointsInfo: jest.fn() },
}));

const pointsInfo = customerInvoiceService.pointsInfo as jest.Mock;

function usePoints({ customerId, bill }: { customerId: string; bill: string }) {
  const points = useInvoicePoints({ customerId });
  useInvoicePointsCap(points, bill);
  return points;
}

describe("useInvoicePoints — Pakai poin di faktur (Loyalti B2)", () => {
  beforeEach(() => pointsInfo.mockReset());

  it("reads the cap and shrinks the points when the bill shrinks", async () => {
    pointsInfo.mockResolvedValue({ balance: 50000, maxPoints: 30000, pointValue: 1, minPoints: 0 });
    const { result, rerender } = renderHook((props) => usePoints(props), {
      initialProps: { customerId: "c1", bill: "100000.0000" },
    });

    await waitFor(() => expect(result.current.info?.maxPoints).toBe(30000));
    act(() => result.current.setPoints(30000));
    expect(result.current.amount).toBe("30000");

    pointsInfo.mockResolvedValue({ balance: 50000, maxPoints: 10000, pointValue: 1, minPoints: 0 });
    rerender({ customerId: "c1", bill: "40000.0000" });
    await waitFor(() => expect(result.current.value?.points).toBe(10000));
    expect(pointsInfo).toHaveBeenLastCalledWith("c1", "40000.0000", undefined);
  });

  it("drops the points and the balance when the customer changes", async () => {
    pointsInfo.mockResolvedValue({ balance: 8000, maxPoints: 8000, pointValue: 1, minPoints: 0 });
    const { result, rerender } = renderHook((props) => usePoints(props), {
      initialProps: { customerId: "c1", bill: "100000.0000" },
    });
    await waitFor(() => expect(result.current.info).not.toBeNull());
    act(() => result.current.setPoints(5000));

    rerender({ customerId: "c2", bill: "100000.0000" });
    expect(result.current.value).toBeNull();
    expect(result.current.info).toBeNull();
  });

  it("hides the row when the program is off", async () => {
    pointsInfo.mockResolvedValue(null);
    const { result } = renderHook((props) => usePoints(props), {
      initialProps: { customerId: "c1", bill: "100000.0000" },
    });
    await waitFor(() => expect(pointsInfo).toHaveBeenCalled());
    expect(result.current.info).toBeNull();
    expect(result.current.value).toBeNull();
  });
});
