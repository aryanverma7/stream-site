import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { coverWindow } from "./reelCover";
import { clock, curveFacts, curveOf, dayName, parseTags, titleProblem, useReelPosting, type Posting, type PostingReel } from "./useReelPosting";
import { parseHash, postingHash, titleHash, type ReelsHub } from "./useReels";

const row = (key: string, title = "") => ({ key, title, name: key, version: 1, missing: ["title"] }) as unknown as PostingReel;
const posting = (...reels: PostingReel[]) => ({ enabled: false, texts: { description: "", hashtags: {}, default_hashtags: [] }, reels, posts: [], schedule: [] }) as unknown as Posting;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("posting helpers", () => {
  it("reads the addresses", () => {
    expect(parseHash("#/posting")).toEqual({ view: "posting", tab: "schedule" });
    expect(parseHash("#/posting/titles")).toEqual({ view: "posting", tab: "titles" });
    expect(parseHash(titleHash("a_1-x"))).toEqual({ view: "posting", tab: "titles", key: "a_1-x" });
    expect(parseHash("#/posting/nope")).toEqual({ view: "next" });
    expect(parseHash(postingHash("a_1", 2))).toEqual({ view: "reel", key: "a_1", version: 2, posting: true });
  });
  it("says what a platform would refuse in a title", () => {
    expect(titleProblem("x".repeat(100) + "  ")).toBeNull();
    expect(titleProblem("x".repeat(103))).toBe("Too long by 3.");
    expect(titleProblem("a < b")).toMatch(/no < or >/);
  });
  it("reads hashtags however they are typed", () => {
    expect(parseTags("#Valorant, clips  #valorant#fps\n")).toEqual(["Valorant", "clips", "fps"]);
  });
  it("tells slots in India time", () => {
    const at = Date.UTC(2026, 11, 30, 19, 0) / 1000; // 00:30 on the 31st there
    expect(clock(at)).toBe("00:30");
    expect(dayName(at, at - 3600)).toBe("Tomorrow");
    expect(dayName(at, at + 60)).toBe("Today");
  });
  it("puts the 9:16 window on the picture, and never outside it", () => {
    expect(coverWindow(1080, 1350, 0.5)).toEqual({ sx: 160.3125, sy: 0, sw: 759.375, sh: 1350 });
    expect(coverWindow(1080, 1350, 1).sx + 759.375).toBe(1080);
    expect(coverWindow(1080, 1920, 1)).toEqual({ sx: 0, sy: 0, sw: 1080, sh: 1920 });
    expect(coverWindow(900, 2000, 1)).toEqual({ sx: 0, sy: 200, sw: 900, sh: 1600 });
  });
  it("puts the retention curve in words, and leaves out rows without a number", () => {
    const rows = [
      [0.5, 0.45],
      [0.01, 1.2],
      [0.25, 0.7],
      [0.75, null],
      [1, 0.4],
    ].map(([elapsedVideoTimeRatio, audienceWatchRatio]) => ({ elapsedVideoTimeRatio, audienceWatchRatio }));
    const points = curveOf({ retention: rows as never });
    expect(points.map((p) => p.ratio)).toEqual([0.01, 0.25, 0.5, 1]);
    const { end, half, drop } = curveFacts(points);
    expect([end?.watching, half?.ratio, drop?.ratio]).toEqual([0.4, 0.5, 0.01]);
    expect(curveOf({ retention: null })).toEqual([]);
  });
});

describe("useReelPosting", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  const hub = { me: { state: "admin", username: "aryan" }, ended: false, refresh: vi.fn() } as unknown as ReelsHub;
  const start = (answer: (url: string, init?: RequestInit) => Promise<Response>) => {
    vi.stubGlobal("fetch", vi.fn(answer));
    return renderHook(() => useReelPosting(hub, true, "")).result;
  };

  it("knows a backend without the routes from one that does not answer", async () => {
    const old = start(async () => json({ error: "No such reel." }, 404));
    await waitFor(() => expect(old.current.data).toBe("old"));
    const down = start(async () => json({ error: "x" }, 502));
    await waitFor(() => expect(down.current.failed).toBe(true));
    expect(down.current.data).toBeNull();
  });

  it("asks a platform about its login, and keeps the name when it gave none", async () => {
    let account = { connected: true, name: "DualBladeX", ok: null as boolean | null, checked_at: null as number | null };
    const hook = start(async (url, init) => {
      if (init?.method !== "POST") return json({ ...posting(), accounts: { youtube: account, instagram: account } });
      expect(url).toBe("/api/reels/posting/accounts/youtube/check");
      account = { ...account, ok: false, checked_at: 5 };
      return json({ ok: false, name: null, checked_at: 5, error: "Google says no." });
    });
    await waitFor(() => expect(hook.current.data).not.toBeNull());
    await act(async () => expect((await hook.current.checkAccount("youtube")).error).toBe("Google says no."));
    const { accounts } = hook.current.data as Posting;
    expect(accounts.youtube).toEqual({ connected: true, name: "DualBladeX", ok: false, checked_at: 5 });
  });

  it("keeps a title on the device until it is saved, and an answer from before never puts the old one back", async () => {
    let saved = "";
    let late: (r: Response) => void = () => {};
    let gets = 0;
    let fail = true;
    const hook = start(async (_url, init) => {
      if (init?.method === "PATCH") {
        if (fail) throw new TypeError("offline");
        saved = JSON.parse(String(init.body)).title;
        return json(row("a_1", saved));
      }
      if (++gets === 3) return new Promise((r) => (late = r));
      return json(posting(row("a_1", saved)));
    });
    await waitFor(() => expect(hook.current.data).not.toBeNull());
    act(() => hook.current.typeTitle("a_1", " He never saw it "));
    await act(async () => void (await hook.current.saveTitle("a_1"))); // no answer; reads again (2)
    expect(hook.current.titleState.a_1.error).toBeTruthy();
    expect(localStorage.getItem("reels.owner.aryan.posting")).toContain("He never saw it");
    act(() => void hook.current.load()); // 3: asked before the save, answered after it
    fail = false;
    await act(async () => void (await hook.current.saveTitle("a_1")));
    await act(async () => late(json(posting(row("a_1", "")))));
    expect((hook.current.data as Posting).reels[0].title).toBe("He never saw it");
    expect(hook.current.drafts.titles).toEqual({});
    expect(localStorage.getItem("reels.owner.aryan.posting")).toBeNull();
  });

  it("goes back to the suggestion by saving nothing, and loses no words when that fails", async () => {
    const reel = (own: string) => ({ ...row("a_1", own || "Funny"), own_title: own, suggested_title: "Funny" });
    let own = "Mine";
    let fail = true;
    const sent: string[] = [];
    const hook = start(async (_url, init) => {
      if (init?.method !== "PATCH") return json(posting(reel(own)));
      sent.push(String(init.body));
      if (fail) return json({ error: "Try later." }, 500);
      own = JSON.parse(String(init.body)).title;
      return json(reel(own));
    });
    await waitFor(() => expect(hook.current.data).not.toBeNull());
    act(() => hook.current.typeTitle("a_1", "Mine, longer"));
    await act(async () => void (await hook.current.dropTitle("a_1")));
    expect(hook.current.titleState.a_1).toEqual({ error: "Try later." });
    expect(hook.current.drafts.titles).toEqual({ a_1: "Mine, longer" });
    fail = false;
    await act(async () => void (await hook.current.dropTitle("a_1")));
    expect(sent).toEqual(['{"title":""}', '{"title":""}']);
    expect(hook.current.drafts.titles).toEqual({});
    expect((hook.current.data as Posting).reels[0]).toMatchObject({ title: "Funny", own_title: "" });
  });

  it("keeps what another tab typed, and shows it", async () => {
    const answer = async (_url: string, init?: RequestInit) => json(init?.method === "PATCH" ? row("b_1", "Two") : posting(row("a_1")));
    const a = start(answer);
    const b = start(answer);
    await waitFor(() => expect(a.current.data && b.current.data).toBeTruthy());
    act(() => a.current.typeTitle("a_1", "One"));
    act(() => b.current.typeTitle("b_1", "Two"));
    const stored = () => JSON.parse(localStorage.getItem("reels.owner.aryan.posting")!).titles;
    expect(stored()).toEqual({ a_1: "One", b_1: "Two" });
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "reels.owner.aryan.posting" })));
    expect(a.current.drafts.titles).toEqual({ a_1: "One", b_1: "Two" });
    act(() => a.current.typeTitle("a_1", "One more"));
    await act(async () => void (await b.current.saveTitle("b_1"))); // saving in one tab leaves the other's words
    expect(stored()).toEqual({ a_1: "One more" });
  });

  it("says when the device has no room, and keeps the words over a new sign-in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(posting(row("a_1")))));
    const { result, rerender } = renderHook(({ on }) => useReelPosting(hub, on, ""), { initialProps: { on: true } });
    await waitFor(() => expect(result.current.data).not.toBeNull());
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    act(() => result.current.typeTitle("a_1", "Only here"));
    expect(result.current.unstored).toBe(true);
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    rerender({ on: false });
    rerender({ on: true });
    await act(async () => {});
    expect(result.current).toMatchObject({ unstored: true, drafts: { titles: { a_1: "Only here" } } });
    full.mockRestore();
    act(() => result.current.typeTitle("a_1", "Stored again"));
    expect(result.current.unstored).toBe(false);
  });

  it("says when only the statistics did not answer, and asks again when the tab is looked at", async () => {
    let down = true;
    const hook = start(async (url) => {
      if (!url.endsWith("/statistics")) return json(posting(row("a_1")));
      return down ? json({ error: "x" }, 502) : json({ posts: [{ id: 1, key: "a_1" }] });
    });
    await waitFor(() => expect(hook.current.data).not.toBeNull());
    await act(async () => void (await hook.current.loadStats()));
    expect(hook.current).toMatchObject({ statsFailed: true, failed: false, stats: null });
    await act(async () => void (await hook.current.load())); // a good answer about posting says nothing about the numbers
    expect(hook.current.statsFailed).toBe(true);
    down = false;
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(hook.current.statsFailed).toBe(false));
    expect(hook.current.stats).toHaveLength(1);
  });

  it("sends a thumbnail as the picture itself", async () => {
    const hook = start(async (_url, init) => json(init?.method === "PUT" ? { changed: true, cover: { s: 1, x: 0.5, by: "owner", url: "/x" } } : posting(row("a_1"))));
    await waitFor(() => expect(hook.current.data).not.toBeNull());
    const jpeg = new Blob(["x"], { type: "image/jpeg" });
    await act(async () => void (await hook.current.saveCover(row("a_1"), 12.4, 0.25, jpeg)));
    const [url, init] = vi.mocked(fetch).mock.calls.find(([, i]) => i?.method === "PUT")!;
    expect(url).toBe("/api/reels/a_1/versions/1/cover?s=12.4&x=0.25");
    expect(init).toMatchObject({ body: jpeg, headers: { "Content-Type": "image/jpeg" } });
  });
});
