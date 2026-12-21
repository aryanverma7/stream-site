/**
 * Screenshots of the editor pages task 160 changed (Home, the project page, the player with
 * version tabs, comment buttons and a Fixed comment), both roles, 2560/1440/390, plus axe on main.
 * For a manual look; the assertions are only that each page renders its new controls.
 */
import path from "node:path";
import { readFileSync } from "node:fs";
import { test as base, expect } from "@playwright/test";
import { MEDIA, OUT } from "./global-setup";
import { fakeGoogle, startBackend, startDrive, type Backend, type Fixture } from "./mocks";

const AXE = readFileSync(path.join(__dirname, "..", "node_modules", "axe-core", "axe.min.js"), "utf8");
const CLIP: Fixture = { projectId: 2, editId: 20, iterationId: 200, fileId: "clipfile", filename: "clip.webm", size: 1, kind: "tape" };
const CLIP2: Fixture = { ...CLIP, iterationId: 201, fileId: "clipfile2", version: 2 };
const edit = { id: 20, project_id: 2, name: "Clutch ace reel", kind: "reel", status: "in_review", game: "Valorant" };

const test = base.extend<{ backend: Backend }>({
  backend: async ({}, provide) => {
    const drive = await startDrive({ clipfile: path.join(MEDIA, "clip.webm"), clipfile2: path.join(MEDIA, "clip.webm") });
    const backend = await startBackend(OUT, drive, [CLIP, CLIP2]);
    await provide(backend);
    await backend.close();
    await drive.close();
  },
});

const comment = (id: number, over: object) => ({
  id, kind: "fix", author: "admin1", body: "Cut the pause before the ace, it drags.", start_s: 3.2, end_s: null, created_at: 1766300000,
  updated_at: 1766300000, resolved: false, fixed_at: null, fixed_by: null, carried: false, origin_iteration_id: 201, origin_version: 2, replies: [], attachments: [], ...over,
});

for (const role of ["admin", "editor"] as const)
  for (const width of [2560, 1440, 390]) {
    test(`${role} at ${width}`, async ({ page, backend }) => {
      backend.role = role;
      await fakeGoogle(page);
      const row = { edit, project_name: "Twitch clip: ace", latest_iteration_id: 201, latest_version: 2, open_comments: 2, fixed_comments: 1 };
      await page.route(`${backend.origin}/api/editor/home`, (r) =>
        r.fulfill({ json: { vods_ready: [], deletes_to_confirm: [], open_edits: [row], notices: [], ...(role === "admin" && { my_open_comments: [row] }) } }),
      );
      await page.route(`${backend.origin}/api/editor/iterations/201`, async (r) => {
        const res = await r.fetch();
        const body = await res.json();
        body.comments = [
          comment(1, {}),
          comment(2, { kind: "question", body: "Is the music too loud here?", start_s: 1.5, fixed_at: 1766301000, fixed_by: "editor1" }),
          comment(3, { body: "Add the kill counter.", start_s: 0.8, carried: true, origin_iteration_id: 200, origin_version: 1 }),
          comment(4, { kind: "keep", body: "Love the colour grade.", start_s: null }),
        ];
        await r.fulfill({ response: res, json: body });
      });
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1100 });
      const shot = async (name: string) => {
        await page.waitForTimeout(400);
        await page.screenshot({ path: test.info().outputPath(`${role}-${width}-${name}.png`), fullPage: true, animations: "disabled" });
        await page.addScriptTag({ content: AXE });
        const ids = await page.evaluate(async () => (await (window as unknown as { axe: { run: (s: string) => Promise<{ violations: { id: string }[] }> } }).axe.run("main")).violations.map((v) => v.id));
        expect(ids, name).toEqual([]);
      };
      await page.goto(backend.origin + "/editor");
      await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
      await shot("home");
      await page.goto(backend.origin + "/editor#/p/2");
      await page.waitForTimeout(600);
      await shot("project");
      await page.goto(backend.origin + "/editor#/p/2/t/20/v/201");
      await expect(page.getByRole("navigation", { name: "Versions" })).toBeVisible();
      await expect(page.getByRole("button", { name: /Comment at/ })).toBeVisible();
      await shot("player");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }

test("browser Back and Forward stay in the page (no reload), and Cancel goes back", async ({ page, backend }) => {
  await fakeGoogle(page);
  await page.goto(backend.origin + "/editor");
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
  await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1)); // gone if the page reloads
  await page.evaluate(() => (window.location.hash = "#/p/2"));
  await page.evaluate(() => (window.location.hash = "#/p/2/t/20/v/201"));
  await expect(page.getByRole("navigation", { name: "Versions" })).toBeVisible();
  await page.goBack();
  await page.goForward();
  await expect(page.getByRole("navigation", { name: "Versions" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/#\/p\/2$/);
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
});
