"use client";

import { useCallback, useEffect, useState } from "react";

/** A time from the backend: epoch seconds, or an ISO string. */
export type When = number | string | null;

export interface ScraperAlert {
  id: number;
  at?: When;
  source?: string;
  kind?: string;
  message?: string;
  acked?: boolean | number;
}

export interface ScraperSource {
  name: string;
  /** Seconds left on the refusal backoff; null/absent = not waiting. */
  wait_seconds?: number | null;
  blocked_n?: number | null;
  last_alert?: ScraperAlert | When;
  last_ok?: When;
}

/** `GET /api/flats/admin/health`. Every field optional: the backend may be older than the site. */
export interface ScraperHealth {
  sources?: ScraperSource[];
  alerts?: ScraperAlert[];
  unacked?: number;
  /** Set by the hook, not the backend: when this answer arrived (epoch seconds), so a wait can show its reset time. */
  fetched_at?: number;
}

export const SCRAPER_POLL_INTERVAL_MS = 15000;
const URL = "/api/flats/admin/health";

/**
 * Polls the flat finder's scraper health, like useAdminStatus: `loading` only for fetches a
 * person waits on, a failed background poll keeps the last data, no polling while hidden.
 * `tooOld` is a 404: a backend from before the route.
 */
export function useScraperHealth() {
  const [health, setHealth] = useState<ScraperHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [tooOld, setTooOld] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback((visible: boolean) => {
    if (visible) setLoading(true);
    return fetch(URL, { credentials: "same-origin" })
      .then((res) => {
        if (res.status === 404) {
          setTooOld(true);
          return;
        }
        if (!res.ok) throw new Error(`status ${res.status}`);
        return res.json().then((data: ScraperHealth) => {
          setHealth({ ...data, fetched_at: Date.now() / 1000 });
          setTooOld(false);
          setError(false);
        });
      })
      .catch(() => setError(true))
      .finally(() => {
        if (visible) setLoading(false);
      });
  }, []);

  /** POST/DELETE an admin action, then reload. */
  const act = useCallback(
    async (path: string, method: "POST" | "DELETE" = "POST", body?: unknown) => {
      setBusy(true);
      try {
        const res = await fetch(`/api/flats/admin/${path}`, {
          method,
          credentials: "same-origin",
          headers: body === undefined ? undefined : { "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!res.ok) setError(true);
        await load(false);
        return res.ok;
      } catch {
        setError(true);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-time load, same as useAdminStatus
    load(true);
  }, [load]);

  useEffect(() => {
    const hidden = () => document.visibilityState === "hidden";
    const timer = setInterval(() => {
      if (!hidden()) load(false);
    }, SCRAPER_POLL_INTERVAL_MS);
    const onVisibility = () => {
      if (!hidden()) load(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  return { health, loading, error, tooOld, busy, act, refresh: () => load(true) };
}

export type ScraperHealthState = ReturnType<typeof useScraperHealth>;
