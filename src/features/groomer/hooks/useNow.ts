"use client";

import { useEffect, useState } from "react";

/**
 * The current time, ticking every second while `active` — for a stopwatch.
 *
 * `active` false slows it to once a minute rather than every second, so a
 * screen with nothing running does not wake the phone needlessly — but
 * "Booking berikutnya" still moves on when its hour passes.
 */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), active ? 1000 : 60_000);
    return () => window.clearInterval(timer);
  }, [active]);

  return now;
}
