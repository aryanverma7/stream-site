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

function loadQuery(storage: Storage | undefined): FlatQuery {
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null");
    if (saved && typeof saved === "object") return { ...DEFAULT_QUERY, ...saved };
  } catch {
    /* a corrupt entry is just no entry */
  }
  return DEFAULT_QUERY;
}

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

  /** Polls one job until it stops running; a newer search (gen) or unmount ends the loop. */
  const poll = useCallback(
    async (id: string, me: number) => {
      const wait = () => new Promise<void>((r) => (timer.current = setTimeout(r, pollMs)));
      try {
        for (;;) {
          await wait();
          if (!alive.current || gen.current !== me) return;
          const res = await fetch(`/api/flats/search/${encodeURIComponent(id)}`, { credentials: "same-origin" });
          const body = await res.json();
          if (!alive.current || gen.current !== me) return;
          if (!res.ok) throw new Error(body.error ?? `status ${res.status}`);
          setJob(body);
          if (body.status !== "running") return;
        }
      } catch (err) {
        if (!alive.current || gen.current !== me) return;
        setError(err instanceof Error ? err.message : "Lost the search");
        setJob((j) => (j ? { ...j, status: "failed" } : j));
      }
    },
    [pollMs],
  );

  const search = useCallback(async () => {
    setStarting(true);
    setError(null);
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
      void poll(body.job, ++gen.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setStarting(false);
    }
  }, [query, storage, poll]);

  const running = starting || job?.status === "running";
  return { options, query, setQuery, job, error, running, search };
}
