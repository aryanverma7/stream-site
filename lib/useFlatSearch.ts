"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Mode } from "./flatImport";

/** The backend's `Query` (flats/models.py), as the search form edits it. */
export interface FlatQuery {
  mode: Mode;
  city: string;
  areas: string[];
  bhk: number[];
  price_min: number | null;
  price_max: number | null;
  carpet_min: number | null;
  carpet_max: number | null;
  furnishing: string[];
  must_have: string[];
  society: "strict" | "likely" | "any";
  tenant: string | null;
  posted_by: string | null;
  radius_km: number;
  sources: string[];
  include_imported: boolean;
}

export interface FlatOptions {
  amenities: string[];
  furnishing: string[];
  scraped: string[];
  imported: string[];
  society: string[];
  tenant: string[];
  posted_by: string[];
}

export interface Listing {
  source: string;
  id: string;
  url: string;
  mode: Mode;
  price: number | null;
  bhk: number | null;
  title: string;
  deposit: number | null;
  carpet_sqft: number | null;
  builtup_sqft: number | null;
  furnishing: string | null;
  floor: number | null;
  total_floors: number | null;
  society_name: string | null;
  locality: string | null;
  posted_by: string | null;
  posted_at: string | null;
  image: string | null;
  area: string | null;
  distance_km: number | null;
  society_score: number;
  society_verdict: string;
  society_reasons: string[];
  unverified: string[];
  also_on: { source?: string; url?: string }[];
  first_seen: string | null;
}

export interface FlatResult {
  counts: { found: number; in_areas: number; shown: number; by_source: Record<string, number> };
  errors: Record<string, string>;
  listings: Listing[];
}

export interface FlatJob {
  status: "running" | "done" | "failed";
  progress: string[];
  result: FlatResult | null;
  error: string | null;
}

export const DEFAULT_QUERY: FlatQuery = {
  mode: "rent",
  city: "",
  areas: [],
  bhk: [],
  price_min: null,
  price_max: null,
  carpet_min: null,
  carpet_max: null,
  furnishing: [],
  must_have: [],
  society: "likely",
  tenant: null,
  posted_by: null,
  radius_km: 3,
  sources: ["magicbricks", "nobroker", "squareyards"],
  include_imported: true,
};

export const STORAGE_KEY = "flats.lastSearch";

const strs = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const numOrNull = (v: unknown) => v === null || num(v);
const strOrNull = (v: unknown) => v === null || typeof v === "string";

/** What each saved field must look like to be used; anything else falls back to the default. */
const VALID: { [K in keyof FlatQuery]: (v: unknown) => boolean } = {
  mode: (v) => v === "rent" || v === "buy",
  city: (v) => typeof v === "string",
  areas: strs,
  bhk: (v) => Array.isArray(v) && v.every(num),
  price_min: numOrNull,
  price_max: numOrNull,
  carpet_min: numOrNull,
  carpet_max: numOrNull,
  furnishing: strs,
  must_have: strs,
  society: (v) => v === "strict" || v === "likely" || v === "any",
  tenant: strOrNull,
  posted_by: strOrNull,
  radius_km: num,
  sources: strs,
  include_imported: (v) => typeof v === "boolean",
};

/** A saved search, field by field: a field of the wrong type gets its default, never a crash. */
export function sanitizeQuery(saved: unknown): FlatQuery {
  const s = saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
  const out = { ...DEFAULT_QUERY } as Record<string, unknown>;
  for (const k of Object.keys(VALID) as (keyof FlatQuery)[]) if (VALID[k](s[k])) out[k] = s[k];
  return out as unknown as FlatQuery;
}

function loadQuery(storage: Storage | undefined): FlatQuery {
  try {
    return sanitizeQuery(JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_QUERY; // a corrupt entry is just no entry
  }
}

/** Wait before the next poll after `fails` failed polls in a row: doubling, at most 15 s. */
/** Failed polls in a row (network errors, 5xx) after which the job is given up. */
export const MAX_POLL_FAILS = 20;

export const pollDelay = (pollMs: number, fails: number) => Math.min(pollMs * 2 ** fails, 15_000);

/** "₹45,000/mo" when renting; lakh/crore when buying. */
export function formatPrice(rupees: number | null, mode: Mode): string {
  if (rupees == null) return "Price not stated";
  if (mode === "rent") return `₹${rupees.toLocaleString("en-IN")}/mo`;
  return lakhCrore(rupees);
}

export function lakhCrore(rupees: number): string {
  const trim = (n: number) => n.toFixed(2).replace(/\.?0+$/, "");
  if (rupees >= 1e7) return `₹${trim(rupees / 1e7)} Cr`;
  if (rupees >= 1e5) return `₹${trim(rupees / 1e5)} L`;
  return `₹${rupees.toLocaleString("en-IN")}`;
}

/** First seen today (local date) = new since the last search. */
export function isNew(firstSeen: string | null, today = new Date()): boolean {
  if (!firstSeen) return false;
  const d = today.toLocaleDateString("en-CA"); // YYYY-MM-DD
  return firstSeen.slice(0, 10) === d;
}

export type SortKey = "society" | "price" | "area" | "newest";

/** The results view's client-side sort and quick text filter; never mutates its input. */
export function arrange(listings: Listing[], sort: SortKey, text: string): Listing[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (l: Listing) =>
    [l.title, l.society_name, l.locality, l.area, l.furnishing, l.source, l.posted_by].filter(Boolean).join(" ").toLowerCase();
  const kept = words.length ? listings.filter((l) => words.every((w) => hay(l).includes(w))) : [...listings];
  const area = (l: Listing) => l.carpet_sqft ?? l.builtup_sqft ?? -1;
  const last = (v: number | null) => v ?? Infinity; // unknown price sorts last
  const cmp: Record<SortKey, (a: Listing, b: Listing) => number> = {
    society: (a, b) => b.society_score - a.society_score || last(a.price) - last(b.price),
    price: (a, b) => last(a.price) - last(b.price),
    area: (a, b) => area(b) - area(a),
    newest: (a, b) => (b.first_seen ?? "").localeCompare(a.first_seen ?? ""),
  };
  return kept.sort(cmp[sort]);
}

/**
 * The flats page's data: options, the search form (remembered in localStorage when a search starts),
 * starting a search and polling its job every `pollMs` until it is done or failed.
 */
export function useFlatSearch({ pollMs = 2000, storage = globalThis.localStorage }: { pollMs?: number; storage?: Storage } = {}) {
  const [options, setOptions] = useState<FlatOptions | null>(null);
  const [query, setQueryState] = useState<FlatQuery>(() => loadQuery(storage));
  const [job, setJob] = useState<FlatJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const gen = useRef(0);

  useEffect(() => {
    alive.current = true;
    fetch("/api/flats/options", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`status ${r.status}`))))
      .then((o) => alive.current && setOptions(o))
      .catch(() => alive.current && setError("Couldn't read the search options"));
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const setQuery = useCallback((patch: Partial<FlatQuery>) => setQueryState((q) => ({ ...q, ...patch })), []);

  /**
   * Polls one job until the server says done/failed or refuses it. A 404 or any other 4xx (401/403 or a redirect to
   * the login page: the session expired) ends the job. A network error, a 5xx or a 200 whose body is not a job is a
   * blip: keep polling with backoff and say "reconnecting", up to MAX_POLL_FAILS in a row. A newer search (gen) or
   * unmount ends the loop.
   */
  const poll = useCallback(
    async (id: string, me: number) => {
      const stale = () => !alive.current || gen.current !== me;
      const end = (message: string, expired = false) => {
        setReconnecting(false);
        setSessionExpired(expired);
        setError(message);
        setJob((j) => (j ? { ...j, status: "failed" } : j));
      };
      let fails = 0;
      for (;;) {
        await new Promise<void>((r) => (timer.current = setTimeout(r, pollDelay(pollMs, fails))));
        if (stale()) return;
        let res: Response | null = null;
        let body: FlatJob | null = null;
        try {
          res = await fetch(`/api/flats/search/${encodeURIComponent(id)}`, { credentials: "same-origin" });
          body = await res.json();
        } catch {
          /* no answer (res null) or not JSON (res kept, with its real status) */
        }
        if (stale()) return;
        const status = res?.status ?? 0;
        if (status === 401 || status === 403 || res?.redirected) return end("Your session expired. Log in again.", true);
        if (status === 404) return end("Lost the search (the server no longer knows it). Search again.");
        if (status >= 400 && status < 500) return end(`The hub refused the search (status ${status}). Search again.`);
        if (!res?.ok || !body || typeof body.status !== "string") {
          if (++fails >= MAX_POLL_FAILS) return end("Lost touch with the hub for too long. Search again.");
          setReconnecting(true);
          continue;
        }
        fails = 0;
        setReconnecting(false);
        setJob(body);
        if (body.status !== "running") return;
      }
    },
    [pollMs],
  );

  const search = useCallback(async () => {
    setStarting(true);
    setError(null);
    setSessionExpired(false);
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(query));
    } catch {
      /* private mode: not remembered, still searched */
    }
    try {
      const res = await fetch("/api/flats/search", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(query),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409) throw new Error("A search is already running. Wait for it to finish.");
      if (!res.ok) throw new Error(body.error ?? `Search failed (${res.status})`);
      setJob({ status: "running", progress: [], result: null, error: null });
      setReconnecting(false);
      void poll(body.job, ++gen.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setStarting(false);
    }
  }, [query, storage, poll]);

  const running = starting || job?.status === "running";
  return { options, query, setQuery, job, error, sessionExpired, running, reconnecting, search };
}
