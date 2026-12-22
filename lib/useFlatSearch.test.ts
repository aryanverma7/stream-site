import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import {
  arrange,
  DEFAULT_QUERY,
  fetchingWhat,
  formatPrice,
  isNew,
  JOB_KEY,
  MAX_POLL_FAILS,
  RESTARTED,
  RESTARTED_EMPTY,
  pollDelay,
  retryText,
  safeStorage,
  sanitizeQuery,
  sortOffers,
  STORAGE_KEY,
  toPayload,
  useFlatMe,
  useFlatSearch,
  type Listing,
} from "./useFlatSearch";
import { asFetchMock } from "@/lib/testUtils";

const OPTIONS = { amenities: ["lift", "pool"], furnishing: ["furnished"], scraped: ["nobroker"], imported: ["acres99"], society: [], tenant: [], posted_by: [] };
const RESULT = { counts: { found: 3, in_areas: 2, shown: 1, by_source: { nobroker: 3 } }, errors: {}, listings: [] };

function backend(routes: Record<string, () => { status?: number; body: unknown }>) {
  const mock = vi.fn((url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    const r = routes[key]?.() ?? { status: 404, body: { error: "Not found" } };
    const status = r.status ?? 200;
    return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(r.body) });
  });
  global.fetch = asFetchMock(mock);
  return mock;
}

describe("useFlatSearch", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  describe("after a reload", () => {
    let known = true;
    const hub = () => {
      known = true;
      return backend({
        "GET /api/flats/options": () => ({ body: OPTIONS }),
        "POST /api/flats/search": () => ({ status: 202, body: { job: "j1" } }),
        "GET /api/flats/search/j1": () => (known ? { body: { status: "done", progress: [], result: RESULT, error: null } } : { status: 404, body: {} }),
      });
    };
    const searched = async () => {
      const h = renderHook(() => useFlatSearch({ pollMs: 5, user: "sam" }));
      act(() => h.result.current.setQuery({ city: "Pune", areas: ["Baner"] }));
      await act(async () => void (await h.result.current.search(true)));
      await waitFor(() => expect(h.result.current.job?.status).toBe("done"));
      h.unmount();
    };

    it("picks the job up again with its own query", async () => {
      hub();
      await searched();
      const { result } = renderHook(() => useFlatSearch({ pollMs: 5, user: "sam" }));
      expect(result.current.running).toBe(true);
      await waitFor(() => expect(result.current.job?.status).toBe("done"));
      expect(result.current.lastQuery?.areas).toEqual(["Baner"]);
      expect(result.current.withHidden).toBe(true);
    });

    it("clears a job the hub no longer knows without a word", async () => {
      hub();
      await searched();
      known = false;
      const { result } = renderHook(() => useFlatSearch({ pollMs: 5, user: "sam" }));
      await waitFor(() => expect(result.current.job).toBeNull());
      expect(result.current.error).toBeNull();
      expect(sessionStorage.getItem(JOB_KEY)).toBeNull();
    });

    it("never resumes another username's job", async () => {
      const mock = hub();
      await searched();
      mock.mockClear();
      const { result } = renderHook(() => useFlatSearch({ pollMs: 5, user: "kim" }));
      expect(result.current.job).toBeNull();
      await waitFor(() => expect(result.current.options).toEqual(OPTIONS));
      expect(mock.mock.calls.map((c) => c[0])).toEqual(["/api/flats/options"]);
      expect(sessionStorage.getItem(JOB_KEY)).toBeNull();
    });
  });

  it("search again with the hidden flats repeats the last search's query, not the form's unsaved edits", async () => {
    let refuse = false;
    const mock = backend({
      "GET /api/flats/options": () => ({ body: OPTIONS }),
      "POST /api/flats/search": () => (refuse ? { status: 409, body: { error: "busy" } } : { status: 202, body: { job: "j1" } }),
      "GET /api/flats/search/j1": () => ({ body: { status: "done", progress: [], result: RESULT, error: null } }),
    });
    const { result } = renderHook(() => useFlatSearch({ pollMs: 5 }));
    act(() => result.current.setQuery({ city: "Pune", areas: ["Baner"] }));
    await act(async () => void (await result.current.search()));
    act(() => result.current.setQuery({ city: "Pune", areas: ["Wakad"] }));
    await act(async () => expect(await result.current.search(true, true)).toBe(true));
    const posts = mock.mock.calls.filter((c) => c[1]?.method === "POST").map((c) => JSON.parse(String(c[1]!.body)));
    expect(posts[1]).toMatchObject({ areas: ["Baner"], show_hidden: true });
    expect(result.current.withHidden).toBe(true);
    refuse = true;
    await act(async () => expect(await result.current.search(true, true)).toBe(false));
    expect(result.current.error).toBe("A search is already running. Wait for it to finish.");
  });

  it("starts a search, polls the job, and shows the progress then the result", async () => {
    let polls = 0;
    const mock = backend({
      "GET /api/flats/options": () => ({ body: OPTIONS }),
      "POST /api/flats/search": () => ({ status: 202, body: { job: "j1" } }),
      "GET /api/flats/search/j1": () =>
        ++polls < 2
          ? { body: { status: "running", progress: ["nobroker: Baner"], result: null, error: null } }
          : { body: { status: "done", progress: ["nobroker: Baner"], result: RESULT, error: null } },
    });
    const { result } = renderHook(() => useFlatSearch({ pollMs: 5 }));
    await waitFor(() => expect(result.current.options).toEqual(OPTIONS));

    act(() => result.current.setQuery({ city: "Pune", areas: ["Baner"] }));
    await act(async () => {
      await result.current.search();
    });
    await waitFor(() => expect(result.current.job?.status).toBe("done"));
    expect(result.current.job?.result?.counts.shown).toBe(1);
    expect(result.current.running).toBe(false);
    expect(polls).toBe(2);
    const post = mock.mock.calls.find((c) => c[1]?.method === "POST")!;
    expect(JSON.parse(String(post[1]!.body))).toMatchObject({ mode: "rent", city: "Pune", areas: ["Baner"] });
  });

  it("remembers the last search in localStorage", async () => {
    backend({ "GET /api/flats/options": () => ({ body: OPTIONS }), "POST /api/flats/search": () => ({ status: 400, body: { error: "give a city" } }) });
    const { result } = renderHook(() => useFlatSearch({ pollMs: 5 }));
    act(() => result.current.setQuery({ mode: "buy", areas: ["Wakad"] }));
    await act(async () => {
      await result.current.search();
    });
    expect(result.current.error).toBe("give a city");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toMatchObject({ mode: "buy", areas: ["Wakad"] });

    const again = renderHook(() => useFlatSearch({ pollMs: 5 }));
    expect(again.result.current.query.mode).toBe("buy");
    expect(again.result.current.query.areas).toEqual(["Wakad"]);
  });

  it("works with site data blocked: reading localStorage throws, the form starts empty and a search still goes out", async () => {
    vi.spyOn(globalThis, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
    expect(safeStorage()).toBeUndefined();
    const mock = backend({ "GET /api/flats/options": () => ({ body: OPTIONS }), "POST /api/flats/search": () => ({ status: 202, body: { job: "j1" } }) });
    const { result } = renderHook(() => useFlatSearch({ pollMs: 5 }));
    expect(result.current.query).toEqual(DEFAULT_QUERY);
    act(() => result.current.setQuery({ city: "Pune", areas: ["Baner"] }));
    await act(async () => void (await result.current.search()));
    expect(mock.mock.calls.some((c) => c[1]?.method === "POST")).toBe(true);
  });

  it("keeps polling through a network error, a non-JSON body and a 5xx, saying reconnecting", async () => {
    let polls = 0;
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const running = { status: 200, json: () => Promise.resolve({ status: "running", progress: [], result: null, error: null }) };
    const mock = vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/flats/options") return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(OPTIONS) });
      if (init?.method === "POST") return Promise.resolve({ ok: true, status: 202, json: () => Promise.resolve({ job: "j1" }) });
      polls++;
      if (polls === 1) return Promise.resolve({ ok: true, ...running });
      if (polls === 2) return Promise.reject(new TypeError("Failed to fetch"));
      if (polls === 3) return Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError("Unexpected token <")) });
      if (polls === 4) return Promise.resolve({ ok: false, status: 502, json: () => Promise.resolve({ error: "Bad gateway" }) });
      return gate.then(() => ({ ok: true, status: 200, json: () => Promise.resolve({ status: "done", progress: [], result: RESULT, error: null }) }));
    });
    global.fetch = asFetchMock(mock);
    const { result } = renderHook(() => useFlatSearch({ pollMs: 2 }));
    await act(async () => {
      await result.current.search();
    });
    await waitFor(() => expect(result.current.reconnecting).toBe(true));
    expect(result.current.job?.status).toBe("running");
    expect(result.current.error).toBeNull();
    release();
    await waitFor(() => expect(result.current.job?.status).toBe("done"));
    expect(result.current.reconnecting).toBe(false);
    expect(polls).toBe(5);
  });

  it("ends the job when the server no longer knows it (404)", async () => {
    backend({ "GET /api/flats/options": () => ({ body: OPTIONS }), "POST /api/flats/search": () => ({ status: 202, body: { job: "j1" } }) });
    const { result } = renderHook(() => useFlatSearch({ pollMs: 2 }));
    await act(async () => {
      await result.current.search();
    });
    await waitFor(() => expect(result.current.job?.status).toBe("failed"));
    expect(result.current.error).toMatch(/Lost the search/);
  });

  function pollWith(answer: () => Promise<unknown>) {
    let polls = 0;
    global.fetch = asFetchMock(
      vi.fn((url: string, init?: RequestInit) => {
        if (url === "/api/flats/options") return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(OPTIONS) });
        if (init?.method === "POST") return Promise.resolve({ ok: true, status: 202, json: () => Promise.resolve({ job: "j1" }) });
        polls++;
        return answer();
      }),
    );
    return () => polls;
  }
  const notJson = () => Promise.reject(new SyntaxError("Unexpected token <"));

  it("ends the job on 401 and says the session expired", async () => {
    const polls = pollWith(() => Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: "Unauthorized" }) }));
    const { result } = renderHook(() => useFlatSearch({ pollMs: 2 }));
    await act(async () => {
      await result.current.search();
    });
    await waitFor(() => expect(result.current.job?.status).toBe("failed"));
    expect(result.current.error).toMatch(/session expired/);
    expect(result.current.sessionExpired).toBe(true);
    expect(result.current.running).toBe(false);
    expect(polls()).toBe(1);
  });

  it("ends the job on a 404 whose body is HTML", async () => {
    const polls = pollWith(() => Promise.resolve({ ok: false, status: 404, json: notJson }));
    const { result } = renderHook(() => useFlatSearch({ pollMs: 2 }));
    await act(async () => {
      await result.current.search();
    });
    await waitFor(() => expect(result.current.job?.status).toBe("failed"));
    expect(result.current.error).toMatch(/Lost the search/);
    expect(result.current.sessionExpired).toBe(false);
    expect(polls()).toBe(1);
  });

  const PARTIAL = {
    status: "running",
    progress: [],
    sources: {
      nobroker: { state: "done", areas_done: 2, areas_total: 2, listings: 3 },
      magicbricks: { state: "fetching", area: "Baner", areas_done: 1, areas_total: 2, listings: 4 },
      squareyards: { state: "waiting" },
    },
    result: RESULT,
    error: null,
  };
  const keptAfterRestart = (job: ReturnType<typeof useFlatSearch>["job"]) => {
    expect(job?.result?.counts).toEqual(RESULT.counts);
    expect(job?.sources?.nobroker.state).toBe("done");
    expect(job?.sources?.magicbricks).toMatchObject({ state: "failed", error: "stopped: the hub restarted", listings: 4 });
    expect(job?.sources?.squareyards).toMatchObject({ state: "failed", error: "stopped: the hub restarted" });
    expect(job?.result?.errors).toEqual({ magicbricks: "stopped: the hub restarted", squareyards: "stopped: the hub restarted" });
  };

  it("on a 404 after earlier results, keeps them and says the hub restarted", async () => {
    let n = 0;
    const polls = pollWith(() =>
      ++n === 1
        ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(PARTIAL) })
        : Promise.resolve({ ok: false, status: 404, json: notJson }),
    );
    const { result } = renderHook(() => useFlatSearch({ pollMs: 2 }));
    await act(async () => {
      await result.current.search();
    });
    await waitFor(() => expect(result.current.job?.status).toBe("failed"));
    expect(result.current.error).toBe(RESTARTED);
    expect(result.current.running).toBe(false);
    keptAfterRestart(result.current.job);
    expect(result.current.restarted).toBe(true);
    expect(polls()).toBe(2);
  });

  it("on a 404 after only per-site progress (no result yet), keeps the site list but promises no flats", async () => {
    let n = 0;
    pollWith(() =>
      ++n === 1
        ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ...PARTIAL, result: null }) })
        : Promise.resolve({ ok: false, status: 404, json: notJson }),
    );
    const { result } = renderHook(() => useFlatSearch({ pollMs: 2 }));
    await act(async () => {
      await result.current.search();
    });
    await waitFor(() => expect(result.current.job?.status).toBe("failed"));
    expect(result.current.error).toBe(RESTARTED_EMPTY);
    expect(result.current.restarted).toBe(false);
    expect(result.current.job?.result).toBeNull();
    expect(result.current.job?.sources?.magicbricks).toMatchObject({ state: "failed", error: "stopped: the hub restarted" });
    expect(result.current.job?.sources?.nobroker.state).toBe("done");
  });

  it.each([
    [401, "Your session expired. Log in again.", true],
    [400, "The hub refused the search (status 400). Search again.", false],
  ])("a %i after earlier results ends the search with its own error, not the restart banner", async (code, message, expired) => {
    let n = 0;
    pollWith(() =>
      ++n === 1
        ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(PARTIAL) })
        : Promise.resolve({ ok: false, status: code, json: notJson }),
    );
    const { result } = renderHook(() => useFlatSearch({ pollMs: 2 }));
    await act(async () => {
      await result.current.search();
    });
    await waitFor(() => expect(result.current.job?.status).toBe("failed"));
    expect(result.current.error).toBe(message);
    expect(result.current.sessionExpired).toBe(expired);
    expect(result.current.restarted).toBe(false);
  });

  it("after MAX_POLL_FAILS failures with earlier results, keeps them and says the hub restarted", async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      pollWith(() =>
        ++n === 1 ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(PARTIAL) }) : Promise.reject(new TypeError("Failed to fetch")),
      );
      const { result } = renderHook(() => useFlatSearch({ pollMs: 2 }));
      await act(async () => {
        await result.current.search();
      });
      await act(() => vi.advanceTimersByTimeAsync((MAX_POLL_FAILS + 1) * 15_000));
      expect(result.current.job?.status).toBe("failed");
      expect(result.current.error).toBe(RESTARTED);
      expect(result.current.reconnecting).toBe(false);
      expect(result.current.restarted).toBe(true);
      keptAfterRestart(result.current.job);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up after MAX_POLL_FAILS failures in a row", async () => {
    vi.useFakeTimers();
    try {
      const polls = pollWith(() => Promise.reject(new TypeError("Failed to fetch")));
      const { result } = renderHook(() => useFlatSearch({ pollMs: 2 }));
      await act(async () => {
        await result.current.search();
      });
      await act(() => vi.advanceTimersByTimeAsync(MAX_POLL_FAILS * 15_000));
      expect(result.current.job?.status).toBe("failed");
      expect(result.current.error).toMatch(/too long/);
      expect(result.current.reconnecting).toBe(false);
      expect(polls()).toBe(MAX_POLL_FAILS);
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back field by field when the saved search has wrong types", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ mode: "lease", city: "Pune", areas: "Baner", bhk: [2, "3"], must_have: ["pool"], price_max: "50000", price_min: 10000, society: "strict", tenant: 4, radius_km: null, include_imported: "yes", sources: [1] }),
    );
    backend({ "GET /api/flats/options": () => ({ body: OPTIONS }) });
    const { result } = renderHook(() => useFlatSearch({ pollMs: 5 }));
    expect(result.current.query).toEqual({ ...DEFAULT_QUERY, city: "Pune", must_have: ["pool"], price_min: 10000, society: "strict" });
    for (const junk of [null, 5, "x", [1, 2], { areas: null }]) expect(sanitizeQuery(junk)).toEqual(DEFAULT_QUERY);
  });

  it("says a search is already running on 409", async () => {
    backend({ "GET /api/flats/options": () => ({ body: OPTIONS }), "POST /api/flats/search": () => ({ status: 409, body: { error: "A search is already running" } }) });
    const { result } = renderHook(() => useFlatSearch({ pollMs: 5 }));
    await act(async () => {
      await result.current.search();
    });
    expect(result.current.error).toMatch(/already running/);
    expect(result.current.job).toBeNull();
  });
});

const L = (p: Partial<Listing>): Listing =>
  ({ source: "nobroker", id: "x", url: "", mode: "rent", price: null, bhk: 2, title: "", deposit: null, carpet_sqft: null, builtup_sqft: null, furnishing: null, floor: null, total_floors: null, society_name: null, locality: null, posted_by: null, posted_at: null, image: null, area: null, distance_km: null, society_score: 0, society_verdict: "standalone", society_reasons: [], unverified: [], also_on: [], first_seen: null, ...p }) as Listing;

describe("helpers", () => {
  it("backs off doubling up to 15 s", () => {
    expect([0, 1, 2].map((f) => pollDelay(2000, f))).toEqual([2000, 4000, 8000]);
    expect(pollDelay(2000, 10)).toBe(15000);
  });

  it("formats rent in rupees and buying in lakh/crore", () => {
    expect(formatPrice(45000, "rent")).toBe("₹45,000/mo");
    expect(formatPrice(8_500_000, "buy")).toBe("₹85 L");
    expect(formatPrice(12_500_000, "buy")).toBe("₹1.25 Cr");
    expect(formatPrice(null, "buy")).toBe("Price not stated");
  });

  it("calls a listing new only when first seen today", () => {
    const today = new Date(2026, 11, 5, 15);
    expect(isNew("2026-12-05T08:00:00", today)).toBe(true);
    expect(isNew("2026-12-04", today)).toBe(false);
    expect(isNew(null, today)).toBe(false);
  });

  it("sorts and filters without touching the input", () => {
    const list = [
      L({ id: "a", price: 30000, society_score: 1, carpet_sqft: 900, society_name: "Green Acres", first_seen: "2026-12-01" }),
      L({ id: "b", price: 20000, society_score: 5, builtup_sqft: 1200, locality: "Baner", first_seen: "2026-12-05" }),
      L({ id: "c", price: null, society_score: 5, first_seen: "2026-12-03" }),
    ];
    const ids = (ls: Listing[]) => ls.map((l) => l.id);
    expect(ids(arrange(list, "society", ""))).toEqual(["b", "c", "a"]);
    expect(ids(arrange(list, "price", ""))).toEqual(["b", "a", "c"]);
    expect(ids(arrange(list, "area", ""))).toEqual(["b", "a", "c"]);
    expect(ids(arrange(list, "newest", ""))).toEqual(["b", "c", "a"]);
    expect(ids(arrange(list, "society", "green"))).toEqual(["a"]);
    expect(ids(list)).toEqual(["a", "b", "c"]);
  });
});

describe("commute search, offers and sign-in (task 067)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("sends commute null in areas mode and folds the office fields into commute otherwise", () => {
    const areas = toPayload({ ...DEFAULT_QUERY, city: "Bangalore", areas: ["HSR"] });
    expect(areas).toMatchObject({ city: "Bangalore", areas: ["HSR"], commute: null, nearby_required: [] });
    expect(areas).not.toHaveProperty("show_hidden");
    expect(toPayload(DEFAULT_QUERY, true)).toMatchObject({ show_hidden: true });
    for (const k of ["search_mode", "offices", "max_ttt_min", "max_gap_min", "travel_mode"]) expect(areas).not.toHaveProperty(k);

    const q = {
      ...DEFAULT_QUERY,
      search_mode: "commute" as const,
      travel_mode: "motorcycle" as const,
      max_ttt_min: 45,
      offices: [
        { label: " ", address: " ORR, Bellandur " },
        { label: "Sam", address: "Whitefield" },
      ],
    };
    expect(toPayload(q).commute).toEqual({
      offices: [
        { label: "Me", address: "ORR, Bellandur" },
        { label: "Sam", address: "Whitefield" },
      ],
      max_ttt_min: 45,
      max_gap_min: 10,
      travel_mode: "motorcycle",
    });
  });

  it("keeps saved commute fields of the right type and drops the rest", () => {
    const ok = {
      search_mode: "commute",
      offices: [
        { label: "A", address: "x" },
        { label: "B", address: "y" },
      ],
      max_ttt_min: 50,
      max_gap_min: 5,
      travel_mode: "motorcycle",
      nearby_required: ["metro"],
    };
    expect(sanitizeQuery(ok)).toMatchObject(ok);
    const bad = sanitizeQuery({ search_mode: "boat", offices: [{ label: "A", address: "x" }], max_ttt_min: "60", travel_mode: "bus", nearby_required: [1] });
    expect(bad).toMatchObject({ search_mode: "areas", offices: DEFAULT_QUERY.offices, max_ttt_min: 60, travel_mode: "car", nearby_required: [] });
    expect(sanitizeQuery({ offices: [null, { label: "B", address: "y" }] }).offices).toEqual(DEFAULT_QUERY.offices);
  });

  it("sorts offers cheapest first with unknown prices last", () => {
    const o = (source: string, price: number | null) => ({ source, url: null, price, posted_by: null });
    expect(sortOffers([o("a", null), o("b", 40000), o("c", 38000)]).map((x) => x.source)).toEqual(["c", "b", "a"]);
  });

  it("says when to try again and what the loading screen is fetching", () => {
    expect(retryText(1500)).toBe("Too many searches. Try again in 25 minutes.");
    expect(retryText(30)).toBe("Too many searches. Try again in 1 minute.");
    expect(retryText(undefined)).toBe("Too many searches. Try again in 1 minute.");
    expect(fetchingWhat("nobroker: Baner page 1")).toBe("NoBroker");
    expect(fetchingWhat("nearby: 2 tiles")).toBe("Nearby places");
    expect(fetchingWhat("Merging duplicates")).toBeNull();
    expect(fetchingWhat(undefined)).toBeNull();
  });

  it("keeps the backend's order with the 'sent' sort", () => {
    const list = [L({ id: "x", price: 9 }), L({ id: "y", price: 1 }), L({ id: "z", price: 5 })];
    expect(arrange(list, "sent", "").map((l) => l.id)).toEqual(["x", "y", "z"]);
  });

  it("turns a 429 into 'try again in N minutes' and a missing route key into keysMissing", async () => {
    let answer: { status: number; body: unknown } = { status: 429, body: { error: "slow down", retry_after: 600 } };
    backend({ "GET /api/flats/options": () => ({ body: OPTIONS }), "POST /api/flats/search": () => answer });
    const { result } = renderHook(() => useFlatSearch({ pollMs: 5 }));
    let ok = true;
    await act(async () => {
      ok = await result.current.search();
    });
    expect(ok).toBe(false);
    expect(result.current.error).toBe("Too many searches. Try again in 10 minutes.");

    answer = { status: 400, body: { error: "Add a Google Routes key in Settings" } };
    act(() => result.current.setQuery({ search_mode: "commute" }));
    await act(async () => {
      await result.current.search();
    });
    expect(result.current.keysMissing).toBe(true);
    expect(result.current.error).toBe("Add a Google Routes key in Settings");
  });

  it("reads who is signed in, and null on a 401", async () => {
    backend({ "GET /api/flats/me": () => ({ body: { username: "sam", role: "flats" } }) });
    const a = renderHook(() => useFlatMe());
    expect(a.result.current).toBeUndefined();
    await waitFor(() => expect(a.result.current).toEqual({ username: "sam", role: "flats" }));

    backend({ "GET /api/flats/me": () => ({ status: 401, body: { error: "Login required" } }) });
    const b = renderHook(() => useFlatMe());
    await waitFor(() => expect(b.result.current).toBeNull());
  });
});
