/**
 * The flats search form's layout (task 083): the Rent/Buy and Areas/Offices menus at four widths, and the type-ahead
 * pick-list for an area and an office address actually showing (not clipped or covered). Chromium only.
 * Screenshots land in screenshots/flats-layout-*.png.
 */
import path from "node:path";
import { test as base, expect, type Locator, type Page } from "@playwright/test";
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
