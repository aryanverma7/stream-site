/**
 * The quota calendar at desk and phone width: November (met and missed weeks, Final uploads) and December (leave).
 * Screenshots land in the test's output folder.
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

const at = (d: string, h: number) => new Date(`${d}T${String(h).padStart(2, "0")}:00:00`).getTime() / 1000;
const edit = (id: number, name: string, d: string, h = 15) => ({ id, name, kind: "clip", project_id: 1, project_name: "Stream", final_upload_at: at(d, h) });
const z = { videos: 0, reels: 0 };
const week = (w: string, status: string, edits: unknown[] = [], extra = {}) => ({ week: w, status, target: { videos: 1, reels: 3 }, done: z, short: z, excused: status === "excused", note: "", edits, ...extra });
const quota = {
  start_week: "2026-11-02",
  current_week: "2026-12-14",
  week_ends_at: at("2026-12-21", 0),
  targets: { videos: 1, reels: 3 },
  weeks: [
    week("2026-12-14", "in_progress", [edit(9, "Ace", "2026-12-15")], { leave_dates: ["2026-12-17", "2026-12-18"], leave_days: 2 }),
    week("2026-12-07", "met", [edit(8, "Clutch", "2026-12-08"), edit(7, "Flick", "2026-12-08", 21), edit(6, "Wallbang", "2026-12-11")]),
    week("2026-11-30", "excused"),
    week("2026-11-23", "met", [edit(5, "Retake", "2026-11-24"), edit(4, "Defuse", "2026-11-27")]),
    week("2026-11-16", "missed", [edit(3, "Eco", "2026-11-19")], { leave_dates: ["2026-11-17"], leave_days: 1 }),
    week("2026-11-09", "met", [edit(2, "Op", "2026-11-10"), edit(1, "Spray", "2026-11-10", 23)]),
    week("2026-11-02", "missed"),
  ],
};

for (const width of [1440, 390]) {
  test(`quota calendar at ${width}`, async ({ page, backend }) => {
    await page.clock.setFixedTime(new Date("2026-12-19T12:00:00"));
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/editor/quota", (r) => r.fulfill({ json: quota }));
    await page.route("**/api/editor/games", (r) => r.fulfill({ json: [] }));
    await page.goto(backend.origin + "/editor#/quota");
    const cal = page.getByRole("region", { name: "Quota calendar" });
    await expect(cal.getByText("December 2026")).toBeVisible();
    // Let the click spark finish before each shot, with the pointer off the grid (a hover outline otherwise).
    const settle = async () => {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(1500);
    };
    await cal.getByRole("button", { name: /^17 Dec/ }).click();
    await settle();
    await cal.screenshot({ path: test.info().outputPath(`quota-calendar-dec-${width}.png`) });
    await cal.getByRole("button", { name: "Previous month" }).click();
    // a leave day in a missed week is not judged: no Missed dot
    await expect(cal.getByRole("button", { name: "17 Nov: On leave." })).toBeVisible();
    await expect(cal.getByText("November 2026")).toBeVisible();
    await cal.getByRole("button", { name: /^10 Nov/ }).click();
    await settle();
    await cal.screenshot({ path: test.info().outputPath(`quota-calendar-nov-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    // Every week's status chip sits fully on screen (stacked rows on a phone, the table on a desk), and the week list never scrolls sideways.
    for (const chip of await page.locator("tbody tr:first-child td:nth-child(4) span").all()) {
      const box = (await chip.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    const table = page.locator("table");
    expect(await table.evaluate((t) => t.parentElement!.scrollWidth <= t.parentElement!.clientWidth)).toBe(true);
    if (width === 390) await page.screenshot({ path: test.info().outputPath("quota-page-390-full.png"), fullPage: true });
  });
}
