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
type R = { key: string; title: string; type: string; game?: string; open: boolean; versions: Ver[] };
const rating = (name: string, score: number, reason: string, more: Partial<Rating> = {}): Rating => ({ name, owner: false, score, reason, would_share: score > 5, notes: [], updated_at: 1798000000, ...more });
const others = () => [
  rating("bela", 6, "Slow start, strong end.", { notes: [{ start_s: 4, text: "Nothing happens here yet" }] }),
  rating(LONG_NAME, 9, LONG, { notes: [{ start_s: 21.5, text: "Best moment" }] }),
  rating("chen", 3, HINDI, { notes: [{ start_s: 12, text: "यहाँ आवाज़ कम है" }] }),
];
/** By number: the third is not known, and the sixth and later are left out as an older backend does. */
const GAMES = [undefined, "valorant", "gta_6", "", "counter_strike_2", "deadlock"];
const reel = (n: number, title: string, more: Partial<R> = {}): R => ({ key: `vod_${n}`, title, type: "clutch", game: GAMES[n], open: true, versions: [{ version: 1, what_changed: "", ratings: others() }], ...more });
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

type OwnComment = { id: number; version: number; start_s: number | null; text: string; reply: string | null; done_in: number | null };
type OwnVer = Ver & { released_at: number | null; verdict: "none" | "changes" | "approved"; owner_comments: OwnComment[] };
const PEOPLE = ["bela", "chen", "dev", LONG_NAME];
const ownVer = (version: number, more: Partial<OwnVer> = {}): OwnVer => ({ version, what_changed: version > 1 ? "Shorter intro, and the music now starts on the first kill" : "", ratings: [], released_at: null, verdict: "none", owner_comments: [], ...more });
const comment = (id: number, version: number, start_s: number | null, text: string, more: Partial<OwnComment> = {}): OwnComment => ({ id, version, start_s, text, reply: null, done_in: null, ...more });
const mineOnly = (score: number) => rating("aryan", score, "", { owner: true, would_share: null as unknown as boolean });
const owned = (): R[] => [
  reel(1, "Clutch on Ascent", {
    versions: [
      ownVer(3, { owner_comments: [comment(5, 3, null, HINDI), comment(6, 3, 12.4, "The zoom comes half a second late")] }),
      ownVer(2, {
        released_at: 1,
        verdict: "changes",
        ratings: [...others(), mineOnly(6)],
        owner_comments: [comment(3, 2, 4, "Cut the walk before the first shot", { reply: "Cut 2 seconds", done_in: 3 }), comment(4, 2, 21.5, "Music too loud under the voice", { reply: "Which part? The whole ending?" })],
      }),
      ownVer(1, { released_at: 1, ratings: others().slice(0, 2), owner_comments: [comment(1, 1, 8, "Old and settled", { done_in: 2 })] }),
    ],
  }),
  reel(2, "One versus four with a pistol and no armour, and then the longest title anybody will ever type for a short reel", { versions: [ownVer(1)] }),
  reel(3, "आखिरी गोली से जीता हुआ राउंड", { versions: [ownVer(1, { verdict: "approved", ratings: [mineOnly(9)] })] }),
  reel(4, "The flank nobody saw", { versions: [ownVer(2, { verdict: "changes" }), ownVer(1, { released_at: 1, ratings: others().slice(0, 1) })] }),
  reel(5, "Ace in eleven seconds", { type: "gta v", versions: [ownVer(1, { released_at: 1, verdict: "approved" })] }),
  reel(6, "Old idea", { open: false, versions: [ownVer(1, { released_at: 1, ratings: others() })] }),
];

/** The same, for the admin, with the testing stage (the plain Hub has none: it stands for an older backend). */
class OwnerHub extends Hub {
  me = { state: "admin", username: "aryan" as string | null };
  reels: R[] = owned();
  people = PEOPLE;
  seen = 0;
  sent: string[] = [];
  /** Comments by client_id: the same one again is not a second comment. */
  saved = new Map<string, OwnComment>();
  private friend = this.answer;

  vers = (r: R) => r.versions as OwnVer[];
  full(r: R, v: OwnVer) {
    const { released_at, verdict, owner_comments } = v;
    const base = this.view(r, v);
    return { ...base, total: released_at ? 5 : 0, released_at, verdict, owner_comments, owner_score: base.mine?.score ?? null };
  }
  home() {
    const wait = (want: string) => this.reels.filter((r) => r.open && !this.vers(r)[0].released_at && this.vers(r)[0].verdict === want).map((r) => ({ key: r.key, title: r.title, version: r.versions[0].version, uploaded_at: 1798000000 }));
    const votes = this.reels.flatMap((r) => this.vers(r).flatMap((v) => v.ratings.filter((x) => !x.owner).map((x) => ({ key: r.key, title: r.title, version: v.version, name: x.name, score: x.score, updated_at: x.updated_at }))));
    const due = (name: string) => this.reels.filter((r) => r.open && this.vers(r).find((v) => v.released_at)?.ratings.every((x) => x.name !== name)).length;
    return {
      waiting_review: wait("none"),
      approved_not_shown: wait("approved"),
      new_ratings: votes.filter((v) => v.updated_at > this.seen),
      seen_up_to: Math.max(this.seen, ...votes.map((v) => v.updated_at)),
      reels: this.reels.map((r, i) => {
        const v = this.vers(r)[0];
        const f = this.vers(r).find((x) => x.released_at);
        const shown = f && this.full(r, f);
        const gave = f?.ratings.filter((x) => !x.owner) ?? [];
        return {
          key: r.key, title: r.title, type: r.type, game: r.game, open: r.open, created_at: i, version: v.version, uploaded_at: 1798000000 + i * 86400, verdict: v.verdict, released_at: v.released_at,
          stage: !r.open ? "closed" : v.released_at ? "with_friends" : v.verdict === "none" ? "testing" : v.verdict,
          my_score: v.ratings.find((x) => x.owner)?.score ?? null, open_comments: this.vers(r).flatMap((x) => x.owner_comments).filter((c) => c.done_in === null).length,
          friends: shown ? { version: shown.version, average: shown.average, rated: shown.rated, total: 5, votes: gave.map(({ name, score }) => ({ name, score })), not_rated: this.people.filter((p) => !gave.some((x) => x.name === p)) } : null,
        };
      }),
      people: this.people.map((name, i) => ({ name, listed: name !== "dev", given: i * 3, average: i ? 5.5 + i : null, to_rate: name === "dev" ? 0 : due(name) })),
    };
  }
  answer = (req: IncomingMessage, res: ServerResponse, p: string): boolean => {
    const rest = p.slice("/api/reels".length);
    const get = req.method === "GET";
    if (!p.startsWith("/api/reels") || rest === "/me" || rest.endsWith("/video") || this.me.state !== "admin") return this.friend(req, res, p);
    if (rest === "/home") return this.json(res, 200, this.home());
    const [, key, , n, what] = rest.split("/");
    const r = this.reels.find((x) => x.key === key);
    if (get) return r ? this.json(res, 200, { ...r, versions: this.vers(r).map((v) => this.full(r, v)), carried_comments: [], reviewers: this.people }) : this.json(res, 404, { error: "No such reel." });
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      this.puts++;
      if (this.fail === "drop") return req.socket.destroy();
      if (this.fail) return this.json(res, this.fail, { error: "Try later." });
      const body = raw ? JSON.parse(raw) : {};
      this.sent.push(`${req.method} ${rest} ${raw}`);
      if (rest === "/home/seen") return this.json(res, 200, { seen_up_to: (this.seen = body.up_to) });
      if (rest.startsWith("/comments/")) {
        const [, , id, reopen] = rest.split("/");
        const v = this.reels.flatMap((x) => this.vers(x)).find((x) => x.owner_comments.some((c) => c.id === Number(id)));
        const c = v?.owner_comments.find((x) => x.id === Number(id));
        if (!v || !c) return this.json(res, 404, { error: "That comment is gone." });
        if (req.method === "DELETE") return (v.owner_comments = v.owner_comments.filter((x) => x !== c)), this.json(res, 200, { id: c.id, deleted: true });
        return this.json(res, 200, Object.assign(c, reopen ? { done_in: null } : body));
      }
      const v = r && this.vers(r).find((x) => x.version === Number(n));
      if (!r || !v) return this.json(res, 404, { error: "No such reel." });
      if (what === "comments") {
        const before = this.saved.get(body.client_id);
        if (before) return this.json(res, 200, before);
        const c = comment(100 + this.puts, v.version, body.start_s, body.text);
        this.saved.set(body.client_id, c);
        v.owner_comments = [...v.owner_comments, c];
        return this.json(res, 201, c);
      }
      if (what === "rating") v.ratings = [...v.ratings.filter((x) => !x.owner), mineOnly(body.score)];
      if (what === "verdict") v.verdict = body.verdict;
      if (what === "release") {
        if (v !== r.versions[0]) return this.json(res, 409, { error: "There is a newer version.", kind: "new_version", version: r.versions[0].version });
        v.released_at = body.released ? 1 : null;
      }
      return this.json(res, 200, this.full(r, v));
    });
    return true;
  };
}

/* ------------------------------------------------------------ posting */
const NOW = Date.now() / 1000;
const slotAt = (n: number) => Math.floor(NOW / 86400) * 86400 + (1 + Math.floor(n / 2)) * 86400 + (4.5 + (((n % 2) + 2) % 2) * 8) * 3600; // 10:00 and 18:00 in India, from tomorrow
const cover = (key: string, s = 12.4, by = "antigravity") => ({ s, x: 0.5, by, url: `/api/reels/${key}/covers/0011223344556677.jpg` });
const FILE = { sha256: "ab", size: 9e7, received: 9e7, done: true };
const toPost = (n: number, title: string, more: object = {}) => ({
  key: `vod_${n}`, name: owned().find((r) => r.key === `vod_${n}`)?.title ?? `Reel ${n}`, title, game: GAMES[n] ?? "", version: 1, duration_s: 30, created_at: n, ai_made: false, held: false,
  cover: cover(`vod_${n}`) as ReturnType<typeof cover> | null, file: FILE as typeof FILE | null, good_to_go: true, missing: [] as string[], ready: true, ...more,
});
const lacks = (r: ReturnType<typeof toPost>) => {
  const rest = r.missing.filter((m) => !["title", "cover", "held"].includes(m));
  const missing = [...rest, ...(r.title ? [] : ["title"]), ...(r.cover ? [] : ["cover"]), ...(r.held ? ["held"] : [])];
  return Object.assign(r, { missing, ready: !missing.length });
};
/** 100 points: a sharp drop at the start, a rewatched moment in the middle, a slow end. */
const RETENTION = Array.from({ length: 100 }, (_, i) => {
  const t = (i + 1) / 100;
  return { elapsedVideoTimeRatio: t, audienceWatchRatio: i < 4 ? 1.18 - i * 0.02 : 0.86 - t * 0.5 + 0.12 * Math.exp(-(((t - 0.55) / 0.05) ** 2)), relativeRetentionPerformance: 0.71 };
});
const views = (rows: [string, number][], name: string) => rows.map(([k, n]) => ({ [name]: k, views: n, engagedViews: n / 2, estimatedMinutesWatched: n / 5 }));
const YT = (n: number) => ({
  views: n, engagedViews: n * 0.473, estimatedMinutesWatched: n / 4, averageViewDuration: 21.3, averageViewPercentage: 71.2, likes: 214, dislikes: null, comments: 18, shares: 32, subscribersGained: 41, subscribersLost: 2, videosAddedToPlaylists: null,
  retention: RETENTION, traffic_sources: views([["SHORTS", n * 0.8], ["YT_SEARCH", n * 0.12], ["YT_CHANNEL", n * 0.08]], "insightTrafficSourceType"),
  countries: views([["IN", n * 0.6], ["US", n * 0.1], ["BR", n * 0.08], ["ID", n * 0.07], ["DE", n * 0.05], ["FR", n * 0.05], ["JP", n * 0.05]], "country"), devices: null, subscribed_status: views([["UNSUBSCRIBED", n * 0.9], ["SUBSCRIBED", n * 0.1]], "subscribedStatus"),
  age_gender: [{ ageGroup: "age18-24", gender: "male", viewerPercentage: 61 }, { ageGroup: "age25-34", gender: "female", viewerPercentage: 39 }],
});
const IG = { views: 5210, reach: 4400, likes: 310, comments: 9, shares: 55, saved: 20, total_interactions: 394, ig_reels_avg_watch_time: 12400, ig_reels_video_view_total_time: 64604000, reels_skip_rate: 41.5, reposts: null, follows: null, retention: undefined };
type Shown = { state: string; error: string | null; [k: string]: unknown };
const went = (key: string, title: string, more: object = {}): Shown => ({ state: "done", version: 1, url: "https://www.youtube.com/shorts/abc", remote_id: "abc", posted_at: NOW - 9e5, error: null, warning: null, title, text: "", hashtags: ["fps"], ai_made: false, cover: cover(key, 3, "owner"), ...more });
const aPost = (id: number, n: number, title: string, youtube: object = {}, instagram: object = {}) => ({
  id, key: `vod_${n}`, name: title, game: GAMES[n] ?? "", slot_at: slotAt(0) - (10 - id) * 86400,
  platforms: { youtube: went(`vod_${n}`, title, youtube), instagram: went(`vod_${n}`, title, { url: "https://www.instagram.com/reel/abc/", ...instagram }) } as Record<string, Shown>,
  screenshots: [] as { id: string; platform: string; added_at: number; url: string; read_from_screenshot: object | null; read_at: null }[],
});

/** The owner's hub with the posting routes. */
class PostingHub extends OwnerHub {
  enabled = false;
  accounts: Record<string, { connected: boolean; name: string | null; ok?: boolean | null; checked_at?: number | null }> = { youtube: { connected: true, name: "DualBladeX" }, instagram: { connected: true, name: "dualbladex" } };
  /** What the platform says when it is asked about a login. */
  says: { ok: boolean | null; error: string | null } = { ok: true, error: null };
  texts = { description: "Live on Twitch: DualBladeX", hashtags: { valorant: ["valorant", "valorantclips"] } as Record<string, string[]>, default_hashtags: ["gaming", "shorts"] };
  toPost = [
    toPost(1, "He never saw it coming", { version: 3 }),
    toPost(2, ""),
    toPost(3, "", { cover: null }),
    toPost(4, "The flank nobody saw, told in thirty seconds and with a title as long as YouTube takes, or nearly", { version: 2, missing: ["approval", "comments", "file"], good_to_go: false, file: { ...FILE, received: 4e7, done: false } }),
    toPost(7, "", { name: HINDI }),
  ].map(lacks);
  posts = [aPost(4, 5, "Ace with a knife", { warning: "The cover was refused" }), aPost(3, 6, "Old idea, new life", {}, { state: "unsure", url: null, error: "Instagram did not answer" }), aPost(2, 99, "A reel that was taken down")];
  /** What the last thumbnail really was. */
  jpeg: { type?: string; width: number; height: number; query: string; bytes: Buffer } | null = null;
  private owner = this.answer;

  state() {
    const ready = this.toPost.filter((r) => r.ready);
    const good = this.toPost.filter((r) => r.good_to_go && !r.held);
    const schedule = [...ready.map((r, i) => ({ at: slotAt(i), key: r.key as string | null, title: r.title as string | null, game: r.game as string | null, youtube_title: `${r.title} #valorant` as string | null })), { at: slotAt(ready.length), key: null, title: null, game: null, youtube_title: null }];
    return { enabled: this.enabled, connected: this.accounts.youtube.connected && this.accounts.instagram.connected, left: good.length, titled: good.filter((r) => r.title).length, accounts: this.accounts, schedule, texts: this.texts, reels: this.toPost, posts: this.posts };
  }
  answer = (req: IncomingMessage, res: ServerResponse, p: string): boolean => {
    const rest = p.replace(/^\/api\/reels/, "").split("?")[0];
    const [, first, second, third, fourth] = rest.split("/");
    const at = (k: string) => this.toPost.find((r) => r.key === k);
    const mine = p.startsWith("/api/reels") && (first === "posting" || first === "posts" || second === "posting" || second === "covers" || fourth === "cover");
    if (!mine || this.me.state !== "admin") return this.owner(req, res, p);
    if (second === "covers" || (third === "screenshots" && req.method === "GET")) {
      if (this.jpeg && rest.includes("ffff")) return !!res.writeHead(200, { "Content-Type": "image/jpeg" }).end(this.jpeg.bytes);
      const hue = [...rest].reduce((s, c) => s + c.charCodeAt(0), 0) * 47;
      return !!res.writeHead(200, { "Content-Type": "image/svg+xml" }).end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 160"><path fill="hsl(${hue % 360} 45% 30%)" d="M0 0h90v160H0z"/><path fill="hsl(${(hue + 40) % 360} 70% 55%)" d="M0 110 90 50v40L0 150z"/><circle cx="45" cy="62" r="17" fill="#eaeaea"/></svg>`);
    }
    if (req.method === "GET") {
      if (rest === "/posting") return this.json(res, 200, this.state());
      if (rest === "/posting/statistics") {
        const numbers = this.posts.map((x, i) => ({ ...x, platforms: { youtube: { ...x.platforms.youtube, snapshots: i ? [] : [{ age_h: 48, taken_at: 1, values: YT(1200) }, { age_h: 168, taken_at: 1, values: YT(18342) }] }, instagram: { ...x.platforms.instagram, snapshots: i ? [] : [{ age_h: 48, taken_at: 1, values: IG }] } } }));
        return this.json(res, 200, { posts: numbers });
      }
      const posted = this.posts.find((x) => x.key === first);
      return this.json(res, 200, at(first) ?? toPost(Number(first.slice(4)), posted?.platforms.youtube.title as string));
    }
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (this.fail) return this.json(res, this.fail as number, { error: "Try later." });
      const raw = Buffer.concat(chunks);
      if (fourth === "cover") {
        const query = req.url!.split("?")[1];
        const s = raw.indexOf(Buffer.from([0xff, 0xc0])); // the frame header: height, then width
        this.jpeg = { type: req.headers["content-type"], height: raw.readUInt16BE(s + 5), width: raw.readUInt16BE(s + 7), query, bytes: raw };
        const q = new URLSearchParams(query);
        const got = { s: Number(q.get("s")), x: Number(q.get("x")), by: "owner", url: `/api/reels/${first}/covers/ffff${this.puts++}.jpg` };
        const r = at(first);
        if (r) lacks(Object.assign(r, { cover: got }));
        return this.json(res, 200, { changed: true, cover: got });
      }
      const post = first === "posts" ? this.posts.find((x) => x.id === Number(second)) : undefined;
      if (post && fourth === "screenshots") {
        const id = `${post.screenshots.length}`.padStart(16, "0");
        post.screenshots.push({ id, platform: third, added_at: 1, url: `/api/reels/posts/${post.id}/screenshots/${id}`, read_from_screenshot: post.screenshots.length ? { skip_rate: 41.5, top_source: "Reels tab" } : null, read_at: null });
        return this.json(res, 200, { screenshots: post.screenshots });
      }
      if (post && third === "screenshots") return (post.screenshots = post.screenshots.filter((x) => x.id !== fourth)), this.json(res, 200, { screenshots: post.screenshots });
      this.sent.push(`${req.method} ${rest} ${raw}`);
      const body = raw.length ? JSON.parse(String(raw)) : {};
      if (post) {
        Object.assign(post.platforms[third], fourth === "posted" ? { state: "done", error: null, url: body.url ?? null } : { state: "running", error: null });
        return this.json(res, 200, post);
      }
      if (second === "accounts" && fourth === "check") {
        const checked_at = Date.now() / 1000;
        Object.assign(this.accounts[third], { ok: this.says.ok, checked_at });
        return this.json(res, 200, { ...this.says, name: this.says.ok ? this.accounts[third].name : null, checked_at });
      }
      if (rest === "/posting/enabled") return this.json(res, 200, { enabled: (this.enabled = body.enabled) });
      if (rest === "/posting/texts") {
        if (body.description?.includes("<")) return this.json(res, 400, { error: "YouTube takes no < or > in the description." });
        return this.json(res, 200, Object.assign(this.texts, body));
      }
      const r = at(first) as (ReturnType<typeof toPost> & { own_title?: string; suggested_title?: string }) | undefined;
      if (r?.own_title !== undefined && body.title !== undefined) Object.assign(body, { own_title: body.title, title: body.title || r.suggested_title });
      return r ? this.json(res, 200, lacks(Object.assign(r, body))) : this.json(res, 200, { ...toPost(Number(first.slice(4)), "x"), ...body });
    });
    return true;
  };
}

const test = base.extend<{ hub: Hub; own: OwnerHub; post: PostingHub }>({
  post: async ({}, provide) => {
    const hub = new PostingHub();
    const drive = await startDrive({});
    const backend = await startBackend(OUT, drive, [], hub.answer);
    hub.origin = backend.origin;
    await provide(hub);
    await backend.close();
    await drive.close();
  },
  own: async ({}, provide) => {
    const hub = new OwnerHub();
    const drive = await startDrive({});
    const backend = await startBackend(OUT, drive, [], hub.answer);
    hub.origin = backend.origin;
    await provide(hub);
    await backend.close();
    await drive.close();
  },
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
  [1024, 768],
  [1440, 900],
] as const;

/** Everything a screen must be, whatever it shows. */
async function sound(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  const wrong = await page.evaluate(() => {
    const out: string[] = [];
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > w) out.push(`scrolls sideways: ${document.documentElement.scrollWidth} > ${w}`);
    const root = document.querySelector(".rr dialog[open]") ?? document.querySelector(".rr")!; // an open dialog covers the rest on purpose
    const say = (e: Element) => `${e.tagName}.${e.getAttribute("class") ?? ""} "${(e.textContent ?? "").trim().slice(0, 30)}"`;
    const shown = (e: Element) => e.checkVisibility() && !e.closest(".sr-only") && e.getBoundingClientRect().width > 0;
    const targets = [...root.querySelectorAll("a, button, summary, textarea, .rr-cell, .rr-input, .rr-slide input")].filter(shown);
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
  if (kept) await page.evaluate(() => scrollTo(0, 0)); // else what is sticky stands in the middle of the long picture
  await page.screenshot({ path: kept ? path.join(__dirname, "..", "screenshots", "reels", file) : test.info().outputPath(file), fullPage: kept });
}
/** Scrolls to every control as the keyboard would: nothing may lie over it. Leaves the page at its top. */
async function uncovered(page: Page, name: string) {
  const wrong = await page.evaluate(() => {
    const out: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>("main :is(a, button, summary, textarea, select, .rr-cell)")) {
      if (!e.checkVisibility()) continue;
      for (const block of ["start", "end"] as const) {
        e.scrollIntoView({ block, behavior: "instant" });
        const r = e.getBoundingClientRect();
        const [x, y] = [r.left + r.width / 2, Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1)];
        const hit = document.elementFromPoint(x, y);
        if (!hit || !(e.contains(hit) || hit.contains(e))) out.push(`${e.tagName} "${(e.textContent ?? "").trim().slice(0, 30)}" is under ${hit?.tagName}.${hit?.getAttribute("class")}`);
      }
    }
    scrollTo(0, 0);
    return out;
  });
  expect(wrong, name).toEqual([]);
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

for (const [width, height] of SIZES) {
  test.describe(`owner ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });
    const heading = (page: Page) => page.getByRole("heading", { level: 1 });
    const tab = (page: Page, name: string) => page.getByRole("tab", { name });
    const say = (page: Page, at = "") => page.getByRole("button", { name: `Comment at ${at}` });

    test("home", async ({ page, own }) => {
      await open(page, own);
      await expect(heading(page)).toHaveText("2 to review");
      await expect(page.getByRole("link", { name: "Review the next one" })).toHaveAttribute("href", "#/r/vod_1");
      await expect(page.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
      await expect.poll(() => own.seen).toBe(1798000000);
      await expect(page.getByRole("tab")).toHaveText(["To do (3) 9 new votes", "Reels (6)", "Friends (4)"]);
      for (const t of await page.getByRole("tab").all()) await expect(t).toBeInViewport({ ratio: 1 });
      await expect(page.locator(".rr-row").first()).toBeHidden();
      await sound(page, "owner-home");
      await axe(page);
      await uncovered(page, "home");

      // seen on the server, still listed here while they are gone through
      await page.getByRole("button", { name: "Show all 9" }).click();
      await page.getByRole("link", { name: /^bela on The flank/ }).click();
      await expect(page).toHaveURL(/#\/r\/vod_4\/v1\/friends$/);
      await expect(tab(page, "Friends (1/5)")).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText("Slow start, strong end.")).toBeVisible();
      await page.getByRole("link", { name: "Home", exact: true }).click();
      await expect(page.getByRole("button", { name: "Show all 9" })).toBeVisible();

      own.reels = owned().slice(4, 5);
      await page.reload();
      await expect(heading(page)).toHaveText("All clear");
      await expect(page.getByText("Nothing to review, show or read.")).toBeVisible();
      await sound(page, "owner-home-clear");
      own.reels = [];
      own.people = [];
      await open(page, own, "#/overview");
      await page.reload();
      await tab(page, "Reels (0)").click();
      await expect(page.getByText("No reels yet.")).toBeVisible();
      await sound(page, "owner-home-reels-empty");
      await tab(page, "Friends (0)").click();
      await expect(page.getByText("Nobody is on the list yet.")).toBeVisible();
      await sound(page, "owner-home-friends-empty");
    });

    test("home: every reel, every friend", async ({ page, own }) => {
      await open(page, own, "#/home/reels");
      const rows = page.getByRole("tabpanel").locator(".rr-row");
      await expect(rows).toHaveCount(6);
      await expect(rows.first()).toContainText("Old idea"); // newest first
      const clutch = page.getByRole("link", { name: /Clutch on Ascent/ });
      await expect(clutch).toContainText("3 of 5 voted on V2");
      await expect(clutch).toContainText("3 open comments");
      await expect(page.getByRole("link", { name: /the longest title anybody will ever type for a short reel/ })).toBeVisible(); // cut on screen only
      if (width === 390) for (const r of await rows.all()) expect((await r.boundingBox())!.height).toBeLessThanOrEqual(120);
      await sound(page, "owner-home-reels");
      await axe(page);
      await uncovered(page, "reels");

      const pick = async (what: string, choice: string) =>
        width < 1000 || what === "Sort by"
          ? page.getByRole("combobox", { name: what }).selectOption({ label: choice })
          : page.getByRole("group", { name: what }).getByRole("button", { name: choice.replace(/[()]/g, "") }).click();
      if (width < 640) await page.getByRole("button", { name: /^Filter and sort/ }).click();
      await expect(page.getByRole("combobox")).toHaveCount(width < 1000 ? 3 : 2);
      await pick("Sort by", "Best average");
      await expect(rows.first()).toContainText(/Clutch|flank|Old idea/);
      await expect(rows.last()).toContainText(/Ace|One versus|आखिरी/); // nobody voted
      await pick("Show", "Changes asked (1)");
      await expect(rows).toHaveCount(1);
      await sound(page, "owner-home-filtered");

      await tab(page, "Friends (4)").click();
      const bela = page.getByRole("button", { name: /^bela/ });
      await bela.click();
      await expect(bela).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator(".rr-due li")).toHaveText(["Ace in eleven seconds"]); // rated the others, and a closed one does not count
      await sound(page, "owner-home-friends");
      await axe(page);
      await uncovered(page, "friends");
      await page.goBack();
      await expect(rows, "the filter is still set").toHaveCount(1);
      await rows.first().click();
      await expect(page).toHaveURL(/#\/r\/vod_4$/);
    });

    test("review: score, comments, verdict, show to friends", async ({ page, own }) => {
      await open(page, own, "#/r/vod_2");
      await expect(page.locator("video")).toBeVisible();
      const bar = (await page.locator(".rr-controls").boundingBox())!;
      if (height > 400) expect(bar.y + bar.height, "picture and Play are on the first screen").toBeLessThanOrEqual(height);
      await expect(page.locator(".rr-versions")).toHaveText("Version 1");
      await expect(page.getByRole("tab")).toHaveText(["My review", "Friends"]); // nothing to compare, nobody has seen it
      await sound(page, "owner-review-new");
      await axe(page);
      await uncovered(page, "review");
      await page.getByRole("radio", { name: "8", exact: true }).check();
      await expect(page.locator(".rr-saved")).toHaveText("Saved");
      expect(own.sent.filter((s) => s.includes("/rating"))).toEqual(['PUT /vod_2/versions/1/rating {"score":8}']);

      await page.getByRole("slider", { name: "Position in the reel" }).fill("12.3");
      await tab(page, "Friends").click();
      await expect(page.getByText("Friends have not seen any version yet.")).toBeVisible();
      await sound(page, "owner-friends-none");
      await say(page, "0:12").click(); // from the Friends tab too
      await expect(tab(page, "My review")).toHaveAttribute("aria-selected", "true");
      const box = page.getByRole("textbox", { name: "Comment" });
      await expect(box).toBeFocused();
      await expect(page.getByRole("button", { name: "Save comment" })).toBeInViewport({ ratio: 1 });
      if (height > 500) await expect(page.locator("video"), "the picture is still there").toBeInViewport({ ratio: width < 640 ? 0.2 : 1 });
      await box.fill(HINDI);
      await sound(page, "owner-comment-writing");
      await axe(page);
      await page.getByRole("button", { name: "Finish comment" }).click();
      await expect(box).toBeFocused();
      await page.getByRole("button", { name: "Save comment" }).click();
      const list = page.getByRole("list", { name: "Open comments" });
      await expect(list.getByRole("listitem")).toHaveCount(1);
      await expect(say(page, "0:12")).toBeFocused();
      expect(own.vers(own.reels[1])[0].owner_comments).toMatchObject([{ start_s: 12.3, text: HINDI }]);

      const good = page.getByRole("button", { name: "Good to go", exact: true });
      await good.click();
      await expect(good).toHaveAttribute("aria-pressed", "true");
      await sound(page, "owner-approved");
      await uncovered(page, "approved");
      await page.getByRole("button", { name: "Show to friends" }).click();
      const dialog = page.getByRole("dialog", { name: "Show it to 4 friends?" });
      for (const name of PEOPLE) await expect(dialog).toContainText(name);
      await sound(page, "owner-show-confirm");
      await axe(page);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      expect(own.vers(own.reels[1])[0].released_at).toBeNull();
      await page.getByRole("button", { name: "Show to friends" }).click();
      await dialog.getByRole("button", { name: "Show it" }).click();
      await expect(page.locator(".rr-reel-head")).toContainText("With friends");
      await expect(page.getByRole("link", { name: "Review the next one (1 left)" })).toBeVisible();
      await sound(page, "owner-with-friends");
      await page.getByRole("button", { name: "Hide from friends" }).click();
      await expect(page.locator(".rr-reel-head")).toContainText("Good to go");

      // the pipeline uploaded another one while the question was open
      await page.getByRole("button", { name: "Show to friends" }).click();
      own.reels[1].versions.unshift(ownVer(2));
      await page.getByRole("button", { name: "Show it", exact: true }).click();
      await expect(page.getByText("There is a newer version.")).toBeVisible();
      await expect(page.getByText("Version 2 just came in")).toBeVisible();
      await sound(page, "owner-replaced");
    });

    test("review: versions, carried comments, answers, compare", async ({ page, own }) => {
      await open(page, own, "#/r/vod_1");
      const todo = page.getByRole("list", { name: "Open comments" });
      const fixed = page.getByRole("list", { name: "Fixed comments" });
      await expect(todo.getByRole("listitem")).toHaveCount(3); // two of its own, one still open from version 2
      await expect(todo).toContainText("From V2");
      await expect(todo).toContainText("Which part? The whole ending?");
      await expect(fixed.getByRole("listitem")).toHaveCount(1);
      await expect(page.getByText("Old and settled")).toHaveCount(0);
      await sound(page, "owner-review-comments");
      await axe(page);

      // friends have seen version 2: that is what their tab is about, with who is missing and the version before
      await expect(page.getByRole("tab")).toHaveText(["My review", "Friends (3/5)", "Compare"]);
      await tab(page, "Friends (3/5)").click();
      await expect(tab(page, "Friends (3/5)")).toBeFocused();
      await expect(todo).toHaveCount(0);
      await expect(page.locator(".rr-missing li")).toHaveText(["dev"]);
      const long = page.locator(".rr-line").filter({ hasText: LONG_NAME }).locator(".rr-text").first();
      const cut = (await long.boundingBox())!.height;
      await page.getByRole("button", { name: "Show all" }).first().click();
      if (width < 1000) expect((await long.boundingBox())!.height).toBeGreaterThan(cut + 20);
      await page.getByRole("button", { name: "Show less" }).first().click();
      await page.getByText(/^Version 1: average/).click();
      await sound(page, "owner-friends");
      await axe(page);
      await uncovered(page, "friends tab");
      await page.reload();
      await expect(tab(page, "Friends (3/5)"), "reload keeps the tab").toHaveAttribute("aria-selected", "true");
      await page.goBack();
      await expect(todo, "Back goes to the tab before").toBeVisible();

      await fixed.getByRole("button", { name: "Not fixed, reopen" }).click();
      await expect(todo.getByRole("listitem")).toHaveCount(4);
      const zoom = todo.getByRole("listitem").filter({ hasText: "zoom" });
      await zoom.getByRole("button", { name: "Edit" }).click();
      const form = page.getByRole("form", { name: "Change the comment" });
      await form.getByRole("textbox").fill("The zoom comes too late");
      await form.getByRole("radio", { name: "Whole reel" }).check();
      await sound(page, "owner-comment-edit");
      await form.getByRole("button", { name: "Save comment" }).click();
      await expect(zoom).toContainText("The zoom comes too late");
      expect(own.sent.at(-1)).toBe('PATCH /comments/6 {"text":"The zoom comes too late","start_s":null}');
      await zoom.getByRole("button", { name: "Delete" }).click();
      await sound(page, "owner-comment-delete");
      await zoom.getByRole("button", { name: "Yes, delete it" }).click();
      await expect(todo.getByRole("listitem")).toHaveCount(3);

      // a carried comment is about a moment of its own version
      await page.getByRole("button", { name: "Play version 2 from 0:21" }).click();
      await expect(page).toHaveURL(/#\/r\/vod_1\/v2$/);
      await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(21.4);
      await expect(page.getByText("3 of 5 voted, so it cannot be hidden")).toBeVisible();
      await page.locator("video").evaluate((v: HTMLVideoElement) => v.pause());
      await sound(page, "owner-older-version");
      await tab(page, "Friends (3/5)").click();
      await expect(page).toHaveURL(/#\/r\/vod_1\/v2\/friends$/);
      await expect(page.locator(".rr-line[data-me]")).not.toContainText("share");
      // switching keeps the moment
      await page.getByRole("group", { name: "Version" }).getByRole("button", { name: /Version 3/ }).click();
      await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(21.4);

      await expect(page, "and the tab").toHaveURL(/#\/r\/vod_1\/v3\/friends$/);
      await tab(page, "Compare").click();
      await expect(heading(page)).toHaveText("V2 next to V3");
      await expect(tab(page, "Compare")).toBeFocused();
      await expect(page.getByText("Not fixed yet")).toHaveCount(2); // one reopened above, one answered with a question
      await expect.poll(() => page.locator("video").evaluateAll((all) => all.every((v) => (v as HTMLVideoElement).readyState >= 2))).toBe(true);
      await page.getByRole("button", { name: "Play from 0:04" }).click();
      await expect.poll(() => page.locator("video").evaluateAll((all) => all.map((v) => Math.round((v as HTMLVideoElement).currentTime)))).toEqual([4, 4]);
      await sound(page, "owner-compare");
      await axe(page);
      await page.getByRole("button", { name: /Play both/ }).click();
      await expect.poll(() => page.locator("video").evaluateAll((all) => all.every((v) => (v as HTMLVideoElement).currentTime > 4.3))).toBe(true);
      await page.getByRole("button", { name: /Pause both/ }).click();
      await page.getByRole("combobox", { name: "Left version" }).selectOption("1");
      await expect(heading(page)).toHaveText("V1 next to V3");
      await page.goBack();
      await expect(page.getByRole("heading", { name: "Clutch on Ascent" })).toBeVisible();
      await expect(tab(page, "Friends (3/5)")).toHaveAttribute("aria-selected", "true");
    });

    test("review: closed, signed out, video failed, gone", async ({ page, own }) => {
      await open(page, own, "#/r/vod_6");
      await expect(page.getByText("This reel is closed, so it takes no new comments and no verdict.")).toBeVisible();
      await expect(page.getByRole("button", { name: /Comment at|Good to go|Needs changes/ })).toHaveCount(0);
      await expect(page.locator(".rr-reel-head")).toContainText("Closed");
      await page.getByRole("radio", { name: "4", exact: true }).check(); // the owner may still score it
      await expect(page.locator(".rr-saved")).toHaveText("Saved");
      await sound(page, "owner-closed");
      await uncovered(page, "closed");

      await open(page, own, "#/r/vod_5");
      own.fail = 400;
      await say(page, "0:00").click();
      await page.getByRole("textbox", { name: "Comment" }).fill("Refused, but not lost");
      await page.getByRole("button", { name: "Save comment" }).click();
      await expect(page.getByText("Not saved. Try later.")).toBeVisible();
      await sound(page, "owner-comment-refused");
      own.fail = null;
      await page.getByRole("button", { name: "Try again" }).click();
      await expect(page.getByRole("list", { name: "Open comments" })).toContainText("Refused, but not lost");

      own.me = { state: "signed_out", username: null };
      await say(page).click();
      await page.getByRole("textbox", { name: "Comment" }).fill("Written while signed out");
      await page.getByRole("button", { name: "Save comment" }).click();
      await expect(page.getByRole("link", { name: "Sign in again" })).toBeVisible();
      await sound(page, "owner-session-ended");
      own.me = { state: "admin", username: "aryan" };
      own.video = false;
      await open(page, own, "#/r/vod_3");
      await page.reload();
      await expect(page.getByText("The video did not load")).toBeVisible();
      await expect.poll(() => own.vers(own.reels[4])[0].owner_comments.length).toBe(2);
      await sound(page, "owner-video-failed");
      await open(page, own, "#/r/nope_1");
      await expect(page.getByRole("link", { name: "Go to home" })).toBeVisible();
    });
  });
}

test("owner, no connection: a half-written and a saved comment survive a reload and go out once", async ({ page, context, own }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, own, "#/r/vod_2");
  await expect(page.locator("video")).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("radio", { name: "7", exact: true }).check();
  await page.getByRole("button", { name: "Comment at 0:00" }).click();
  await page.getByRole("textbox", { name: "Comment" }).fill("Sent offline");
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(page.locator(".rr-comment")).toContainText("Not sent yet.");
  await page.getByRole("button", { name: "Comment at 0:00" }).click();
  await page.getByRole("textbox", { name: "Comment" }).fill("Half a thought");
  await sound(page, "owner-offline");
  own.fail = "drop";
  await context.setOffline(false);
  await expect.poll(() => own.puts).toBeGreaterThan(0);
  own.fail = null;
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Comment" })).toHaveValue("Half a thought");
  await expect.poll(() => own.vers(own.reels[1])[0].owner_comments.map((c) => c.text)).toEqual(["Sent offline"]);
  await expect.poll(() => own.vers(own.reels[1])[0].ratings.map((r) => r.score)).toEqual([7]);
});

test("owner, a half-written change to a comment deleted elsewhere can be thrown away", async ({ page, own }) => {
  await open(page, own, "#/r/vod_1");
  await page.getByRole("listitem").filter({ hasText: "zoom" }).getByRole("button", { name: "Edit" }).click();
  await page.getByRole("form", { name: "Change the comment" }).getByRole("textbox").fill("Half a change");
  const v = own.vers(own.reels[0])[0];
  v.owner_comments = v.owner_comments.filter((c) => c.id !== 6);
  await page.reload();
  const left = page.getByRole("listitem").filter({ hasText: "Half a change" });
  await expect(left).toContainText("This comment is gone");
  await expect(left).not.toContainText("Saving");
  await left.getByRole("button", { name: "Throw it away" }).click();
  await expect(left).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("list", { name: "Open comments" })).toBeVisible();
  await expect(left).toHaveCount(0);
});

test("owner, what is left on this device says what it is and has a way out", async ({ page, own }) => {
  const leave = (what: { kind: string; id: string | number; [k: string]: unknown }[]) =>
    page.evaluate((all) => {
      for (const u of all) localStorage.setItem(`reels.owner.aryan.${u.kind}.${u.id}`, JSON.stringify({ key: "vod_1", version: 3, start_s: null, queued: false, client_id: u.id, ...u }));
    }, what);
  const items = page.locator(".rr-comment[data-unsent]");
  const form = page.getByRole("form", { name: "New comment" });
  const list = page.getByRole("list", { name: "Open comments" });
  await open(page, own, "#/r/vod_1");
  await expect(list).toBeVisible();

  // two tabs each left a new comment: one is in the form (which one is up to the browser), the other is listed
  const texts = ["From one tab", "From another tab"];
  await leave(texts.map((text, i) => ({ kind: "comment", id: `tab-${i}`, text })));
  await page.reload();
  await expect(items).toHaveCount(1);
  await expect(items).toContainText("Not sent yet.");
  await expect(items).not.toContainText("gone");
  await expect(items.getByRole("button")).toHaveText(["Send it", "Throw it away"]);
  const inForm = await form.getByRole("textbox").inputValue();
  const listed = texts.find((t) => t !== inForm)!;
  await expect(items).toContainText(listed);
  await items.getByRole("button", { name: "Send it" }).click();
  await expect(list).toContainText(listed);
  await expect(items).toHaveCount(0);
  await expect(form.getByRole("textbox")).toHaveValue(inForm);
  await form.getByRole("button", { name: "Cancel" }).click();

  // one with nothing in it cannot be sent
  await leave(["a", "b"].map((id) => ({ kind: "comment", id, text: " " })));
  await page.reload();
  await expect(items).toContainText("Nothing is written in it.");
  await expect(items.getByRole("button")).toHaveText(["Throw it away"]);
  await items.getByRole("button", { name: "Throw it away" }).click();
  await expect(items).toHaveCount(0);
  await form.getByRole("button", { name: "Cancel" }).click();

  // a change refused for another reason, or still waiting to go out, whose comment was deleted: trying again cannot work
  for (const how of [{ error: "Try later." }, { queued: true }]) {
    await leave([{ kind: "edit", id: 999, text: "A change", ...how }]);
    await page.reload();
    await expect(items).toContainText("Not saved. This comment is gone.");
    await expect(items.getByRole("button")).toHaveText(["Throw it away"]);
  }
});

test("owner, a change that waits to go out cannot be opened again, and goes with its comment", async ({ page, own }) => {
  own.fail = "drop";
  await open(page, own, "#/r/vod_1");
  const row = (text: string) => page.getByRole("list", { name: "Open comments" }).getByRole("listitem").filter({ hasText: text });
  const change = async (from: string, to: string) => {
    await row(from).getByRole("button", { name: "Edit" }).click();
    await page.getByRole("form", { name: "Change the comment" }).getByRole("textbox").fill(to);
    await page.getByRole("button", { name: "Save comment" }).click();
    await expect(row(to)).toContainText("Not sent yet. It goes out by itself");
    await expect(row(to).locator(".rr-comment-do button")).toHaveText(["Delete"]);
  };
  await change("zoom", "Zoom earlier");
  await page.reload();
  await expect(row("Zoom earlier").locator(".rr-comment-do button")).toHaveText(["Delete"]);
  own.fail = null;
  await page.reload(); // it goes out, and can be changed again
  await expect(row("Zoom earlier").locator(".rr-comment-do button")).toHaveText(["Edit", "Delete"]);
  expect(own.vers(own.reels[0])[0].owner_comments.map((c) => c.text)).toContain("Zoom earlier");

  own.fail = "drop";
  await change("Zoom earlier", "No zoom");
  own.fail = null;
  await row("No zoom").getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Yes, delete it" }).click();
  await expect(row("oom")).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("reels.owner.")))).toEqual([]);
});

test("owner, a friend whose name is spelled with other capitals has voted", async ({ page, own }) => {
  own.people = ["Bela", ...PEOPLE.slice(1)];
  const v = own.vers(own.reels[0])[1];
  v.ratings = v.ratings.filter((r) => r.name === "bela");
  expect(v.ratings).toHaveLength(1);
  await open(page, own, "#/r/vod_1/friends");
  await expect(page.locator(".rr-missing li")).toHaveText(PEOPLE.slice(1));
});

test("owner, words for another version are shown until they are sent or thrown away", async ({ page, own }) => {
  await open(page, own, "#/r/vod_2");
  await page.getByRole("button", { name: "Comment at 0:00" }).click();
  await page.getByRole("form", { name: "New comment" }).getByRole("textbox").fill("Half a thought");
  own.reels[1].versions.unshift(ownVer(2));
  await page.reload();
  const items = page.locator(".rr-comment[data-unsent]");
  await expect(items).toContainText("Not sent yet. It is for version 1.");
  await expect(items.getByRole("button")).toHaveText(["Send it", "Throw it away"]);
  await items.getByRole("button", { name: "Send it" }).click();
  await expect(items).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Open comments" })).toContainText("Half a thought");
  expect(own.vers(own.reels[1])[1].owner_comments).toHaveLength(1);
});

test("owner, unsent words show on home, and on a reel that was taken down", async ({ page, own }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  own.fail = 400;
  await open(page, own, "#/r/vod_2");
  await page.getByRole("button", { name: "Comment at 0:00" }).click();
  await page.getByRole("form", { name: "New comment" }).getByRole("textbox").fill("Left behind");
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(page.getByText("Not saved. Try later.")).toBeVisible();
  await page.getByRole("link", { name: "Reel ratings, home" }).click();
  const item = page.getByRole("list", { name: "Not sent yet" }).getByRole("listitem");
  await expect(item).toContainText("Left behind");
  await expect(item).toContainText("Not saved. Try later.");
  await sound(page, "owner-home-unsent");
  await axe(page);
  own.reels.splice(1, 1);
  await item.getByRole("link", { name: /^Open / }).click();
  await expect(item).toContainText("the reel is gone");
  await expect(item).toContainText("Left behind");
  await sound(page, "owner-gone-unsent");
  await axe(page);
  await item.getByRole("button", { name: "Throw it away" }).click();
  await expect(item).toHaveCount(0);
  await page.getByRole("link", { name: "Go to home" }).click();
  await expect(page.getByRole("tab").first()).toBeVisible();
  await expect(item).toHaveCount(0);
});

test("owner, two tabs share a half-written change, and a full device says so", async ({ page, context, own }) => {
  await open(page, own, "#/r/vod_1");
  const other = await context.newPage();
  await open(other, own, "#/r/vod_1");
  const box = (p: Page) => p.getByRole("form", { name: "Change the comment" }).getByRole("textbox");
  await expect(other.getByRole("list", { name: "Open comments" })).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: "zoom" }).getByRole("button", { name: "Edit" }).click();
  await box(page).fill("From the first tab");
  await expect(box(other)).toHaveValue("From the first tab");
  await other.close();
  const warning = page.getByText("This device has no room");
  await expect(warning).toHaveCount(0);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await box(page).fill("Too much for this device");
  await expect(warning).toBeVisible();
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(page.getByRole("list", { name: "Open comments" })).toContainText("Too much for this device");
  await expect(warning).toHaveCount(0);
});

test("owner, a carried comment is never given a moment of the version on screen", async ({ page, own }) => {
  own.vers(own.reels[0])[2].owner_comments.push(comment(9, 1, null, "Too long overall"));
  await open(page, own, "#/r/vod_1");
  const slider = page.getByRole("slider", { name: "Position in the reel" });
  const form = page.getByRole("form", { name: "Change the comment" });
  const edit = (text: string) => page.getByRole("listitem").filter({ hasText: text }).getByRole("button", { name: "Edit" }).click();
  await slider.fill("20");
  await expect(page.getByRole("button", { name: "Comment at 0:20" })).toBeVisible();
  await edit("Too long overall");
  await expect(form.getByRole("radio")).toHaveCount(1);
  await expect(form.getByRole("radio", { name: "Whole reel" })).toBeChecked();
  await form.getByRole("button", { name: "Cancel" }).click();
  await edit(HINDI); // of the version on screen
  await expect(form.getByRole("radio", { name: "At 0:20" })).toBeVisible();
  await form.getByRole("button", { name: "Cancel" }).click();
  // a carried one with a moment keeps its own, also when "Whole reel" was picked before a reload
  await edit("Music too loud");
  await form.getByRole("radio", { name: "Whole reel" }).check();
  await page.reload();
  await expect(form.getByRole("radio", { name: "At 0:21" })).toBeVisible();
});

test("owner, the whole way: home, score, comment, needs changes, next, good to go, show to friends, home", async ({ page, own }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const todo = page.locator('.rr-queue[data-tone="testing"]');
  await open(page, own);
  await expect(page.getByRole("tab", { name: /^To do \(3\)/ })).toBeVisible();
  await page.getByRole("link", { name: "Review the next one" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Clutch on Ascent");
  await page.getByRole("radio", { name: "6", exact: true }).check();
  await expect(page.locator(".rr-saved")).toHaveText("Saved");
  await page.getByRole("button", { name: "Comment at 0:00" }).click();
  await page.getByRole("textbox", { name: "Comment" }).fill("Start on the shot");
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(page.getByRole("list", { name: "Open comments" })).toContainText("Start on the shot");
  await page.getByRole("button", { name: "Needs changes" }).click();
  await page.getByRole("link", { name: "Review the next one (1 left)" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("One versus four");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await page.getByRole("button", { name: "Good to go", exact: true }).click();
  await page.getByRole("button", { name: "Show to friends" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Show it" }).click();
  await expect(page.locator(".rr-reel-head")).toContainText("With friends");
  await page.getByRole("link", { name: "Back to home" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("1 to show");
  await expect(todo).toHaveCount(0);
  await page.getByRole("tab", { name: "Reels (6)" }).click();
  const row = (title: string) => page.locator(".rr-row").filter({ hasText: title }); // not the links of the tab before, there for a moment longer
  await expect(row("Clutch on Ascent")).toBeVisible();
  await expect(row("Clutch on Ascent")).toContainText("Changes asked");
  await expect(row("One versus four")).toContainText(/With friends.*0 of 5 voted/);
});

test("owner, tabs by keyboard: arrows, Home and End, Back, reload", async ({ page, own }) => {
  await open(page, own);
  const tab = (name: string | RegExp) => page.getByRole("tab", { name });
  await tab(/^To do/).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab("Reels (6)")).toBeFocused();
  await expect(page).toHaveURL(/#\/home\/reels$/);
  await expect(page.getByRole("tabpanel", { name: "Reels (6)" })).toBeVisible();
  await page.keyboard.press("End");
  await expect(tab("Friends (4)")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tab(/^To do/)).toBeFocused();
  await page.goBack();
  await expect(tab("Friends (4)")).toBeFocused();
  await expect(tab("Friends (4)")).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(page.getByRole("button", { name: /^bela/ })).toBeVisible();

  await open(page, own, "#/r/vod_1");
  await tab("My review").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("V2 next to V3");
  await expect(tab("Compare")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tab("Friends (3/5)")).toBeFocused();
  await expect(page.getByRole("region", { name: "What friends said" })).toBeVisible();
});

test("owner, keyboard only: score, comment, verdict, and the dialog hands the focus back", async ({ page, own }) => {
  await open(page, own, "#/r/vod_2");
  await page.getByRole("radio", { name: "1, bad" }).focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect(page.locator(".rr-saved")).toHaveText("Saved");
  expect(own.sent.filter((s) => s.includes("/rating")).at(-1)).toContain('{"score":6}');
  const position = page.getByRole("slider", { name: "Position in the reel" });
  await position.focus();
  await page.keyboard.press("End");
  await expect(position).toHaveAttribute("aria-valuetext", "0:30");
  const good = page.getByRole("button", { name: "Good to go", exact: true });
  await good.focus();
  await page.keyboard.press("Enter");
  await expect(good).toHaveAttribute("aria-pressed", "true");
  await expect(good).toBeFocused();
  const show = page.getByRole("button", { name: "Show to friends" });
  await show.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(show).toBeFocused();
});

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

/** A finger on the timeline, at shares of its width. Real touches in Chromium; the others have no way to send a moving one. */
async function finger(page: Page) {
  const bar = page.locator(".rr-timeline");
  await bar.scrollIntoViewIfNeeded();
  const box = (await bar.boundingBox())!;
  const real = test.info().project.name === "chromium" ? await page.context().newCDPSession(page) : null;
  if (!real)
    await bar.evaluate((el) => {
      let captured = false;
      Object.assign(el, {
        setPointerCapture: () => (captured = true),
        hasPointerCapture: () => captured,
        releasePointerCapture: () => (captured = false),
      });
    });
  const point = async (type: "Start" | "Move" | "End", share = 0, dy = 0) => {
    const [x, y] = [box.x + box.width * share, box.y + box.height / 2 + dy];
    if (real) return real.send("Input.dispatchTouchEvent", { type: `touch${type}`, touchPoints: type === "End" ? [] : [{ x, y }] });
    await bar.evaluate(
      (el, [type, x, y]) => {
        const name = { Start: "pointerdown", Move: "pointermove", End: "lostpointercapture" }[type as "Start"];
        if (type === "End") el.releasePointerCapture(9);
        el.dispatchEvent(new PointerEvent(name, { bubbles: true, pointerId: 9, pointerType: "touch", isPrimary: true, clientX: x, clientY: y }));
      },
      [type, x, y] as const,
    );
  };
  return { down: (share: number) => point("Start", share), move: (share: number, dy = 0) => point("Move", share, dy), up: () => point("End") };
}
const position = (page: Page) => page.getByRole("slider", { name: "Position in the reel" });
const off = async (page: Page, s: number) => Math.abs(Number(await position(page).inputValue()) - s);
/** The thumb follows within a moment (the drawing comes with the next frame). */
const shows = (page: Page, s: number) => expect.poll(() => off(page, s), { message: `the thumb is at ${s}`, intervals: [10], timeout: 1000 }).toBeLessThan(0.3);
const times = (page: Page) => page.locator("video").evaluateAll((all) => all.map((v) => (v as HTMLVideoElement).currentTime));
const lands = (page: Page, s: number) => expect.poll(async () => Math.max(...(await times(page)).map((t) => Math.abs(t - s)))).toBeLessThan(0.3);
/** Counts the jumps asked of a video while it was still busy with the one before. */
const countPiled = (page: Page) =>
  page.addInitScript(() => {
    const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime")!;
    const w = window as unknown as { piled: number; jumps: number };
    w.piled = w.jumps = 0;
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      ...own,
      set(this: HTMLMediaElement, s: number) {
        w.jumps++;
        if (this.seeking) w.piled++;
        own.set!.call(this, s);
      },
    });
  });

test.describe("timeline by touch", () => {
  test.use({ viewport: { width: 390, height: 700 }, hasTouch: true });

  test("drag before the first play, on both views", async ({ page, hub }) => {
    await countPiled(page);
    for (const key of ["vod_1", "vod_5"]) {
      await open(page, hub, `#/r/${key}`);
      await expect(position(page)).toBeVisible();
      const bar = page.locator(".rr-timeline");
      expect((await bar.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(bar).toHaveCSS("touch-action", "none");
      const f = await finger(page);
      const top = await page.evaluate(() => scrollY);
      await page.evaluate(() => Object.assign(window, { piled: 0 }));
      await f.down(0.1);
      await shows(page, 3);
      for (let i = 2; i <= 16; i++) {
        await f.move(i / 20, -i * 8); // wanders up, as a thumb does
        await shows(page, i * 1.5);
      }
      expect(await page.evaluate(() => (window as unknown as { piled: number }).piled), "no jump before the last one landed").toBe(0);
      await f.up();
      await lands(page, 24);
      await shows(page, 24);
      expect(await page.evaluate(() => scrollY), "the page stays").toBe(top);
      expect(await page.locator("video").evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
      await page.getByRole("button", { name: "Play", exact: true }).click();
      await expect.poll(async () => (await times(page))[0]).toBeGreaterThan(24.2);
      expect((await times(page))[0]).toBeLessThan(29.9);
    }
  });

  test("a tap jumps, a finger that rests holds the reel, and it plays on after", async ({ page, hub }) => {
    await open(page, hub, "#/r/vod_1");
    await expect(position(page)).toBeVisible(); // the placeholder has a timeline too
    const box = (await page.locator(".rr-timeline").boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + 20);
    await lands(page, 15);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(async () => (await times(page))[0]).toBeGreaterThan(15.3);
    const f = await finger(page);
    await f.down(0.5);
    await f.move(0.2);
    await shows(page, 6);
    for (let i = 0; i < 12; i++) {
      expect(await off(page, 6), "and stays under the finger").toBeLessThan(0.1);
      await page.waitForTimeout(60);
    }
    await f.up();
    await expect.poll(async () => (await times(page))[0]).toBeGreaterThan(6.3);
    expect((await times(page))[0]).toBeLessThan(14);
  });

  test("owner: the review and the comparison drag too", async ({ page, own }) => {
    for (const at of ["#/r/vod_1", "#/r/vod_1/v2-v3"]) {
      await open(page, own, at);
      await expect(position(page)).toBeVisible();
      const f = await finger(page);
      await f.down(0.2);
      for (let i = 3; i <= 14; i++) {
        await f.move(i / 20);
        await shows(page, i * 1.5);
      }
      await f.up();
      await lands(page, 21);
    }
  });
});

test("timeline by mouse and by keys, with my notes on it", async ({ page, hub }) => {
  await open(page, hub, "#/r/vod_5");
  await expect(page.locator(".rr-timeline i")).toHaveCount(1); // rated: the note that was sent
  await open(page, hub, "#/r/vod_1");
  await expect(position(page)).toBeVisible();
  await expect(page.locator(".rr-timeline i")).toHaveCount(0);
  const box = (await page.locator(".rr-timeline").boundingBox())!;
  const to = (share: number, dy = 20) => page.mouse.move(box.x + box.width * share, box.y + dy);
  await to(0.1);
  await page.mouse.down();
  await to(0.4, -80);
  await shows(page, 12);
  await to(1.2);
  await shows(page, 30);
  await to(0.5);
  await page.mouse.up();
  await to(0.9);
  await shows(page, 15);
  await lands(page, 15);
  await expect(position(page)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await shows(page, 15.1);
  await page.keyboard.press("Home");
  await lands(page, 0);
  await page.keyboard.press("End");
  await expect(position(page)).toHaveAttribute("aria-valuetext", "0:30");
  await position(page).fill("12.3");
  await page.getByRole("button", { name: "Add a note at 0:12" }).click();
  await expect(page.locator(".rr-timeline i")).toHaveCount(1);
  expect(await page.locator(".rr-timeline i").getAttribute("style")).toContain("left: 41%");
});

test("the game stands on every card, reel and row, and nothing where it is not known", async ({ page, hub, own }) => {
  const names = ["Valorant", "GTA 6", null, "counter strike 2", "Deadlock", null];
  const shot = async (name: string, width: number) => {
    if (test.info().project.name === "chromium") await page.screenshot({ path: path.join(__dirname, "..", "screenshots", "reels-game", `${name}-${width}.png`), fullPage: name !== "reel" });
  };
  for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await open(page, hub, "#/list");
    await expect(page.locator(".rr-card")).toHaveCount(6);
    for (const [i, name] of names.entries()) {
      const game = page.locator(`.rr-card[href="#/r/vod_${i + 1}"] .rr-game`);
      if (name) await expect(game).toHaveText(`Game: ${name}`);
      else await expect(game).toHaveCount(0);
    }
    await sound(page, "game-list");
    await shot("list", width);
    await open(page, hub, "#/r/vod_3");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("आखिरी");
    await expect(page.locator(".rr-game")).toHaveCount(0);
    await open(page, hub, "#/r/vod_1");
    await expect(page.locator(".rr-reel-head .rr-game")).toHaveText("Game: Valorant");
    await position(page).fill("9");
    await lands(page, 9);
    await expect(page.locator(".rr-timeline"), "the timeline is on the first screen").toBeInViewport({ ratio: 1 });
    await position(page).blur();
    await sound(page, "game-reel");
    await shot("reel", width);
    await open(page, own, "#/home/reels");
    await expect(page.locator(".rr-row")).toHaveCount(6);
    await expect(page.locator(".rr-row .rr-game")).toHaveText(["Game: Deadlock", "Game: counter strike 2", "Game: GTA 6", "Game: Valorant"]);
    await shot("owner-reels", width);
    await open(page, own, "#/home");
    await expect(page.locator(".rr-queue .rr-game")).toHaveText(["Game: Valorant", "Game: GTA 6"]);
    await shot("owner-home", width);
    await open(page, own, "#/r/vod_1");
    await expect(page.locator(".rr-reel-head .rr-game")).toHaveText("Game: Valorant");
    await position(page).fill("9");
    await lands(page, 9);
    await shot("owner-reel", width);
  }
});

test("signed in but the reels do not load: no stand-in progress over No answer, the real one after Try again", async ({ page, hub }) => {
  await page.route("**/api/reels", (r) => r.abort());
  await open(page, hub, "#/list");
  await expect(page.getByRole("heading", { name: "No answer" })).toBeVisible();
  await expect(page.locator(".rr-top")).toBeVisible();
  await expect(page.locator(".rr-progress")).toHaveCount(0);
  await page.unroute("**/api/reels");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".rr-progress")).toContainText("1 / 5 rated");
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

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]] as const) {
  test.describe(`loading ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    /** Holds every answer to `url` until the returned function is called. */
    const hold = async (page: Page, url: string | RegExp) => {
      let go = () => {};
      const gate = new Promise<void>((r) => (go = r));
      await page.route(url, async (route) => {
        await gate;
        await route.continue().catch(() => null); // the page may have gone on without it
      });
      return go;
    };
    const shot = async (page: Page, name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(700); // past the 150 ms and well into the loop
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} scrolls sideways`).toBeLessThanOrEqual(0);
      await expect(page.getByRole("status")).toHaveCount(name.startsWith("video") ? 0 : 1);
      if (test.info().project.name === "chromium") await page.screenshot({ path: path.join(__dirname, "..", "screenshots", "reels-loading", `${name}-${width}.png`) });
    };
    const box = async (page: Page, selector: string) => {
      const b = (await page.locator(selector).first().boundingBox())!;
      return [b.x, b.y, selector.endsWith("h1") ? 0 : b.width, b.height].map(Math.round); // a heading is as wide as its words
    };
    /** The same boxes while waiting and after: nothing jumps. */
    const same = async (page: Page, name: string, selectors: string[], go: () => void) => {
      await expect(page.locator(".rr-wait")).toBeVisible();
      await shot(page, name);
      const before = await Promise.all(selectors.map((s) => box(page, s)));
      go();
      await expect(page.locator(".rr-wait")).toHaveCount(0);
      const after = await Promise.all(selectors.map((s) => box(page, s)));
      selectors.forEach((s, i) => after[i].forEach((n, j) => expect(Math.abs(n - before[i][j]), `${name}: ${s} ${before[i]} / ${after[i]}`).toBeLessThanOrEqual(1)));
    };

    test("page, list, reel, ratings", async ({ page, hub }) => {
      const me = await hold(page, "**/api/reels/me");
      const list = await hold(page, "**/api/reels");
      const one = await hold(page, "**/api/reels/vod_1");
      const rated = await hold(page, "**/api/reels/vod_5");
      await open(page, hub, "#/list");
      await expect(page.locator(".rr-loader")).toHaveCSS("animation-delay", "0.15s");
      await shot(page, "page");
      await page.evaluate(() => {
        // stops the way out half-way, for its picture
        const watch = new MutationObserver(() => {
          const loader = document.querySelector("[data-leaving]");
          if (!loader) return;
          watch.disconnect();
          for (const a of loader.getAnimations({ subtree: true })) {
            if ((a as CSSAnimation).animationName === "rr-in") continue;
            a.pause();
            a.currentTime = 230;
          }
        });
        watch.observe(document.querySelector(".rr")!, { subtree: true, childList: true, attributes: true });
      });
      me();
      await expect(page.locator(".rr-loader[data-leaving]")).toHaveCount(1);
      await shot(page, "page-leaving");
      await page.evaluate(() => document.querySelector("[data-leaving]")!.getAnimations({ subtree: true }).forEach((a) => a.play()));
      await expect(page.locator(".rr-loader")).toHaveCount(0);
      await same(page, "list", [".rr-top", ".rr-page h1", ".rr-filter", ".rr-card .rr-strip"], list);
      await page.locator(".rr-card").first().click();
      await same(page, "reel", [".rr-top", ".rr-strip", ".rr-title", ".rr-frame", ".rr-playbar", ".rr-timeline", ".rr-scores"], one);
      await page.evaluate(() => (location.hash = "#/r/vod_5"));
      await same(page, "ratings", [".rr-title", ".rr-frame", ".rr-sent"], rated);
    });

    test("overview", async ({ page, hub }) => {
      hub.me = { state: "admin", username: "aryan" };
      const go = await hold(page, "**/api/reels/overview");
      await open(page, hub, "#/overview");
      await same(page, "overview", [".rr-page h1", ".rr-rule", ".rr-module .rr-strip"], go);
    });

    test("owner: home, reels, friends, review, votes, compare", async ({ page, own }) => {
      for (const [name, hash, parts] of [
        ["home", "#/home", [".rr-tabs", ".rr-page h1", ".rr-queue h2"]],
        ["home-reels", "#/home/reels", [".rr-tabs", ".rr-panel-in h1", ".rr-row"]],
        ["home-friends", "#/home/friends", [".rr-tabs", ".rr-page h1", ".rr-people thead", ".rr-people tbody tr"]],
      ] as const) {
        const go = await hold(page, "**/api/reels/home");
        await page.goto("about:blank");
        await open(page, own, hash);
        await same(page, name, [...parts], go);
        await page.unroute("**/api/reels/home");
      }
      for (const [name, hash, parts] of [
        ["review", "#/r/vod_2", [".rr-strip", ".rr-title", ".rr-frame", ".rr-controls", ".rr-tabs", ".rr-scores"]],
        ["votes", "#/r/vod_6/friends", [".rr-title", ".rr-frame", ".rr-tabs", ".rr-rule"]],
        ["compare", "#/r/vod_1/v2-v3", [".rr-tabs", ".rr-page h1", ".rr-frame"]],
      ] as const) {
        const url = `**/api/reels/${hash.split("/")[2]}`;
        const go = await hold(page, url);
        await page.evaluate((h) => (location.hash = h), hash);
        await same(page, name, [...parts], go);
        await page.unroute(url);
      }
    });

    test("video: first frame, buffering, never while paused", async ({ page, hub, own }) => {
      const marks = page.locator(".rr-buffer");
      const frame = page.locator(".rr-frame").first();
      const run = async (name: string, of: Hub, hash: string, play: string) => {
        const go = await hold(page, "**/video");
        await page.goto("about:blank");
        await page.goto(`${of.origin}/reels${hash}`, { waitUntil: "domcontentloaded" }); // a video on its way holds back "load"
        await expect(marks.first()).toBeVisible();
        await page.waitForTimeout(700);
        if (test.info().project.name === "chromium") await page.screenshot({ path: path.join(__dirname, "..", "screenshots", "reels-loading", `video-${name}-${width}.png`) });
        // nothing of the browser's own beside the marks: the box looks the same without its <video>
        const only = async (css: string) => {
          const style = await page.addStyleTag({ content: `.rr-buffer { visibility: hidden; } ${css}` });
          const png = await frame.screenshot({ path: test.info().outputPath(`${name}-${css ? "without" : "with"}-video.png`) });
          await style.evaluate((el) => (el as Element).remove());
          return png;
        };
        expect((await only("")).equals(await only(".rr-frame video { visibility: hidden; }")), `${name}: the browser draws something of its own`).toBe(true);
        go();
        await expect(marks).toHaveCount(0);
        await page.getByRole("button", { name: play, exact: true }).click();
        const video = page.locator("video").last();
        await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(0.2);
        await expect(marks).toHaveCount(0);
        await video.evaluate((v) => {
          Object.defineProperty(v, "currentTime", { value: 1, writable: true }); // run dry, as far as the page can tell
          v.dispatchEvent(new Event("waiting"));
        });
        await expect(marks).toHaveCount(1);
        await expect(video).toHaveCSS("opacity", "1"); // the picture stays
        await page.waitForTimeout(400);
        if (test.info().project.name === "chromium") await page.screenshot({ path: path.join(__dirname, "..", "screenshots", "reels-loading", `video-${name}-buffering-${width}.png`) });
        await video.evaluate((v: HTMLVideoElement) => v.pause());
        await expect(marks).toHaveCount(0);
        if (name !== "compare") {
          if (test.info().project.name === "chromium") {
            // on a picture that stands still: busy looks like a <video> without controls, so their spinner cannot show either
            await page.waitForTimeout(400);
            const idle = await frame.screenshot();
            await frame.evaluate((el) => el.setAttribute("aria-busy", "true"));
            const busy = await frame.screenshot();
            await frame.evaluate((el) => el.setAttribute("aria-busy", "false"));
            await video.evaluate((v: HTMLVideoElement) => (v.controls = false));
            const bare = await frame.screenshot();
            await video.evaluate((v: HTMLVideoElement) => (v.controls = true));
            expect([busy.equals(bare), idle.equals(bare)], `${name}: native controls while busy, and after`).toEqual([true, false]);
          }
          await video.focus(); // the native controls are back for the keys
          await expect(video).toBeFocused();
          await expect(video).toHaveJSProperty("controls", true);
        }
        await page.unroute("**/video");
      };
      await run("rate", hub, "#/r/vod_1", "Play");
      await run("owner", own, "#/r/vod_1", "Play");
      await run("compare", own, "#/r/vod_1/v2-v3", "Play both");
    });

    test("reduced motion: the same, standing still", async ({ page, hub }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const me = await hold(page, "**/api/reels/me");
      const list = await hold(page, "**/api/reels");
      const moving = () => page.evaluate(() => document.getAnimations().filter((a) => a.effect!.getComputedTiming().iterations === Infinity).length);
      await open(page, hub, "#/list");
      await shot(page, "page-still");
      expect(await moving()).toBe(0);
      me();
      await expect(page.locator(".rr-wait")).toBeVisible();
      await expect(page.locator(".rr-loader")).toBeHidden();
      await shot(page, "list-still");
      expect(await moving()).toBe(0);
      list();
      await expect(page.getByRole("heading", { name: "All reels" })).toBeVisible();
    });
  });
}

for (const [width, height] of [[320, 568], [390, 844], [844, 390], [820, 1180], [1440, 900]] as const) {
  test.describe(`posting ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });
    const heading = (page: Page) => page.getByRole("heading", { level: 1 });
    const tab = (page: Page, name: string | RegExp) => page.getByRole("tab", { name });

    test("schedule: accounts, start with a confirm, pause", async ({ page, post }) => {
      post.accounts.instagram = { connected: false, name: null };
      await open(page, post);
      await page.getByRole("navigation").getByRole("link", { name: /Posting/ }).click();
      await expect(heading(page)).toHaveText("Posting is paused");
      await expect(page.getByRole("button", { name: "Start posting" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Connect Instagram" })).toHaveAttribute("href", "/auth/instagram/login");
      await sound(page, "posting-not-connected");
      post.accounts.instagram = { connected: true, name: "dualbladex" };
      Object.assign(post.toPost[1], { title: "One versus four, and he only has a pistol" });
      Object.assign(post.toPost[2], { title: "आखिरी गोली से जीता हुआ राउंड", cover: cover("vod_3") });
      post.toPost.forEach(lacks);
      await page.reload();
      await expect(page.locator(".rr-slot")).toHaveCount(4);
      await expect(page.locator(".rr-slot").first()).toContainText("10:00");
      await expect(page.locator(".rr-slot").last()).toContainText("Empty");
      await sound(page, "posting-paused");
      await axe(page);
      await uncovered(page, "schedule");
      await page.getByRole("button", { name: "Start posting" }).click();
      const dialog = page.getByRole("dialog", { name: "Start posting?" });
      await expect(dialog).toContainText("He never saw it coming");
      expect(post.enabled).toBe(false);
      await sound(page, "posting-start");
      await axe(page);
      await dialog.getByRole("button", { name: "Not yet" }).click();
      expect(post.sent).not.toContain('PUT /posting/enabled {"enabled":true}');
      await page.getByRole("button", { name: "Start posting" }).click();
      await dialog.getByRole("button", { name: "Start posting" }).click();
      await expect(heading(page)).toHaveText("Posting is on");
      await sound(page, "posting-on");
      await page.getByRole("button", { name: "Pause" }).click();
      await expect(heading(page)).toHaveText("Posting is paused");
      expect(post.enabled).toBe(false);
    });

    test("titles in a row, and what each reel lacks", async ({ page, post }) => {
      await open(page, post, "#/posting/titles");
      await expect(heading(page)).toHaveText("3 without a title");
      const boxes = page.getByRole("textbox", { name: "Title" });
      await expect(boxes).toHaveCount(5);
      await page.getByRole("button", { name: /^No title/ }).click();
      await expect(boxes).toHaveCount(3);
      await expect(page.locator(".rr-titles > li").nth(1)).toContainText("No thumbnail");
      await sound(page, "posting-titles");
      await axe(page);
      await boxes.first().click();
      await page.keyboard.type("One versus four");
      await page.keyboard.press("Enter");
      await expect(boxes.nth(1)).toBeFocused();
      await page.keyboard.type("Last bullet <3");
      await page.keyboard.press("Enter");
      await expect(boxes.nth(1), "a title YouTube refuses stays here").toBeFocused();
      await expect(page.getByText("YouTube takes no < or >.")).toBeVisible();
      await sound(page, "posting-titles-typing");
      await expect(heading(page)).toHaveText("2 without a title");
      expect(post.toPost[1].title).toBe("One versus four");
      await page.reload();
      await page.getByRole("button", { name: /^No title/ }).click();
      await expect(boxes.first(), "typed but not saved").toHaveValue("Last bullet <3");
      post.fail = 500;
      await boxes.first().fill("Last bullet");
      await page.getByRole("button", { name: "Save title" }).click();
      await expect(page.getByText("Not saved. Try later.")).toBeVisible();
      await sound(page, "posting-titles-failed");
      post.fail = null;
      await page.getByRole("button", { name: "Save title" }).click();
      await expect(heading(page)).toHaveText("1 without a title");
      await page.getByRole("button", { name: /^All/ }).click();
      await expect(boxes).toHaveCount(5);
      await expect(page.getByText("Posting file: 44% here")).toBeVisible();
      await sound(page, "posting-titles-all");
      await uncovered(page, "titles");
    });

    test("texts: description and hashtags per game", async ({ page, post }) => {
      await open(page, post, "#/posting/texts");
      await expect(page.getByLabel("Valorant")).toHaveValue("#valorant #valorantclips");
      await expect(page.getByLabel("GTA 6")).toHaveValue("");
      await sound(page, "posting-texts");
      await axe(page);
      await page.getByLabel("GTA 6").fill("#gta6, gta");
      await page.getByLabel("Description").fill("Live <now>");
      await tab(page, "Schedule").click();
      await tab(page, "Texts").click();
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText("Not saved. YouTube takes no")).toBeVisible();
      await sound(page, "posting-texts-refused");
      await page.getByLabel("Description").fill("Live now");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText("Saved", { exact: true })).toBeVisible();
      expect(post.texts).toMatchObject({ description: "Live now", hashtags: { valorant: ["valorant", "valorantclips"], gta_6: ["gta6", "gta"] } });
    });

    test("posted: an unsure one asks for the owner's word", async ({ page, post }) => {
      await open(page, post, "#/posting/posted");
      await expect(heading(page)).toHaveText("1 needs your word");
      const first = page.locator(".rr-post").first();
      await expect(first).toContainText("Old idea, new life");
      await expect(page.locator(".rr-post").nth(1)).toContainText("18,342 on YouTube, 5,210 on Instagram");
      await sound(page, "posting-posted");
      await axe(page);
      await uncovered(page, "posted");
      const instagram = first.getByRole("group", { name: "Instagram" });
      await instagram.getByRole("button", { name: "Try again" }).click();
      await sound(page, "posting-unsure-again");
      expect(post.sent.filter((s) => s.includes("/posts/"))).toEqual([]);
      await instagram.getByRole("button", { name: "Cancel" }).click();
      await instagram.getByRole("button", { name: "It is posted" }).click();
      await instagram.getByRole("textbox").fill("https://www.instagram.com/reel/xyz/");
      await sound(page, "posting-unsure-posted");
      await instagram.getByRole("button", { name: "Yes, it is posted" }).click();
      await expect(heading(page)).toHaveText("3 posted");
      expect(post.sent.at(-1)).toBe('POST /posts/3/instagram/posted {"url":"https://www.instagram.com/reel/xyz/"}');
      const gone = page.locator(".rr-post").filter({ hasText: "taken down" });
      await gone.getByText("Statistics (the reel").click();
      await expect(gone.getByText("The first numbers come 48 hours after posting.").first()).toBeVisible();
      await sound(page, "posting-posted-all");
    });

    test("a reel: thumbnail from the picture, title, AI-made, hold back", async ({ page, post }) => {
      await open(page, post, "#/r/vod_3/posting");
      await expect(tab(page, "Posting")).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText("No thumbnail yet.")).toBeVisible();
      await sound(page, "reel-posting-empty");
      await axe(page);
      await uncovered(page, "reel posting");
      await page.getByRole("slider", { name: "Position in the reel" }).fill("12.3");
      await page.getByRole("button", { name: "Thumbnail at 0:12" }).click();
      const slide = page.getByRole("slider", { name: "Move it sideways" });
      await expect(slide).toBeVisible();
      // the test picture has six upright bars: far left is red, far right cyan
      const middle = () => page.locator(".rr-cutter canvas").evaluate((c: HTMLCanvasElement) => [...c.getContext("2d")!.getImageData(30, 1700, 1, 1).data].slice(0, 3));
      await slide.fill("0");
      const [r0, , b0] = await middle();
      expect(r0, "the left edge is the red bar").toBeGreaterThan(180);
      expect(b0).toBeLessThan(80);
      await slide.fill("1");
      expect((await middle())[1], "the window moved").toBeGreaterThan(150);
      await sound(page, "reel-posting-cutting");
      await axe(page);
      await page.getByRole("button", { name: "Save thumbnail" }).click();
      await expect(page.getByText("Picked by you, at 0:12.3")).toBeVisible();
      expect(post.jpeg).toMatchObject({ type: "image/jpeg", width: 1080, height: 1920 });
      expect(post.jpeg!.query).toBe("s=12.3&x=1");

      await page.getByLabel("Or type a time").fill("0:99");
      await expect(page.getByText("A time like 0:12.4, up to 0:30.")).toBeVisible();
      await page.getByLabel("Or type a time").fill("0:20.5");
      await page.getByRole("button", { name: "Show it" }).click();
      await expect(page.getByText("The moment at 0:20.5")).toBeVisible();
      await page.getByRole("button", { name: "Keep the old one" }).click();
      await page.getByRole("textbox", { name: "Title" }).fill("आखिरी गोली");
      await page.getByRole("button", { name: "Save title" }).click();
      await expect(page.getByRole("region", { name: "When it is posted" })).toContainText("Would go out");
      await page.getByRole("switch", { name: /Made with AI/ }).click();
      await expect(page.getByRole("switch", { name: /Made with AI/ })).toBeChecked();
      await sound(page, "reel-posting-ready");
      await page.getByRole("switch", { name: /Hold back/ }).click();
      await expect(page.getByRole("region", { name: "When it is posted" })).toContainText("Held back");
      await sound(page, "reel-posting-held");
      expect(post.toPost[2]).toMatchObject({ title: "आखिरी गोली", ai_made: true, held: true });
      // the version that is posted is the newest one
      await open(page, post, "#/r/vod_1/v2/posting");
      await expect(page.getByText("Version 3 is the one that gets posted.")).toBeVisible();
      await expect(page.getByRole("button", { name: /^Comment at/ })).toBeVisible();
      await sound(page, "reel-posting-older");
    });

    test("statistics: the curve plays the reel, the platforms stay apart, screenshots", async ({ page, post }) => {
      await open(page, post, "#/r/vod_5/posting");
      await expect(tab(page, "Stats")).toHaveAttribute("aria-selected", "true");
      const youtube = page.getByRole("region", { name: "YouTube statistics" });
      const instagram = page.getByRole("region", { name: "Instagram statistics" });
      await expect(youtube).toContainText("18,342");
      await expect(instagram).toContainText("No numbers at this age.");
      await page.getByRole("button", { name: "48 hours" }).click();
      await expect(youtube.locator(".rr-numbers")).toContainText("47.3%");
      await expect(instagram.locator(".rr-numbers")).toContainText("12.4 s");
      await sound(page, "reel-stats");
      await axe(page);
      const plot = youtube.locator(".rr-curve-plot");
      await plot.scrollIntoViewIfNeeded();
      const box = (await plot.boundingBox())!;
      await page.mouse.move(box.x + box.width * 0.25, box.y + 60);
      await expect(youtube.locator(".rr-curve-tip")).toContainText("at 0:07");
      if (test.info().project.name === "chromium" && (width === 390 || width === 1440)) await youtube.locator(".rr-curve").screenshot({ path: path.join(__dirname, "..", "screenshots", "reels", `reel-stats-tooltip-${width}.png`) });
      await plot.click({ position: { x: box.width / 2, y: 60 } });
      const video = page.locator("video");
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(14.5);
      expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(20);
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
      await video.evaluate((v: HTMLVideoElement) => v.pause());
      const keys = youtube.getByRole("slider");
      await keys.focus();
      await page.keyboard.press("End");
      await expect(keys).toHaveAttribute("aria-valuetext", /^0:30: 36% still watching/);
      await page.keyboard.press("Home");
      await page.keyboard.press("Enter");
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(5);
      await video.evaluate((v: HTMLVideoElement) => v.pause());
      await youtube.getByText("Who watched, and from where").click();
      await expect(youtube).toContainText("India");
      await expect(youtube).toContainText("Others");
      const add = page.getByLabel("Add screenshots of Instagram");
      const picture = { name: "a.png", mimeType: "image/png", buffer: Buffer.from("x") };
      await add.setInputFiles([picture, { ...picture, name: "b.png" }]);
      await expect(instagram.getByText("Read from this screenshot")).toBeVisible();
      await expect(instagram.getByText("Not read yet")).toBeVisible();
      await sound(page, "reel-stats-open");
      await axe(page);
      await uncovered(page, "stats");
      await instagram.getByRole("button", { name: "Remove" }).first().click();
      await instagram.getByRole("button", { name: "Yes, remove" }).click();
      await expect(instagram.getByRole("link", { name: /Open screenshot/ })).toHaveCount(1);
      await youtube.getByText("The curve as a table").click();
      await expect(youtube.getByRole("table").getByRole("row")).toHaveCount(101);

      await open(page, post, "#/r/vod_6/posting");
      await expect(page.getByRole("group", { name: "Instagram" })).toContainText("Not sure");
      await expect(page.getByRole("region", { name: "Thumbnail" }), "it can be put right before Try again").toBeVisible();
      await sound(page, "reel-stats-unsure");
    });
  });
}

for (const [width, height] of [[360, 740], [768, 1024], [1440, 900]] as const)
  test(`posting: suggested titles, from Home and from a slot, ${width}x${height}`, async ({ page, post }, info) => {
    await page.setViewportSize({ width, height });
    const suggested = ["He heard nothing", "One pistol, four problems", "आखिरी गोली, पहली हँसी", "The flank nobody saw, and the enemy team still wants to talk to the manager about it today", ""];
    const own = ["He never saw it coming", "", "", "", ""];
    post.toPost.forEach((r, i) => lacks(Object.assign(r, { cover: cover(r.key), own_title: own[i], suggested_title: suggested[i], title: own[i] || suggested[i] })));
    const shot = async (name: string) => {
      await sound(page, `titles-${name}`);
      await axe(page);
      await page.evaluate(() => scrollTo(0, 0));
      if (info.project.name === "chromium") await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
    };
    await open(page, post, "#/home");
    await expect(page.getByRole("link", { name: "Titles and schedule" })).toBeVisible();
    await shot("home");
    await page.getByRole("link", { name: "Titles and schedule" }).click();
    const boxes = page.getByRole("textbox", { name: "Title" });
    await expect(boxes).toHaveCount(5);
    await expect(page.getByText("Suggested, change it if you like")).toHaveCount(3);
    await shot("all");
    await uncovered(page, "suggested titles");
    await page.getByRole("tab", { name: "Schedule" }).click();
    await shot("schedule");
    await uncovered(page, "schedule with title links");
    await page.getByRole("link", { name: "Change title of He never saw it coming" }).click();
    await expect(boxes.first()).toBeFocused();
    await expect(boxes.first()).toBeInViewport();
    await page.getByRole("button", { name: "Use the suggestion" }).click();
    await expect(boxes.first()).toHaveValue("He heard nothing");
    await expect(page.getByText("Suggested, change it if you like")).toHaveCount(4);
    expect(post.sent.at(-1)).toBe('PATCH /vod_1/posting {"title":""}');
    await boxes.first().fill("My own words");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Yours", { exact: true })).toBeVisible();
    await shot("changed");
  });

for (const [width, height] of [[360, 740], [768, 1024], [1440, 900]] as const)
  test(`posting: is the login working, ${width}x${height}`, async ({ page, post }, info) => {
    await page.setViewportSize({ width, height });
    const shot = async (name: string) => {
      await sound(page, `accounts-${name}`);
      await axe(page);
      await page.evaluate(() => scrollTo(0, 0));
      if (info.project.name === "chromium") await page.screenshot({ path: info.outputPath(`${name}.png`) });
    };
    const box = (n: number) => page.getByRole("list", { name: "Accounts" }).getByRole("listitem").nth(n);
    await open(page, post, "#/posting");
    await expect(box(0)).toContainText("Connected");
    await expect(page.getByRole("button", { name: /^Test/ })).toHaveCount(0);
    await shot("older-backend");
    for (const a of Object.values(post.accounts)) Object.assign(a, { ok: null, checked_at: null });
    await page.reload();
    await expect(box(0)).toContainText("Not tested yet");
    await page.getByRole("button", { name: "Test YouTube" }).click();
    await expect(box(0)).toContainText("Working, checked just now");
    post.says = { ok: null, error: null };
    await page.getByRole("button", { name: "Test Instagram" }).click();
    await expect(box(1)).toContainText("No answer from Instagram, try again");
    await expect(box(1)).toContainText("Connected");
    await shot("working");
    await uncovered(page, "accounts");
    post.says = { ok: false, error: "Instagram no longer allows posting for this login." };
    await page.getByRole("button", { name: "Test Instagram" }).click();
    await expect(box(1)).toContainText("Login stopped working, connect again");
    await expect(box(1)).toContainText("no longer allows posting");
    await expect(page.getByRole("link", { name: "Reconnect Instagram" })).toHaveAttribute("href", "/auth/instagram/login");
    await shot("lost");
  });

/** 60 reels in four games, one put up each day. The friend has rated every fifth; the others' average is higher the older a reel is. */
const PLAYED = ["Valorant", "GTA 5", "R.E.P.O.", "Deadlock"];
const DAY = 86400;
const sixty = (rated: (i: number) => boolean) =>
  Array.from({ length: 60 }, (_, i) =>
    reel(i + 1, i === 13 ? "Café robbery goes wrong" : i === 8 ? HINDI : `Reel number ${i + 1}`, { game: PLAYED[i % 4], versions: [ownVer(1, { released_at: NOW - (60 - i) * DAY, verdict: "approved", ratings: [rating("bela", 10 - Math.floor(i / 7), "x"), ...(rated(i) ? [rating("asha", 5, "ok")] : [])] })] }),
  );
for (const [width, height] of [[360, 740], [768, 1024], [1440, 900]] as const)
  test.describe(`search and sort ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });
    const search = (page: Page) => page.getByRole("searchbox");
    const unfold = async (page: Page) => {
      const fold = page.getByRole("button", { name: /^Filter and sort/ });
      if (width < 640) await fold.click();
      else await expect(fold).toBeHidden();
    };
    const pick = (page: Page, what: string, label: string) => page.getByRole("combobox", { name: what }).selectOption({ label });
    const shot = async (page: Page, name: string, whole = true) => {
      await sound(page, name);
      if (whole) await axe(page);
      await page.evaluate(() => scrollTo(0, 0));
      if (test.info().project.name === "chromium") await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
    };

    test("a friend's list", async ({ page, hub }) => {
      hub.reels = sixty((i) => i % 5 === 0);
      const row = hub.row.bind(hub);
      hub.row = (r) => ({ ...row(r), released_at: (r.versions[0] as OwnVer).released_at });
      await open(page, hub, "#/list");
      const cards = page.locator(".rr-card");
      const titles = () => cards.locator("h2").allTextContents();
      await expect(cards).toHaveCount(60);
      await expect(cards.first(), "today's order: to rate first").toContainText("Reel number 2");
      await expect(cards.first()).toContainText("Added");
      if (width >= 768) {
        const [a, b] = [(await page.locator(".rr-find").boundingBox())!, (await page.locator(".rr-knobs").boundingBox())!];
        expect([a.y, a.height], "one row").toEqual([b.y, b.height]);
      }
      await shot(page, "finder-list");

      await page.keyboard.press("/");
      await expect(search(page)).toBeFocused();
      await page.keyboard.type("GOES cafe gta");
      await expect(cards).toHaveCount(1);
      await expect(page.getByRole("status")).toHaveText("1 of 60");
      await page.keyboard.press("Escape");
      await expect(cards).toHaveCount(60);
      await page.keyboard.type("repo");
      await expect(cards).toHaveCount(15);
      await page.getByRole("button", { name: "Clear the search" }).click();
      await expect(search(page)).toBeFocused();
      await expect(search(page)).toHaveValue("");

      await unfold(page);
      await expect(page.getByRole("combobox", { name: "Game" }).locator("option")).toHaveText(["All games", "Deadlock (15)", "GTA 5 (15)", "R.E.P.O. (15)", "Valorant (15)"]);
      await pick(page, "Sort by", "Oldest");
      expect((await titles())[0]).toBe("Reel number 1");
      await pick(page, "Sort by", "Best average");
      const byAverage = await titles();
      expect(byAverage.slice(0, 2), "7.5 both, the newer first").toEqual(["Reel number 6", "Reel number 1"]);
      expect(byAverage.slice(12, 15), "not rated: only by date, the newest first").toEqual(["Reel number 60", "Reel number 59", "Reel number 58"]);
      await expect(cards.nth(0)).toContainText("Average");
      await expect(cards.nth(12)).not.toContainText("Average");

      await pick(page, "Game", "Valorant (15)");
      await page.getByRole("group", { name: "Show" }).getByRole("button", { name: /^Rated/ }).click();
      await expect(cards).toHaveCount(3);
      await expect(page.getByRole("status")).toHaveText("3 of 60");
      await shot(page, "finder-list-filtered");
      await uncovered(page, "finder");
      await cards.first().click();
      await expect(page.locator("video")).toBeVisible();
      await page.goBack();
      await expect(cards, "kept on the way back").toHaveCount(3);
      await expect(page.getByRole("combobox", { name: "Sort by", includeHidden: true })).toHaveValue("average");
      await search(page).fill("nothing like it");
      await expect(page.getByText("No reel matches")).toBeVisible();
      await shot(page, "finder-list-none");
      await page.getByRole("button", { name: "Show all 60" }).click();
      await expect(cards).toHaveCount(60);
      await expect(page.getByRole("search")).toBeFocused();
    });

    test("the owner's reels, titles, schedule and posts", async ({ page, post }) => {
      post.reels = sixty(() => false);
      post.toPost = Array.from({ length: 24 }, (_, i) => lacks(toPost(i + 1, i % 6 === 5 ? "" : `Posting title ${i + 1}`, { name: `Reel number ${i + 1}`, game: PLAYED[i % 4] })));
      await open(page, post, "#/home/reels");
      const rows = page.locator(".rr-row");
      await expect(rows).toHaveCount(60);
      await shot(page, "finder-home");
      await search(page).fill("title 12 posting");
      await expect(rows, "12 has no title").toHaveCount(0);
      await search(page).fill("posting title 11");
      await expect(rows).toHaveText([/Reel number 11/]);
      await search(page).fill("number 3");
      await expect(rows).toHaveCount(15);
      await page.getByRole("tab", { name: /^To do/ }).click();
      await page.getByRole("tab", { name: /^Reels/ }).click();
      await expect(rows).toHaveCount(15);
      await rows.first().click();
      await expect(page.locator("video")).toBeVisible();
      await page.goBack();
      await expect(rows).toHaveCount(15);

      await open(page, post, "#/posting/titles");
      const boxes = page.getByRole("textbox", { name: "Title" });
      await expect(boxes).toHaveCount(24);
      await shot(page, "finder-titles");
      await search(page).fill("posting title 1");
      await expect(boxes).toHaveCount(10);
      const third = boxes.nth(2);
      const id = (await third.getAttribute("id"))!;
      const at = await third.evaluate((e) => e.getBoundingClientRect().top + scrollY);
      await third.fill("Something else");
      await expect(boxes).toHaveCount(10);
      await page.getByRole("button", { name: "Save title" }).click();
      await expect.poll(() => post.sent.filter((s) => s.startsWith("PATCH")).length).toBe(1);
      await expect(boxes).toHaveCount(10);
      await expect(third).toHaveAttribute("id", id);
      expect(Math.abs((await page.locator(`#${id}`).evaluate((e) => e.getBoundingClientRect().top + scrollY)) - at)).toBeLessThanOrEqual(1);

      await page.getByRole("tab", { name: "Schedule" }).click();
      const slots = page.locator(".rr-slot");
      await expect(slots).toHaveCount(8);
      await shot(page, "finder-schedule");
      await pick(page, "Game", "R.E.P.O. (6)");
      await expect(slots).toHaveCount(6);
      await expect(page.getByRole("combobox")).toHaveCount(1);
      await expect(slots.first()).toContainText("Posting title 3");
      await page.getByRole("tab", { name: "Posted" }).click();
      const posts = page.locator(".rr-post");
      await expect(posts).toHaveCount(3);
      await expect(posts.first(), "what needs a word first").toContainText("Old idea, new life");
      await unfold(page);
      await pick(page, "Sort by", "Oldest");
      await expect(posts.first()).toContainText("A reel that was taken down");
      await shot(page, "finder-posted");
      await page.getByRole("tab", { name: "Titles" }).click();
      await expect(search(page)).toHaveValue("posting title 1");
    });
  });

test("posting: a backend without it shows nothing of it, and one that does not answer says so", async ({ page, own, post }) => {
  await open(page, own, "#/posting");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("2 to review");
  await expect(page.getByRole("link", { name: "Posting" })).toHaveCount(0);
  await open(page, own, "#/r/vod_1/posting");
  await expect(page.getByRole("tab", { name: "My review" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab")).toHaveCount(3);

  await page.route("**/api/reels/posting", (r) => r.fulfill({ status: 502, body: "" }));
  await open(page, post, "#/posting");
  await expect(page.getByRole("heading", { name: "No answer" })).toBeVisible();
  await page.unroute("**/api/reels/posting");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Posting is paused");
});

test("posting: a thumbnail cut from one version is never saved for the next", async ({ page, post }) => {
  const newest = (version: number) => Object.assign(post.toPost[0], { version });
  newest(2);
  await open(page, post, "#/r/vod_1/v2/posting");
  await page.getByLabel("Or type a time").fill("0:12");
  await page.getByRole("button", { name: "Show it" }).click();
  await expect(page.getByRole("button", { name: "Save thumbnail" })).toBeVisible();
  newest(3); // the next version arrives, and the page reads it when it is looked at again
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByRole("link", { name: "Pick its thumbnail" }).click();
  await expect(page).toHaveURL(/vod_1\/v3\/posting$/);
  await expect(page.getByRole("button", { name: "Use this moment as thumbnail" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save thumbnail" })).toHaveCount(0);
  expect(post.jpeg).toBeNull();
});

test("posting: numbers that do not come say so, and come with Try again", async ({ page, post }) => {
  await page.route("**/api/reels/posting/statistics", (r) => r.fulfill({ status: 502, body: "" }));
  await open(page, post, "#/r/vod_5/posting");
  await expect(page.getByText("The site did not answer with the numbers.")).toBeVisible();
  await expect(page.getByText("Loading the numbers")).toHaveCount(0);
  await sound(page, "reel-stats-no-answer");
  await page.unroute("**/api/reels/posting/statistics");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("region", { name: "YouTube statistics" })).toContainText("18,342");
  await expect(page.getByText("The site did not answer with the numbers.")).toHaveCount(0);
});

test("posting: a friend who has the address lands on the next reel", async ({ page, hub }) => {
  await open(page, hub, "#/posting");
  await expect(page).toHaveURL(/#\/r\/vod_1$/);
  await expect(page.getByRole("link", { name: "Posting" })).toHaveCount(0);
});

test.describe("posting by touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test("a tap on the curve plays from there", async ({ page, post }) => {
    await open(page, post, "#/r/vod_5/posting");
    const plot = page.locator(".rr-curve-plot");
    await plot.scrollIntoViewIfNeeded();
    const { width } = (await plot.boundingBox())!;
    await plot.tap({ position: { x: width * 0.5, y: 80 } });
    await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(14.5);
    await expect(page.locator("video")).toBeInViewport({ ratio: 0.5 });
  });
});

test("other pages keep their look and never ask for this page's fonts", async ({ page, hub }) => {
  const asked: string[] = [];
  page.on("request", (r) => asked.push(r.url()));
  await page.goto(hub.origin + "/");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(11, 11, 11)");
  expect(asked.filter((u) => /Space\+Grotesk|JetBrains/.test(u))).toEqual([]);
});
