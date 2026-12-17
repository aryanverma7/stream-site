// node screenshots/harness/prep-p4.mjs (after npx next build) -> screenshots/prep-dark-*.png
//   views, desktop 1440 and phone 390: owner (full page + top/middle/bottom frames), roadmap open, visitor, loading
//   animation frames (desktop): power-on, click flash, block tune-in, phase flicker, progress fill
import { firefox } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const OUT = path.resolve("out");
const server = createServer(async (req, res) => {
  let p;
  try {
    p = decodeURIComponent(req.url.split("?")[0]);
  } catch {
    res.statusCode = 400;
    return res.end();
  }
  for (const c of [p, p + ".html", p + "/index.html"]) {
    const f = path.resolve(OUT, "." + c);
    if (f !== OUT && !f.startsWith(OUT + path.sep)) break; // outside out/: 404
    try {
      const b = await readFile(f);
      const ext = path.extname(c);
      res.setHeader("content-type", { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" }[ext] || "application/octet-stream");
      return res.end(b);
    } catch {}
  }
  res.statusCode = 404;
  res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const file = (n) => `screenshots/prep-dark-${n}.png`;
const DATA = { items: { "lc-1": { status: "solved", done: 1 }, "lc-217": { status: "revisit" } } };

const browser = await firefox.launch();
async function open(w, h, { canEdit = true, motion = false, hang = false } = {}) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: motion ? "no-preference" : "reduce" });
  await page.route("**/api/prep", async (r) => {
    if (r.request().method() !== "GET") return r.fulfill({ json: { rev: 2 } });
    if (hang) return; // never answers: the loading state
    return r.fulfill({ json: { rev: 1, data: DATA, canEdit } });
  });
  await page.goto(base + "/prep");
  if (!hang) await page.getByRole("heading", { name: /interview prep/i }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  return page;
}
// full-page shot cut to one viewport at y (scrolling the window did not take in this harness)
const frame = async (page, w, h, y, f) => page.screenshot({ path: f, fullPage: true, clip: { x: 0, y: Math.max(0, y), width: w, height: h } });
const top = (page, sel) => page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().top + window.scrollY - 20);
// every running CSS animation paused at t ms (animations started by the last action)
const at = (page, t) => page.evaluate((t) => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = t; }), t);

for (const [name, w, h] of [["desktop", 1440, 1000], ["phone", 390, 844]]) {
  let page = await open(w, h);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.screenshot({ path: file(`owner-full-${name}`), fullPage: true });
  const H = await page.evaluate(() => document.documentElement.scrollHeight);
  await frame(page, w, h, 0, file(`owner-top-${name}`));
  await frame(page, w, h, (H - h) / 2, file(`owner-middle-${name}`));
  await frame(page, w, h, H - h, file(`owner-bottom-${name}`));
  // roadmap: a block with problems open (the first blocks have none), one problem's Details open, hover on a block
  await page.getByLabel("Search", { exact: true }).fill("two sum");
  await page.getByRole("button", { name: "Details" }).first().click();
  if (name === "desktop") await page.locator(".p4-block").first().hover();
  await frame(page, w, h, await top(page, ".p4-block"), file(`roadmap-open-${name}`));
  await page.close();

  page = await open(w, h, { canEdit: false });
  await page.getByLabel("Search", { exact: true }).fill("two sum");
  await page.getByRole("button", { name: "Details" }).first().waitFor();
  await frame(page, w, h, 0, file(`visitor-top-${name}`));
  await frame(page, w, h, await top(page, ".p4-block"), file(`visitor-roadmap-${name}`));
  await page.close();

  page = await open(w, h, { hang: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: file(`loading-${name}`) });
  await page.close();
}

// animation frames, desktop, motion on
const [w, h] = [1440, 1000];
let page = await browser.newPage({ viewport: { width: w, height: h } });
await page.route("**/api/prep", (r) => r.fulfill({ json: { rev: 1, data: DATA, canEdit: true } }));
await page.goto(base + "/prep");
await page.locator(".p4-power").waitFor({ state: "attached" });
for (const t of [0, 150, 300, 450, 600, 800]) {
  await at(page, t);
  await page.screenshot({ path: file(`anim-poweron-${t}ms`) });
}
await at(page, 2000);
const flashOf = async (loc, label, times) => {
  await loc.click();
  for (const t of times) {
    await at(page, t);
    await frame(page, w, h, await loc.evaluate((e) => e.getBoundingClientRect().top + window.scrollY - 300), file(`anim-${label}-${t}ms`));
  }
  await at(page, 5000);
};
await flashOf(page.getByRole("button", { name: "Start" }), "click-flash", [0, 70, 140]);
await flashOf(page.getByRole("button", { name: "Open" }).first(), "block-tune", [0, 100, 200, 300]);
await flashOf(page.locator(".p4-phase").nth(1), "phase-collapse", [0, 100, 200]);
await flashOf(page.locator(".p4-phase").nth(1), "phase-expand", [0, 100, 200, 300]);
// progress: fresh page, scroll the bars into view, then step the fill
await page.close();
page = await browser.newPage({ viewport: { width: w, height: h } });
await page.route("**/api/prep", (r) => r.fulfill({ json: { rev: 1, data: DATA, canEdit: true } }));
await page.goto(base + "/prep");
await page.getByRole("heading", { name: /interview prep/i }).waitFor();
await page.waitForTimeout(1200);
await page.locator('[aria-label="Progress"]').scrollIntoViewIfNeeded();
await page.waitForTimeout(50);
for (const t of [0, 300, 900]) {
  await at(page, t);
  await page.screenshot({ path: file(`anim-progress-${t}ms`) });
}
await browser.close();
server.close();
