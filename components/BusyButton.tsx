"use client";

import type { ButtonHTMLAttributes } from "react";
import { useBusy } from "@/lib/useBusy";

/**
 * A button whose onClick returns a promise: busy, and deaf to clicks, until it settles. aria-disabled, not
 * disabled, so keyboard focus stays on it (and a dialog it opened can hand focus back).
 */
export function BusyButton({ onClick, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & { onClick: () => unknown }) {
  const [busy, run] = useBusy();
  return <button type="button" {...rest} aria-busy={busy} aria-disabled={busy || undefined} onClick={() => void run(onClick)} />;
}
