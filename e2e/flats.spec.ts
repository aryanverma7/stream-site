/**
 * The flats page (the moonlit sea look) against canned answers: signed out, a two-office commute result with both
 * route providers, the photo gallery, the per-site offers, the loading screen and reduced motion.
 * Screenshots go to each test's output folder (test-results/), except the views at three widths: those go to
 * screenshots/flats-sea-*.png for review, which git ignores.
 */
import path from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import { OUT } from "./global-setup";
import { startBackend, startDrive, type Backend } from "./mocks";

const test = base.extend<{ backend: Backend }>({
  backend: async ({}, provide) => {
    const drive = await startDrive({});
    const backend = await startBackend(OUT, drive, []);
    await provide(backend);
    await backend.close();
    await drive.close();
  },
});

const shot = (name: string) => test.info().outputPath(`flats-p3r-${name}.png`);
const today = new Date().toLocaleDateString("en-CA");
const times = (login_min: number, logout_min: number) => ({ login_min, logout_min, ttt_min: Math.round((login_min + logout_min) / 2) });
const person = (label: string, g: [number, number]) => ({ label, ...times(...g), by_provider: { google: times(...g) } });
const pic = (n: number) => `https://img.flats.test/p${n}.svg`;
const flat = (p: Record<string, unknown>) => ({
  source: "nobroker", id: "1", url: "https://www.nobroker.in/x", mode: "rent", price: 42000, bhk: 2, title: "", deposit: 150000,
  carpet_sqft: 980, builtup_sqft: null, furnishing: "semi", floor: 6, total_floors: 14, society_name: "Riverview Towers",
  locality: "HSR Layout", posted_by: "owner", posted_at: null, image: pic(1), area: "HSR Layout", distance_km: 1.2, society_score: 6,
  society_verdict: "society", society_reasons: ["linked to the site's project page: +3", "14 floors: +2", "pool, gym, lift, security: +2"],
  unverified: [], also_on: [{ source: "magicbricks", url: "https://www.magicbricks.com/y" }], first_seen: today,
  images: [pic(1), pic(2), pic(3)], price_low: 40000, price_high: 42000, approx: false, geo: "listing", nearby_score: 9,
  nearby: {
    metro: { count: 1, nearest: { name: "HSR Metro", m: 320 } }, bus_stop: { count: 4, nearest: { name: "27th Main", m: 80 } },
    grocery: { count: 3, nearest: { name: "Fresh Mart", m: 140 } }, pharmacy: { count: 2, nearest: { name: "Apollo", m: 210 } },
    hospital: { count: 1, nearest: { name: "City Clinic", m: 450 } }, atm: { count: 2, nearest: { name: null, m: 60 } },
    gym: { count: 1, nearest: { name: "Iron House", m: 300 } }, park: { count: 1, nearest: { name: "Sector 2 Park", m: 260 } },
    restaurant: { count: 6, nearest: { name: "Dosa Point", m: 40 } }, school: { count: 0, nearest: null },
    salon: { count: 0, nearest: null }, petrol: { count: 0, nearest: null },
  },
  offers: [
    { source: "magicbricks", url: "https://www.magicbricks.com/y", price: 40000, posted_by: "agent", posted_on: null },
    { source: "nobroker", url: "https://www.nobroker.in/x", price: 42000, posted_by: "owner", posted_on: null },
    { source: "squareyards", url: "https://www.squareyards.com/z", price: null, posted_by: "agent", posted_on: null },
  ],
  commute: { people: [person("Me", [34, 41]), person("Roommate", [36, 40])], gap_min: 1, worst_min: 38 },
  ...p,
});
const RESULT = {
  counts: { found: 86, in_areas: 41, shown: 3, by_source: { magicbricks: 38, nobroker: 30, squareyards: 18 } },
  errors: {
    magicbricks: "blocked, stopped for this search: We'll be back soon!",
    "squareyards:Whitefield": "ClientResponseError: 404, message='Not Found'",
    "squareyards:Bellandur": "ClientResponseError: 404, message='Not Found'",
    commute: "route budget reached: 14 listings skipped",
  },
  commute_areas: ["HSR Layout", "Koramangala", "Agara", "Ejipura"],
  offices: [{ label: "Me", lat: 12.93, lon: 77.68 }, { label: "Roommate", lat: 12.97, lon: 77.7 }],
  listings: [
    flat({}),
    flat({
      id: "2", source: "squareyards", price: 36000, price_low: 36000, price_high: 36000, society_name: "Sai Residency", society_score: 3,
      society_verdict: "likely", carpet_sqft: null, builtup_sqft: 1100, floor: 3, total_floors: 7, also_on: [], first_seen: "2026-11-20",
      unverified: ["furnishing", "pool"], approx: true, geo: "area", images: [], image: null, offers: [], nearby_score: 4,
      commute: { people: [person("Me", [44, 49]), person("Roommate", [39, 45])], gap_min: 4, worst_min: 47 },
    }),
    flat({ id: "3", source: "magicbricks", price: 28000, price_low: 28000, price_high: 28000, society_name: null, society_score: -3, society_verdict: "standalone", floor: 2, total_floors: 3, also_on: [], first_seen: "2026-11-02", images: [pic(2)], offers: [], nearby: null, nearby_score: null, commute: { people: [person("Me", [50, 58]), person("Roommate", [49, 51])], gap_min: 4, worst_min: 54 } }),
  ],
};
const OPTIONS = {
  amenities: ["lift", "power_backup", "security", "gym", "pool", "clubhouse", "play_area", "parking", "car_parking", "pets"],
  furnishing: ["furnished", "semi", "unfurnished"], scraped: ["magicbricks", "nobroker", "squareyards"], imported: ["acres99", "housing"],
  society: ["strict", "likely", "any"], tenant: ["family", "bachelor_male", "bachelor_female"], posted_by: ["owner", "agent"],
};
/** Stand-in listing photos: plain gradients with a skyline, made here. */
const photo = (n: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${["#2b5876", "#614385", "#134e5e"][n % 3]}"/><stop offset="1" stop-color="#0b1a2e"/></linearGradient></defs><rect width="320" height="200" fill="url(#g)"/><path d="M20 200V90h50v110M90 200V60h60v140M170 200V110h40v90M230 200V75h70v125" fill="#0d2238" opacity=".9"/><g fill="#ffd77a" opacity=".7">${Array.from({ length: 18 }, (_, i) => `<rect x="${100 + (i % 3) * 16}" y="${72 + Math.floor(i / 3) * 20}" width="8" height="10"/>`).join("")}</g></svg>`;

async function signedIn(page: Page, job: Record<string, unknown> = { status: "done", progress: ["nobroker: HSR Layout"], result: RESULT, error: null }) {
  await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: {} }));
  await page.route("**/api/flats/me", (r) => r.fulfill({ json: { username: "aryan", role: "admin" } }));
  await page.route("**/api/flats/options", (r) => r.fulfill({ json: OPTIONS }));
  await page.route("**/api/flats/search", (r) => r.fulfill({ status: 202, json: { job: "j1" } }));
  await page.route("**/api/flats/search/j1", (r) => r.fulfill({ json: job }));
  await page.route("https://img.flats.test/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: photo(Number(/p(\d)/.exec(r.request().url())![1])) }));
}

async function commuteSearch(page: Page) {
  await expect(page.getByRole("form", { name: "Search" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready); // a font arriving mid-click moves the button from under it
  await page.getByRole("button", { name: "Between two offices" }).click();
  await page.getByRole("combobox", { name: "City" }).fill("Bangalore");
  await page.getByLabel("Office 1 address").fill("Outer Ring Road, Bellandur");
  await page.getByLabel("Office 2 address").fill("ITPL Main Road, Whitefield");
  await page.getByRole("button", { name: "2", exact: true }).click();
  await page.getByRole("button", { name: /More filters/ }).click();
  await page.getByRole("button", { name: "Metro" }).click();
  await page.getByRole("button", { name: "Search", exact: true }).click();
}

test("flats: signed out shows the look and a GitHub sign-in only", async ({ page, backend }) => {
  await page.route("**/api/**", (r) => r.fulfill({ status: 401, json: { error: "Login required" } }));
  await page.goto(backend.origin + "/flats");
  await expect(page.getByRole("link", { name: "Sign in with GitHub" })).toHaveAttribute("href", "/auth/login?next=/flats");
  await expect(page.getByRole("form", { name: "Search" })).toHaveCount(0);
});

for (const [name, size] of [["desktop", { width: 1440, height: 1000 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`flats: commute results, ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    await signedIn(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(backend.origin + "/flats");
    await expect(page.getByText("aryan")).toBeVisible();
    await commuteSearch(page);
    const card = page.getByRole("article", { name: "Riverview Towers" });
    await expect(card).toBeVisible();
    await expect(page.getByRole("heading", { name: "3 flats match" })).toBeVisible();
    await expect(page.getByText("Rent · 2 BHK · HSR Layout, Koramangala, Agara, Ejipura")).toBeVisible();
    const problems = page.getByRole("group", { name: "Problems" });
    await expect(problems.getByText(/route budget reached/)).toBeHidden(); // folded until asked for
    await problems.getByText("3 things could not be checked: MagicBricks, SquareYards (2 areas), Commute").click();
    await expect(problems.getByText(/Commute\s*route budget reached/)).toBeVisible();
    await expect(problems.getByText(/MagicBricks – all areas:\s*blocked by the site/)).toBeVisible();
    await expect(problems.getByText(/SquareYards – Whitefield, Bellandur\s*could not load/)).toBeVisible();
    // each person's average; the full table is in the detail view
    await expect(card.getByRole("group", { name: "Average commute" })).toHaveText("38 min Me38 min Roommate");
    await expect(card.getByRole("region", { name: "Photos (3)" })).toBeVisible();
    await expect(page.getByRole("article", { name: "Sai Residency" }).getByText(/approximate$/)).toBeVisible();
    // the sort and filter bar goes solid only once it is stuck to the top; on a phone it scrolls away
    const tools = page.getByRole("group", { name: "Sort and filter" });
    await expect(tools).not.toHaveClass(/is-stuck/);
    if (name === "desktop") await page.setViewportSize({ width: 1440, height: 500 }); // three cards are too short a page otherwise
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    if (name === "desktop") {
      await expect(tools).toHaveClass(/is-stuck/);
      expect(await tools.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(0);
    } else await expect(tools).not.toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.setViewportSize(size);
    if (name === "phone") await page.getByRole("region", { name: "Results" }).evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: shot(name), fullPage: name === "desktop" });
  });
}

for (const [name, size] of [["1440", { width: 1440, height: 1000 }], ["390", { width: 390, height: 844 }]] as const) {
  test(`flats: a hub restart mid-search keeps what was found, ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    const sources = {
      nobroker: { state: "done", areas_done: 4, areas_total: 4, listings: 6 },
      magicbricks: { state: "failed", error: "blocked by the site", areas_total: 4 },
      squareyards: { state: "fetching", area: "Agara", areas_done: 2, areas_total: 4, listings: 3 },
    };
    await signedIn(page);
    let polls = 0;
    await page.route("**/api/flats/search/j1", (r) =>
      ++polls === 1 ? r.fulfill({ json: { status: "running", progress: [], sources, result: RESULT, error: null } }) : r.fulfill({ status: 404, json: { error: "Not found" } }),
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(backend.origin + "/flats");
    await commuteSearch(page);
    await expect(page.getByText("The hub restarted during this search.")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("article", { name: "Riverview Towers" })).toBeVisible();
    await page.getByRole("group", { name: "Problems" }).locator("summary").click();
    await expect(page.getByRole("group", { name: "Problems" }).getByText(/SquareYards – all areas:\s*stopped: the hub restarted/)).toBeVisible();
    await page.getByRole("region", { name: "Results" }).evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700); // past the view wipe
    await page.screenshot({ path: test.info().outputPath(`flats-restarted-${name}.png`) });
  });
}

test("flats: the listing detail has the gallery and the price per site, cheapest first", async ({ page, backend }) => {
  await page.setViewportSize({ width: 1200, height: 1000 });
  await signedIn(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(backend.origin + "/flats");
  await commuteSearch(page);
  await page.getByRole("article", { name: "Riverview Towers" }).getByRole("button", { name: /Details/ }).click();
  const offers = page.getByRole("list", { name: "Price per site" });
  await expect(offers.getByRole("listitem")).toHaveCount(3);
  await expect(offers.getByRole("listitem").first()).toContainText("MagicBricks");
  await expect(offers.getByRole("listitem").first()).toContainText("Cheapest");
  await expect(offers.getByRole("listitem").last()).toContainText("Price not stated");
  const strip = page.getByRole("region", { name: "Photos (3)" });
  await page.getByRole("button", { name: "Next photo" }).click();
  await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Previous photo" }).click();
  await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBe(0);
  await expect(page.getByRole("row").filter({ hasText: /^Me/ })).toHaveText("Me344138"); // one row per person (Google Routes only)
  await expect(page.getByRole("list", { name: "Within 500 m" }).getByRole("listitem").first()).toHaveText("HSR MetroMetro, 320 m");
  await page.evaluate(() => document.fonts.ready);
  await page.locator(".p3r-detail").screenshot({ path: shot("card") });
});

test("flats: the loading screen names what is being fetched", async ({ page, backend }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signedIn(page, { status: "running", progress: ["magicbricks: HSR Layout page 1", "nobroker: Koramangala page 1"], result: null, error: null });
  await page.goto(backend.origin + "/flats");
  await commuteSearch(page);
  await expect(page.getByRole("status").filter({ hasText: "Fetching NoBroker" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("nobroker: Koramangala page 1")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700); // past the view wipe
  await page.screenshot({ path: shot("loading") });
});

/** Task 070: the household on top of a done search; marks answer with an undo token. */
const HH = { likes: 0, dislikes: 0, my_mark: null, viewed_by: [], called: false };
const CONTACT = {
  source: "nobroker", listing_id: "77", name: "Ravi K", phone: "+919800000001", said_role: "owner", virtual: false, revealed_by: "aryan",
  revealed_at: 5, hidden: false, votes: { owner: 1, broker: 2, unsure: 0 }, my_vote: null, likely_broker: false, mismatch: true,
};
async function household(page: Page) {
  const listings = RESULT.listings.map((l, i) => ({ ...l, household: i === 0 ? { ...HH, likes: 2, dislikes: 1, my_mark: "like", viewed_by: ["aryan", "kim"] } : HH, contact: null, hidden: false }));
  await signedIn(page, { status: "done", progress: [], result: { ...RESULT, listings, hidden_count: 1 }, error: null });
  const members = [{ username: "aryan", role: "owner" }, { username: "kim", role: "contributor" }];
  const mem = { id: 1, name: "Koramangala hunt", owner: "aryan", my_role: "owner", max_members: 4, members, invites: [{ id: 3, username: "ana" }] };
  await page.route("**/api/flats/mem", (r) => r.fulfill({ json: { mem, invites: [] } }));
  await page.route("**/api/flats/mem/sites", (r) =>
    r.fulfill({
      json: {
        sites: [
          { site: "nobroker", status: "connected", detail: null, phone_last4: "4821", plan: "Relax", retry_after: null, shared_by: ["kim"] },
          { site: "magicbricks", status: "blocked", detail: "403 on validate-mobile", phone_last4: null, plan: null, retry_after: 1500 },
          { site: "acres99", status: "signed_out", detail: null, phone_last4: null, plan: null, retry_after: null },
          { site: "housing", status: "signed_out", detail: null, phone_last4: null, plan: null, retry_after: null },
        ],
      },
    }),
  );
  await page.route("**/api/flats/contacts", (r) => r.fulfill({ json: { contacts: [CONTACT], pending_votes: [CONTACT] } }));
  for (const p of ["marks", "called", "viewed", "contacts/hide"]) await page.route(`**/api/flats/${p}`, (r) => r.fulfill({ json: { undo_token: "u1" } }));
  await page.route("**/api/flats/undo", (r) => r.fulfill({ json: { ok: true } }));
  await page.route("**/api/flats/lists?**", (r) => {
    const kind = new URL(r.request().url()).searchParams.get("kind");
    const pick = { liked: [listings[0]], disliked: [{ ...listings[2], household: { ...HH, dislikes: 2, my_mark: "dislike" } }], viewed: [listings[0]], called: [{ ...listings[1], household: { ...HH, called: true } }] }[kind!] ?? [];
    return r.fulfill({ json: { listings: pick } });
  });
}
const report = (name: string) => test.info().outputPath(`${name}.png`);

for (const [name, size] of [["desktop", { width: 1440, height: 1000 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`flats: household, counters, lists and undo, ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    await household(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(backend.origin + "/flats");
    await page.evaluate(() => document.fonts.ready);

    await page.getByRole("button", { name: "Household" }).click();
    const panel = page.getByRole("region", { name: "Household" });
    await expect(panel.getByText("Connected by you and kim, shared with your household")).toBeVisible();
    await expect(panel.getByText("Members · 3 of 4")).toBeVisible();
    await expect(panel.getByRole("button", { name: "Cancel the invite to ana" })).toBeVisible();
    await expect(panel.getByText("Paused for 25 min")).toBeVisible();
    await expect(panel.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Contact book" }).getByText("Votes say broker")).toBeVisible();
    await page.screenshot({ path: report(`household-${name}`), fullPage: true });

    await page.getByRole("button", { name: "Find flats" }).click();
    await commuteSearch(page);
    const card = page.getByRole("article", { name: "Riverview Towers" });
    await expect(card.getByRole("button", { name: "Like (2)" })).toHaveAttribute("aria-pressed", "true");
    await expect(card.getByText("Viewed by aryan, kim")).toBeVisible();
    await card.getByRole("button", { name: "Get owner's number" }).scrollIntoViewIfNeeded();
    await page.locator(".p3r-card").first().screenshot({ path: report(`card-${name}`) });

    await expect(page.getByRole("button", { name: "Show hidden (1)" })).toBeVisible(); // the hub's hidden_count
    await page.getByRole("article", { name: "Sai Residency" }).getByRole("button", { name: "Not for us (0)" }).click();
    await expect(page.getByRole("article", { name: "Sai Residency" })).toHaveCount(0);
    const toast = page.getByRole("status").filter({ hasText: "Marked not for us" });
    await expect(toast).toBeVisible();
    await expect(page.getByRole("button", { name: "Show hidden (2)" })).toBeVisible();
    await page.screenshot({ path: report(`undo-${name}`) });
    await toast.getByRole("button", { name: "Undo" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("article", { name: "Sai Residency" })).toBeVisible();

    await page.getByRole("button", { name: "Our lists" }).click();
    await expect(page.getByRole("tab", { name: "Liked (1)", exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Not for us (1)" }).click();
    await expect(page.getByRole("button", { name: "Remove my not for us" })).toBeVisible();
    await page.screenshot({ path: report(`lists-${name}`), fullPage: name === "desktop" });
  });

  test(`flats: an invite to someone's household, accepted, ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    await signedIn(page);
    let mem: unknown = null;
    const joined = { id: 1, name: "Koramangala hunt", owner: "kim", my_role: "contributor", max_members: 4, members: [{ username: "kim", role: "owner" }, { username: "aryan", role: "contributor" }] };
    await page.route("**/api/flats/mem", (r) => r.fulfill({ json: { mem, invites: mem ? [] : [{ id: 7, name: "Koramangala hunt", owner: "kim" }] } }));
    await page.route("**/api/flats/mem/invites/7/accept", (r) => {
      mem = joined;
      return r.fulfill({ json: { mem } });
    });
    await page.route("**/api/flats/mem/sites", (r) => r.fulfill({ json: { sites: [] } }));
    await page.route("**/api/flats/contacts", (r) => r.fulfill({ json: { contacts: [] } }));
    await page.route("**/api/flats/lists?**", (r) => r.fulfill(mem ? { json: { listings: [] } } : { status: 403, json: { error: "Join or create a household first" } }));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(backend.origin + "/flats");
    await page.evaluate(() => document.fonts.ready);

    await page.getByRole("button", { name: "Our lists" }).click();
    await expect(page.getByRole("tab", { name: "Liked (0)", exact: true })).toBeVisible(); // no household: empty, not an error
    await expect(page.getByRole("region", { name: "Lists" }).getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Nothing here yet.")).toBeVisible();

    await page.getByRole("button", { name: "Household" }).click();
    const panel = page.getByRole("region", { name: "Household" });
    await expect(panel.getByText("kim invited you to Koramangala hunt")).toBeVisible();
    await expect(panel.getByText("Accepting shares your likes, dislikes and site sign-ins with the household.")).toBeVisible();
    await page.waitForTimeout(700); // past the view wipe
    await page.screenshot({ path: report(`invite-${name}`), fullPage: true });
    await panel.getByRole("button", { name: "Accept" }).click();
    await expect(panel.getByText("Members · 2 of 4")).toBeVisible();
    await page.screenshot({ path: report(`invite-accepted-${name}`), fullPage: true });
  });
}

/**
 * axe-core's color-contrast rule only: the failing nodes and their summaries, so a failure says what to fix.
 * axe skips text over a canvas or a pseudo element, which is all of the sea. So the sky is drawn flat, twice: in the
 * lightest colour measured behind text in that view's screenshots (with the view's dimming) and in the darkest.
 */
const SKY = { work: "#182e4d", search: "#274a7c", searchPhone: "#406fa5", dark: "#040d22" };
async function contrastViolations(page: Page) {
  await page.waitForTimeout(700); // past the view wipe
  if (!(await page.evaluate(() => "axe" in window))) {
    await page.addScriptTag({ path: path.join(__dirname, "..", "node_modules", "axe-core", "axe.min.js") });
    await page.addStyleTag({
      content: `.p3r-sky { background: var(--test-sky) !important; } .p3r-sky > * { display: none !important; }
        .p3r-sky::after { content: none !important; }`,
    });
  }
  const search = (await page.locator(".p3r").getAttribute("data-view")) === "search";
  const light = !search ? SKY.work : page.viewportSize()!.width <= 760 ? SKY.searchPhone : SKY.search;
  const found: string[] = [];
  for (const sky of [light, SKY.dark]) {
    const v = await page.evaluate(async (sky) => {
      document.documentElement.style.setProperty("--test-sky", sky);
      // The slabs, blades and strips are pseudo elements too: for the run, each one's colour (a gradient's lightest end
      // with the light sky, its darkest with the dark one) becomes its element's own background.
      const flat: [HTMLElement, string][] = [];
      for (const el of document.querySelectorAll<HTMLElement>(".p3r-main *")) {
        const layers = ["::before", "::after"].map((p) => getComputedStyle(el, p)).filter((c) => c.content !== "none" && Number(c.zIndex) < 0);
        const top = layers.sort((a, b) => Number(b.zIndex) - Number(a.zIndex))[0];
        if (!top) continue;
        const stops = top.backgroundImage.match(/rgba?\([^)]*\)/g);
        const colour = stops ? stops[sky === "#040d22" ? stops.length - 1 : 0] : top.backgroundColor;
        if (colour !== "rgba(0, 0, 0, 0)") flat.push([el, colour]);
      }
      const off = document.head.appendChild(document.createElement("style"));
      off.textContent = ".p3r-main *::before, .p3r-main *::after { content: none !important; }";
      for (const [el, colour] of flat) el.style.backgroundColor = colour;
      type Nodes = { nodes: { target: unknown[]; failureSummary?: string }[] }[];
      type Axe = { run: (c: Document, o: object) => Promise<{ violations: Nodes; passes: Nodes }> };
      const r = await (window as unknown as { axe: Axe }).axe.run(document, { runOnly: { type: "rule", values: ["color-contrast"] } });
      off.remove();
      for (const [el] of flat) el.style.backgroundColor = "";
      const bad = r.violations.flatMap((x) => x.nodes.map((n) => `sky ${sky}: ${n.target.join(" ")}: ${n.failureSummary}`));
      return r.passes.some((x) => x.nodes.length > 3) ? bad : [...bad, `sky ${sky}: axe could judge almost nothing`];
    }, sky);
    found.push(...v);
  }
  return found;
}

for (const [name, size] of [["desktop", { width: 1440, height: 1000 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`flats: text contrast passes axe on every view, ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    await household(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(backend.origin + "/flats");
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole("button", { name: /More filters/ }).click();
    expect.soft(await contrastViolations(page), "search").toEqual([]);
    await page.getByRole("button", { name: /More filters/ }).click(); // commuteSearch opens it again
    await commuteSearch(page);
    await expect(page.getByRole("article").first()).toBeVisible();
    expect.soft(await contrastViolations(page), "results").toEqual([]);
    await page.getByRole("article", { name: "Riverview Towers" }).getByRole("button", { name: "Details" }).click();
    expect.soft(await contrastViolations(page), "detail").toEqual([]);
    await page.getByRole("button", { name: "Our lists", exact: true }).click();
    expect.soft(await contrastViolations(page), "lists").toEqual([]);
    await page.getByRole("button", { name: "Household", exact: true }).click();
    await expect(page.getByRole("region", { name: "Household" })).toBeVisible();
    expect(await contrastViolations(page), "household").toEqual([]);
  });

  test(`flats: text contrast passes axe signed out, ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    await page.route("**/api/**", (r) => r.fulfill({ status: 401, json: { error: "Login required" } }));
    await page.goto(backend.origin + "/flats");
    await expect(page.getByRole("link", { name: "Sign in with GitHub" })).toBeVisible();
    expect(await contrastViolations(page)).toEqual([]);
  });

  test(`flats: text contrast passes axe while running, ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    const src = (state: string, error: string | null = null) => ({ state, area: state === "fetching" ? "HSR Layout" : null, areas_done: 1, areas_total: 2, listings: 4, error });
    await signedIn(page, {
      status: "running", progress: ["nobroker: Koramangala page 1"], result: null, error: null,
      sources: { nobroker: src("fetching"), magicbricks: src("done"), squareyards: src("failed", "blocked by the site"), housing: src("waiting") },
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(backend.origin + "/flats");
    await page.evaluate(() => document.fonts.ready);
    await commuteSearch(page);
    await expect(page.getByRole("status").filter({ hasText: "Fetching" }).first()).toBeVisible({ timeout: 10_000 });
    expect(await contrastViolations(page), "running").toEqual([]);
  });
}

const SIGNED_OUT = ["nobroker", "magicbricks"].map((site) => ({ site, status: "signed_out", detail: null, phone_last4: null, plan: null, retry_after: null }));
const hash = (page: Page) => new URL(page.url()).hash;

for (const [width, height] of [[1440, 500], [390, 844]] as const) {
  test(`flats: Back walks flat, results, search; scroll and a reload keep the results, ${width}`, async ({ page, backend }) => {
    await page.setViewportSize({ width, height }); // short on a desktop, so three cards leave room to scroll
    await household(page);
    const listings = RESULT.listings.map((l) => ({ ...l, household: { ...HH, likes: 1 } }));
    await page.route("**/api/flats/lists?**", (r) => r.fulfill({ json: { listings } }));
    let posts = 0;
    page.on("request", (r) => (posts += r.method() === "POST" && r.url().endsWith("/api/flats/search") ? 1 : 0));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(backend.origin + "/flats");
    await commuteSearch(page);
    const card = page.locator(".p3r-card").filter({ hasText: "Sai Residency" });
    const y = () => page.evaluate(() => Math.round(window.scrollY));
    // el.click() in the page: Playwright's own click would scroll first
    const openFrom = async (what: string) => {
      await expect(card).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 260));
      expect(await y()).toBe(260);
      await card.locator(what).first().evaluate((el) => (el as HTMLElement).click());
      await expect(page.locator(".p3r-detail")).toBeVisible();
      expect(hash(page)).toBe("#/flat/squareyards/2");
      expect(await y()).toBe(0);
    };

    await openFrom(".p3r-foot button.is-main");
    await page.goBack();
    await expect(card).toBeVisible();
    await expect.poll(y).toBe(260);
    await openFrom(".p3r-society-name span");
    await page.getByRole("button", { name: "Back to results" }).click();
    await expect(card).toBeVisible();
    await expect.poll(y).toBe(260);
    expect(hash(page)).toBe("#/results");
    await page.goBack();
    await expect(page.getByRole("form", { name: "Search" })).toBeVisible();
    await page.goForward();
    await expect(card).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole("button", { name: "Our lists" }).click();
    await openFrom(".p3r-photo");
    await page.goBack();
    await expect(card).toBeVisible();
    await expect.poll(y).toBe(260);
    expect(hash(page)).toBe("#/lists");

    await page.goBack();
    expect(hash(page)).toBe("#/results");
    await page.reload();
    await expect(page.getByRole("heading", { name: "3 flats match" })).toBeVisible();
    await expect(page).toHaveTitle("3 flats · Flat finder");
    expect(posts).toBe(1); // picked up, not searched again
    await page.route("**/api/flats/search/j1", (r) => r.fulfill({ status: 404, json: { error: "Not found" } }));
    await page.reload();
    await expect(page.getByRole("form", { name: "Search" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Last results" })).toHaveCount(0);
    await expect(page.locator(".p3r-error")).toHaveCount(0);
    await expect(page).toHaveTitle("Flat finder");
  });
}

for (const [width, height] of [[1440, 960], [390, 844]] as const) {
  test(`flats: Get owner's number leads to the sign-in, with and without a household, ${width}`, async ({ page, backend, browserName }) => {
    await page.setViewportSize({ width, height });
    await signedIn(page);
    let mem: unknown = null;
    const mine = { id: 1, name: "Our flat hunt", owner: "aryan", my_role: "owner", max_members: 4, members: [{ username: "aryan", role: "owner" }], invites: [] };
    await page.route("**/api/flats/mem", (r) => {
      if (r.request().method() === "POST") mem = mine;
      return r.fulfill({ json: { mem, invites: [] } });
    });
    await page.route("**/api/flats/mem/sites", (r) => r.fulfill({ json: { sites: SIGNED_OUT } }));
    await page.route("**/api/flats/contacts", (r) => r.fulfill({ json: { contacts: [] } }));
    await page.emulateMedia({ reducedMotion: "reduce" });
    const pic = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500); // past the view's fade
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBe(0);
      if (browserName === "chromium") await page.screenshot({ path: path.join(__dirname, "..", "screenshots", `flats-sea-${name}-${width}.png`) });
    };
    await page.goto(backend.origin + "/flats");
    await commuteSearch(page);
    const ask = page.getByRole("article", { name: "Riverview Towers" }).getByRole("button", { name: "Get owner's number" });
    await ask.click();
    await expect(page.getByRole("button", { name: "Create" })).toBeFocused();
    await pic("owner-nohousehold");
    await page.keyboard.press("Enter");
    const phone = page.getByLabel("NoBroker mobile number");
    await expect(phone).toBeFocused();
    await page.goBack();
    await ask.click();
    await expect(phone).toBeFocused();
    await expect(phone).toBeInViewport();
    await expect(page.getByText("To get an owner's number, sign in to NoBroker here.")).toBeVisible();
    await pic("owner-household");
  });
}

for (const [width, height] of [[1440, 960], [390, 844]] as const) {
  test(`flats: an owner's number saved by hand, with and without a household, ${width}`, async ({ page, backend, browserName }) => {
    await page.setViewportSize({ width, height });
    const listings = RESULT.listings.map((l, i) => ({ ...l, ...(i === 1 ? { source: "acres99", url: "https://www.99acres.com/x" } : {}), contact_mode: i === 1 ? "manual" : "reveal", household: HH, contact: null, hidden: false }));
    await signedIn(page, { status: "done", progress: [], result: { ...RESULT, listings, hidden_count: 0 }, error: null });
    const saved = { ...CONTACT, source: "acres99", listing_id: "2", name: "Asha", phone: "+919812345678", votes: { owner: 0, broker: 0, unsure: 0 }, mismatch: false, title: "Sai Residency", added: true };
    let mem: unknown = null;
    const mine = { id: 1, name: "Our flat hunt", owner: "aryan", my_role: "owner", max_members: 4, members: [{ username: "aryan", role: "owner" }], invites: [] };
    await page.route("**/api/flats/mem", (r) => {
      if (r.request().method() === "POST") mem = mine;
      return r.fulfill({ json: { mem, invites: [] } });
    });
    await page.route("**/api/flats/mem/sites", (r) => r.fulfill({ json: { sites: SIGNED_OUT } }));
    await page.route("**/api/flats/contacts", (r) => r.fulfill({ json: { contacts: [] } }));
    await page.route("**/api/flats/viewed", (r) => r.fulfill({ json: { undo_token: "u1" } }));
    await page.route("**/api/flats/contacts/add", (r) =>
      r.request().postDataJSON().phone.length === 10
        ? r.fulfill({ json: { contact: saved, undo_token: "u2" } })
        : r.fulfill({ status: 400, json: { error: "Give a 10-digit phone number" } }),
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    const pic = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500); // past the view's fade
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBe(0);
      if (browserName === "chromium") await page.screenshot({ path: path.join(__dirname, "..", "screenshots", `flats-sea-addnumber-${name}-${width}.png`) });
    };
    await page.goto(backend.origin + "/flats");
    await commuteSearch(page);
    const card = page.getByRole("article", { name: "Sai Residency" });
    const ask = card.getByRole("button", { name: "Save owner's number" });
    await ask.click();
    await expect(page.getByRole("button", { name: "Create" })).toBeFocused();
    await expect(page.getByText(/^To save an owner's number, create a household first/)).toBeVisible();
    await pic("nohousehold");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Members · 1 of 4")).toBeVisible();
    await page.goBack();

    await ask.click();
    const phone = card.getByLabel("Phone number");
    await expect(phone).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(phone).toHaveCount(0);
    await expect(ask).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(ask).toBeHidden(); // its form is open
    // the open form makes its own card taller, not its neighbours: their marks still end the text
    const hole = await page.getByRole("article", { name: "Riverview Towers" }).evaluate((el) => {
      const box = (s: string) => el.querySelector(s)!.getBoundingClientRect();
      return box(".p3r-foot button").top - box(".p3r-near").bottom;
    });
    expect(hole).toBeLessThan(40);
    await phone.fill("98123");
    await card.getByLabel("Name (optional)").fill("Asha");
    await card.getByLabel("Role (optional)").selectOption("owner");
    await card.getByRole("form").scrollIntoViewIfNeeded();
    await pic("form");
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect(card.getByRole("alert")).toHaveText("Give a 10-digit phone number");
    await expect(phone).toHaveValue("98123");
    await pic("error");
    await phone.fill("9812345678");
    await page.keyboard.press("Enter");
    await expect(card.getByRole("link", { name: "+919812345678" })).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: "Number saved" }).getByRole("button", { name: "Undo" })).toBeVisible();
    await pic("saved");

    // the detail view of a flat the hub can reveal: the quiet way to the same form
    await page.getByRole("article", { name: "Riverview Towers" }).getByRole("button", { name: "Details" }).click();
    await expect(page.getByRole("button", { name: "Get owner's number" })).toBeVisible();
    const have = page.getByRole("button", { name: "I have it already" });
    await have.scrollIntoViewIfNeeded();
    await pic("reveal");
    await have.click();
    await expect(page.getByLabel("Phone number")).toBeFocused();
    await pic("detail");

    await page.getByRole("button", { name: "Household", exact: true }).click();
    const book = page.getByRole("region", { name: "Contact book" });
    await expect(book.getByText("Sai Residency · 99acres")).toBeVisible();
    await expect(book.getByText("Added by hand")).toBeVisible();
    await book.scrollIntoViewIfNeeded();
    await pic("book");
  });
}

/** Task 167: a number behind an ended sign-in (code only, or a picture first), and the household's shared sign-ins. */
const CAPTCHA = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60"><rect width="200" height="60" fill="#f3f1ea"/><path d="M0 40 200 14M0 12l200 34" stroke="#99a" stroke-width="2"/><text x="24" y="43" font-family="serif" font-size="38" letter-spacing="10" fill="#223">x7KpQ</text></svg>`)}`;
for (const [width, height] of [[390, 844], [1440, 960], [2560, 1300]] as const) {
  test(`flats: sign in once, then only a code, ${width}`, async ({ page, backend, browserName }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    await household(page);
    const listings = RESULT.listings.map((l, i) => ({ ...l, source: i === 2 ? "magicbricks" : "nobroker", contact_mode: "reveal", household: HH, contact: null, hidden: false }));
    await page.route("**/api/flats/search/j1", (r) => r.fulfill({ json: { status: "done", progress: [], result: { ...RESULT, listings, hidden_count: 0 }, error: null } }));
    const site = (name: string, x: object) => ({ site: name, status: "signed_out", detail: null, phone_last4: null, plan: null, retry_after: null, shared_by: [], ...x });
    let sites = [site("nobroker", { phone_last4: "1234", detail: "NoBroker does not know this sign-in any more; connect it again." }), site("magicbricks", { shared_by: ["kim"] })];
    await page.route("**/api/flats/mem/sites", (r) => {
      if (r.request().method() === "DELETE") sites = [site("nobroker", {}), site("magicbricks", { shared_by: ["kim"] })];
      return r.fulfill({ json: r.request().method() === "DELETE" ? { ok: true } : { sites } });
    });
    const otp = { login_id: "L1", ask: "otp", captcha_image: null, message: "The site sent a code by SMS; type it in." };
    const picture = { login_id: "L1", ask: "captcha", captcha_image: CAPTCHA, message: "Type the characters in the picture." };
    let kimOut = false;
    await page.route("**/api/flats/contacts/reveal", (r) => {
      const { source } = r.request().postDataJSON();
      if (kimOut) return r.fulfill({ status: 409, json: { error: `Ask kim to sign in to ${source} again` } });
      const step = source === "magicbricks" ? picture : otp;
      return r.fulfill({ status: 409, json: { ...step, error: step.message, kind: "needs_otp", site: source, phone_last4: "1234" } });
    });
    await page.route("**/api/flats/mem/sites/*/login", (r) => r.fulfill({ json: otp }));
    await page.route("**/api/flats/mem/sites/*/login/L1", (r) => {
      const { answer } = r.request().postDataJSON();
      const source = r.request().url().includes("magicbricks") ? "magicbricks" : "nobroker";
      if (answer === "x7KpQ") return r.fulfill({ json: otp });
      if (answer !== "123456") return r.fulfill({ json: { ...otp, message: "That code did not work; try again." } });
      return r.fulfill({ json: { login_id: null, ask: null, captcha_image: null, message: "Signed in.", contact: { ...CONTACT, source, listing_id: source === "magicbricks" ? "3" : "1" } } });
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const pic = async (name: string, full = false) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500); // past the view's fade
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBe(0);
      if (browserName !== "chromium") return;
      await page.screenshot({ path: path.join(__dirname, "..", "screenshots", `flats-sea-signin-${name}-${width}.png`), fullPage: full });
      expect.soft(await contrastViolations(page), name).toEqual([]);
      // contrastViolations draws the sky flat for good; the next picture wants the sea back
      await page.evaluate(() => document.querySelectorAll("style").forEach((s) => s.textContent?.includes("--test-sky") && s.remove()));
      await page.evaluate(() => delete (window as { axe?: unknown }).axe);
    };
    await page.goto(backend.origin + "/flats");
    await commuteSearch(page);

    // kim's sign-in ended: only kim can bring it back
    const card = page.getByRole("article", { name: "Riverview Towers" });
    kimOut = true;
    await card.getByRole("button", { name: "Get owner's number" }).click();
    await expect(page.getByText("Ask kim to sign in to NoBroker again")).toBeVisible();
    await card.getByRole("button", { name: "Get owner's number" }).scrollIntoViewIfNeeded();
    await pic("ask-kim");
    await page.getByRole("button", { name: "Dismiss" }).click();
    kimOut = false;

    // the code only, on the card
    await card.getByRole("button", { name: "Get owner's number" }).click();
    const code = page.getByLabel("Code NoBroker sent to your phone");
    await expect(code).toBeFocused();
    await expect(card.getByText("NoBroker sent a code to ••1234")).toBeVisible();
    await card.getByRole("form").scrollIntoViewIfNeeded();
    await pic("otp-card");
    await code.fill("000000");
    await page.keyboard.press("Enter");
    await expect(card.getByText("That code did not work; try again.")).toBeVisible();
    await expect(code).toBeFocused();
    // the same box in Details, and the number in its place
    await card.getByRole("button", { name: "Details" }).click();
    await expect(page.getByText("NoBroker sent a code to ••1234")).toBeVisible();
    await page.getByRole("form", { name: "Sign in to NoBroker" }).scrollIntoViewIfNeeded();
    await code.fill("123");
    await pic("otp-detail");
    await code.fill("123456");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("link", { name: "+919800000001" })).toBeFocused();
    await pic("number");
    await page.getByRole("button", { name: "Back to results" }).click();

    // a picture first, then the code
    const third = page.getByRole("article").nth(2);
    await third.getByRole("button", { name: "Get owner's number" }).click();
    await expect(page.getByLabel("Letters in the MagicBricks picture")).toBeFocused();
    await expect(third.getByText("Type the MagicBricks picture, then a code goes to ••1234")).toBeVisible();
    await third.getByRole("form").scrollIntoViewIfNeeded();
    await pic("captcha-card");
    await page.keyboard.type("x7KpQ");
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Code MagicBricks sent to your phone")).toBeFocused();
    await pic("captcha-code");
    await page.keyboard.type("123456");
    await page.keyboard.press("Enter");
    await expect(third.getByRole("link", { name: "+919800000001" })).toBeFocused();

    // the household: a known number, a shared sign-in, forgetting
    await page.getByRole("button", { name: "Household", exact: true }).click();
    const panel = page.getByRole("region", { name: "Household" });
    await expect(panel.getByText("Connected by kim, shared with your household")).toBeVisible();
    await pic("household", true);
    await panel.getByRole("button", { name: "Send code to ••1234" }).click();
    await expect(code).toBeFocused();
    await pic("household-code", true);
    await panel.getByRole("button", { name: "Cancel", exact: true }).click();
    await panel.getByRole("button", { name: "Use another number" }).click();
    const mobile = panel.getByLabel("NoBroker mobile number");
    await expect(mobile).toBeFocused();
    // the whole placeholder fits: typed as text, it does not overflow the field
    await mobile.fill("10-digit mobile");
    expect(await mobile.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await mobile.fill("");
    await pic("household-phone", true);
    await panel.getByRole("button", { name: "Forget my sign-ins" }).click();
    await expect(panel.getByRole("button", { name: "Keep it" })).toBeFocused();
    await pic("forget", true);
    await panel.getByRole("button", { name: "Forget it" }).click();
    await expect(panel.getByText("Your sign-in is forgotten.")).toBeVisible();
    await expect(panel.getByRole("button", { name: /^Send code to/ })).toHaveCount(0);

    // one's own connected account, shared by kim too: Disconnect asks first
    sites = [site("nobroker", { status: "connected", phone_last4: "1234", plan: "Free", shared_by: ["kim"] }), site("magicbricks", {})];
    await page.reload();
    await expect(panel.getByText("Connected by you and kim, shared with your household")).toBeVisible();
    await pic("connected", true);
    await panel.getByRole("button", { name: "Disconnect my NoBroker" }).click();
    await expect(panel.getByRole("button", { name: "Keep it" })).toBeFocused();
    await pic("disconnect", true);
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("button", { name: "Disconnect my NoBroker" })).toBeFocused();
  });
}

/** Every view at three widths: nothing scrolls sideways. The pictures go to screenshots/flats-sea-<view>-<width>.png (git-ignored). */
for (const [width, height] of [[390, 844], [1440, 960], [2560, 1300]] as const) {
  test(`flats: every view fits ${width}px`, async ({ page, backend, browserName }) => {
    test.skip(browserName !== "chromium", "layout screenshots: one browser is enough");
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const fits = async (view: string, fullPage = false) => {
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(500); // past the view's fade and the sea's dimming
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect.soft(wide, `${view} scrolls sideways`).toBe(0);
      await page.screenshot({ path: path.join(__dirname, "..", "screenshots", `flats-sea-${view}-${width}.png`), fullPage });
    };

    await page.route("**/api/**", (r) => r.fulfill({ status: 401, json: { error: "Login required" } }));
    await page.goto(backend.origin + "/flats");
    await expect(page.getByRole("link", { name: "Sign in with GitHub" })).toBeVisible();
    await fits("signedout");

    await household(page);
    await page.addInitScript(() => localStorage.setItem("flats.lastSearch", JSON.stringify({ city: "Bangalore", areas: ["HSR Layout", "Koramangala"], bhk: [2], price_max: 45000 })));
    await page.reload();
    await expect(page.getByRole("form", { name: "Search" })).toBeVisible();
    await fits("firstvisit");
    await page.getByRole("button", { name: "Got it" }).click();
    await fits("search");
    await page.getByRole("button", { name: /More filters/ }).click();
    await page.getByRole("button", { name: "Import a page yourself" }).click();
    await fits("more", true);
    await page.getByRole("button", { name: /More filters/ }).click();
    await page.getByRole("button", { name: "Hide import" }).click();
    await page.getByRole("button", { name: "Between two offices" }).click();
    await fits("offices", true);
    await page.getByRole("button", { name: "By area" }).click();

    await page.route("**/api/flats/search/j1", (r) =>
      r.fulfill({
        json: {
          status: "running", progress: ["nobroker: Koramangala page 1"], result: null, error: null,
          sources: {
            nobroker: { state: "fetching", area: "Koramangala", areas_done: 1, areas_total: 2, listings: 4 },
            magicbricks: { state: "done", areas_done: 2, areas_total: 2, listings: 9 },
            squareyards: { state: "failed", error: "blocked by the site", areas_total: 2 },
          },
        },
      }),
    );
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByRole("list", { name: "Sites", exact: true })).toBeVisible();
    await fits("loading");
    await page.unroute("**/api/flats/search/j1");
    await household(page); // the search ends
    await expect(page.getByRole("heading", { name: "3 flats match" })).toBeVisible();
    await fits("results");
    if (width === 390) {
      // the amount, the deposit wrapped under it and the name share one left edge
      const [price, deposit, name] = await page.getByRole("article", { name: "Riverview Towers" }).evaluate((card) =>
        [".p3r-price span", ".p3r-price small", ".p3r-society-name"].map((s) => {
          const text = document.createRange();
          text.selectNodeContents(card.querySelector(s)!);
          return text.getBoundingClientRect().left;
        }),
      );
      expect(deposit).toBeCloseTo(name, 0);
      expect(price).toBeCloseTo(name, 0);
    }
    await page.getByRole("article", { name: "Sai Residency" }).scrollIntoViewIfNeeded();
    const filter = page.getByLabel("Filter results");
    await filter.fill("nowhere");
    await expect(page.getByText("0 of 3 shown")).toBeVisible();
    await expect(page.getByRole("heading", { name: "3 flats match" })).toBeVisible(); // the search's count, not the filter's
    await fits("empty");
    await filter.fill("river");
    await expect(page.getByText("1 of 3 shown")).toBeVisible();
    // one thin ring, not the site-wide thick one with its block shadow
    await expect(filter).toBeFocused();
    await expect(filter).toHaveCSS("box-shadow", "none");
    await expect(filter).toHaveCSS("outline", "rgb(201, 239, 255) solid 2px");
    await fits("focus");
    await filter.fill("");
    await page.getByRole("article", { name: "Sai Residency" }).getByRole("button", { name: "Not for us (0)" }).click();
    const undo = page.getByRole("status").filter({ hasText: "Marked not for us" }).getByRole("button", { name: "Undo" });
    await expect(undo).toBeVisible();
    await fits("toast");
    await undo.click();
    await expect(page.getByRole("heading", { name: "3 flats match" })).toBeVisible();
    if (width === 1440) {
      await page.setViewportSize({ width, height: 600 }); // short, so three cards leave room to scroll
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(page.getByRole("group", { name: "Sort and filter" })).toHaveClass(/is-stuck/);
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(__dirname, "..", "screenshots", "flats-sea-stuck-1440.png") });
      await page.setViewportSize({ width, height });
    }
    await page.getByRole("article", { name: "Riverview Towers" }).getByRole("button", { name: "Details" }).click();
    await fits("detail", true);
    await page.getByRole("button", { name: "Our lists" }).click();
    await expect(page.getByRole("article")).toHaveCount(1);
    await fits("lists");
    await page.getByRole("button", { name: "Household" }).click();
    await expect(page.getByRole("region", { name: "Contact book" }).getByText("Ravi K")).toBeVisible();
    await fits("household", true);

    await page.getByRole("button", { name: "Find flats" }).click();
    await page.route("**/api/flats/search/j1", (r) => r.fulfill({ json: { status: "failed", progress: [], result: null, error: "Source down" } }));
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Search stopped" })).toBeVisible();
    await fits("error");
  });
}

/** Task 164: both loaders in motion and three moments of a click, at each width. The page's clock is held so a frame is a frame. */
for (const [width, height] of [[390, 844], [1440, 960], [2560, 1300]] as const) {
  test(`flats: loaders and the click ripple, ${width}`, async ({ page, backend, browserName }) => {
    test.skip(browserName !== "chromium", "pictures: one browser is enough");
    const pic = (name: string) => page.screenshot({ path: path.join(__dirname, "..", "screenshots", `flats-sea-${name}-${width}.png`) });
    const canvasInk = () =>
      page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>("canvas.sakuga-fx");
        return c ? c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.some((v) => v > 0) : false;
      });
    await page.setViewportSize({ width, height });
    await household(page);
    await page.route("**/api/flats/me", () => {});
    await page.goto(backend.origin + "/flats");
    await expect(page.getByRole("status", { name: "Checking who you are" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1500); // the moon is up
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await pic("pageloader");

    await household(page);
    await page.route("**/api/flats/lists?**", () => {});
    await page.goto(backend.origin + "/flats#/lists");
    await page.reload(); // the hash alone would not load the page again
    await expect(page.getByRole("status", { name: "Reading your lists…" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700);
    await pic("widgetloader");

    await page.getByRole("button", { name: "Find flats" }).click();
    await expect(page.getByRole("form", { name: "Search" })).toBeVisible();
    await page.waitForTimeout(800); // that click's own ripple is over
    await page.getByRole("combobox", { name: "City" }).fill("Pune");
    await page.keyboard.press("Enter"); // typing, and Enter with no area to search
    await page.waitForTimeout(100);
    expect(await canvasInk(), "typing draws nothing").toBe(false);
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.getByRole("button", { name: "Buy", exact: true }).click();
    let at = 0;
    for (const ms of [80, 200, 340]) {
      await page.clock.runFor(ms - at);
      at = ms;
      expect(await canvasInk(), `${ms} ms`).toBe(true);
      await pic(`click-${ms}`);
    }
    await page.clock.runFor(500 - at);
    expect(await canvasInk(), "over in half a second").toBe(false);
  });
}

test("flats: a long society name wraps and the price panel stays in the page's flow on a phone", async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const name = "Prestige Lakeside Habitat Whitefield Extension Residents Association";
  const result = { ...RESULT, listings: [flat({ society_name: name })] };
  await signedIn(page, { status: "done", progress: [], result, error: null });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(backend.origin + "/flats");
  await commuteSearch(page);
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const card = page.getByRole("article", { name });
  await expect(card).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const inside = (sel: string) => page.locator(sel).first().evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(await inside(".p3r-society-name")).toBe(true);
  expect(await wide()).toBe(0);
  await card.getByRole("button", { name: "Details" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  expect(await inside(".p3r-viewname")).toBe(true);
  expect(await wide()).toBe(0);
  await expect(page.locator(".p3r-side")).toHaveCSS("position", "relative");
});

test("flats: reduced motion has no sliding or ripples, only a fade", async ({ page, backend }) => {
  await signedIn(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(backend.origin + "/flats");
  await commuteSearch(page);
  await expect(page.getByRole("article", { name: "Riverview Towers" })).toBeVisible();
  expect(await page.locator(".p3r-view").evaluate((el) => getComputedStyle(el).animationName)).toBe("p3r-fade");
  expect(await page.locator(".p3r-card").first().evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  // The sea draws one still frame (or none, without WebGL), never its loop.
  expect(await page.locator(".p3r-sky canvas").getAttribute("data-motion")).not.toBe("loop");
});
