"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

/** The page API of /reels (stream-backend docs/REELS.md). Times are Unix seconds. */
export type Note = { start_s: number; text: string };
export type Rating = { name: string; owner: boolean; score: number; reason: string; would_share: boolean; notes: Note[]; updated_at: number };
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
};
export type Reel = { key: string; title: string; type: string; open: boolean; versions: Version[] };
export type ReelRow = {
  key: string;
  title: string;
  type: string;
  open: boolean;
  version: number;
  duration_s: number;
  what_changed: string;
  rated: number;
  total: number;
  average: number | null;
  my_score: number | null;
  status: "to_do" | "new_version" | "done";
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

export type Route = { view: "next" | "list" | "overview" } | { view: "reel"; key: string };

export function parseHash(hash: string): Route {
  const reel = hash.match(/^#\/r\/([\w-]+)$/);
  if (reel) return { view: "reel", key: reel[1] };
  if (hash === "#/list") return { view: "list" };
  if (hash === "#/overview") return { view: "overview" };
  return { view: "next" };
}
export const reelHash = (key: string) => `#/r/${key}`;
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

type ApiError = Error & { status?: number; kind?: string };

/** An error without a status means no answer: offline, a timeout, or something that is not the backend. */
export async function reelsApi<T>(path: string, body?: unknown): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 20_000);
  try {
    const r = await fetch(`/api/reels${path}`, {
      signal: stop.signal,
      ...(body !== undefined && { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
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
    return Object.keys(localStorage).some((k) => k.startsWith(PREFIX));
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

const RETRY_MS = 15_000;
const without = <T,>(o: Record<string, T>, id: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== id));

/** Everything /reels knows: who is here, the reels, the open one, and the ratings written but not yet sent. */
export function useReels(openKey: string | null) {
  const [me, setMe] = useState<Me | null>(null);
  const [reels, setReels] = useState<ReelRow[] | null>(null);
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
          (rows) => rows?.map((r) => (r.key === key && r.version === version ? { ...r, status: "done", my_score: saved.mine?.score ?? null, rated: saved.rated, total: saved.total } : r)) ?? rows,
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
    try {
      const now = await checkMe();
      setUnreachable(false);
      if (now.state !== "reviewer" && now.state !== "admin") return;
    } catch {
      return setUnreachable(true);
    }
    flush();
    await Promise.all([loadList(), openKey ? loadReel(openKey) : null]);
  }, [checkMe, flush, loadList, loadReel, openKey]);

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

  return { me, reels, details, unreachable, ended, drafts, sending, errors, setDraft, send, carry, refresh };
}
export type ReelsHub = ReturnType<typeof useReels>;
