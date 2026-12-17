/**
 * Animation frames of the flats page (task 124), with canned /api/flats answers.
 *   npx next build && node screenshots/harness/flats-anim.mjs
 * Writes screenshots/flats-anim/<what>-<ms>.png: the page loader, the section loader, the search's moon loader,
 * the background drift, the tab highlight sliding, a card's hover (lift, red edge, red corner shard) (all CSS, frozen at a
 * time through the Web Animations API), and the shatter click effect (a red slash and flat glass shards on a canvas,
 * so shot in real time after the click).
 */
import { firefox } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startBackend, startDrive } from "../../e2e/mocks.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const OUT = path.resolve(HERE, "../flats-anim");
fs.mkdirSync(OUT, { recursive: true });

const ME = { username: "aryan", role: "admin" };
const L = (i) => ({
  source: "nobroker", id: `L${i}`, url: "https://example.com/" + i, mode: "rent", price: 30000 + i * 2000, bhk: 2, title: "", deposit: 100000,
  carpet_sqft: 1000, builtup_sqft: null, furnishing: "semi", floor: 2, total_floors: 10, society_name: "Lake View", locality: "Whitefield",
  posted_by: "owner", posted_at: null, image: null, images: [], area: "Whitefield", distance_km: 1.1, society_score: 5, society_verdict: "society",
  society_reasons: [], unverified: [], also_on: [], first_seen: null, offers: [],
});
const JOB = { status: "done", progress: [], error: null, result: { counts: { found: 3, in_areas: 3, shown: 3, by_source: { nobroker: 3 } }, errors: {}, listings: [0, 1, 2].map(L) } };
const RUNNING = { status: "running", progress: ["nobroker: Whitefield"], result: null, error: null, sources: { nobroker: { state: "fetching", area: "Whitefield", areas_done: 0, areas_total: 1, listings: 0, error: null } } };

const drive = await startDrive();
const backend = await startBackend(path.join(ROOT, "out"), drive, []);
const browser = await firefox.launch();

/** A page whose /api/flats answers come from `answer(path)`; `null` leaves the request hanging (a loader stays up). */
async function open(answer) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
  const p = await ctx.newPage();
  await p.addInitScript(() => localStorage.setItem("flats.lastSearch", JSON.stringify({ mode: "rent", city: "Bengaluru", areas: ["Whitefield"], bhk: [2] })));
  await p.route("**/api/flats/**", (route) => {
    const a = answer(new URL(route.request().url()).pathname, route.request().method());
    if (a === null) return; // never answered
    return route.fulfill(a.json ? { status: a.status, json: a.json } : { json: a });
  });
  await p.goto(backend.origin + "/flats");
  return { p, ctx };
}
const base = (pth, method) => {
  if (pth === "/api/flats/me") return ME;
  if (pth === "/api/flats/search" && method === "POST") return { status: 202, json: { id: "j" } };
  if (pth === "/api/flats/mem") return { mem: null, invites: [] };
  return {};
};
/** Freeze every CSS animation and transition (or only those named in `only`) at `ms` and shoot. `clip` may be a locator. */
async function frames(p, name, times, clip, only) {
  for (const ms of times) {
    await p.evaluate(([t, names]) => document.getAnimations().forEach((a) => {
      if (names && !names.includes(a.animationName)) return;
      a.pause();
      a.currentTime = t;
    }), [ms, only ?? null]);
    await p.waitForTimeout(60);
    let box = clip;
    if (clip && typeof clip.boundingBox === "function") {
      if (!(await clip.isVisible())) throw new Error(`${name}-${ms}: the thing being shot is not visible`);
      const b = await clip.boundingBox();
      box = { x: Math.max(0, b.x - 20), y: Math.max(0, b.y - 20), width: b.width + 40, height: b.height + 40 };
    }
    await p.screenshot({ path: path.join(OUT, `${name}-${ms}.png`), clip: box });
    console.log("frame", name, ms);
  }
}

// 1. The page loader: who-am-I never answers.
{
  const { p, ctx } = await open((x, m) => (x === "/api/flats/me" ? null : base(x, m)));
  await p.waitForTimeout(800);
  await frames(p, "page-loader", [0, 400, 900, 1600]);
  await ctx.close();
}
// 2. The section loader: Our lists never answers.
{
  const { p, ctx } = await open((x, m) => (x === "/api/flats/lists" ? null : base(x, m)));
  await p.waitForTimeout(1200);
  await p.getByRole("button", { name: "Our lists", exact: true }).click();
  await p.waitForTimeout(500);
  await frames(p, "section-loader", [0, 600, 1200, 1800], { x: 0, y: 180, width: 1000, height: 260 });
  await ctx.close();
}
// 3. The search's moon loader, and the background drift (90 s loop) on the same page.
{
  const { p, ctx } = await open((x, m) => (x.startsWith("/api/flats/search/") ? RUNNING : base(x, m)));
  await p.waitForTimeout(1200);
  await p.locator("button.p3r-go").click();
  await p.waitForTimeout(800);
  // Only the moon's own loop is frozen (freezing the view's entrance at 0 blanked the panel), and it is clipped from
  // where it really is; the search keeps answering "running", so the moon must stay up the whole time.
  await frames(p, "moon-loader", [0, 600, 1200, 1800, 2400], p.locator(".p3r-loadhead"), ["p3r-phase"]);
  await frames(p, "drift", [0, 45000]);
  await ctx.close();
}
// 4. The tab highlight sliding Rent -> Buy, and the shatter click effect (red slash + shards, canvas, real time) on the same click.
{
  const { p, ctx } = await open(base);
  await p.waitForTimeout(1500);
  const buy = p.getByRole("button", { name: "Buy", exact: true });
  const box = await buy.boundingBox();
  const clip = { x: 20, y: box.y - 60, width: 500, height: 140 };
  await buy.click();
  let prev = 0;
  for (const ms of [30, 120, 250, 450]) {
    await p.waitForTimeout(ms - prev);
    prev = ms;
    await p.screenshot({ path: path.join(OUT, `click-${ms}.png`), clip });
    console.log("frame click", ms);
  }
  await p.getByRole("button", { name: "Rent", exact: true }).click();
  await frames(p, "tab-slide", [0, 90, 180, 280], clip);
  await ctx.close();
}
// 5. A card's hover: the lift, the edge turning red and the red shard filling in under the cut corner.
{
  const { p, ctx } = await open((x, m) => (x.startsWith("/api/flats/search/") ? JOB : base(x, m)));
  await p.waitForTimeout(1200);
  await p.locator("button.p3r-go").click();
  await p.waitForTimeout(1500);
  const card = p.locator(".p3r-frame").first();
  const b = await card.boundingBox();
  await p.mouse.move(b.x + b.width / 2, b.y + 40);
  await frames(p, "card-hover", [0, 200, 400, 800], { x: b.x - 20, y: b.y - 20, width: b.width + 40, height: b.height + 40 });
  await ctx.close();
}

await browser.close();
backend.close();
drive.close?.();
process.exit(0);
