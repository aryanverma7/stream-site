import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { errorLabel, problemLines, FlatsPage, LoadingScreen, problemSummary, querySummary, Results } from "./FlatsPage";
import { DEFAULT_QUERY, type FlatJob } from "@/lib/useFlatSearch";
import type { FlatMarks } from "@/lib/useHousehold";
import { FlatCard, FlatDetail } from "./FlatCard";
import type { Listing } from "@/lib/useFlatSearch";
import { asFetchMock } from "@/lib/testUtils";

const OPTIONS = { amenities: ["lift"], furnishing: ["furnished"], scraped: ["magicbricks", "nobroker", "squareyards", "acres99"], imported: [], society: [], tenant: [], posted_by: [] };
const times = (login_min: number, logout_min: number) => ({ login_min, logout_min, ttt_min: Math.round((login_min + logout_min) / 2) });
const LISTING = {
  source: "nobroker", id: "1", url: "https://www.nobroker.in/x", mode: "rent", price: 42000, bhk: 2, title: "", deposit: null,
  carpet_sqft: 980, builtup_sqft: null, furnishing: null, floor: null, total_floors: null, society_name: "Riverview Towers",
  locality: "HSR", posted_by: "owner", posted_at: null, image: "https://img.example/a.jpg", area: null, distance_km: null,
  society_score: 6, society_verdict: "society", society_reasons: [], unverified: [], also_on: [], first_seen: null,
  images: ["https://img.example/a.jpg", "https://img.example/b.jpg", "http://plain.example/c.jpg"],
  price_low: 40000, price_high: 42000, approx: true, nearby_score: 2,
  nearby: { metro: { count: 1, nearest: { name: "HSR Metro", m: 320 } }, gym: { count: 2, nearest: { name: null, m: 90 } }, atm: { count: 0, nearest: null } },
  offers: [
    { source: "nobroker", url: "https://www.nobroker.in/x", price: 42000, posted_by: "owner" },
    { source: "magicbricks", url: "https://www.magicbricks.com/y", price: 40000, posted_by: "agent" },
  ],
  commute: {
    people: [
      { label: "Me", ...times(30, 40), by_provider: { google: times(30, 40) } },
      { label: "Roommate", ...times(32, 38), by_provider: { google: times(32, 38) } },
    ],
    gap_min: 0,
    worst_min: 35,
  },
};
const RESULT = {
  counts: { found: 5, in_areas: 3, shown: 1, by_source: { nobroker: 5 } },
  errors: { nearby: "Overpass is not answering; nearby places are missing" },
  listings: [LISTING],
  commute_areas: ["HSR Layout", "Koramangala"],
  offices: [{ label: "Me", lat: 12.9, lon: 77.6 }, { label: "Roommate", lat: 12.97, lon: 77.7 }],
};

function backend(me: { status: number; body: unknown }) {
  const mock = vi.fn((url: string, init?: RequestInit) => {
    const r: { status: number; body: unknown } =
      url === "/api/flats/me"
        ? me
        : url === "/api/flats/options"
          ? { status: 200, body: OPTIONS }
          : init?.method === "POST" && url === "/api/flats/search"
            ? { status: 202, body: { job: "j1" } }
            : url === "/api/flats/search/j1"
              ? { status: 200, body: { status: "done", progress: ["nobroker: HSR"], result: RESULT, error: null } }
              : { status: 404, body: {} };
    return Promise.resolve({ ok: r.status < 300, status: r.status, json: () => Promise.resolve(r.body) });
  });
  global.fetch = asFetchMock(mock);
  return mock;
}

describe("FlatsPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.location.hash = "";
  });

  it("signed out: shows the look and a GitHub sign-in, no search form", async () => {
    backend({ status: 401, body: { error: "Login required" } });
    render(<FlatsPage />);
    const link = await screen.findByRole("link", { name: "Sign in with GitHub" });
    expect(link.getAttribute("href")).toBe("/auth/login?next=/flats");
    expect(screen.queryByRole("form", { name: "Search" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Control room/ })).toBeNull();
  });

  it("signed in: name and log out; the commute form; search, loading screen, results and the detail view", async () => {
    const mock = backend({ status: 200, body: { username: "sam", role: "flats" } });
    window.location.hash = "#import"; // opened by the bookmarklet: listens for its page
    render(<FlatsPage />);
    expect(await screen.findByText("sam")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Control room/ })).toBeNull(); // only the admin has a control room

    // the long tail of filters and the import panel start folded; the radius belongs to an area search only
    expect(screen.queryByLabelText("Radius in km")).toBeNull();
    expect(screen.queryByRole("region", { name: "Import a page" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
    expect(screen.getByLabelText("Radius in km")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
    // the badge counts a folded filter that is set, and a swapped site, not just a changed number of sites
    expect(screen.getByRole("button", { name: /More filters/ }).querySelector("b")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /NoBroker/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /99acres/ })); // still three sites, one swapped
    fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
    expect(screen.getByRole("button", { name: /More filters/ }).querySelector("b")?.textContent).toBe("1");
    // the import panel folds and unfolds by hand
    fireEvent.click(screen.getByRole("button", { name: /Import a page/ }));
    expect(screen.getByRole("region", { name: "Import a page" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide import" }));
    expect(screen.queryByRole("region", { name: "Import a page" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Between two offices" }));
    expect((screen.getByLabelText("Office 1 name") as HTMLInputElement).value).toBe("Me");
    expect((screen.getByLabelText("Office 2 name") as HTMLInputElement).value).toBe("Roommate");
    fireEvent.change(screen.getByLabelText("Office 1 address"), { target: { value: "Bellandur" } });
    fireEvent.change(screen.getByLabelText("Office 2 address"), { target: { value: "Whitefield" } });
    fireEvent.click(screen.getByRole("button", { name: "Bike" }));
    // clearing the box keeps it empty while typing, not snapped back to 60
    const ttt = screen.getByLabelText("Max travel time in minutes") as HTMLInputElement;
    fireEvent.change(ttt, { target: { value: "" } });
    expect(ttt.value).toBe("");
    fireEvent.change(ttt, { target: { value: "45" } });
    expect(ttt.value).toBe("45");
    fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
    expect(screen.queryByLabelText("Radius in km")).toBeNull();
    const gap = screen.getByLabelText("Max difference in minutes") as HTMLInputElement;
    fireEvent.change(gap, { target: { value: "" } });
    fireEvent.blur(gap);
    expect(gap.value).toBe("10");
    fireEvent.click(screen.getByRole("button", { name: "Metro" }));
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    expect(await screen.findByRole("region", { name: "Searching" })).toBeTruthy();
    const body = JSON.parse(String(mock.mock.calls.find((c) => c[1]?.method === "POST")![1]!.body));
    expect(body.commute).toEqual({ offices: [{ label: "Me", address: "Bellandur" }, { label: "Roommate", address: "Whitefield" }], max_ttt_min: 45, max_gap_min: 10, travel_mode: "motorcycle" });
    expect(body.nearby_required).toEqual(["metro"]);

    const card = await screen.findByRole("article", { name: "Riverview Towers" }, { timeout: 4000 });
    expect(screen.getByRole("heading", { name: "1 flat matches" })).toBe(document.activeElement); // the focus outlives the loading screen
    expect(screen.getByText("Rent · HSR Layout, Koramangala")).toBeTruthy(); // the search, with the localities it covered
    expect(document.querySelector(".p3r")!.getAttribute("data-view")).toBe("work");
    const problems = screen.getByRole("group", { name: "Problems" });
    expect(problems.tagName).toBe("DETAILS");
    expect(problems.querySelector("summary")!.textContent).toBe("1 thing could not be checked: Nearby places");
    expect(within(problems).getByRole("listitem").textContent).toMatch(/Nearby places.*Overpass/);
    expect(within(card).getByText("₹40,000 – 42,000")).toBeTruthy();
    // the card has each person's average; the full table, the reasons and the offers are in the detail view
    expect(within(card).getByRole("group", { name: "Average commute" }).textContent).toBe("35 min Me35 min Roommate");
    expect(within(card).queryByRole("table")).toBeNull();
    expect(within(card).getByText("Metro 320 m · Gym 90 m · approximate")).toBeTruthy();
    // the gallery keeps https photos only and drops a broken one
    const photos = within(card).getByRole("region", { name: "Photos (2)" });
    fireEvent.error(photos.querySelector("img")!);
    expect(within(card).getByRole("region", { name: "Photos (1)" })).toBeTruthy();

    // sort and filter survive a trip to the detail view and back
    fireEvent.change(screen.getByLabelText("Sort"), { target: { value: "price" } });
    fireEvent.change(screen.getByLabelText("Filter results"), { target: { value: "river" } });
    fireEvent.click(within(screen.getByRole("article", { name: "Riverview Towers" })).getByRole("button", { name: /Details/ }));
    const offers = await screen.findByRole("list", { name: "Price per site" });
    const items = within(offers).getAllByRole("listitem");
    expect(items[0].textContent).toContain("MagicBricks");
    expect(items[0].textContent).toContain("Cheapest");
    expect(items[1].textContent).not.toContain("Cheapest");
    // one row per person, no provider column
    expect(screen.getAllByRole("row").map((r) => r.textContent)).toEqual(["MinutesInOutAverage", "Me304035", "Roommate323835"]);
    const near = screen.getByRole("list", { name: "Within 500 m" });
    expect(within(near).getAllByRole("listitem").map((x) => x.textContent)).toEqual(["HSR MetroMetro, 320 m", "UnnamedGym, 90 m, 2 in all"]);
    expect(screen.getByRole("heading", { name: "Why we call it a society" })).toBeTruthy();
    // a phone reads them in page order: photo, price panel, offers, nearby
    const order = [...document.querySelector(".p3r-detail")!.children];
    const at = (el: Element) => order.findIndex((c) => c.contains(el));
    expect([at(screen.getByRole("region", { name: "Photos (2)" })), at(screen.getByText("per month")), at(offers), at(near)]).toEqual([0, 1, 2, 3]);
    fireEvent.click(screen.getByRole("button", { name: "Back to results" }));
    expect(((await screen.findByLabelText("Sort")) as HTMLSelectElement).value).toBe("price");
    expect(document.title).toBe("1 flat · Flat finder");
    expect((screen.getByLabelText("Filter results") as HTMLInputElement).value).toBe("river");

    // the bookmarklet still gets an answer on Results, and its page brings the search view back
    const source = { postMessage: vi.fn() };
    const data = { type: "flat-import", id: "c1", url: "https://www.99acres.com/rent", html: "<html></html>" };
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { origin: "https://www.99acres.com", data, source: source as unknown as Window }));
    });
    expect(source.postMessage).toHaveBeenCalledWith("flat-import-ok", "https://www.99acres.com");
    expect(await screen.findByRole("group", { name: "Page received" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Find a flat" })).toBeTruthy();
  });

  const posts = (mock: ReturnType<typeof backend>) => mock.mock.calls.filter((c) => c[1]?.method === "POST" && c[0] === "/api/flats/search");

  it("Search takes an area still in the box, and with none at all says so by the field and sends nothing", async () => {
    const mock = backend({ status: 200, body: { username: "sam", role: "flats" } });
    const { unmount } = render(<FlatsPage />);
    const box = await screen.findByLabelText("Add an area");
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Add at least one area to search in.");
    expect(box.getAttribute("aria-describedby")).toBe(alert.id);
    expect(document.activeElement).toBe(box);
    expect(posts(mock)).toHaveLength(0);

    fireEvent.change(box, { target: { value: " Agara " } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.title).toBe("Flat finder");
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("region", { name: "Searching" })).toBeTruthy();
    expect(document.title).toBe("Searching… · Flat finder");
    expect(JSON.parse(String(posts(mock)[0][1]!.body)).areas).toEqual(["Agara"]);
    unmount();
    expect(document.title).not.toMatch(/Flat finder/);
  });

  it("an eleventh typed area is refused by the field, not dropped", async () => {
    localStorage.setItem("flats.lastSearch", JSON.stringify({ areas: [..."abcdefghij"] }));
    const mock = backend({ status: 200, body: { username: "sam", role: "flats" } });
    render(<FlatsPage />);
    fireEvent.change(await screen.findByLabelText("Add an area"), { target: { value: "Agara" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(screen.getByRole("alert").textContent).toBe("Ten areas at most. Remove one to add Agara.");
    expect(posts(mock)).toHaveLength(0);
  });

  it("a flat's link opens it once the resumed search has it; an unknown one falls back to the results, or to the search with no job", async () => {
    backend({ status: 200, body: { username: "sam", role: "flats" } });
    sessionStorage.setItem("flats.job", JSON.stringify({ id: "j1", user: "sam", query: {}, withHidden: false }));
    window.location.hash = "#/flat/nobroker/1";
    const a = render(<FlatsPage />);
    expect(await screen.findByRole("button", { name: "Back to results" })).toBeTruthy();
    a.unmount();
    window.location.hash = "#/flat/nobroker/nope";
    const b = render(<FlatsPage />);
    expect(await screen.findByRole("heading", { name: "1 flat matches" })).toBeTruthy();
    expect(window.location.hash).toBe("#/results");
    b.unmount();
    sessionStorage.clear();
    window.location.hash = "#/flat/nobroker/1";
    render(<FlatsPage />);
    expect(await screen.findByRole("form", { name: "Search" })).toBeTruthy();
    expect(window.location.hash).toBe("");
  });

  it("card: the photo and the name open it for a pointer; Details is the only control for it", () => {
    const onOpen = vi.fn();
    Element.prototype.scrollBy ??= () => {}; // jsdom has none
    render(<FlatCard l={LISTING as unknown as Listing} mode="rent" i={0} onOpen={onOpen} />);
    fireEvent.click(screen.getByText("Riverview Towers"));
    fireEvent.click(screen.getByRole("region", { name: "Photos (2)" }).querySelector("img")!);
    expect(onOpen).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Next photo" })); // turns the photo only
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole("button").map((x) => x.textContent)).toEqual(["‹", "›", "Details"]);
  });

  it("card: also_on badges link out when an older hub sends no offers; only https links", () => {
    const l = { ...LISTING, offers: undefined, url: "http://plain.example/x", society_name: "", title: "", also_on: [{ source: "magicbricks", url: "https://www.magicbricks.com/y" }] };
    render(<FlatCard l={l as unknown as Listing} mode="rent" i={0} />);
    const card = screen.getByRole("article", { name: "Listing" });
    expect(within(card).getByRole("link", { name: "Also on MagicBricks" }).getAttribute("href")).toBe("https://www.magicbricks.com/y");
    expect(within(card).queryByRole("link", { name: /Open listing/ })).toBeNull();
  });

  it("detail: without offers the listing's own link is there; a nameless standalone building says so on its card", () => {
    const l = { ...LISTING, offers: [], society_name: null, society_verdict: "standalone", nearby: null, commute: null } as unknown as Listing;
    const { unmount } = render(<FlatDetail l={l} mode="rent" />);
    expect(screen.getByRole("link", { name: "Open listing" }).getAttribute("href")).toBe("https://www.nobroker.in/x");
    expect(screen.getByText("Nearby places not checked.")).toBeTruthy();
    unmount();
    render(<FlatCard l={l} mode="rent" i={0} />);
    expect(screen.getByText("Standalone building")).toBeTruthy();
    expect(screen.getByText("Nearby places not checked")).toBeTruthy();
  });

  it("keeps the approximate caveat when nothing is listed nearby, on the card and in the detail", () => {
    const l = { ...LISTING, approx: true, nearby: { metro: { count: 0, nearest: null } } } as unknown as Listing;
    const card = render(<FlatCard l={l} mode="rent" i={0} />);
    expect(screen.getByText("Nothing listed within 500 m · approximate")).toBeTruthy();
    card.unmount();
    render(<FlatDetail l={l} mode="rent" />);
    expect(screen.getByText("Nothing listed within 500 m.")).toBeTruthy();
    expect(screen.getByText("Approximate: the site gives no exact address.")).toBeTruthy();
  });

  it("links Settings for the admin when the route keys are missing", async () => {
    const mock = vi.fn((url: string, init?: RequestInit) => {
      const r =
        url === "/api/flats/me"
          ? { status: 200, body: { username: "owner", role: "admin" } }
          : init?.method === "POST"
            ? { status: 400, body: { error: "Add a Google Routes key in Settings" } }
            : { status: 200, body: OPTIONS };
      return Promise.resolve({ ok: r.status < 300, status: r.status, json: () => Promise.resolve(r.body) });
    });
    global.fetch = asFetchMock(mock);
    render(<FlatsPage />);
    expect(await screen.findByRole("link", { name: /Control room/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Between two offices" }));
    fireEvent.change(screen.getByLabelText("Office 1 address"), { target: { value: "a" } });
    fireEvent.change(screen.getByLabelText("Office 2 address"), { target: { value: "b" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("link", { name: "Open Settings" }).getAttribute("href")).toBe("/admin");
  });

  it("the browser-only sites are offered to the admin only, and only when the hub lists them", async () => {
    const withBrowser = { ...OPTIONS, scraped: ["nobroker"], browser: ["acres99", "housing"] };
    const run = async (role: string) => {
      const m = vi.fn(async (url: string) => {
        const body = url.includes("/me") ? { username: "sam", role } : url.includes("/options") ? withBrowser : {};
        return { ok: true, status: 200, json: async () => body } as Response;
      });
      vi.stubGlobal("fetch", m);
      const view = render(<FlatsPage />);
      await screen.findByText("sam");
      fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
      const seen = screen.queryByRole("checkbox", { name: /99acres/ }) !== null;
      view.unmount();
      return seen;
    };
    expect(await run("admin")).toBe(true);
    expect(await run("flats")).toBe(false);
  });

  it("a saved site the hub no longer offers keeps a checkbox so it can be unticked", async () => {
    localStorage.setItem("flats.lastSearch", JSON.stringify({ sources: ["nobroker", "acres99"] }));
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const body = url.includes("/me") ? { username: "sam", role: "flats" } : url.includes("/options") ? { ...OPTIONS, scraped: ["nobroker"] } : {};
      return { ok: true, status: 200, json: async () => body } as Response;
    }));
    render(<FlatsPage />);
    await screen.findByText("sam");
    fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
    const box = screen.getByRole("checkbox", { name: /99acres/ }) as HTMLInputElement; // not offered by the hub, still saved
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(box.checked).toBe(false);
  });
});

describe("errorLabel", () => {
  it("names the site and keeps the area of a site:area key", () => {
    expect(errorLabel("squareyards:Whitefield")).toBe("SquareYards · Whitefield");
    expect(errorLabel("squareyards")).toBe("SquareYards");
    expect(errorLabel("nearby")).toBe("Nearby places");
  });
});

describe("problemLines", () => {
  const src = (n: number) => ({ state: "done" as const, areas_total: n });
  it("names the failed areas of a site that failed only in some", () => {
    const e = { "magicbricks:Whitefield": "ClientResponseError: 404, message='Not Found'", "magicbricks:Bellandur": "ClientResponseError: 404" };
    expect(problemLines(e, { magicbricks: src(3) })).toEqual([{ label: "MagicBricks – Whitefield, Bellandur", reason: "could not load" }]);
  });
  it("says all areas when every area failed", () => {
    const e = { "nobroker:A": "TimeoutError", "nobroker:B": "asyncio.TimeoutError()" };
    expect(problemLines(e, { nobroker: src(2) })).toEqual([{ label: "NoBroker – all areas:", reason: "timed out" }]);
  });
  it("gives one line per area when the reasons differ", () => {
    const e = { "squareyards:A": "ClientResponseError: 503, message='Service Unavailable'", "squareyards:B": "TimeoutError" };
    expect(problemLines(e, { squareyards: src(5) })).toEqual([
      { label: "SquareYards – A:", reason: "site error" },
      { label: "SquareYards – B:", reason: "timed out" },
    ]);
  });
  it("reads a bare site key as all areas and keeps other keys as sent", () => {
    const e = { nearby: "Overpass is not answering", magicbricks: "blocked, stopped for this search", "magicbricks:A": "TimeoutError" };
    expect(problemLines(e)).toEqual([
      { label: "MagicBricks – all areas:", reason: "blocked by the site" },
      { label: "Nearby places", reason: "Overpass is not answering" },
    ]);
  });
  it("never takes an inherited key such as constructor for a site", () => {
    expect(problemLines({ constructor: "odd", toString: "odd" })).toEqual([
      { label: errorLabel("constructor"), reason: "odd" },
      { label: errorLabel("toString"), reason: "odd" },
    ]);
    // With the hub's sources passed, an inherited key is still no site, and its label is the bare key.
    const sources = { magicbricks: { state: "failed", areas_total: 2 } } as unknown as Parameters<typeof problemLines>[1];
    expect(problemLines({ constructor: "odd", "toString:Whitefield": "odd" }, sources)).toEqual([
      { label: "constructor", reason: "odd" },
      { label: "toString · Whitefield", reason: "odd" },
    ]);
    expect(errorLabel("hasOwnProperty")).toBe("hasOwnProperty");
  });
});

describe("results heading lines", () => {
  it("sums up the search", () => {
    const q = { ...DEFAULT_QUERY, city: "Bangalore", areas: ["HSR Layout"], bhk: [5, 2], price_max: 45000 };
    expect(querySummary(q)).toBe("Rent · 2, 5+ BHK · up to ₹45,000 · HSR Layout");
    expect(querySummary({ ...q, mode: "buy", bhk: [], price_min: 8_000_000, price_max: 10_000_000 }, ["Agara", "Ejipura"])).toBe("Buy · ₹80 L to ₹1 Cr · Agara, Ejipura");
    expect(querySummary({ ...q, bhk: [], areas: [], price_max: null })).toBe("Rent · Bangalore");
  });

  it("names every failed thing once, with how many areas unless all of them failed", () => {
    const e = { magicbricks: "blocked", "magicbricks:A": "blocked", "squareyards:A": "404", "squareyards:B": "404", "nobroker:A": "404", commute: "budget" };
    const sources = { nobroker: { state: "failed" as const, areas_total: 1 } };
    expect(problemSummary(e, sources)).toBe("4 things could not be checked: MagicBricks, SquareYards (2 areas), NoBroker, Commute");
  });
});

describe("Results after a failed poll", () => {
  const job = { status: "failed", progress: [], result: RESULT, error: null } as unknown as FlatJob;
  const show = (p: { error: string; sessionExpired?: boolean; restarted?: boolean }) =>
    render(
      <Results job={job} error={p.error} sessionExpired={!!p.sessionExpired} restarted={p.restarted} reconnecting={false} query={DEFAULT_QUERY}
        sort={null} setSort={() => {}} text="" setText={() => {}} showHidden={false} setShowHidden={() => {}} withHidden={false}
        marks={{ view: (l: Listing) => l } as unknown as FlatMarks} extra={() => () => null} onOpen={() => {}} onSearch={() => {}} />,
    );

  it("a session that expired with a result already in shows the error and the log-in link, not the results", () => {
    show({ error: "Your session expired. Log in again.", sessionExpired: true });
    expect(screen.getByRole("alert").textContent).toContain("Your session expired");
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/auth/login?next=/flats");
    expect(screen.queryByRole("article", { name: "Riverview Towers" })).toBeNull();
  });

  it("a 4xx with a result already in shows the error panel, not the results", () => {
    show({ error: "The hub refused the search (status 400). Search again." });
    expect(screen.getByRole("alert").textContent).toContain("refused the search");
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Back to the search"]); // one way back, not two
    expect(screen.queryByRole("article", { name: "Riverview Towers" })).toBeNull();
  });

  it("a hub restart keeps the results under its banner", () => {
    show({ error: "The hub restarted during this search.", restarted: true });
    expect(screen.getByRole("article", { name: "Riverview Towers" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("hub restarted");
  });
});

describe("LoadingScreen", () => {
  it("renders the moon in every running state (old hub, sites, reconnecting) and its CSS loop is infinite", () => {
    const states = [
      { progress: ["Starting"], reconnecting: false },
      { progress: [], reconnecting: false, sources: { nobroker: { state: "fetching" as const, area: "A", areas_done: 0, areas_total: 1, listings: 0 } } },
      { progress: ["x"], reconnecting: true },
    ];
    for (const st of states) {
      const { container, unmount } = render(<LoadingScreen {...st} />);
      expect(container.querySelector(".p3r-moonload")).not.toBeNull();
      unmount();
    }
    const css = readFileSync(path.join(__dirname, "flats.css"), "utf8");
    expect(css).toMatch(/\.p3r-moonload::before \{[^}]*animation: p3r-moonbob [^;]*infinite/);
    expect(css).toMatch(/\.p3r-moonload i::after \{[^}]*animation: p3r-ring [^;]*infinite;/);
  });

  it("shows the hub's progress lines when an older hub sends no sources", () => {
    render(<LoadingScreen progress={["Starting", "magicbricks: Bellandur page 1"]} reconnecting={false} />);
    expect(screen.getByText("magicbricks: Bellandur page 1")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Sites" })).toBeNull();
  });

  it("puts failed and skipped sites in the red box, and copes with areas_total 0", () => {
    render(
      <LoadingScreen
        progress={["Fetching magicbricks"]}
        reconnecting={false}
        sources={{
          magicbricks: { state: "fetching", area: "Bellandur", areas_done: 0, areas_total: 0, listings: 0 },
          nobroker: { state: "failed", error: "blocked by the site" },
          squareyards: { state: "skipped", error: "Hourly page limit reached" },
        }}
      />,
    );
    const sites = screen.getByRole("list", { name: "Sites" });
    expect(within(sites).getAllByRole("listitem")).toHaveLength(1);
    expect(sites.textContent).not.toMatch(/NaN|of 0/);
    const bad = screen.getByRole("complementary", { name: "Sites not searched" });
    expect(bad.textContent).toMatch(/NoBroker – all areas: blocked by the site/);
    expect(bad.textContent).toMatch(/SquareYards.*Hourly page limit reached/);
  });
});

