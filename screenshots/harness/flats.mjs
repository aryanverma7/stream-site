/**
 * Screenshots of the flats page with canned /api/flats answers.
 *   npx next build && SHOT_PREFIX=flats node screenshots/harness/flats.mjs
 * Shots: empty form, results, a running search, Our lists, Household, a listing's detail, the signed-out gate, the
 * import panel, More filters open, the type-ahead open and the undo toast (wide 2560, desktop 1440 and phone 390).
 * Long views (results, lists, household, more) also get <name>-top/-middle/-bottom viewport frames; the toast is a
 * viewport shot.
 * SHOT_PREFIX may hold a folder (e.g. before-123/flats); it must exist.
 */
import { firefox } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startBackend, startDrive } from "../../e2e/mocks.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const SHOTS = path.resolve(HERE, "..");
const PREFIX = process.env.SHOT_PREFIX ?? "flats";

const pic = (label, a, b) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect width="640" height="420" fill="${a}"/><rect x="60" y="120" width="300" height="240" fill="${b}"/><rect x="380" y="60" width="200" height="300" fill="#ddd"/><text x="40" y="60" font-family="Arial" font-size="34" fill="#333">${label}</text></svg>`,
  );

const listing = (i, over = {}) => ({
  source: ["magicbricks", "nobroker", "squareyards"][i % 3],
  id: `L${i}`,
  url: "https://example.com/" + i,
  mode: "rent",
  price: 28000 + i * 3500,
  bhk: 2 + (i % 2),
  title: `${2 + (i % 2)} BHK Apartment in ${["Prestige Lakeside", "Brigade Cornerstone", "Sobha Dream Acres", "Purva Fountain Square"][i % 4]}`,
  deposit: 150000,
  carpet_sqft: 1050 + i * 40,
  builtup_sqft: 1250 + i * 40,
  furnishing: ["Semi-furnished", "Furnished", "Unfurnished"][i % 3],
  floor: 3 + i,
  total_floors: 14,
  society_name: ["Prestige Lakeside", "Brigade Cornerstone", "Sobha Dream Acres", "Purva Fountain Square"][i % 4],
  locality: ["Whitefield", "Varthur", "Marathahalli", "Bellandur"][i % 4],
  posted_by: i % 2 ? "owner" : "agent",
  posted_at: "2026-12-1" + (i % 6),
  image: pic(`Flat ${i}`, "#c9c3b8", "#8a7f70"),
  images: [pic(`Flat ${i}`, "#c9c3b8", "#8a7f70"), pic("Kitchen", "#d8d2c6", "#6f6658")],
  area: "Whitefield",
  distance_km: 1.2 + i * 0.4,
  society_score: 80 - i * 7,
  society_verdict: ["gated society", "likely society", "not a society"][i % 3],
  society_reasons: ["Gated", "Clubhouse", "Pool"],
  unverified: [],
  also_on: [],
  first_seen: i < 2 ? new Date().toISOString() : "2026-12-01T10:00:00Z",
  offers: [{ source: "magicbricks", url: "https://example.com", price: 28000 + i * 3500, posted_by: "owner", posted_on: "2026-12-10" }],
  nearby: { metro: { count: 1, nearest: { name: "Kundalahalli", m: 420 } }, grocery: { count: 4, nearest: { name: "More", m: 120 } } },
  nearby_score: 70,
  household: { likes: i === 0 ? 2 : 0, dislikes: 0, my_mark: i === 0 ? "like" : null, viewed_by: i === 1 ? ["friend"] : [], called: false },
  contact: null,
  hidden: false,
  ...over,
});

const OPTIONS = {
  amenities: ["lift", "parking", "power backup", "gym", "pool"],
  furnishing: ["Furnished", "Semi-furnished", "Unfurnished"],
  scraped: ["magicbricks", "nobroker", "squareyards"],
  imported: ["99acres", "housing"],
  society: ["strict", "likely", "any"],
  tenant: ["family", "bachelor"],
  posted_by: ["owner", "agent"],
};
const QUERY = { mode: "rent", city: "Bengaluru", areas: ["Whitefield", "Bellandur"], bhk: [2, 3], price_min: null, price_max: 50000 };
const JOB = {
  status: "done",
  progress: ["magicbricks: 14 listings", "nobroker: 9 listings", "squareyards: 6 listings"],
  error: null,
  result: { counts: { found: 29, in_areas: 22, shown: 6, by_source: { magicbricks: 14, nobroker: 9, squareyards: 6 } }, errors: { squareyards: "page 2 timed out" }, listings: [0, 1, 2, 3, 4, 5].map((i) => listing(i)), hidden_count: 2 },
};

// A search still running, as a hub with task 122 reports it: one row per site, one failed, one skipped.
const RUNNING = {
  status: "running",
  progress: ["magicbricks: Whitefield page 1", "nobroker: Whitefield", "magicbricks: Bellandur page 1"],
  result: null,
  error: null,
  sources: {
    magicbricks: { state: "fetching", area: "Bellandur", areas_done: 1, areas_total: 2, listings: 14, error: null },
    nobroker: { state: "done", area: null, areas_done: 2, areas_total: 2, listings: 9, error: null },
    squareyards: { state: "failed", area: null, areas_done: 0, areas_total: 2, listings: 0, error: "blocked by the site" },
    acres99: { state: "skipped", area: null, areas_done: 0, areas_total: 2, listings: 0, error: "Hourly page limit for 99acres reached; try again later" },
    housing: { state: "waiting", area: null, areas_done: 0, areas_total: 2, listings: 0, error: null },
  },
};
const MEM = {
  id: 1, name: "Our hunt", owner: "aryan", my_role: "owner", max_members: 4,
  members: [{ username: "aryan", role: "owner" }, { username: "kim", role: "contributor" }],
  invites: [{ id: 3, username: "ana" }],
};
const SITES = [
  { site: "nobroker", status: "connected", detail: null, phone_last4: "0001", plan: "Relax", retry_after: null },
  { site: "magicbricks", status: "blocked", detail: "403 on validate-mobile", phone_last4: null, plan: null, retry_after: 1500 },
];
const CONTACT = {
  source: "nobroker", listing_id: "L1", name: "Ravi", phone: "+919800000001", said_role: "owner", virtual: false, revealed_by: "kim",
  revealed_at: 5, hidden: false, votes: { owner: 1, broker: 0, unsure: 0 }, my_vote: null, likely_broker: false, mismatch: false,
};

const API = {
  "/api/flats/me": { username: "aryan", role: "admin" },
  "/api/flats/options": OPTIONS,
  "/api/flats/mem": { mem: null, invites: [] },
  "/api/flats/mem/sites": { sites: [] },
  "/api/flats/contacts": { contacts: [] },
  "/api/flats/lists": { listings: [] },
  "/api/flats/admin/health": { sources: [], alerts: [], unacked: 0 },
  "/api/flats/admin/google": null,
};

/** Views taller than the window: also shot as scrolled viewport frames. */
const LONG = ["results", "lists", "household", "more"];

const drive = await startDrive();
const backend = await startBackend(path.join(ROOT, "out"), drive, []);
const browser = await firefox.launch();
const only = process.argv[2] ?? "";

for (const [vw, vh, tag] of [[2560, 1440, "wide"], [1440, 900, "desk"], [390, 844, "phone"]]) {
  for (const view of ["form", "results", "running", "lists", "household", "detail", "gate", "import", "more", "suggest", "toast"]) {
    const name = `${PREFIX}-${view}-${tag}`;
    if (only && !name.includes(only)) continue;
    const ctx = await browser.newContext({ viewport: { width: vw, height: vh } });
    const p = await ctx.newPage();
    await p.addInitScript((q) => localStorage.setItem("flats.lastSearch", JSON.stringify(q)), QUERY);
    await p.route("**/api/flats/**", (route) => {
      const u = new URL(route.request().url());
      if (view === "gate" && u.pathname === "/api/flats/me") return route.fulfill({ status: 401, json: { error: "login" } });
      if (u.pathname === "/api/flats/suggest") return route.fulfill({ json: { items: ["Whitefield", "Whitefield Main Road", "White Rose Layout"].map((v) => ({ value: v, label: `${v}, Bengaluru` })) } });
      if (u.pathname === "/api/flats/search" && route.request().method() === "POST") return route.fulfill({ status: 202, json: { id: "job1" } });
      if (u.pathname.startsWith("/api/flats/search/")) return route.fulfill({ json: view === "running" ? RUNNING : JOB });
      if (u.pathname === "/api/flats/marks") return route.fulfill({ json: { ok: true, undo_token: "u1" } });
      const hh = view === "lists" || view === "household";
      if (hh && u.pathname === "/api/flats/mem") return route.fulfill({ json: { mem: MEM, invites: [] } });
      if (hh && u.pathname === "/api/flats/mem/sites") return route.fulfill({ json: { sites: SITES } });
      if (hh && u.pathname === "/api/flats/contacts") return route.fulfill({ json: { contacts: [CONTACT] } });
      if (hh && u.pathname === "/api/flats/lists") {
        const liked = (i) => listing(i, { household: { likes: 1, dislikes: 0, my_mark: "like", viewed_by: [], called: i === 1 } });
        return route.fulfill({ json: { listings: u.searchParams.get("kind") === "liked" ? [0, 1, 2].map(liked) : [] } });
      }
      if (u.pathname in API && API[u.pathname]) return route.fulfill({ json: API[u.pathname] });
      return route.fulfill({ json: {} });
    });
    await p.goto(backend.origin + "/flats");
    await p.waitForTimeout(1500);
    if (view === "results" || view === "running" || view === "detail" || view === "toast") {
      await p.locator("button.p3r-go").click();
      await p.waitForTimeout(2500);
    }
    if (view === "detail") {
      await p.getByRole("button", { name: /Details/ }).first().click();
      await p.waitForTimeout(800);
    }
    if (view === "toast") {
      const like = p.getByRole("button", { name: /^Like \(0\)/ }).first();
      await like.scrollIntoViewIfNeeded();
      await like.click();
      // The mark mock answers an undo token, so the toast must read "Liked" with Undo; fail the run if it does not.
      await p.locator(".p3r-toast").getByRole("button", { name: "Undo" }).waitFor({ timeout: 5000 });
      await p.waitForTimeout(300);
      // The toast is fixed to the window: a viewport shot shows it where a person sees it, next to the card.
      await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
      console.log("shot", name);
      await ctx.close();
      continue;
    }
    if (view === "import") {
      await p.getByRole("button", { name: /Import a page/ }).click();
      await p.waitForTimeout(500);
    }
    if (view === "more") {
      await p.getByRole("button", { name: /More filters/ }).click();
      await p.waitForTimeout(500);
    }
    if (view === "suggest") {
      await p.getByRole("combobox", { name: "Add an area" }).or(p.getByLabel("Add an area")).first().fill("Whi");
      await p.waitForTimeout(1200);
    }
    if (view === "lists" || view === "household") {
      await p.getByRole("button", { name: view === "lists" ? "Our lists" : "Household", exact: true }).click();
      await p.waitForTimeout(1500);
    }
    // A full-page shot taken mid-scroll draws the fixed backdrop shifted down by the scroll offset.
    await p.evaluate(() => new Promise((r) => { window.scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
    await p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
    console.log("shot", name);
    if (LONG.includes(view)) {
      // The sky is position:fixed, so a full-page shot paints it only for the first screen. Viewport frames show what a
      // person sees scrolled to the top, the middle and the bottom.
      const max = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      for (const [where, y] of [["top", 0], ["middle", Math.round(max / 2)], ["bottom", max]]) {
        await p.evaluate((t) => new Promise((r) => { window.scrollTo(0, t); requestAnimationFrame(() => requestAnimationFrame(r)); }), y);
        await p.waitForTimeout(300);
        await p.screenshot({ path: path.join(SHOTS, `${name}-${where}.png`) });
        console.log("shot", `${name}-${where}`);
      }
    }
    await ctx.close();
  }
}
await browser.close();
backend.close();
drive.close?.();
process.exit(0);
