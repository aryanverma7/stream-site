/**
 * The admin Games tab's current-game switch, desktop and phone width. Screenshots land in the test's output folder.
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

const GAMES = {
  game: "deadlock",
  bets: { enabled: true, active: null, last_result: null, presets: { win: { question: "Do we win?", options: ["yes", "no"] } } },
  dares: { enabled: true, cost: 5000, current: null, last_result: null },
};

for (const [name, size] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`game switch: ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: {} }));
    await page.route("**/api/minigames", (r) => r.fulfill({ json: GAMES }));
    await page.goto(backend.origin + "/admin");
    await page.getByRole("button", { name: /Games/ }).click();
    const sw = page.getByRole("group", { name: "Current game" });
    await expect(sw.getByRole("button", { name: "Deadlock", pressed: true })).toBeVisible();
    await sw.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`game-switch-${name}.png`) });
  });
}
