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

async function open(page: Page, origin: string, width: number, motion = false) {
  await page.setViewportSize({ width, height: 1000 });
  await page.emulateMedia({ reducedMotion: motion ? "no-preference" : "reduce" });
  await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: {} }));
  await page.route("**/api/flats/me", (r) => r.fulfill({ json: { username: "aryan", role: "admin" } }));
  await page.route("**/api/flats/options", (r) => r.fulfill({ json: OPTIONS }));
  await page.route("**/api/flats/suggest?**", (r) => r.fulfill({ json: { items: HINTS.map((h) => ({ value: h.split(",")[0], label: h })) } }));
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

test("flats layout: the area pick-list shows", async ({ page, backend }) => {
  await open(page, backend.origin, 1440, true);
  await page.waitForTimeout(800); // menus and panel finish sliding in
  await page.getByLabel("Add an area").fill("Ba");
  await expectOnTop(page.getByRole("listbox", { name: "Add an area suggestions" }));
  await page.screenshot({ path: shot("suggest-area") });
});

test("flats layout: an office address pick-list shows", async ({ page, backend }) => {
  await open(page, backend.origin, 1440, true);
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Between two offices" }).click();
  await page.getByLabel("Office 1 address").fill("Ba");
  await expectOnTop(page.getByRole("listbox", { name: "Office 1 address suggestions" }));
  await page.screenshot({ path: shot("suggest-office") });
});
