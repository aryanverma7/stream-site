/**
 * /reels against a mock of stream-backend docs/REELS.md: every state of the design at seven sizes, in Chromium,
 * Firefox and WebKit. Each screen is checked for sideways scroll, cut text, overlapping controls and 44 px targets.
 * Chromium saves the pictures at 390 and 1440 in screenshots/reels/ (not committed).
 */
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import { MEDIA, OUT } from "./global-setup";
import { startBackend, startDrive } from "./mocks";

const AXE = readFileSync(path.join(__dirname, "..", "node_modules", "axe-core", "axe.min.js"), "utf8");
const HINDI = "शुरुआत बहुत अच्छी है, पर बीच में थोड़ा धीमा लगा। Clutch वाला moment ekdum mast hai, end thoda jaldi cut karo.";
const LONG_NAME = "a-very-long-github-username-of-39-chars";
const LONG = "The first three seconds are great because you see the enemy at once, but then the camera waits. ".repeat(9).trim();

type Rating = { name: string; owner: boolean; score: number; reason: string; would_share: boolean; notes: { start_s: number; text: string }[]; updated_at: number };
type Ver = { version: number; what_changed: string; ratings: Rating[] };
type R = { key: string; title: string; type: string; open: boolean; versions: Ver[] };
const rating = (name: string, score: number, reason: string, more: Partial<Rating> = {}): Rating => ({ name, owner: false, score, reason, would_share: score > 5, notes: [], updated_at: 1798000000, ...more });
const others = () => [
  rating("bela", 6, "Slow start, strong end.", { notes: [{ start_s: 4, text: "Nothing happens here yet" }] }),
  rating(LONG_NAME, 9, LONG, { notes: [{ start_s: 21.5, text: "Best moment" }] }),
  rating("chen", 3, HINDI, { notes: [{ start_s: 12, text: "यहाँ आवाज़ कम है" }] }),
];
const reel = (n: number, title: string, more: Partial<R> = {}): R => ({ key: `vod_${n}`, title, type: "valorant", open: true, versions: [{ version: 1, what_changed: "", ratings: others() }], ...more });
const mixed = (me: string): R[] => [
  reel(1, "Clutch on Ascent"),
  reel(2, "One versus four with a pistol and no armour, and then the longest title anybody will ever type for a short reel"),
  reel(3, "आखिरी गोली से जीता हुआ राउंड"),
  reel(4, "The flank nobody saw", {
    versions: [
      { version: 2, what_changed: "Shorter intro, and the music now starts on the first kill", ratings: others().slice(0, 1) },
      { version: 1, what_changed: "", ratings: [...others(), rating(me, 5, "Too slow")] },
    ],
  }),
  reel(5, "Ace in eleven seconds", { type: "gta v", versions: [{ version: 1, what_changed: "", ratings: [...others(), rating(me, 8, "Fast, clear, funny", { notes: [{ start_s: 7, text: "Loved this" }] })] }] }),
  reel(6, "Old idea", { open: false }),
];

class Hub {
  me: { state: string; username: string | null } = { state: "reviewer", username: "asha" };
  reels: R[] = mixed("asha");
  origin = "";
  puts = 0;
  /** Status for the next saves, or "hang up" for no answer at all. */
  fail: number | "drop" | null = null;
  video = true;
  slow = false;

  view(r: R, v: Ver) {
    const mine = v.ratings.find((x) => x.name === this.me.username) ?? null;
    const friends = v.ratings.filter((x) => !x.owner);
    const revealed = !!mine || this.me.state === "admin";
    return {
      version: v.version, duration_s: 30, size: 8e6, what_changed: v.what_changed, uploaded_at: 1798000000,
      video_url: `/api/reels/${r.key}/versions/${v.version}/video`, rated: friends.length, total: 5, mine, revealed,
      average: revealed && friends.length ? friends.reduce((s, x) => s + x.score, 0) / friends.length : null,
      ratings: revealed ? v.ratings.filter((x) => x !== mine) : null,
    };
  }
  row(r: R) {
    const v = this.view(r, r.versions[0]);
    const before = r.versions.some((x) => x.ratings.some((y) => y.name === this.me.username));
    return { ...r, versions: undefined, created_at: 1, ...v, my_score: v.mine?.score ?? null, status: v.mine ? "done" : before ? "new_version" : "to_do" };
  }
  answer = (req: IncomingMessage, res: ServerResponse, p: string): boolean => {
    if (p === "/auth/logout" && this.me.state !== "reviewer" && this.me.state !== "admin") return this.json(res, 401, { error: "Sign in again." });
    if (p === "/auth/logout") return this.me = { state: "signed_out", username: null }, this.json(res, 200, {});
    if (!p.startsWith("/api/reels")) return false;
    const rest = p.slice("/api/reels".length);
    if (rest === "/me") return this.slow || this.json(res, 200, this.me);
    if (this.me.state === "signed_out") return this.json(res, 401, { error: "Sign in again." });
    if (rest === "") return this.json(res, 200, { reels: this.reels.map((r) => this.row(r)) });
    if (rest === "/overview")
      return this.json(res, 200, { reels: this.reels.map((r) => ({ ...r, not_rated: r.open ? ["dev", LONG_NAME] : [], versions: r.versions.map((v) => ({ ...this.view(r, v), ratings: v.ratings })) })) });
    const [, key, , n, what] = rest.split("/");
    const r = this.reels.find((x) => x.key === key);
    const v = r?.versions.find((x) => x.version === Number(n));
    if (!r || (n && !v)) return this.json(res, 404, { error: "No such reel." });
    if (!v) return this.json(res, 200, { ...r, versions: r.versions.map((x) => this.view(r, x)) });
    if (what === "video") return this.sendVideo(req, res);
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      this.puts++;
      if (this.fail === "drop") return req.socket.destroy();
      if (this.fail) return this.json(res, this.fail, { error: "Try later." });
      if (!r.open) return this.json(res, 409, { error: "This reel is closed.", kind: "closed" });
      if (v !== r.versions[0]) return this.json(res, 409, { error: "There is a newer version.", kind: "new_version", version: r.versions[0].version });
      v.ratings = [...v.ratings.filter((x) => x.name !== this.me.username), { ...rating(this.me.username!, 1, ""), ...JSON.parse(body) }];
      return this.json(res, 200, this.view(r, v));
    });
    return true;
  };
  json(res: ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
    return true;
  }
  sendVideo(req: IncomingMessage, res: ServerResponse) {
    if (!this.video) return this.json(res, 404, { error: "No video." });
    const file = readFileSync(path.join(MEDIA, "reel.webm"));
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
    const [a, b] = m ? [Number(m[1]), m[2] ? Number(m[2]) : file.length - 1] : [0, file.length - 1];
    res.writeHead(m ? 206 : 200, { "Content-Type": "video/webm", "Accept-Ranges": "bytes", "Cache-Control": "no-store", "Content-Length": b - a + 1, ...(m && { "Content-Range": `bytes ${a}-${b}/${file.length}` }) });
    res.end(file.subarray(a, b + 1));
    return true;
  }
}

const test = base.extend<{ hub: Hub }>({
  hub: async ({}, provide) => {
    const hub = new Hub();
    const drive = await startDrive({});
    const backend = await startBackend(OUT, drive, [], hub.answer);
    hub.origin = backend.origin;
    await provide(hub);
    await backend.close();
    await drive.close();
  },
});

const SIZES = [
  [320, 568],
  [390, 844],
  [667, 375],
  [844, 390],
  [768, 1024],
  [820, 1180],
  [1440, 900],
] as const;

/** Everything a screen must be, whatever it shows. */
async function sound(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  const wrong = await page.evaluate(() => {
    const out: string[] = [];
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > w) out.push(`scrolls sideways: ${document.documentElement.scrollWidth} > ${w}`);
    const root = document.querySelector(".rr")!;
    const say = (e: Element) => `${e.tagName}.${e.getAttribute("class") ?? ""} "${(e.textContent ?? "").trim().slice(0, 30)}"`;
    const shown = (e: Element) => e.checkVisibility() && !e.closest(".sr-only") && e.getBoundingClientRect().width > 0;
    const targets = [...root.querySelectorAll("a, button, summary, textarea, .rr-cell, .rr-input")].filter(shown);
    for (const e of targets) {
      const r = e.getBoundingClientRect();
      if (r.height < 43.5 || r.width < 43.5) out.push(`small target ${Math.round(r.width)}x${Math.round(r.height)} ${say(e)}`);
    }
    const loose = targets.filter((e) => !e.closest(".rr-send"));
    loose.forEach((a, i) =>
      loose.slice(i + 1).forEach((b) => {
        if (a.contains(b) || b.contains(a)) return;
        const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
        if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) out.push(`overlap ${say(a)} / ${say(b)}`);
      }),
    );
    // each piece of text: inside the window, and inside every box that would cut or leak it
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const t = walk.currentNode;
      const e = t.parentElement!;
      if (!t.textContent!.trim() || !shown(e)) continue;
      const range = document.createRange();
      range.selectNodeContents(t);
      for (const r of range.getClientRects()) {
        if (r.left < -0.5 || r.right > w + 0.5) out.push(`text off screen ${say(e)}`);
        const box = e.closest("button, .rr-main, .rr-ghost, .rr-cell, .rr-strip, dd, dt, .rr-plate, .rr-axis span, .rr-sent, .rr-module, .rr-progress")?.getBoundingClientRect();
        if (box && (r.left < box.left - 1 || r.right > box.right + 1)) out.push(`text leaves its box ${say(e)}`);
      }
      if (parseFloat(getComputedStyle(e).fontSize) < 12) out.push(`text under 12px ${say(e)}`);
    }
    return [...new Set(out)];
  });
  expect(wrong, name).toEqual([]);
  const { width } = page.viewportSize()!;
  if (test.info().project.name !== "chromium") return;
  const file = `${name}-${width}.png`;
  const kept = width === 390 || width === 1440;
  await page.screenshot({ path: kept ? path.join(__dirname, "..", "screenshots", "reels", file) : test.info().outputPath(file), fullPage: kept });
}
async function axe(page: Page) {
  await page.addScriptTag({ content: AXE });
  const bad = await page.evaluate(async () => {
    type Run = { violations: { id: string; nodes: { target: string[] }[] }[] };
    const r = await (window as unknown as { axe: { run: (s: string) => Promise<Run> } }).axe.run(".rr");
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  });
  expect(bad).toEqual([]);
}
const open = (page: Page, hub: Hub, hash = "") => page.goto(`${hub.origin}/reels${hash}`);
const send = (page: Page) => page.getByRole("button", { name: /Send rating|Save changes|Try now/ });
async function fill(page: Page, score = 7, why = HINDI) {
  await page.getByRole("radio", { name: String(score), exact: true }).check();
  await page.getByLabel("Why this score?").fill(why);
  await page.getByRole("radio", { name: "Yes" }).check();
}

/** Yes and No: the drawn mark, the fill and the place of the words, to see what looks chosen and that nothing jumps. */
const answers = (page: Page) =>
  page.locator(".rr-yesno .rr-cell > span").evaluateAll((cells) =>
    cells.map((c) => {
      const words = document.createRange();
      words.selectNodeContents(c.lastChild!);
      const { x, width } = words.getBoundingClientRect();
      return { mark: c.querySelector("path")!.getAttribute("d"), fill: getComputedStyle(c).backgroundColor, at: [x, width, c.getBoundingClientRect().width] };
    }),
  );

/** How many lines the visible text of an element takes. */
const lines = (page: Page, selector: string) =>
  page.locator(selector).evaluate((e) => {
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    const middles: number[] = [];
    while (walk.nextNode()) {
      if (walk.currentNode.parentElement!.closest(".sr-only")) continue;
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      for (const r of range.getClientRects()) if (r.width && !middles.some((m) => Math.abs(m - (r.top + r.bottom) / 2) < 5)) middles.push((r.top + r.bottom) / 2);
    }
    return middles.length;
  });
/** The space left and right of what the play bar shows. */
const playbarSides = (page: Page) =>
  page.locator(".rr-playbar").evaluate((bar) => {
    const time = document.createRange();
    time.selectNodeContents(bar.querySelector(".rr-strip-end")!);
    const box = bar.getBoundingClientRect();
    return [bar.querySelector("svg")!.getBoundingClientRect().left - box.left, box.right - time.getBoundingClientRect().right];
  });

for (const [width, height] of SIZES) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test("one-message screens", async ({ page, hub }) => {
      const at = async (name: string, heading: string) => {
        await open(page, hub);
        await page.reload();
        await expect(page.getByRole("heading", { name: heading })).toBeVisible();
        await sound(page, name);
      };
      hub.me = { state: "signed_out", username: null };
      await at("signed-out", "Rate the reels");
      await expect(page.getByRole("link", { name: "Sign in with GitHub" })).toHaveAttribute("href", "/auth/login?next=%2Freels");
      if (width === 667) {
        await expect(page.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 });
        await expect(page.getByRole("link", { name: "Sign in with GitHub" })).toBeInViewport({ ratio: 1 });
        expect(await page.locator(".rr-steps li").evaluateAll((all) => all.every((li) => li.getBoundingClientRect().height < 40)), "each step is one line").toBe(true);
        expect(await lines(page, ".rr-brief .rr-main")).toBe(1);
      }
      await axe(page);
      hub.me = { state: "not_listed", username: LONG_NAME };
      await at("not-listed", "Almost there");
      await expect(page.getByRole("link", { name: "Use a different account" })).toHaveAttribute("href", "/auth/login?next=%2Freels&switch=1");
      hub.me = { state: "reviewer", username: "asha" };
      hub.reels = [];
      await at("no-reels", "No reels yet");
      hub.reels = mixed("asha").slice(4, 5);
      await at("all-done", "All done");
      await axe(page);
      await open(page, hub, "#/r/nope_1");
      await expect(page.getByRole("heading", { name: "Reel not found" })).toBeVisible();
      await sound(page, "not-found");
      await page.route("**/api/reels/me", (r) => r.abort());
      await at("no-answer", "No answer");
      await page.unroute("**/api/reels/me");
      hub.slow = true;
      await page.reload();
      await expect(page.getByRole("status")).toHaveText("Loading the reels");
      await sound(page, "loading");
    });

    test("list: mixed, one, thirty", async ({ page, hub }) => {
      await open(page, hub, "#/list");
      await expect(page.getByRole("heading", { name: "All reels" })).toBeVisible();
      await expect(page.locator(".rr-progress")).toContainText("1 / 5 rated");
      await sound(page, "list");
      await axe(page);
      const show = page.getByRole("group", { name: "Show" });
      await show.getByRole("button", { name: "New version 1" }).click();
      await expect(page.locator(".rr-card")).toHaveCount(1);
      await expect(page.locator(".rr-card")).toContainText("04");
      hub.reels = [reel(1, "Only one")];
      await page.reload();
      await expect(page.locator(".rr-card")).toHaveCount(1);
      await expect(show).toHaveCount(0);
      await sound(page, "list-one");
      hub.reels = Array.from({ length: 30 }, (_, i) => reel(i + 1, `Reel number ${i + 1}`, i % 3 ? {} : { versions: [{ version: 1, what_changed: "", ratings: [rating("asha", 7, "ok")] }] }));
      await page.reload();
      await expect(page.locator(".rr-card")).toHaveCount(30);
      await sound(page, "list-thirty");
    });

    test("rate a reel, change it, go to the next", async ({ page, hub }) => {
      await open(page, hub);
      await expect(page).toHaveURL(/#\/r\/vod_1$/);
      await expect(page.locator("video")).toBeVisible();
      const box = (await page.locator(".rr-frame").boundingBox())!;
      expect(box.y + box.height, "the whole picture is on the first screen").toBeLessThanOrEqual(height);
      await expect(page.getByText("3 of 5 rated. You see")).toBeVisible();
      await expect(page.getByText("Slow start")).toHaveCount(0);
      await sound(page, "rate-empty");
      const [start, end] = await playbarSides(page);
      expect(Math.abs(start - end), `play bar sides ${start} and ${end}`).toBeLessThanOrEqual(1.5);
      const before = await answers(page);
      expect(before[0].mark, "nothing looks chosen yet").toBe(before[1].mark);
      expect(before[0].fill).toBe(before[1].fill);
      await axe(page);

      await send(page).click();
      await expect(page.locator("#rr-error")).toHaveText("Pick a score first");
      await expect(page.locator("#rr-error")).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("radio", { name: "1, bad" })).toBeFocused();
      await sound(page, "rate-missing");
      await fill(page);
      const [yes, no] = await answers(page);
      expect(no, "No stays an empty box").toEqual(before[1]);
      expect(yes.mark).not.toBe(before[0].mark);
      expect(yes.fill).not.toBe(before[0].fill);
      expect(yes.at, "nothing jumps").toEqual(before[0].at);
      await page.getByRole("button", { name: /Add a note at/ }).click();
      await page.getByRole("textbox", { name: "Note at 0:00" }).fill("शुरू में आवाज़ नहीं है");
      await expect(send(page)).toBeInViewport({ ratio: 1 });
      await sound(page, "rate-filled");

      await send(page).click();
      await expect(page.getByRole("heading", { name: "You rated it" })).toBeFocused();
      await expect(page.locator(".rr-line")).toHaveCount(4);
      await expect(page.locator(".rr-line").first()).toContainText("You");
      await sound(page, "rated");
      expect(await lines(page, ".rr-rule h2")).toBe(1);
      await axe(page);
      await page.getByRole("button", { name: "Change my rating" }).click();
      await page.getByRole("radio", { name: "4", exact: true }).check();
      expect((await answers(page)).map((a) => a.mark), "the change form opens on the saved answer").toEqual([yes.mark, no.mark]);
      await page.getByRole("radio", { name: "No", exact: true }).check();
      const changed = await answers(page);
      expect(changed[0].mark, "Yes is an empty box again").toBe(no.mark);
      expect(changed[1].mark).not.toBe(no.mark);
      expect(changed[1].fill).toBe(yes.fill);
      await sound(page, "change");
      await send(page).click();
      await expect(page.locator(".rr-sent")).toContainText("4/10");
      expect(hub.reels[0].versions[0].ratings.filter((r) => r.name === "asha")).toHaveLength(1);
      await page.getByRole("link", { name: "Next reel (3 left)" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toContainText("One versus four");
      await sound(page, "rate-long-title");
      await open(page, hub, "#/r/vod_3");
      await expect(page.getByRole("heading", { level: 1 })).toHaveAttribute("lang", "hi");
      await sound(page, "rate-hindi");
    });

    test("new version, closed, replaced while writing, video failed, signed out", async ({ page, hub }) => {
      await open(page, hub, "#/r/vod_4");
      await expect(page.getByText("What changed:")).toBeVisible();
      await page.getByText("Earlier versions").click();
      await sound(page, "new-version");
      expect(await lines(page, ".rr-reel-head > .rr-strip")).toBe(1);
      await open(page, hub, "#/r/vod_6");
      await expect(page.getByText("This reel is closed")).toBeVisible();
      await expect(page.getByRole("form")).toHaveCount(0);
      await sound(page, "closed");

      await open(page, hub, "#/r/vod_1");
      await fill(page, 6, "Written about version 1");
      hub.reels[0].versions.unshift({ version: 2, what_changed: "New ending", ratings: [] });
      await send(page).click();
      await expect(page.getByText("There is a newer version", { exact: true })).toBeVisible();
      await sound(page, "replaced");
      await page.getByRole("button", { name: "Watch version 2" }).click();
      await expect(page.getByLabel("Why this score?")).toHaveValue("Written about version 1");
      await expect(page.getByText("You wrote this about version 1")).toBeVisible();

      hub.me = { state: "signed_out", username: null };
      await send(page).click();
      await expect(page.getByRole("link", { name: "Sign in again" })).toBeVisible();
      await expect(page.getByLabel("Why this score?")).toHaveValue("Written about version 1");
      await sound(page, "session-ended");
      hub.me = { state: "reviewer", username: "asha" };
      await page.reload();
      await expect(page.getByLabel("Why this score?")).toHaveValue("Written about version 1");
      hub.video = false;
      await open(page, hub, "#/r/vod_3"); // not opened before: Firefox keeps a video it has played across a reload
      await expect(page.getByText("The video did not load")).toBeVisible();
      await sound(page, "video-failed");
      hub.video = true;
      await page.getByRole("button", { name: "Load it again" }).click();
      await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    });

    test("overview", async ({ page, hub }) => {
      hub.me = { state: "admin", username: "aryan" };
      hub.reels[0].versions[0].ratings.push(rating("aryan", 10, "Mine", { owner: true }));
      await open(page, hub, "#/overview");
      await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
      const first = page.getByRole("region", { name: "Clutch on Ascent" });
      await expect(first.locator(".rr-average")).toContainText("6.0"); // the owner's 10 is not in it
      await expect(first.locator(".rr-line").first()).toContainText("chen"); // lowest first
      await page.getByText(/^Version 1: average/).click();
      await sound(page, "overview");
      expect(await lines(page, ".rr-rule h2")).toBe(1);
      await axe(page);
    });
  });
}

test.describe("touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("what was tapped keeps its own colour", async ({ page, hub }) => {
    const lime = "rgb(194, 254, 11)";
    await open(page, hub, "#/r/vod_1");
    await page.getByRole("radio", { name: "7", exact: true }).tap();
    await expect(page.locator(".rr-scores .rr-cell > span").nth(6)).toHaveCSS("background-color", lime);
    await page.getByLabel("Why this score?").fill("Good");
    await page.getByRole("radio", { name: "Yes" }).tap();
    await send(page).tap();
    await expect(page.getByRole("heading", { name: "You rated it" })).toBeFocused();
    const next = page.getByRole("link", { name: /Next reel/ });
    await expect(next).toHaveCSS("background-color", lime);
    await next.tap();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("One versus four");
    await expect(send(page)).toHaveCSS("background-color", lime);
  });
});

test("no connection: the text stays, goes out by itself, and is never doubled", async ({ page, context, hub }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, hub, "#/r/vod_1");
  await expect(page.locator("video")).toBeVisible();
  await fill(page, 8, "Kept through everything");
  await context.setOffline(true);
  await expect(page.getByText("You are offline.")).toBeVisible();
  await send(page).click();
  await expect(page.getByText("Not sent yet.")).toBeVisible();
  await sound(page, "offline");
  hub.fail = "drop";
  await context.setOffline(false);
  await expect.poll(() => hub.puts).toBeGreaterThan(0);
  hub.fail = null;
  await page.reload();
  await expect(page.getByRole("heading", { name: "You rated it" })).toBeVisible();
  expect(hub.reels[0].versions[0].ratings.filter((r) => r.name === "asha")).toMatchObject([{ score: 8, reason: "Kept through everything" }]);
});

test("play, a note at the time reached, and the keyboard", async ({ page, hub }) => {
  await open(page, hub, "#/r/vod_1");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(1.1);
  await page.getByRole("button", { name: /Add a note at 0:0[1-9]/ }).click();
  await expect(page.getByRole("textbox", { name: /Note at 0:0[1-9]/ })).toBeFocused();
  expect(await page.locator("video").evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await page.getByRole("radio", { name: "1, bad" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".rr-readout")).toContainText("3/10");
});

test("other pages keep their look and never ask for this page's fonts", async ({ page, hub }) => {
  const asked: string[] = [];
  page.on("request", (r) => asked.push(r.url()));
  await page.goto(hub.origin + "/");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(11, 11, 11)");
  expect(asked.filter((u) => /Space\+Grotesk|JetBrains/.test(u))).toEqual([]);
});
