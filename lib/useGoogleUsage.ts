"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface GoogleApiUsage {
  today: number;
  month: number;
  /** Daily limit; 0 = off. */
  cap_day: number;
  month_free_left?: number;
}

export interface GoogleSpend {
  today_inr?: number;
  month_inr?: number;
  routes_month_inr?: number;
  places_month_inr?: number;
  /** 0 = no monthly limit. */
  month_limit_inr?: number;
}

/** `GET/PUT /api/flats/admin/google`. Fields optional: never trust a reply's shape. */
export interface GoogleUsage {
  routes?: GoogleApiUsage;
  places?: GoogleApiUsage;
  enabled?: boolean;
  spend?: GoogleSpend;
  /** Why an api is refused now: "stopped", "daily", "monthly", or null. */
  blocked?: { routes?: string | null; places?: string | null };
  note?: string;
}

export interface GoogleSettings {
  routes_per_day: number;
  places_per_day: number;
  enabled?: boolean;
  month_limit_inr?: number;
}

const URL = "/api/flats/admin/google";

/**
 * The hub's count of billed Google requests, its estimated spend and its limits. Loads on mount and
 * again whenever `refreshKey` changes (the scraper-health poll's `fetched_at`), so it has no poll loop
 * of its own. `unavailable` is a 404/403: a backend from before the route.
 */
export function useGoogleUsage(refreshKey?: unknown) {
  const [usage, setUsage] = useState<GoogleUsage | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Only the newest load may write; a save bumps it after applying, so an older load cannot undo it.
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

  /** PUT the settings. Resolves true on success; a refusal's text lands in `saveError`. */
  const save = useCallback(async (settings: GoogleSettings) => {
    setSaving(true);
    setSaveError(null);
    let ok = false;
    try {
      const res = await fetch(URL, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json().catch(() => null);
      ok = res.ok;
      if (ok) {
        // The save is the newest truth: apply it, then outdate any load that started during the PUT.
        if (data) setUsage(data as GoogleUsage);
        seq.current++;
      } else {
        const error = (data as { error?: unknown } | null)?.error;
        setSaveError(typeof error === "string" && error ? error : `That did not work (status ${res.status}).`);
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
