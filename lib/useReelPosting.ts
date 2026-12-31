"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sayError } from "@/lib/useReelOwner";
import { OWNER_PREFIX, reelsApi, type ApiError, type ReelsHub } from "@/lib/useReels";

/** The posting routes of /reels (stream-backend docs/REELS.md, "Auto-posting"), admin only. Times are Unix seconds. */
export type Platform = "youtube" | "instagram";
export const PLATFORMS: Record<Platform, string> = { youtube: "YouTube", instagram: "Instagram" };
export const PLATFORM_IDS = ["youtube", "instagram"] as const;
export type Cover = { s: number; x: number; by: "antigravity" | "owner"; url: string };
export type Missing = "release" | "approval" | "title" | "cover" | "file" | "comments" | "held";
export type PostingReel = {
  key: string;
  /** What the pipeline calls the reel; `title` is what it is posted with, "" while there is none. */
  name: string;
  title: string;
  /** The two `title` comes from: the owner's own, else the suggestion. An older backend sends neither, and there every title is the owner's. */
  own_title?: string;
  suggested_title?: string;
  game: string;
  version: number;
  duration_s: number;
  created_at?: number;
  ai_made: boolean;
  held: boolean;
  cover: Cover | null;
  file: { size: number; received: number; done: boolean } | null;
  good_to_go: boolean;
  missing: Missing[];
  ready: boolean;
};
export type Slot = { at: number; key: string | null; title: string | null; game: string | null; youtube_title: string | null };
export type Texts = { description: string; hashtags: Record<string, string[]>; default_hashtags: string[] };
export type ReportRow = Record<string, number | string | null>;
/** What a platform said at one age. A value it did not give is null, never 0; YouTube's reports are lists of rows. */
export type Values = Record<string, number | null | ReportRow[]>;
export type Snapshot = { age_h: number; taken_at: number | null; values: Values };
export type PlatformPost = {
  state: "running" | "done" | "failed" | "unsure";
  version: number;
  url: string | null;
  posted_at: number | null;
  error: string | null;
  warning: string | null;
  title: string;
  hashtags: string[];
  cover: Cover | null;
  snapshots?: Snapshot[];
};
export type Shot = { id: string; platform: Platform; url: string; read_from_screenshot: Record<string, unknown> | null };
export type Post = { id: number; key: string; name: string; game: string; slot_at: number; platforms: Partial<Record<Platform, PlatformPost>>; screenshots?: Shot[] };
/** What the platform said about the login at `checked_at` (null: never asked). `ok` null: it gave no answer, which is not a lost login. An older backend sends neither. */
export type Account = { connected: boolean; name: string | null; ok?: boolean | null; checked_at?: number | null };
export type Check = { ok: boolean | null; name: string | null; checked_at: number; error: string | null };
export type Posting = {
  enabled: boolean;
  connected: boolean;
  left: number;
  titled: number;
  accounts: Record<Platform, Account>;
  schedule: Slot[];
  texts: Texts;
  reels: PostingReel[];
  posts: Post[];
};

export const TITLE_MAX = 100;
export const TAGS_MAX = 15;
export const SHOTS_MAX = 8;

/** Why a title cannot be saved, or null. The backend has the last word; this only says it sooner. */
export function titleProblem(title: string): string | null {
  const t = title.trim();
  if (t.length > TITLE_MAX) return `Too long by ${t.length - TITLE_MAX}.`;
  return /[<>]/.test(t) ? "YouTube takes no < or >." : null;
}
export type Origin = "suggested" | "own" | "none";
export const originOf = (r: PostingReel): Origin => (!r.title ? "none" : r.own_title === "" ? "suggested" : "own");
/** "#a, b #a" as a list: no #, no repeats. */
export const parseTags = (text: string) => {
  const seen = new Set<string>();
  return text.split(/[\s,#]+/).filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
};

/** The post still needs the owner's word on a platform: it failed, or nobody knows. */
export const needsOwner = (p: Post) => PLATFORM_IDS.some((x) => p.platforms[x]?.state === "failed" || p.platforms[x]?.state === "unsure");

const IST = "Asia/Kolkata";
const dateIn = (at: number) => new Date(at * 1000).toLocaleDateString("en-CA", { timeZone: IST });
/** The slots are India time, wherever this page is open. */
export const clock = (at: number) => new Date(at * 1000).toLocaleTimeString("en-GB", { timeZone: IST, hour: "2-digit", minute: "2-digit" });
export function dayName(at: number, now = Date.now() / 1000): string {
  if (dateIn(at) === dateIn(now)) return "Today";
  if (dateIn(at) === dateIn(now + 86400)) return "Tomorrow";
  return new Date(at * 1000).toLocaleDateString("en-GB", { timeZone: IST, weekday: "short", day: "numeric", month: "short" });
}

/** What is typed but not saved, kept on this device: titles by reel, and the texts as they stand in the form. */
export type TextsDraft = { description: string; hashtags: Record<string, string>; default_hashtags: string };
type Drafts = { titles: Record<string, string>; texts: TextsDraft | null };
const NONE: Drafts = { titles: {}, texts: null };
const draftKey = (username: string) => `${OWNER_PREFIX}${username}.posting`; // under this prefix the signed-out screen counts it as saved text
function readDrafts(username: string): Drafts {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(username)) ?? "null");
    return d?.titles ? { ...NONE, ...d } : NONE;
  } catch {
    return NONE;
  }
}

const RUNNING_MS = 15_000;
const without = (all: Record<string, string>, key: string) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key));

/** Everything about posting. `data` is "old" on a backend without it, and then nothing of it is shown. `place` changes when a posting screen opens. */
export function useReelPosting(hub: ReelsHub, active: boolean, place: string) {
  const { refresh, ended } = hub;
  const username = active ? (hub.me?.username ?? null) : null;
  const [data, setData] = useState<Posting | "old" | null>(null);
  const [stats, setStats] = useState<Post[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [statsFailed, setStatsFailed] = useState(false);
  const [drafts, setDrafts] = useState<Drafts>(NONE);
  const [titleState, setTitleState] = useState<Record<string, { saving?: true; saved?: true; error?: string; back?: true }>>({});
  const onlyHere = useRef(false); // the last write found no room: memory is the only copy
  const [unstored, setUnstored] = useState(false); // the same, for the screen
  const owns = useRef<string | null>(null); // whose drafts are in memory
  const draftsRef = useRef<Drafts>(NONE); // the truth for async work; the state is what is drawn
  const asks = useRef(0);
  const statsAsks = useRef(0);
  const saving = useRef(new Set<string>());

  /** The status of a refusal; one about who is here asks that again. */
  const refused = useCallback(
    (e: unknown) => {
      const { status } = e as ApiError;
      if (status === 401 || status === 403) void refresh();
      return status;
    },
    [refresh],
  );

  /** Only the newest question counts, so an answer from before a save never puts the old words back. */
  const load = useCallback(async () => {
    const n = ++asks.current;
    try {
      const got = await reelsApi<Posting>("/posting");
      if (n !== asks.current) return;
      setData(Array.isArray(got.reels) && got.texts ? got : "old");
      setFailed(false);
    } catch (e) {
      const status = refused(e);
      if (n !== asks.current) return;
      if (status && status < 500 && status !== 401 && status !== 403) setData((d) => d ?? "old");
      else setFailed(true);
    }
  }, [refused]);

  const loadStats = useCallback(async () => {
    const n = ++statsAsks.current;
    try {
      const { posts } = await reelsApi<{ posts: Post[] }>("/posting/statistics");
      if (n !== statsAsks.current) return;
      setStats(posts);
      setStatsFailed(false);
    } catch (e) {
      refused(e);
      if (n === statsAsks.current) setStatsFailed(true);
    }
  }, [refused]);

  useEffect(() => {
    if (!username || ended) return;
    void Promise.resolve().then(load);
    const again = () => void (document.visibilityState === "visible" && load());
    document.addEventListener("visibilitychange", again);
    window.addEventListener("online", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("online", again);
    };
  }, [username, ended, load, place]);

  useEffect(() => {
    if (!statsFailed || !username || ended) return;
    const again = () => void (document.visibilityState === "visible" && loadStats());
    document.addEventListener("visibilitychange", again);
    window.addEventListener("online", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("online", again);
    };
  }, [statsFailed, username, ended, loadStats]);

  const running = !ended && data !== null && data !== "old" && data.posts.some((p) => PLATFORM_IDS.some((x) => p.platforms[x]?.state === "running"));
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void (document.visibilityState === "visible" && load()), RUNNING_MS);
    return () => clearInterval(t);
  }, [running, load]);

  useEffect(() => {
    if (!username) return;
    // With no room in storage, memory is the only copy: signing in again must not lose it.
    if (owns.current !== username) onlyHere.current = false;
    owns.current = username;
    if (!onlyHere.current) draftsRef.current = readDrafts(username);
    void Promise.resolve().then(() => {
      setDrafts(draftsRef.current);
      setUnstored(onlyHere.current);
    });
    const follow = (e: StorageEvent) => {
      if ((e.key !== null && e.key !== draftKey(username)) || onlyHere.current) return;
      draftsRef.current = readDrafts(username);
      setDrafts(draftsRef.current);
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, [username]);
  useEffect(() => {
    if (!unstored) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unstored]);
  /** Changes what is stored now, not what this tab last saw, so another tab's words are never dropped. */
  const keep = (how: (d: Drafts) => Drafts) => {
    const d = how(onlyHere.current ? draftsRef.current : readDrafts(username!));
    draftsRef.current = d;
    setDrafts(d);
    try {
      if (d.texts || Object.keys(d.titles).length) localStorage.setItem(draftKey(username!), JSON.stringify(d));
      else localStorage.removeItem(draftKey(username!));
      onlyHere.current = false;
    } catch {
      onlyHere.current = true; // no storage: in memory for this page
    }
    setUnstored(onlyHere.current);
  };

  /** One change: its answer goes on screen at once, then everything is read again, since the schedule follows from it. */
  const change = async <T>(ask: Promise<T>, put: (d: Posting, got: T) => Posting): Promise<T> => {
    try {
      const got = await ask;
      setData((d) => (d && d !== "old" ? put(d, got) : d));
      return got;
    } catch (e) {
      refused(e);
      throw e;
    } finally {
      void load();
    }
  };
  const patchReel = (key: string, body: Partial<Pick<PostingReel, "title" | "ai_made" | "held">>) =>
    change(reelsApi<PostingReel>(`/${key}/posting`, body, "PATCH"), (d, got) => ({ ...d, reels: d.reels.map((r) => (r.key === key ? got : r)) }));
  /** `typed`: what stands in the box unsaved. It goes once the backend has the title, unless more was typed meanwhile: that is still to be saved. */
  const putTitle = async (key: string, title: string, typed: string | undefined, back?: true): Promise<PostingReel | null> => {
    if (saving.current.has(key)) return null;
    saving.current.add(key);
    setTitleState((s) => ({ ...s, [key]: { saving: true, back } }));
    try {
      const got = await patchReel(key, { title });
      const same = draftsRef.current.titles[key] === typed;
      if (same && typed !== undefined) keep((d) => (d.titles[key] === typed ? { ...d, titles: without(d.titles, key) } : d));
      setTitleState((s) => ({ ...s, [key]: same ? { saved: true } : {} }));
      return got;
    } catch (e) {
      setTitleState((s) => ({ ...s, [key]: { error: sayError(e) } }));
      return null;
    } finally {
      saving.current.delete(key);
    }
  };
  const putPost = (id: number, how: (p: Post) => Post) => {
    setData((d) => (d && d !== "old" ? { ...d, posts: d.posts.map((p) => (p.id === id ? how(p) : p)) } : d));
    setStats((all) => all?.map((p) => (p.id === id ? how(p) : p)) ?? all);
  };
  const putShots = async (id: number, ask: Promise<{ screenshots: Shot[] }>) => {
    const { screenshots } = await change(ask, (d) => d);
    putPost(id, (p) => ({ ...p, screenshots }));
  };

  return {
    data,
    stats,
    failed,
    statsFailed,
    load,
    loadStats,
    drafts,
    /** What is typed is only on this page, since the device has no room: leaving loses it. */
    unstored,
    titleState,
    typeTitle: (key: string, title: string) => {
      setTitleState((s) => ({ ...s, [key]: {} }));
      keep((d) => ({ ...d, titles: { ...d.titles, [key]: title } }));
    },
    /** Saves the title typed for a reel; it stays on this device until the backend has it. Null when nothing was saved. */
    saveTitle: async (key: string): Promise<PostingReel | null> => {
      const typed = draftsRef.current.titles[key];
      return typed === undefined || titleProblem(typed) ? null : putTitle(key, typed.trim(), typed);
    },
    /** Back to the suggestion. When that fails, the owner's words are still in the box. */
    dropTitle: (key: string) => putTitle(key, "", draftsRef.current.titles[key], true),
    typeTexts: (texts: TextsDraft | null) => keep((d) => ({ ...d, texts })),
    saveTexts: async (texts: TextsDraft) => {
      const hashtags = Object.fromEntries(Object.entries(texts.hashtags).map(([game, tags]) => [game, parseTags(tags)]));
      await change(reelsApi<Texts>("/posting/texts", { description: texts.description.trim(), hashtags, default_hashtags: parseTags(texts.default_hashtags) }), (d, got) => ({ ...d, texts: got }));
      keep((d) => (JSON.stringify(d.texts) === JSON.stringify(texts) ? { ...d, texts: null } : d));
    },
    patchReel,
    enable: (enabled: boolean) => change(reelsApi<{ enabled: boolean }>("/posting/enabled", { enabled }), (d, got) => ({ ...d, enabled: got.enabled })),
    /** Asks the platform now whether the login works. Nothing is posted. */
    checkAccount: (id: Platform) =>
      change(reelsApi<Check>(`/posting/accounts/${id}/check`, {}, "POST"), (d, got) => ({
        ...d,
        accounts: { ...d.accounts, [id]: { ...d.accounts[id], ok: got.ok, checked_at: got.checked_at, name: got.name ?? d.accounts[id].name } },
      })),
    saveCover: async (r: PostingReel, s: number, x: number, jpeg: Blob) =>
      (
        await change(reelsApi<{ cover: Cover }>(`/${r.key}/versions/${r.version}/cover?s=${s}&x=${x}`, jpeg, "PUT"), (d, { cover }) => ({
          ...d,
          reels: d.reels.map((o) => (o.key === r.key ? { ...o, cover, missing: o.missing.filter((m) => m !== "cover") } : o)),
        }))
      ).cover,
    /** The owner's word on a post that failed or is unsure. */
    settle: async (id: number, platform: Platform, what: "posted" | "retry", url?: string) => {
      const got = await change(reelsApi<Post>(`/posts/${id}/${platform}/${what}`, url ? { url } : {}, "POST"), (d) => d);
      const now = got.platforms[platform];
      if (now) putPost(id, (p) => ({ ...p, platforms: { ...p.platforms, [platform]: { ...p.platforms[platform], ...now } } }));
    },
    addShot: (id: number, platform: Platform, picture: Blob) => putShots(id, reelsApi(`/posts/${id}/${platform}/screenshots`, picture, "POST")),
    removeShot: (id: number, shot: string) => putShots(id, reelsApi(`/posts/${id}/screenshots/${shot}`, undefined, "DELETE")),
  };
}
export type ReelPosting = ReturnType<typeof useReelPosting>;

/** One reel's post with its numbers: `posts` is fresher, the statistics know every post. */
export function postOf(p: Pick<ReelPosting, "data" | "stats">, key: string): Post | null {
  const fresh = p.data && p.data !== "old" ? p.data.posts.find((x) => x.key === key) : undefined;
  const full = p.stats?.find((x) => x.key === key);
  if (!fresh || !full) return fresh ?? full ?? null;
  const platforms = Object.fromEntries(PLATFORM_IDS.flatMap((x) => (fresh.platforms[x] ? [[x, { ...fresh.platforms[x], snapshots: full.platforms[x]?.snapshots }]] : [])));
  return { ...fresh, platforms };
}

export type Point = { ratio: number; watching: number; relative: number | null };
const number = (v: unknown) => (typeof v === "number" ? v : null);
/** YouTube's retention rows as points in time order; rows without a number are left out. */
export function curveOf(values: Values): Point[] {
  const rows = Array.isArray(values.retention) ? values.retention : [];
  return rows
    .flatMap((r) => {
      const [ratio, watching] = [number(r.elapsedVideoTimeRatio), number(r.audienceWatchRatio)];
      return ratio === null || watching === null ? [] : [{ ratio, watching, relative: number(r.relativeRetentionPerformance) }];
    })
    .sort((a, b) => a.ratio - b.ratio);
}
/** The curve in words: how many are left at the end, when fewer than half are, and where most leave at once. */
export function curveFacts(points: Point[]) {
  let drop: Point | undefined;
  let most = 0;
  for (let i = 1; i < points.length; i++) {
    const lost = points[i - 1].watching - points[i].watching;
    if (lost > most) [most, drop] = [lost, points[i - 1]];
  }
  return { end: points.at(-1), half: points.find((p) => p.watching < 0.5), drop };
}
