"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface GoogleApiUsage {
  today: number;
  month: number;
  /** Daily limit; 0 = off. */
  cap_day: number;
}

/** `GET/PUT /api/flats/admin/google`. Fields optional: never trust a reply's shape. */
export interface GoogleUsage {
  routes?: GoogleApiUsage;
  places?: GoogleApiUsage;
  note?: string;
}

const URL = "/api/flats/admin/google";

/**
 * The hub's count of billed Google requests and its daily caps. Loads on mount and again whenever
 * `refreshKey` changes (the scraper-health poll's `fetched_at`), so it has no poll loop of its own.
 * `unavailable` is a 404/403: a backend from before the route.
 */
export function useGoogleUsage(refreshKey?: unknown) {
  const [usage, setUsage] = useState<GoogleUsage | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Only the newest request may write: a background load landing after a save must not undo it.
  const seq = useRef(0);

  const load = useCallback(() => {
    const mine = ++seq.current;
    return fetch(URL, { credentials: "same-origin" })
      .then((res) => {
        if (mine !== seq.current) return;
        if (res.status === 404 || res.status === 403) {
          setUnavailable(true);
          return;
        }
        if (!res.ok) return; // keep the last answer
        return res.json().then((data: GoogleUsage) => {
          if (mine !== seq.current) return;
          setUsage(data);
          setUnavailable(false);
        });
      })
      .catch(() => {});
  }, []);

  /** PUT both caps. Resolves true on success; a refusal's text lands in `saveError`. */
  const save = useCallback(async (routesPerDay: number, placesPerDay: number) => {
    const mine = ++seq.current;
    setSaving(true);
    setSaveError(null);
    let ok = false;
    try {
      const res = await fetch(URL, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routes_per_day: routesPerDay, places_per_day: placesPerDay }),
      });
      const data = await res.json().catch(() => null);
      ok = res.ok;
      if (ok) {
        if (mine === seq.current && data) setUsage(data as GoogleUsage);
      } else {
        setSaveError((data as { error?: string } | null)?.error || `That did not work (status ${res.status}).`);
      }
    } catch {
      setSaveError("That did not work (no answer from the backend).");
    }
    setSaving(false);
    return ok;
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  return { usage, unavailable, saving, saveError, save };
}

export type GoogleUsageState = ReturnType<typeof useGoogleUsage>;
