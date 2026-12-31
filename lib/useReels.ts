"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

/** The page API of /reels (stream-backend docs/REELS.md). Times are Unix seconds. */
export type Note = { start_s: number; text: string };
export type Rating = { name: string; owner: boolean; score: number; reason: string; /** Only an owner's may be null: not said. */ would_share: boolean | null; notes: Note[]; updated_at: number };
/** The owner's remark on one version. `done_in`: the version the pipeline says it is fixed in, null while open. */
export type OwnerComment = { id: number; version: number; start_s: number | null; text: string; reply: string | null; done_in: number | null };
export type Verdict = "none" | "changes" | "approved";
export type Version = {
  version: number;
  duration_s: number;
  what_changed: string;
  uploaded_at: number;
  video_url: string;
  rated: number;
  total: number;
  mine: Rating | null;
  /** False until the caller has rated this version; `ratings` and `average` are null until then. */
  revealed: boolean;
  average: number | null;
  ratings: Rating[] | null;
  /** The next three only for the admin, and only from a backend that has the testing stage. */
  released_at?: number | null;
  verdict?: Verdict;
  owner_comments?: OwnerComment[];
};
export type Reel = { key: string; title: string; type: string; /** "" when unknown; an older backend leaves it out. */ game?: string; open: boolean; versions: Version[]; reviewers?: string[] };
export type Stage = "testing" | "changes" | "approved" | "with_friends" | "closed";
export type NewRating = { key: string; title: string; version: number; name: string; score: number; updated_at: number };
export type Waiting = { key: string; title: string; version: number; uploaded_at: number };
export type HomeRow = {
  key: string;
  title: string;
  type: string;
  game?: string;
  version: number;
  uploaded_at: number;
  /** No backend sends it yet; with it the list can be sorted by length. */
  duration_s?: number;
  stage: Stage;
  my_score: number | null;
  open_comments: number;
  /** About the newest version friends can see, which may be older than `version`. */
  friends: { version: number; average: number | null; rated: number; total: number; votes: { name: string; score: number }[]; not_rated: string[] } | null;
};
export type Person = { name: string; listed: boolean; given: number; average: number | null; to_rate: number };
export type Home = { waiting_review: Waiting[]; approved_not_shown: Waiting[]; new_ratings: NewRating[]; seen_up_to: number | null; reels: HomeRow[]; people: Person[] };
export type ReelRow = {
  key: string;
  title: string;
  type: string;
  game?: string;
  open: boolean;
  version: number;
  duration_s: number;
  what_changed: string;
  rated: number;
  total: number;
  average: number | null;
  my_score: number | null;
  status: "to_do" | "new_version" | "done";
  /** When this version was shown to the friends. An older backend leaves it out; null (the admin only) is not shown yet. */
  released_at?: number | null;
};
export type Me = { state: "signed_out" | "not_listed" | "reviewer" | "admin"; username: string | null };

/** A rating being written: kept in localStorage per person and version until the backend has it. */
export type Draft = {
  score: number | null;
  reason: string;
  would_share: boolean | null;
  notes: Note[];
  /** Send was pressed: keep trying until the backend answers. */
  queued?: boolean;
  /** Written about this older version and moved to the newer one. */
  from?: number;
};
export const EMPTY: Draft = { score: null, reason: "", would_share: null, notes: [] };

const GAMES: Record<string, string> = { valorant: "Valorant", gta_6: "GTA 6", deadlock: "Deadlock" };
export const gameName = (game = "") => GAMES[game] ?? game.replaceAll("_", " ").trim();

export type HomeTab = "todo" | "reels" | "friends";
export type PostingTab = "schedule" | "titles" | "texts" | "posted";
export type ReelTab = "review" | "friends" | "posting";
export type Route =
  | { view: "next" | "list" | "overview" }
  | { view: "home"; tab: HomeTab }
  | { view: "posting"; tab: PostingTab; key?: string }
  | { view: "reel"; key: string; version?: number; vs?: number; friends?: true; posting?: true };

export function parseHash(hash: string): Route {
  const reel = hash.match(/^#\/r\/([\w-]+)(?:\/v(\d+)(?:-v(\d+))?)?(?:\/(friends|posting))?$/);
  if (reel) return { view: "reel", key: reel[1], ...(reel[2] && { version: Number(reel[2]) }), ...(reel[3] && { vs: Number(reel[3]) }), ...(reel[4] && { [reel[4]]: true }) };
  const title = hash.match(/^#\/posting\/titles\/([\w-]+)$/);
  if (title) return { view: "posting", tab: "titles", key: title[1] };
  const posting = hash.match(/^#\/posting(?:\/(titles|texts|posted))?$/);
  if (posting) return { view: "posting", tab: (posting[1] as PostingTab | undefined) ?? "schedule" };
  if (hash === "#/home/reels") return { view: "home", tab: "reels" };
  if (hash === "#/home/friends") return { view: "home", tab: "friends" };
  if (hash === "#/home") return { view: "home", tab: "todo" };
  if (hash === "#/list") return { view: "list" };
  if (hash === "#/overview") return { view: "overview" };
  return { view: "next" };
}
/** One reel; for the owner also one version of it, or two side by side. */
export const reelHash = (key: string, version?: number, vs?: number) => `#/r/${key}${version ? `/v${version}` : ""}${vs ? `-v${vs}` : ""}`;
/** The owner's Friends tab of a reel. */
export const friendsHash = (key: string, version?: number) => `${reelHash(key, version)}/friends`;
/** The owner's Posting tab of a reel; once it is posted, its statistics. */
export const postingHash = (key: string, version?: number) => `${reelHash(key, version)}/posting`;
/** The box with one reel's title, among all the others. */
export const titleHash = (key: string) => `#/posting/titles/${key}`;
/** GitHub sign-in that comes back to the same place. */
export const loginHref = () => `/auth/login?next=${encodeURIComponent("/reels" + (typeof window === "undefined" ? "" : window.location.hash))}`;

const onHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
export function useReelRoute(): Route {
  const hash = useSyncExternalStore(onHash, () => window.location.hash, () => "");
  return useMemo(() => parseHash(hash), [hash]);
}

const onNet = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};
export const useOnline = () => useSyncExternalStore(onNet, () => navigator.onLine, () => true);

export type ApiError = Error & { status?: number; kind?: string };

/** An error without a status means no answer: offline, a timeout, or something that is not the backend. A picture (Blob) goes as it is. */
export async function reelsApi<T>(path: string, body?: unknown, method = body === undefined ? "GET" : "PUT"): Promise<T> {
  const stop = new AbortController();
  const picture = body instanceof Blob ? body : null;
  const timer = setTimeout(() => stop.abort(), picture ? 120_000 : 20_000);
  try {
    const r = await fetch(`/api/reels${path}`, {
      signal: stop.signal,
      method,
      ...(body !== undefined && { headers: { "Content-Type": picture?.type ?? "application/json" }, body: picture ?? JSON.stringify(body) }),
    });
    const data = await r.json().catch(() => null);
    if (r.ok && data) return data as T;
    throw Object.assign(new Error(data?.error ?? "Something went wrong. Try again."), { status: r.ok ? undefined : r.status, kind: data?.kind });
  } finally {
    clearTimeout(timer);
  }
}

export const draftId = (key: string, version: number) => `${key}.${version}`;
const PREFIX = "reels.draft.";
/** The owner's unsent comments and scores (lib/useReelOwner.ts). */
export const OWNER_PREFIX = "reels.owner.";

function readDrafts(username: string): Record<string, Draft> {
  const out: Record<string, Draft> = {};
  const start = `${PREFIX}${username}.`;
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(start)) continue;
      try {
        const d = { ...EMPTY, ...JSON.parse(localStorage.getItem(k) ?? "") };
        if (typeof d.reason === "string" && Array.isArray(d.notes)) out[k.slice(start.length)] = d;
      } catch {
        /* not one of ours: leave it */
      }
    }
  } catch {
    /* no storage here: drafts live in memory for this page */
  }
  return out;
}
/** Whether anybody's unsent text is on this device (the signed-out screen says so). */
export function hasSavedText(): boolean {
  try {
    return Object.keys(localStorage).some((k) => k.startsWith(PREFIX) || k.startsWith(OWNER_PREFIX));
  } catch {
    return false;
  }
}

/** What a draft still needs before it can be sent, in the order the form asks. */
export function missing(d: Draft): "score" | "reason" | "share" | null {
  if (d.score === null) return "score";
  if (!d.reason.trim()) return "reason";
  if (d.would_share === null) return "share";
  return null;
}
export const nextReel = (rows: ReelRow[], except?: string) => rows.find((r) => r.open && r.status !== "done" && r.key !== except);
export const leftToRate = (rows: ReelRow[]) => rows.filter((r) => r.open && r.status !== "done").length;

export const RETRY_MS = 15_000;
const without = <T,>(o: Record<string, T>, id: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== id));

/** Everything /reels knows: who is here, the reels, the open one, and the ratings written but not yet sent. */
export function useReels(openKey: string | null) {
  const [me, setMe] = useState<Me | null>(null);
  const [reels, setReels] = useState<ReelRow[] | null>(null);
  /** The owner's home; "old" when the backend has none yet, and then the admin gets the pages from before it. */
  const [home, setHome] = useState<Home | "old" | null>(null);
  const [details, setDetails] = useState<Record<string, Reel | "gone">>({});
  const [unreachable, setUnreachable] = useState(false);
  /** The session ended while the page was open: the screen stays, so nothing written is lost. */
  const [ended, setEnded] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  // The refs are the truth for async work; the state above is what is drawn.
  const meRef = useRef<Me | null>(null);
  const draftsRef = useRef<Record<string, Draft>>({});
  const inFlight = useRef(new Set<string>());

  const setDraft = useCallback((id: string, d: Draft | null) => {
    draftsRef.current = d ? { ...draftsRef.current, [id]: d } : without(draftsRef.current, id);
    setDrafts(draftsRef.current);
    setErrors((e) => (id in e ? without(e, id) : e));
    const key = `${PREFIX}${meRef.current?.username}.${id}`;
    try {
      if (d) localStorage.setItem(key, JSON.stringify(d));
      else localStorage.removeItem(key);
    } catch {
      /* no storage: in memory only */
    }
  }, []);

  const checkMe = useCallback(async (): Promise<Me> => {
    const next = await reelsApi<Me>("/me");
    const before = meRef.current;
    const inside = (m: Me | null) => m?.state === "reviewer" || m?.state === "admin";
    if (inside(before) && next.state === "signed_out") {
      setEnded(true);
      return next;
    }
    setEnded(false);
    if (next.username !== before?.username) {
      draftsRef.current = next.username ? readDrafts(next.username) : {};
      setDrafts(draftsRef.current);
      setDetails({});
      setReels(null);
      setHome(null);
    }
    meRef.current = next;
    setMe(next);
    return next;
  }, []);

  /** A failed read: a refusal asks who we are, anything else is "cannot reach". */
  const failed = useCallback(
    (e: unknown) => {
      const { status } = e as ApiError;
      if (status === 401 || status === 403) void checkMe().catch(() => setUnreachable(true));
      else setUnreachable(true);
    },
    [checkMe],
  );

  const loadReel = useCallback(
    async (key: string) => {
      try {
        const reel = await reelsApi<Reel>(`/${key}`);
        setDetails((d) => ({ ...d, [key]: reel.versions.length ? reel : "gone" }));
        setUnreachable(false);
      } catch (e) {
        if ((e as ApiError).status === 404) setDetails((d) => ({ ...d, [key]: "gone" }));
        else failed(e);
      }
    },
    [failed],
  );

  const loadList = useCallback(async () => {
    try {
      setReels((await reelsApi<{ reels: ReelRow[] }>("")).reels);
      setUnreachable(false);
    } catch (e) {
      failed(e);
    }
  }, [failed]);

  const loadHome = useCallback(async () => {
    try {
      const got = await reelsApi<Home>("/home");
      // Ratings already marked seen stay listed until the page is reloaded, so going through them one by one works.
      const id = (r: NewRating) => `${r.key} ${r.version} ${r.name}`;
      setHome((before) => {
        const fresh = new Set(got.new_ratings.map(id));
        const kept = before && before !== "old" ? before.new_ratings.filter((r) => !fresh.has(id(r))) : [];
        return { ...got, new_ratings: [...got.new_ratings, ...kept].sort((a, b) => b.updated_at - a.updated_at) };
      });
      setUnreachable(false);
    } catch (e) {
      const { status } = e as ApiError;
      if (!status || status >= 500 || status === 401 || status === 403) return failed(e);
      setHome("old");
      await loadList();
    }
  }, [failed, loadList]);

  /** Puts an answer into the reel on screen without asking for it again. */
  const patchReel = useCallback((key: string, change: (r: Reel) => Reel) => {
    setDetails((all) => {
      const reel = all[key];
      return !reel || reel === "gone" ? all : { ...all, [key]: change(reel) };
    });
  }, []);

  /** Sends one queued draft. Safe to repeat: the backend replaces the whole rating, so a retry is never a duplicate. */
  const deliver = useCallback(
    async (id: string) => {
      const d = draftsRef.current[id];
      if (!d?.queued || inFlight.current.has(id)) return;
      const dot = id.lastIndexOf(".");
      const [key, version] = [id.slice(0, dot), Number(id.slice(dot + 1))];
      inFlight.current.add(id);
      setSending((s) => ({ ...s, [id]: true }));
      try {
        const saved = await reelsApi<Version>(`/${key}/versions/${version}/rating`, {
          score: d.score,
          reason: d.reason.trim(),
          would_share: d.would_share,
          notes: d.notes.filter((n) => n.text.trim()).map((n) => ({ start_s: n.start_s, text: n.text.trim() })),
        });
        setDraft(id, null);
        setDetails((all) => {
          const reel = all[key];
          if (!reel || reel === "gone") return all;
          return { ...all, [key]: { ...reel, versions: reel.versions.map((v) => (v.version === version ? saved : v)) } };
        });
        setReels(
          (rows) => rows?.map((r) => (r.key === key && r.version === version ? { ...r, status: "done", my_score: saved.mine?.score ?? null, average: saved.average, rated: saved.rated, total: saved.total } : r)) ?? rows,
        );
        setUnreachable(false);
      } catch (e) {
        const { status, message } = e as ApiError;
        if (!status || status >= 500) return; // stays queued; the timer and the "online" event try again
        setDraft(id, { ...d, queued: false });
        if (status === 401 || status === 403) {
          const now = await checkMe().catch(() => null);
          if (now?.state !== "signed_out") setErrors((x) => ({ ...x, [id]: "That did not go through. Send it again." }));
          return;
        }
        setErrors((x) => ({ ...x, [id]: message }));
        if (status === 409 || status === 404) void Promise.all([loadReel(key), loadList()]); // closed, replaced or gone: show it
      } finally {
        inFlight.current.delete(id);
        setSending((s) => without(s, id));
      }
    },
    [checkMe, loadList, loadReel, setDraft],
  );

  const flush = useCallback(() => {
    for (const [id, d] of Object.entries(draftsRef.current)) if (d.queued) void deliver(id);
  }, [deliver]);

  const refresh = useCallback(async () => {
    let now: Me;
    try {
      now = await checkMe();
      setUnreachable(false);
      if (now.state !== "reviewer" && now.state !== "admin") return;
    } catch {
      return setUnreachable(true);
    }
    flush();
    await Promise.all([now.state === "admin" ? loadHome() : loadList(), openKey ? loadReel(openKey) : null]);
  }, [checkMe, flush, loadHome, loadList, loadReel, openKey]);

  // The first load, a reel being opened, the tab coming back, and the connection coming back.
  useEffect(() => {
    void Promise.resolve().then(refresh);
    const visible = () => document.visibilityState === "visible" && void refresh();
    const online = () => void refresh();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", online);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", online);
    };
  }, [refresh]);

  const waiting = !ended && Object.values(drafts).some((d) => d.queued);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(flush, RETRY_MS);
    return () => clearInterval(t);
  }, [waiting, flush]);

  const send = useCallback(
    (id: string) => {
      const d = draftsRef.current[id];
      if (!d) return;
      setDraft(id, { ...d, queued: true });
      void deliver(id);
    },
    [deliver, setDraft],
  );

  /** Moves text written about an older version of this reel to `version`, so a replaced reel never costs anyone their words. */
  const carry = useCallback(
    (key: string, version: number, duration: number) => {
      if (draftsRef.current[draftId(key, version)]) return;
      for (let old = version - 1; old > 0; old--) {
        const d = draftsRef.current[draftId(key, old)];
        if (!d) continue;
        setDraft(draftId(key, version), { ...d, queued: false, from: d.from ?? old, notes: d.notes.map((n) => ({ ...n, start_s: Math.min(n.start_s, duration) })) });
        setDraft(draftId(key, old), null);
        return;
      }
    },
    [setDraft],
  );

  return { me, reels, home, loadReel, patchReel, details, unreachable, ended, drafts, sending, errors, setDraft, send, carry, refresh };
}
export type ReelsHub = ReturnType<typeof useReels>;
