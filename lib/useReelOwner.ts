"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OWNER_PREFIX, RETRY_MS, reelsApi, type ApiError, type OwnerComment, type Reel, type ReelsHub, type Version } from "@/lib/useReels";

/** Something the owner wrote or picked that the backend does not have yet; one localStorage entry each. */
export type Unsent = {
  key: string;
  version: number;
  /** Save was pressed: keep trying until the backend answers. Otherwise it is still being written, or `error` says why it was refused. */
  queued: boolean;
  /** At least one try got no answer. */
  tried?: boolean;
  error?: string;
} & ({ kind: "score"; score: number } | { kind: "comment"; client_id: string; text: string; start_s: number | null } | { kind: "edit"; id: number; text: string; start_s: number | null });

export const unsentId = (u: Unsent) => (u.kind === "score" ? `score.${u.key}.${u.version}` : u.kind === "edit" ? `edit.${u.id}` : `comment.${u.client_id}`);

/** One stored entry, or null when it is not one of ours. */
function parseUnsent(id: string, raw: string | null): Unsent | null {
  try {
    const u = JSON.parse(raw ?? "") as Unsent;
    return typeof u.key === "string" && unsentId(u) === id ? u : null;
  } catch {
    return null;
  }
}

function readUnsent(username: string): Record<string, Unsent> {
  const out: Record<string, Unsent> = {};
  const start = `${OWNER_PREFIX}${username}.`;
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(start)) continue;
      const u = parseUnsent(k.slice(start.length), localStorage.getItem(k));
      if (u) out[k.slice(start.length)] = u;
    }
  } catch {
    /* no storage here: in memory for this page */
  }
  return out;
}

const byTime = (a: OwnerComment, b: OwnerComment) => (a.start_s ?? -1) - (b.start_s ?? -1) || a.id - b.id;

/** The reel with one comment added, replaced, or (null) taken away. */
export function withComment(reel: Reel, id: number, comment: OwnerComment | null): Reel {
  return {
    ...reel,
    versions: reel.versions.map((v) => {
      const rest = (v.owner_comments ?? []).filter((c) => c.id !== id);
      return { ...v, owner_comments: comment?.version === v.version ? [...rest, comment].sort(byTime) : rest };
    }),
  };
}

/**
 * The comments to show with a version: its own, and with the newest one also those of older versions that are still
 * open or were fixed in it. (The backend's `carried_comments` is the same list; worked out here so an edit shows at once.)
 */
export function commentsFor(reel: Reel, version: number): OwnerComment[] {
  const newest = reel.versions[0].version;
  return reel.versions
    .filter((v) => v.version === version || version === newest)
    .flatMap((v) => (v.owner_comments ?? []).filter((c) => v.version === version || c.done_in === null || c.done_in === newest));
}

export const sayError = (e: unknown) => ((e as ApiError).status ? (e as Error).message : "The site did not answer. Try again.");

const SETTLE_MS = 400;

/** What only the owner does on a reel. Scores and comments wait on this device until they are sent; the rest needs an answer now. */
export function useReelOwner(hub: ReelsHub, active: boolean) {
  const { patchReel, loadReel, refresh, ended } = hub;
  const username = active ? (hub.me?.username ?? null) : null;
  const [unsent, setUnsent] = useState<Record<string, Unsent>>({});
  const items = useRef<Record<string, Unsent>>({}); // the truth for async work; the state is what is drawn
  const inFlight = useRef(new Set<string>());
  const onlyHere = useRef(new Set<string>()); // what storage had no room for: this page has the only copy
  const owns = useRef<string | null>(null); // whose items these are
  const [unstored, setUnstored] = useState(false);

  const put = useCallback(
    (id: string, u: Unsent | null) => {
      const next = { ...items.current };
      if (u) next[id] = u;
      else delete next[id];
      items.current = next;
      setUnsent(next);
      try {
        if (u) localStorage.setItem(`${OWNER_PREFIX}${username}.${id}`, JSON.stringify(u));
        else localStorage.removeItem(`${OWNER_PREFIX}${username}.${id}`);
        onlyHere.current.delete(id);
      } catch {
        if (u) onlyHere.current.add(id);
        else onlyHere.current.delete(id);
      }
      setUnstored(onlyHere.current.size > 0);
    },
    [username],
  );

  const patchVersion = useCallback(
    (key: string, saved: Version) => patchReel(key, (r) => ({ ...r, versions: r.versions.map((v) => (v.version === saved.version ? { ...v, ...saved } : v)) })),
    [patchReel],
  );

  /** Safe to repeat: a score and an edit replace, and a comment is known by its client_id. */
  const deliver = useCallback(
    async (id: string, byItself = false) => {
      if (inFlight.current.has(id)) return;
      inFlight.current.add(id);
      try {
        // again when it was changed while the last one was on its way
        for (let u = items.current[id]; u?.queued; u = items.current[id]) {
          const { key } = u;
          try {
            if (u.kind === "score") patchVersion(key, await reelsApi<Version>(`/${key}/versions/${u.version}/rating`, { score: u.score }));
            else {
              const c =
                u.kind === "edit"
                  ? await reelsApi<OwnerComment>(`/comments/${u.id}`, { text: u.text.trim(), start_s: u.start_s }, "PATCH")
                  : await reelsApi<OwnerComment>(`/${key}/versions/${u.version}/comments`, { client_id: u.client_id, text: u.text.trim(), start_s: u.start_s }, "POST");
              if (u.kind === "comment" && c.text !== u.text.trim()) {
                // another tab had sent this one already, with other words: these become a comment of their own
                const copy: Unsent = { ...u, client_id: crypto.randomUUID(), queued: false, tried: undefined, error: "This comment was already sent from another tab, with other words." };
                put(unsentId(copy), copy);
              }
              // an edit that is not there any more went with its comment: a late answer must not bring that back
              if (u.kind === "comment" || items.current[id]) patchReel(key, (r) => withComment(r, c.id, c));
            }
            if (items.current[id] === u) put(id, null);
            // the page was loading the reel at the same time, maybe from just before this was saved: read it again
            if (byItself) void loadReel(key);
          } catch (e) {
            const { status } = e as ApiError;
            const now = items.current[id];
            if (!now) return;
            if (!status || status >= 500) return put(id, { ...now, tried: true }); // the timer and the "online" event try again
            if (status === 401 || status === 403) return void refresh(); // stays queued for after the sign-in
            put(id, { ...now, queued: false, error: sayError(e) });
            if (status === 404 || status === 409) void loadReel(key);
            return;
          }
        }
      } finally {
        inFlight.current.delete(id);
      }
    },
    [loadReel, patchReel, patchVersion, put, refresh],
  );

  const flush = useCallback(() => {
    for (const [id, u] of Object.entries(items.current)) if (u.queued) void deliver(id, true);
  }, [deliver]);

  // With no room in storage, what is in memory is the only copy: reading again must not lose it.
  useEffect(() => {
    if (!username) return;
    if (owns.current !== username) onlyHere.current.clear();
    owns.current = username;
    const kept = Object.entries(items.current).filter(([id]) => onlyHere.current.has(id));
    items.current = { ...readUnsent(username), ...Object.fromEntries(kept) };
    void Promise.resolve().then(() => {
      setUnsent(items.current);
      setUnstored(onlyHere.current.size > 0);
    });
    // Tabs share what is written, so none of them overwrites or drops the words of another without showing them.
    const start = `${OWNER_PREFIX}${username}.`;
    const follow = (e: StorageEvent) => {
      if (!e.key?.startsWith(start)) return;
      const id = e.key.slice(start.length);
      const u = parseUnsent(id, e.newValue);
      if (onlyHere.current.has(id) || (e.newValue !== null && !u)) return;
      const next = { ...items.current };
      if (u) next[id] = u;
      else delete next[id];
      items.current = next;
      setUnsent(next);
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
  useEffect(() => {
    if (username) flush();
  }, [username, flush]);

  const waiting = !ended && Object.values(unsent).some((u) => u.queued);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(flush, RETRY_MS);
    window.addEventListener("online", flush);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", flush);
    };
  }, [waiting, flush]);

  return useMemo(
    () => ({
      unsent,
      /** Some of it is only on this page, since the device has no room: leaving loses it. */
      unstored,
      /** Keeps what is being written; nothing is sent. */
      keep: (u: Unsent) => put(unsentId(u), u),
      drop: (u: Unsent) => put(unsentId(u), null),
      send: (u: Unsent) => {
        put(unsentId(u), { ...u, queued: true, error: undefined, tried: undefined });
        // arrow keys walk through the scores: send the one they stop at
        if (u.kind === "score") setTimeout(() => void deliver(unsentId(u)), SETTLE_MS);
        else void deliver(unsentId(u));
      },
      verdict: async (key: string, version: number, verdict: Version["verdict"]) => patchVersion(key, await reelsApi<Version>(`/${key}/versions/${version}/verdict`, { verdict })),
      release: async (key: string, version: number, released: boolean) => patchVersion(key, await reelsApi<Version>(`/${key}/versions/${version}/release`, { released }, "POST")),
      reopen: async (key: string, id: number) => {
        const c = await reelsApi<OwnerComment>(`/comments/${id}/reopen`, undefined, "POST");
        patchReel(key, (r) => withComment(r, id, c));
      },
      remove: async (key: string, id: number) => {
        await reelsApi(`/comments/${id}`, undefined, "DELETE").catch((e: ApiError) => {
          if (e.status !== 404) throw e; // already gone is what was asked for
        });
        put(`edit.${id}`, null);
        patchReel(key, (r) => withComment(r, id, null));
      },
    }),
    [unsent, unstored, put, deliver, patchVersion, patchReel],
  );
}
export type ReelOwner = ReturnType<typeof useReelOwner>;
