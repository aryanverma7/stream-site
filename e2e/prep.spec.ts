/**
 * /prep (dark "TV off" look) against a canned /api/prep: axe-core's color-contrast rule on every view, for the
 * owner (can edit) and a visitor (view only), at desktop and phone sizes.
 */
import path from "node:path";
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

async function prep(page: Page, canEdit: boolean, put: 200 | 500 = 200) {
  await page.route("**/api/prep", (r) =>
    r.request().method() === "GET"
      ? r.fulfill({ json: { rev: 1, data: { items: { "lc-1": { status: "solved", done: 1 } } }, canEdit } })
      : r.fulfill({ status: put, json: put === 200 ? { rev: 2 } : { error: "down" } }),
  );
}

/**
 * Color-contrast violations only. axe skips text over a picture or gradient, so the static field and the header's
 * scanlines are drawn flat (in their own colours) while it runs.
 */
async function contrastViolations(page: Page) {
  if (!(await page.evaluate(() => "axe" in window))) {
    await page.addScriptTag({ path: path.join(__dirname, "..", "node_modules", "axe-core", "axe.min.js") });
    await page.addStyleTag({
      content: `.p4 { background: var(--bg) !important; } .p4 header { background: var(--card) !important; }
        .p4::before, .p4::after, .p4-power { display: none !important; }`,
    });
  }
  return page.evaluate(async () => {
    type Axe = { run: (c: Document, o: object) => Promise<{ violations: { nodes: { target: unknown[]; failureSummary?: string }[] }[] }> };
    const r = await (window as unknown as { axe: Axe }).axe.run(document, { runOnly: { type: "rule", values: ["color-contrast"] } });
    return r.violations.flatMap((x) => x.nodes.map((n) => `${n.target.join(" ")}: ${n.failureSummary}`));
  });
}

for (const [name, size] of [["desktop", { width: 1440, height: 1000 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`prep: text contrast passes axe on every view, owner, ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    await prep(page, true, 500);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(backend.origin + "/prep");
    await expect(page.getByRole("heading", { name: /interview prep/i })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect.soft(await contrastViolations(page), "dashboard").toEqual([]);

    // a block open with one problem's Details open, plus the save error a failed PUT shows
    // (the first blocks have no problems; a search opens the block holding Two Sum)
    await page.getByLabel("Search", { exact: true }).fill("two sum");
    await page.getByRole("button", { name: "Details" }).first().click();
    await page.getByRole("checkbox").first().check();
    await expect(page.getByText("Not saved.")).toBeVisible();
    expect.soft(await contrastViolations(page), "roadmap open, save error").toEqual([]);

    // filtered to nothing done yet, and a phase collapsed
    await page.getByLabel("Search", { exact: true }).fill("");
    await page.getByLabel("Status", { exact: true }).selectOption("revisit");
    await page.locator(".p4-phase").first().click();
    expect.soft(await contrastViolations(page), "filtered, collapsed").toEqual([]);
  });

  test(`prep: a visitor sees the page view only and it passes axe, ${name}`, async ({ page, backend }) => {
    await page.setViewportSize(size);
    await prep(page, false);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(backend.origin + "/prep");
    await expect(page.getByText("View only")).toBeVisible();
    // no dead edit controls: Settings keeps only Export, Today has no stopwatch
    await expect(page.getByRole("button", { name: /reset progress/i })).toBeHidden();
    await expect(page.getByRole("button", { name: "Start" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Export" })).toBeVisible();
    await page.getByLabel("Search", { exact: true }).fill("two sum");
    await expect(page.getByRole("checkbox", { name: /solved two sum/i }).first()).toBeDisabled();
    expect.soft(await contrastViolations(page), "visitor").toEqual([]);
  });
}
