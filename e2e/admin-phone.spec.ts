/**
 * The admin dashboard fits a phone (task 151): every tab at 390 has no horizontal scroll,
 * and every tab at 1440 is screenshotted (test-results/admin-phone/) for a manual look; only the 390 fit is asserted.
 * Screenshots land in test-results/admin-phone/.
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

const SCHEMA = {
  sections: ["Login & site"],
  fields: {
    public_base_url: { label: "Public base URL", description: "The address the site is reached at.", section: "Login & site", type: "text" },
    authorized_github_usernames: { label: "Admin GitHub logins", description: "Who may open this page.", section: "Login & site", type: "text" },
  },
};
const CONFIG = { public_base_url: "https://stream.example.com/a/rather/long/path", authorized_github_usernames: "someone" };

const TABS = ["Status", "Break", "Agent", "Points", "Logs", "Config", "Games", "Scraper health"];

for (const width of [390, 1440]) {
  test(`admin tabs fit at ${width}`, async ({ page, backend }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: {} }));
    await page.route("**/api/config", (r) => r.fulfill({ json: CONFIG }));
    await page.route("**/api/config/schema", (r) => r.fulfill({ json: SCHEMA }));
    await page.goto(backend.origin + "/admin");
    for (const tab of TABS) {
      await page.getByRole("navigation", { name: "Dashboard sections" }).getByRole("button", { name: new RegExp(tab) }).click();
      await page.waitForTimeout(800); // the tab's CRT switch-on
      if (width === 390) {
        expect(await page.evaluate(() => document.documentElement.scrollWidth), tab).toBeLessThanOrEqual(390);
      }
      await page.screenshot({ path: path.join(test.info().project.outputDir, "admin-phone", `${width}-${tab.replace(" ", "-")}.png`), fullPage: true, animations: "disabled" });
    }
  });
}
