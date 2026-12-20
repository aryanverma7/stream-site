/**
 * The Recommended tab for both roles at 2560, 1440 and 390: the list (seen and unseen reels), the add form,
 * an open Instagram reel (Instagram's embed stubbed, no network), and axe over the page.
 * Screenshots land in the test's output folder.
 */
import { readFileSync } from "node:fs";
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

const ref = (id: number, over: object) => ({
  id, kind: "instagram", title: "", game: null, tags: [], url: null, source_url: null, drive_file_id: null, duration_s: 20,
  added_by: "aryan", created_at: 1797000000, status: "live", watched_at: null, watched_pct: 0, last_played_at: null,
  play_pressed: false, visible_s: 0, ...over,
});
const refs = [
  ref(1, { title: "Fast hook, text lands on the beat", game: "Valorant", tags: ["hook", "captions", "pacing"], url: "https://www.instagram.com/reel/DgQdVP6TsT1/", duration_s: 10.4 }),
  ref(2, { title: "Zoom cuts on every kill", game: "Valorant", tags: ["zoom"], url: "https://www.instagram.com/reel/DhBTm0jh8Ew/", play_pressed: true, visible_s: 8, watched_pct: 0.4, last_played_at: 1797000500 }),
  ref(3, { kind: "youtube", title: "Story arc in 45 seconds, a much longer title to see how it wraps on a phone", game: "GTA V", tags: ["story"], url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", duration_s: 45, watched_at: 1797000900, watched_pct: 0.95, last_played_at: 1797000900, folder: "Story beats" }),
  ref(4, { kind: "file", title: "Subtitles style", drive_file_id: "F1", duration_s: 30, last_played_at: 1797000100, watched_pct: 0.12 }),
];
const AXE = readFileSync(path.join(__dirname, "..", "node_modules", "axe-core", "axe.min.js"), "utf8");

for (const role of ["admin", "editor"] as const) {
  for (const width of [2560, 1440, 390]) {
    test(`recommended ${role} at ${width}`, async ({ page, backend }) => {
      backend.role = role;
      await page.setViewportSize({ width, height: 1000 });
      await page.route("**/api/editor/refs?**", (r) => r.fulfill({ json: { refs } }));
      await page.route("**/api/editor/refs/folders", (r) => r.fulfill({ json: { folders: [{ name: "Hooks", count: 2 }, { name: "Story beats", count: 1 }] } }));
      await page.route("**/api/editor/refs/*/folder", (r) => r.fulfill({ json: { ...refs[2], folder: "Hooks" } }));
      await page.route("**/api/editor/refs/*/view", (r) => r.fulfill({ json: refs[0] }));
      await page.route("https://www.instagram.com/**", (r) =>
        r.fulfill({ contentType: "text/html", body: "<body style='margin:0;font:16px sans-serif;display:grid;place-items:center;height:100vh'>Instagram embed (stub)</body>" }),
      );
      await page.goto(backend.origin + "/editor#/recommended");
      await expect(page.getByRole("heading", { name: "Recommended" })).toBeVisible();
      await expect(page.getByText("Fast hook, text lands on the beat")).toBeVisible();
      await page.waitForTimeout(800);
      const shot = (name: string) => page.screenshot({ path: test.info().outputPath(`recommended-${role}-${width}-${name}.png`), fullPage: true });
      await shot("list");

      const first = page.locator("li", { hasText: "Fast hook" }).first();
      const story = page.locator("li", { hasText: "Story arc" }).first();
      await expect(page.getByRole("group", { name: "Folders" }).getByRole("button", { name: "Story beats (1)" })).toBeVisible();
      await expect(first.getByRole("button", { name: "Delete" })).toHaveCount(role === "admin" ? 1 : 0);
      await story.getByRole("button", { name: "Move to folder" }).click();
      await story.getByLabel("Folder", { exact: true }).fill("Hooks");
      await shot("move");
      await story.getByRole("button", { name: "Save" }).click();
      await expect(story.getByRole("button", { name: "Save" })).toHaveCount(0);
      if (role === "editor") {
        await expect(first.getByRole("button", { name: "Move to folder" })).toBeDisabled();
        await expect(first.getByRole("button", { name: "Archive" })).toBeDisabled();
        await expect(page.locator("li", { hasText: "Story arc" }).first().getByRole("button", { name: "Archive" })).toBeEnabled();
      } else {
        await page.getByRole("button", { name: "Add a reel" }).click();
        await page.getByRole("textbox", { name: "Link" }).fill("https://www.instagram.com/reel/DhBTm0jh8Ew/");
        await page.getByLabel("Title").focus();
        await shot("add");
        await page.getByRole("button", { name: "Close" }).first().click();
      }
      await first.getByRole("button", { name: "Watch" }).click();
      await expect(page.getByTitle("Fast hook, text lands on the beat on Instagram")).toBeVisible();
      await page.waitForTimeout(500);
      await shot("open");
      await first.getByRole("button", { name: "Close" }).focus();

      await page.addScriptTag({ content: AXE });
      const violations = await page.evaluate(async () => {
        const r = await (window as unknown as { axe: { run: (s: string) => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }> } }).axe.run("main");
        return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
      });
      expect(violations).toEqual([]);
    });
  }
}
