/**
 * The flats page with canned results, desktop and phone width. Screenshots land in screenshots/.
 */
import path from "node:path";
import { test as base, expect } from "@playwright/test";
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

const today = new Date().toLocaleDateString("en-CA");
const flat = (p: Record<string, unknown>) => ({
  source: "nobroker", id: "1", url: "https://www.nobroker.in/x", mode: "rent", price: 42000, bhk: 2, title: "", deposit: 150000,
  carpet_sqft: 980, builtup_sqft: null, furnishing: "semi", floor: 6, total_floors: 14, society_name: "Riverview Towers",
  locality: "Baner", posted_by: "owner", posted_at: null, image: null, area: "Baner", distance_km: 1.2, society_score: 6,
  society_verdict: "society", society_reasons: ["linked to the site's project page: +3", "14 floors: +2", "pool, gym, lift, security: +2", "no description hints: 0"],
  unverified: [], also_on: [{ source: "magicbricks", url: "https://www.magicbricks.com/y" }], first_seen: today, ...p,
});
const RESULT = {
  counts: { found: 86, in_areas: 41, shown: 3, by_source: { magicbricks: 38, nobroker: 30, squareyards: 18 } },
  errors: { magicbricks: "blocked, stopped for this search: We'll be back soon!" },
  listings: [
    flat({}),
    flat({ id: "2", source: "squareyards", price: 36000, society_name: "Sai Residency", society_score: 3, society_verdict: "likely", carpet_sqft: null, builtup_sqft: 1100, floor: 3, total_floors: 7, also_on: [], first_seen: "2026-11-20", unverified: ["furnishing", "pool"] }),
    flat({ id: "3", source: "magicbricks", price: 28000, society_name: null, society_score: -3, society_verdict: "standalone", floor: 2, total_floors: 3, also_on: [], first_seen: "2026-11-02" }),
  ],
};
const OPTIONS = {
  amenities: ["lift", "power_backup", "security", "gym", "pool", "clubhouse", "play_area", "parking", "car_parking", "pets"],
  furnishing: ["furnished", "semi", "unfurnished"], scraped: ["magicbricks", "nobroker", "squareyards"], imported: ["acres99", "housing"],
  society: ["strict", "likely", "any"], tenant: ["family", "bachelor_male", "bachelor_female"], posted_by: ["owner", "agent"],
};

for (const [name, size] of [["desktop", { width: 1440, height: 1000 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`flats: ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: {} }));
    await page.route("**/api/flats/options", (r) => r.fulfill({ json: OPTIONS }));
    await page.route("**/api/flats/search", (r) => r.fulfill({ status: 202, json: { job: "j1" } }));
    await page.route("**/api/flats/search/j1", (r) => r.fulfill({ json: { status: "done", progress: [], result: RESULT, error: null } }));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(backend.origin + "/flats");
    await page.getByRole("textbox", { name: "City" }).fill("Pune");
    await page.getByLabel("Add an area").fill("Baner");
    await page.getByLabel("Add an area").press("Enter");
    await page.getByRole("button", { name: "2", exact: true }).click();
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("Riverview Towers")).toBeVisible();
    await page.getByRole("button", { name: /society · 6/ }).click();
    const shot = path.join(__dirname, "..", "screenshots", `flats-${name}.png`);
    if (name === "phone") await page.getByRole("region", { name: "Results" }).evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: shot, fullPage: name === "desktop" });
  });
}
