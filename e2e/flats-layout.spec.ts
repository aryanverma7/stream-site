/**
 * The flats search form's layout (task 083): the Rent/Buy and Areas/Offices menus at four widths, and the type-ahead
 * pick-list for an area and an office address actually showing (not clipped or covered). Chromium only.
 * Screenshots land in screenshots/flats-layout-*.png.
 */
import path from "node:path";
import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { moonAt } from "../components/flats/Backdrop";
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
const shot = (name: string) => path.join(__dirname, "..", "screenshots", `flats-layout-${name}.png`);
const OPTIONS = { amenities: [], furnishing: [], scraped: ["magicbricks", "nobroker", "squareyards"], society: ["strict", "likely", "any"], tenant: [], posted_by: [] };
const HINTS = ["Baner, Pune", "Balewadi, Pune", "Bavdhan, Pune", "Aundh, Pune", "Pashan, Pune"];

async function open(page: Page, origin: string, width: number, motion = false, routes?: () => Promise<void>) {
  await page.setViewportSize({ width, height: 1000 });
  await page.emulateMedia({ reducedMotion: motion ? "no-preference" : "reduce" });
  await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: {} }));
  await page.route("**/api/flats/me", (r) => r.fulfill({ json: { username: "aryan", role: "admin" } }));
  await page.route("**/api/flats/options", (r) => r.fulfill({ json: OPTIONS }));
  await page.route("**/api/flats/suggest?**", (r) => r.fulfill({ json: { items: HINTS.map((h) => ({ value: h.split(",")[0], label: h })) } }));
  await routes?.(); // after the catch-all 404 above, so these win
  await page.goto(origin + "/flats");
  await expect(page.getByRole("form", { name: "Search" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** Every option is on screen and is the topmost element at its own centre (so nothing clips or covers it). */
async function expectOnTop(list: Locator) {
  await expect(list).toBeVisible();
  const covered = await list.evaluate((ul) =>
    [...ul.querySelectorAll("li")].filter((li) => {
      const r = li.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !hit || !li.contains(hit);
    }).length,
  );
  expect(covered).toBe(0);
}

for (const width of [390, 1440, 1920, 2560]) {
  test(`flats layout: menus and form at ${width}px`, async ({ page, backend, browserName }) => {
    test.skip(browserName !== "chromium", "layout screenshots: one browser is enough");
    await open(page, backend.origin, width);
    await page.screenshot({ path: shot(`${width}`) });
    // The page uses a wide screen, but the form never stretches past a readable width.
    const form = await page.getByRole("form", { name: "Search" }).boundingBox();
    expect(form!.width).toBeLessThanOrEqual(72 * 16 + 1);
    if (width === 2560) expect(await page.locator(".p3r-main").evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(2000);
  });
}

for (const width of [390, 1440]) {
  test(`flats layout: the area pick-list shows at ${width}px`, async ({ page, backend }) => {
    await open(page, backend.origin, width, true);
    await page.waitForTimeout(800); // menus and panel finish sliding in
    await page.getByLabel("Add an area").fill("Ba");
    const list = page.getByRole("listbox", { name: "Add an area suggestions" });
    await list.evaluate((ul) => ul.scrollIntoView({ block: "center" })); // on a phone it can reach below the window
    await expectOnTop(list);
    await page.screenshot({ path: shot(width === 1440 ? "suggest-area" : `suggest-area-${width}`) });
  });
}

/** The box of an element's text itself, not of its block. */
const textBox = (el: Locator) =>
  el.evaluate((e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    const { left, right, top, bottom } = range.getBoundingClientRect();
    return { left, right, top, bottom };
  });

for (const width of [360, 390, 430]) {
  test(`flats layout: the moon stays clear of the heading at ${width}px`, async ({ page, backend }) => {
    const clear = async (view: string) => {
      const heading = page.getByRole("heading", { name: "Find a flat" });
      await expect(heading).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const h = await textBox(heading);
      const [x, y, r] = moonAt(width);
      const gap = Math.max(x - r - h.right, h.top - (y + r)); // beside it or above it
      expect(gap, view).toBeGreaterThanOrEqual(8);
      expect(x + r, "whole on screen").toBeLessThanOrEqual(width);
    };
    await open(page, backend.origin, width); // a first visit
    await clear("first visit");
    await page.getByRole("button", { name: "Got it" }).click();
    await clear("search");
    await page.route("**/api/flats/me", (r) => r.fulfill({ status: 401, json: { error: "Login required" } }));
    await page.reload();
    await expect(page.getByRole("link", { name: "Sign in with GitHub" })).toBeVisible();
    await clear("signed out");
  });
}

for (const width of [390, 1440]) {
  test(`flats layout: prices line up with the text and cards in a row end together at ${width}px`, async ({ page, backend }) => {
    const flat = (id: string, more: object) => ({
      source: "acres99", id, url: "https://www.99acres.com/x", mode: "rent", price: 42000, bhk: 2, title: "", society_name: `Tower ${id}`,
      locality: "HSR Layout", area: "HSR Layout", posted_by: "owner", images: [], image: null, offers: [], also_on: [], unverified: [],
      society_reasons: [], first_seen: "2026-12-01", commute: null, nearby: null, contact_mode: "manual", ...more,
    });
    const people = [{ label: "Me", login_min: 34, logout_min: 41, ttt_min: 38, by_provider: {} }];
    const listings = [flat("1", { commute: { people, gap_min: 0, worst_min: 38 }, deposit: 150000 }), flat("2", {}), flat("3", {})];
    const result = { counts: { found: 3, in_areas: 3, shown: 3, by_source: { acres99: 3 } }, errors: {}, listings };
    const mem = { id: 1, name: "Our hunt", owner: "aryan", my_role: "owner", max_members: 4, members: [{ username: "aryan", role: "owner" }], invites: [] };
    await open(page, backend.origin, width, false, async () => {
      await page.route("**/api/flats/search", (r) => r.fulfill({ status: 202, json: { job: "j1" } }));
      await page.route("**/api/flats/search/j1", (r) => r.fulfill({ json: { status: "done", progress: [], result, error: null } }));
      await page.route("**/api/flats/mem", (r) => r.fulfill({ json: { mem, invites: [] } }));
    });
    await page.getByRole("combobox", { name: "City" }).fill("Bangalore");
    await page.getByLabel("Add an area").fill("HSR Layout");
    await page.getByLabel("Add an area").press("Enter");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    const cards = page.locator(".p3r-card");
    await expect(cards).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready);

    const aligned = async (box: Locator) => {
      const price = await textBox(box.locator(".p3r-price").first());
      const facts = await textBox(box.locator(".p3r-facts").first());
      expect(Math.abs(price.left - facts.left)).toBeLessThanOrEqual(2);
    };
    await aligned(cards.first());
    if (width === 1440) {
      const boxes = () => cards.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map(({ top, bottom }) => ({ top, bottom })));
      const even = await boxes();
      expect(new Set(even.map((b) => Math.round(b.top))).size).toBe(1); // one row
      expect(new Set(even.map((b) => Math.round(b.bottom))).size).toBe(1);
      // an open save form: every card its own height
      await cards.nth(1).getByRole("button", { name: "Save owner's number" }).click();
      await expect(cards.nth(1).getByLabel("Phone number")).toBeVisible();
      const own = await boxes();
      expect(own[1].bottom).toBeGreaterThan(own[2].bottom + 40);
    }
    await cards.first().getByRole("button", { name: /Details/ }).click();
    await aligned(page.locator(".p3r-side"));
  });
}

test("flats layout: an office address pick-list shows", async ({ page, backend }) => {
  await open(page, backend.origin, 1440, true);
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Between two offices" }).click();
  await page.getByLabel("Office 1 address").fill("Ba");
  await expectOnTop(page.getByRole("listbox", { name: "Office 1 address suggestions" }));
  await page.screenshot({ path: shot("suggest-office") });
});

test("flats layout: at 2560 the listing detail and the household keep a readable width", async ({ page, backend, browserName }) => {
  test.skip(browserName !== "chromium", "layout: one browser is enough");
  const flat = {
    source: "nobroker", id: "1", url: "https://www.nobroker.in/x", mode: "rent", price: 42000, bhk: 2, title: "", society_name: "Riverview Towers",
    locality: "HSR Layout", area: "HSR Layout", posted_by: "owner", images: [], image: null, offers: [], also_on: [], unverified: [],
    society_reasons: [], first_seen: "2026-12-01", commute: null, nearby: null,
  };
  const result = { counts: { found: 1, in_areas: 1, shown: 1, by_source: { nobroker: 1 } }, errors: {}, listings: [flat] };
  const members = [{ username: "aryan", role: "owner" }, { username: "kim", role: "contributor" }];
  const mem = { id: 1, name: "Our hunt", owner: "aryan", my_role: "owner", max_members: 4, members, invites: [] };
  await open(page, backend.origin, 2560, false, async () => {
    await page.route("**/api/flats/search", (r) => r.fulfill({ status: 202, json: { job: "j1" } }));
    await page.route("**/api/flats/search/j1", (r) => r.fulfill({ json: { status: "done", progress: [], result, error: null } }));
    await page.route("**/api/flats/mem", (r) => r.fulfill({ json: { mem, invites: [] } }));
    await page.route("**/api/flats/mem/sites", (r) => r.fulfill({ json: { sites: [] } }));
    await page.route("**/api/flats/contacts", (r) => r.fulfill({ json: { contacts: [], pending_votes: [] } }));
  });

  await page.getByRole("combobox", { name: "City" }).fill("Bangalore");
  await page.getByLabel("Add an area").fill("HSR Layout");
  await page.getByLabel("Add an area").press("Enter");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("article", { name: "Riverview Towers" }).getByRole("button", { name: /Details/ }).click();
  const detail = await page.locator(".p3r-detail").boundingBox();
  expect(detail!.width).toBeLessThanOrEqual(90 * 16 + 1);

  await page.getByRole("button", { name: "Household", exact: true }).click();
  const panel = await page.getByRole("region", { name: "Household" }).boundingBox();
  const book = await page.getByRole("region", { name: "Contact book" }).boundingBox();
  expect(panel!.width).toBeLessThanOrEqual(60 * 16 + 1);
  expect(book!.x).toBeGreaterThan(panel!.x + panel!.width); // beside it, not below
});
