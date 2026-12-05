import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { arrange, formatPrice, isNew, STORAGE_KEY, useFlatSearch, type Listing } from "./useFlatSearch";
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
