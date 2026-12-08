/**
 * The admin Scraper health tab, desktop and phone width. Screenshots land in the test's output folder.
 */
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

const now = Date.now() / 1000;
const HEALTH = {
  sources: [
    { name: "magicbricks", wait_seconds: 1700, blocked_n: 2, last_alert: { kind: "blocked", at: now - 120 }, last_ok: now - 7200 },
    { name: "nobroker", wait_seconds: null, blocked_n: 0, last_alert: null, last_ok: now - 300 },
    { name: "squareyards", wait_seconds: null, blocked_n: 0, last_alert: null, last_ok: now - 600 },
    { name: "99acres", wait_seconds: null, blocked_n: 0, last_alert: { kind: "browser_unavailable", at: now - 900 }, last_ok: null },
  ],
  alerts: [
    { id: 3, at: now - 120, source: "magicbricks", kind: "blocked", message: "403 on page 2", acked: false },
    { id: 2, at: now - 900, source: "99acres", kind: "browser_unavailable", message: "flats_browser is off", acked: false },
    { id: 1, at: now - 86400, source: "nobroker", kind: "empty_result", message: "0 listings over 3 areas", acked: true },
  ],
  unacked: 2,
};

for (const [name, size] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`scraper health: ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: {} }));
    await page.route("**/api/flats/admin/health", (r) => r.fulfill({ json: HEALTH }));
    await page.goto(backend.origin + "/admin");
    await page.getByRole("button", { name: /Scraper health/ }).click();
    await expect(page.getByText("Waiting 29m")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`scraper-health-${name}.png`), fullPage: true });
  });
}
