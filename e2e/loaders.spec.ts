/**
 * The page loader and the widget loaders while the backend never answers. Screenshots land in the test's output folder.
 */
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

const hang = (page: Page, url: string) => page.route(url, () => {});
const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(700); // mid-animation
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
};
const loader = (page: Page, name: string) => page.getByRole("status", { name, exact: true });

test("page loader: editor, share page, and admin before its script arrives", async ({ page, backend }) => {
  await hang(page, "**/api/**");
  await page.goto(backend.origin + "/editor");
  await expect(loader(page, "Loading the editor")).toBeVisible();
  await shot(page, "page-editor");
  await page.goto(backend.origin + "/s#" + "a".repeat(43));
  await expect(loader(page, "Loading the video")).toBeVisible();
  await shot(page, "page-share");
  await hang(page, "**/_next/**/*.js");
  await page.goto(backend.origin + "/admin", { waitUntil: "commit" });
  await expect(loader(page, "Loading the dashboard")).toBeVisible();
});

test("page loader is still under reduced motion", async ({ page, backend }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await hang(page, "**/api/**");
  await page.goto(backend.origin + "/editor");
  await expect(loader(page, "Loading the editor")).toBeVisible();
  expect(await page.evaluate(() => document.getAnimations().filter((a) => ((a.effect as KeyframeEffect).target as Element | null)?.closest(".page-loader") && a.playState === "running").length)).toBe(0);
  await shot(page, "page-reduced-motion");
});

test("widget loaders: homepage live section", async ({ page, backend }) => {
  await hang(page, "**/api/**");
  await page.goto(backend.origin + "/");
  await loader(page, "Checking status").scrollIntoViewIfNeeded();
  await expect(loader(page, "Checking status")).toBeVisible();
  await shot(page, "home-live-checking");
  await page.unroute("**/api/**");
  await hang(page, "https://player.twitch.tv/**");
  await page.route("**/api/public/live-status", (r) => r.fulfill({ json: { live: true } }));
  await page.goto(backend.origin + "/", { waitUntil: "commit" });
  await loader(page, "Loading the player").scrollIntoViewIfNeeded();
  await expect(loader(page, "Connecting to chat")).toBeVisible();
  await shot(page, "home-live-player-chat");
});

test("widget loaders: admin status, settings, games", async ({ page, backend }) => {
  await hang(page, "**/api/**");
  await page.goto(backend.origin + "/admin");
  await expect(loader(page, "Loading status")).toBeVisible();
  await shot(page, "admin-status");
  await page.getByRole("button", { name: /Config/ }).click();
  await expect(loader(page, "Loading settings")).toBeVisible();
  await shot(page, "admin-settings");
  await page.getByRole("button", { name: /Games/ }).click();
  await expect(loader(page, "Loading bets")).toBeVisible();
  await shot(page, "admin-games");
});

test("widget loaders: editor home", async ({ page, backend }) => {
  await hang(page, "**/api/editor/home");
  await hang(page, "**/api/editor/quota");
  await page.goto(backend.origin + "/editor#/home");
  await expect(loader(page, "Loading home")).toBeVisible();
  await expect(loader(page, "Loading the quota")).toBeVisible();
  await shot(page, "editor-home");
});
