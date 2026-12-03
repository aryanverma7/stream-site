"use client";

import { useCallback, useRef, useState } from "react";

/** `run(action)` is ignored while an earlier one is in flight; `busy` says one is. For a form's submit; a button alone is BusyButton. */
export function useBusy(): [boolean, (action: () => unknown) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false); // state lags a fast double click by a render
  const run = useCallback(async (action: () => unknown) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await action();
    } catch (e) {
      console.error(e); // actions show their own errors; this is only a guard
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);
  return [busy, run];
}
