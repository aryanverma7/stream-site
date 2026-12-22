"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SITE_NAMES, type Mode } from "./flatImport";
import type { Contact, HouseholdCounts } from "./useHousehold";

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
  /** "areas": today's form; "commute": between two offices (sent as the backend's `commute` block). */
  search_mode: "areas" | "commute";
  offices: Office[];
  max_ttt_min: number;
  max_gap_min: number;
  travel_mode: "car" | "motorcycle";
  nearby_required: string[];
}

export interface Office {
  label: string;
  address: string;
}

export interface FlatOptions {
  amenities: string[];
  furnishing: string[];
  scraped: string[];
  /** Sources that need the headless browser; the hub lists them only when one is set up (admin searches only). */
  browser?: string[];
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
  // Newer backends (tasks 066/068); optional so an older hub still renders.
  images?: string[];
  offers?: Offer[];
  price_low?: number | null;
  price_high?: number | null;
  nearby?: Record<string, { count: number; nearest: { name: string | null; m: number } | null }> | null;
  nearby_score?: number | null;
  approx?: boolean;
  commute?: Commute | null;
  // Task 070: the household's view of it, worked out on every poll.
  household?: HouseholdCounts;
  contact?: Contact | null;
  hidden?: boolean;
  /** Task 163: whether the hub can get the owner's number, or a person saves it by hand; absent on an older hub. */
  contact_mode?: "reveal" | "manual";
  /** Set by useFlatLists: the hub kept no copy of this listing, only its site, id and the household's view of it. */
  stub?: boolean;
}

export interface Offer {
  source: string;
  url: string | null;
  price: number | null;
  posted_by: string | null;
  posted_on?: string | null;
}

export interface Times {
  login_min: number;
  logout_min: number;
  ttt_min: number;
}

export interface Commute {
  people: (Times & { label: string; by_provider?: Partial<Record<Provider, Times | null>> })[];
  gap_min: number;
  worst_min: number;
}

export type Provider = "google";
export const PROVIDERS: [Provider, string][] = [["google", "Google"]];

/** The backend's 500 m categories, with the icon the card shows. */
export const NEARBY: [string, string, string][] = [
  ["metro", "Metro", "🚇"],
  ["bus_stop", "Bus stop", "🚌"],
  ["grocery", "Grocery", "🛒"],
  ["pharmacy", "Pharmacy", "💊"],
  ["hospital", "Hospital", "🏥"],
  ["atm", "ATM / bank", "🏧"],
  ["gym", "Gym", "🏋"],
  ["park", "Park", "🌳"],
  ["school", "School", "🏫"],
  ["restaurant", "Food", "🍽"],
  ["salon", "Salon", "💇"],
  ["petrol", "Petrol", "⛽"],
];

export interface FlatResult {
  counts: { found: number; in_areas: number; shown: number; by_source: Record<string, number> };
  errors: Record<string, string>;
  listings: Listing[];
  /** How many listings the household's rules left out of `listings` (absent from an older hub). */
  hidden_count?: number;
  commute_areas?: string[];
  offices?: { label: string; lat: number; lon: number }[];
}

/** One site's state in a running search (hub task 122); an older hub sends no `sources`. */
export interface SourceStatus {
  state: "waiting" | "fetching" | "done" | "failed" | "skipped";
  area?: string | null;
  areas_done?: number;
  areas_total?: number;
  listings?: number;
  error?: string | null;
}

export interface FlatJob {
  status: "running" | "done" | "failed";
  progress: string[];
  sources?: Record<string, SourceStatus>;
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
  search_mode: "areas",
  offices: [
    { label: "Me", address: "" },
    { label: "Roommate", address: "" },
  ],
  max_ttt_min: 60,
  max_gap_min: 10,
  travel_mode: "car",
  nearby_required: [],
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
  search_mode: (v) => v === "areas" || v === "commute",
  offices: (v) =>
    Array.isArray(v) &&
    v.length === 2 &&
    v.every((o) => o && typeof o === "object" && typeof o.label === "string" && typeof o.address === "string"),
  max_ttt_min: num,
  max_gap_min: num,
  travel_mode: (v) => v === "car" || v === "motorcycle",
  nearby_required: strs,
};

/**
 * The body POST /api/flats/search takes: the commute fields folded into `commute` (null in areas mode). Hidden flats
 * (disliked, called, revealed) come back, marked, only when `showHidden` is asked for; otherwise only their count.
 */
export function toPayload(q: FlatQuery, showHidden = false) {
  const { search_mode, offices, max_ttt_min, max_gap_min, travel_mode, ...rest } = q;
  const hidden = showHidden ? { show_hidden: true } : {};
  if (search_mode !== "commute") return { ...rest, ...hidden, commute: null };
  const named = offices.map((o, i) => ({ label: o.label.trim() || DEFAULT_QUERY.offices[i].label, address: o.address.trim() }));
  return { ...rest, ...hidden, commute: { offices: named, max_ttt_min, max_gap_min, travel_mode } };
}

/** Offers cheapest first, unknown price last (the backend sends them so; an older one may not). */
export const sortOffers = (offers: Offer[]) => [...offers].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));

/** A 429's retry_after seconds, as the page says it. */
export function retryText(seconds: unknown): string {
  const m = typeof seconds === "number" && seconds > 0 ? Math.ceil(seconds / 60) : 1;
  return `Too many searches. Try again in ${m} minute${m === 1 ? "" : "s"}.`;
}

const STEP_NAMES: Record<string, string> = {
  ...SITE_NAMES,
  nearby: "Nearby places",
  overpass: "Nearby places",
  commute: "Commute routes",
  route: "Commute routes",
  routes: "Commute routes",
  photos: "Photos",
};

/** The loading screen's headline: the source a job message is about, or null when it names none. */
export function fetchingWhat(line: string | undefined): string | null {
  const w = /^\s*([a-z0-9]+)/i.exec(line ?? "")?.[1]?.toLowerCase();
  return (w && STEP_NAMES[w]) || null;
}

/** A saved search, field by field: a field of the wrong type gets its default, never a crash. */
export function sanitizeQuery(saved: unknown): FlatQuery {
  const s = saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
  const out = { ...DEFAULT_QUERY } as Record<string, unknown>;
  for (const k of Object.keys(VALID) as (keyof FlatQuery)[]) if (VALID[k](s[k])) out[k] = s[k];
  return out as unknown as FlatQuery;
}

/** The browser's storage, or undefined where reading it throws (site data blocked): then nothing is remembered. */
export function safeStorage(kind: "localStorage" | "sessionStorage" = "localStorage"): Storage | undefined {
  try {
    return globalThis[kind];
  } catch {
    return undefined;
  }
}

function loadQuery(storage: Storage | undefined): FlatQuery {
  try {
    return sanitizeQuery(JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_QUERY; // a corrupt entry is just no entry
  }
}

export const JOB_KEY = "flats.job";
interface SavedJob {
  id: string;
  user: string;
  query: FlatQuery;
  withHidden: boolean;
}

/** This tab's last job, so a reload keeps its results; another username's is never used (and is dropped). */
function loadJob(session: Storage | undefined, user: string): SavedJob | null {
  try {
    const j = JSON.parse(session?.getItem(JOB_KEY) ?? "null");
    if (!j) return null;
    if (user && j.user === user && typeof j.id === "string") return { id: j.id, user, query: sanitizeQuery(j.query), withHidden: j.withHidden === true };
    session?.removeItem(JOB_KEY);
  } catch {
    /* a corrupt entry is just no entry */
  }
  return null;
}

const STARTED: FlatJob = { status: "running", progress: [], result: null, error: null };

/** Failed polls in a row (network errors, 5xx) after which the job is given up. */
export const MAX_POLL_FAILS = 20;

export const RESTARTED =
  "The hub restarted during this search. These are the flats found before it stopped; search again for the rest.";
export const RESTARTED_EMPTY = "The hub restarted before any flats came in. Search again.";
const STOPPED = "stopped: the hub restarted";

/**
 * A job the hub lost mid-search (restart, or out of reach for good), kept as far as it got: unfinished sources are
 * marked stopped (in `sources` and, when there is a result, in its `errors`). Null when it had nothing to keep.
 */
export function stoppedJob(j: FlatJob | null): FlatJob | null {
  if (!j || (!j.result && !j.sources)) return null;
  const open = (s: SourceStatus) => s.state === "waiting" || s.state === "fetching";
  const sources = j.sources && Object.fromEntries(
    Object.entries(j.sources).map(([k, s]) => [k, open(s) ? { ...s, state: "failed" as const, error: STOPPED } : s]),
  );
  const stopped = Object.keys(j.sources ?? {}).filter((k) => open(j.sources![k]));
  const result = j.result && { ...j.result, errors: { ...j.result.errors, ...Object.fromEntries(stopped.map((k) => [k, STOPPED])) } };
  return { ...j, status: "failed", sources, result };
}

/** Wait before the next poll after `fails` failed polls in a row: doubling, at most 15 s. */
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

export type SortKey = "sent" | "society" | "price" | "area" | "newest";

/** The results view's client-side sort and quick text filter; never mutates its input. */
export function arrange(listings: Listing[], sort: SortKey, text: string): Listing[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (l: Listing) =>
    [l.title, l.society_name, l.locality, l.area, l.furnishing, l.source, l.posted_by].filter(Boolean).join(" ").toLowerCase();
  const kept = words.length ? listings.filter((l) => words.every((w) => hay(l).includes(w))) : [...listings];
  const area = (l: Listing) => l.carpet_sqft ?? l.builtup_sqft ?? -1;
  const last = (v: number | null) => v ?? Infinity; // unknown price sorts last
  const cmp: Record<SortKey, (a: Listing, b: Listing) => number> = {
    sent: () => 0, // the backend's order (commute mode: best commute first); sort is stable
    society: (a, b) => b.society_score - a.society_score || last(a.price) - last(b.price),
    price: (a, b) => last(a.price) - last(b.price),
    area: (a, b) => area(b) - area(a),
    newest: (a, b) => (b.first_seen ?? "").localeCompare(a.first_seen ?? ""),
  };
  return kept.sort(cmp[sort]);
}

/**
 * The flats page's data: options, the search form (remembered in localStorage when a search starts),
 * starting a search and polling its job every `pollMs` until it is done or failed. With a `user`, the job is kept in
 * sessionStorage and picked up again after a reload.
 */
export function useFlatSearch({ pollMs = 2000, storage = safeStorage(), session = safeStorage("sessionStorage"), user = "" }: { pollMs?: number; storage?: Storage; session?: Storage; user?: string } = {}) {
  const [saved] = useState(() => loadJob(session, user));
  const [options, setOptions] = useState<FlatOptions | null>(null);
  const [query, setQueryState] = useState<FlatQuery>(() => loadQuery(storage));
  const [job, setJob] = useState<FlatJob | null>(saved && STARTED);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [restarted, setRestarted] = useState(false); // the hub lost the job; `job` holds what it had sent
  const [keysMissing, setKeysMissing] = useState(false);
  const [withHidden, setWithHidden] = useState(!!saved?.withHidden); // the running or last search asked for the hidden flats
  const last = useRef<FlatQuery | null>(saved?.query ?? null); // the query of the search the hub last took
  const [lastQuery, setLastQuery] = useState<FlatQuery | null>(saved?.query ?? null); // the same, for rendering its results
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
   * unmount ends the loop. A job `resumed` after a reload is asked for at once, and a 404 on it just clears it: the
   * hub forgot it while nobody was watching.
   */
  const poll = useCallback(
    async (id: string, me: number, resumed = false) => {
      const stale = () => !alive.current || gen.current !== me;
      let got: FlatJob | null = null; // the last job this poll received
      const end = (message: string, expired = false) => {
        setReconnecting(false);
        setSessionExpired(expired);
        setError(message);
        setJob((j) => (j ? { ...j, status: "failed" } : j));
      };
      /** The hub lost the job: keep what it had sent, or say so plainly when it sent nothing yet. */
      const lost = (message: string) => {
        const kept = stoppedJob(got);
        if (!kept) return end(message);
        setReconnecting(false);
        setSessionExpired(false);
        setError(kept.result ? RESTARTED : RESTARTED_EMPTY);
        setRestarted(!!kept.result);
        setJob(kept);
      };
      const forget = () => session?.removeItem(JOB_KEY);
      let fails = 0;
      for (let first = resumed; ; first = false) {
        await new Promise<void>((r) => (timer.current = setTimeout(r, first ? 0 : pollDelay(pollMs, fails))));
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
        if (status === 404) {
          forget();
          if (!resumed || got) return lost("Lost the search (the server no longer knows it). Search again.");
          setReconnecting(false);
          return setJob(null);
        }
        if (status >= 400 && status < 500) {
          forget();
          return end(`The hub refused the search (status ${status}). Search again.`);
        }
        if (!res?.ok || !body || typeof body.status !== "string") {
          if (++fails >= MAX_POLL_FAILS) return lost("Lost touch with the hub for too long. Search again.");
          setReconnecting(true);
          continue;
        }
        fails = 0;
        setReconnecting(false);
        got = body;
        setJob(body);
        if (body.status !== "running") return;
      }
    },
    [pollMs, session],
  );

  useEffect(() => {
    if (saved) void poll(saved.id, ++gen.current, true);
  }, [saved, poll]);

  /**
   * Starts a search (with the hidden flats too when `showHidden`); true once the hub took it, false when it refused.
   * `again` repeats the last search's query, not the form's unsaved edits. `patch` is a form change made in this same
   * click, which `query` does not have yet.
   */
  const search = useCallback(async (showHidden = false, again = false, patch: Partial<FlatQuery> = {}): Promise<boolean> => {
    const q = again && last.current ? last.current : { ...query, ...patch };
    setStarting(true);
    setError(null);
    setSessionExpired(false);
    setRestarted(false);
    setKeysMissing(false);
    if (!again) {
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(q));
      } catch {
        /* private mode: not remembered, still searched */
      }
    }
    try {
      const res = await fetch("/api/flats/search", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toPayload(q, showHidden)),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409) throw new Error("A search is already running. Wait for it to finish.");
      if (res.status === 429) throw new Error(retryText(body.retry_after));
      if (res.status === 401) {
        setSessionExpired(true);
        throw new Error("Your session expired. Log in again.");
      }
      // A commute search with no route key: "Add a Google Routes key in Settings"; the page links Settings for the admin.
      if (res.status === 400 && q.search_mode === "commute" && /\bkey\b/i.test(body.error ?? "")) setKeysMissing(true);
      if (!res.ok) throw new Error(body.error ?? `Search failed (${res.status})`);
      setJob(STARTED);
      try {
        if (user) session?.setItem(JOB_KEY, JSON.stringify({ id: body.job, user, query: q, withHidden: showHidden } satisfies SavedJob));
      } catch {
        /* storage full or blocked: a reload loses the results */
      }
      setWithHidden(showHidden);
      last.current = q;
      setLastQuery(q);
      setReconnecting(false);
      void poll(body.job, ++gen.current);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
      return false;
    } finally {
      setStarting(false);
    }
  }, [query, storage, session, user, poll]);

  const running = starting || job?.status === "running";
  return { options, query, setQuery, job, error, sessionExpired, restarted, keysMissing, running, reconnecting, search, withHidden, lastQuery };
}

export interface FlatMe {
  username: string;
  role: string;
}

/** GET /api/flats/me: undefined while asking, null when signed out (401) or the hub is unreachable. */
export function useFlatMe(): FlatMe | null | undefined {
  const [me, setMe] = useState<FlatMe | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetch("/api/flats/me", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => alive && setMe(b && typeof b.username === "string" && typeof b.role === "string" ? b : null))
      .catch(() => alive && setMe(null));
    return () => {
      alive = false;
    };
  }, []);
  return me;
}
