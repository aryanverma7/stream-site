"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EditorApiError, editorApi } from "./editorApi";
import * as queue from "./unsentQueue";

import type { Attachment } from "@/components/editor/Attachments";

export type Reply = { id: number; comment_id: number; author: string; body: string; created_at: number; attachments?: Attachment[] };
export type Comment = {
  id: number;
  kind: "fix" | "keep" | "question";
  author: string;
  body: string;
  start_s: number | null;
  end_s: number | null;
  created_at: number;
  updated_at: number;
  resolved: boolean;
  /** Set when the editor marked it Fixed; cleared by a reopen (absent from an older backend). */
  fixed_at?: number | null;
  fixed_by?: string | null;
  carried?: boolean;
  origin_iteration_id: number;
  origin_version: number;
  replies: Reply[];
  attachments?: Attachment[];
};
export type Draft = { kind: Comment["kind"]; body: string; start_s: number | null; end_s: number | null; attachment_ids?: number[] };
export type Failed = { client_id: string; message: string; body: string };

const EVERY_MS = 30_000;
const every = (fn: () => void, ms: number) => {
  const h = setInterval(fn, ms);
  return () => clearInterval(h);
};

export type SeenFn = () => Promise<{ previous_seen_at: number | null }>;
const postSeen = (iterationId: number): SeenFn => () =>
  editorApi<{ previous_seen_at: number | null }>(`/iterations/${iterationId}/seen`, { method: "POST" });

export function useComments(
  iterationId: number,
  { role, username }: { role: "admin" | "editor"; username: string },
  {
    schedule = every,
    seen,
  }: {
    schedule?: (fn: () => void, ms: number) => () => void;
    /** Marks the version seen. The player passes one that POSTs once per version view, so a remount (Try again) keeps the first answer. */
    seen?: SeenFn;
  } = {},
) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [loaded, setLoaded] = useState(false);
  // undefined: not known yet. null: first visit. A failed call shows nothing as new.
  const [previousSeen, setPreviousSeen] = useState<number | null | undefined>(undefined);
  const [all, setAll] = useState<queue.Entry[]>(() => queue.list());
  const [failed, setFailed] = useState<Failed[]>([]);
  const [error, setError] = useState<string | null>(null);

  // The "Not sent yet" placeholders are refreshed together with the list, so a sent
  // comment never vanishes before it is back from the server.
  const reload = useCallback(async () => {
    try {
      const d = await editorApi<{ comments: Comment[] }>(`/iterations/${iterationId}`);
      setComments(d.comments.map((c) => ({ ...c, replies: c.replies ?? [] })));
      setAll(queue.list());
    } catch {
      // keep what is on screen
    } finally {
      setLoaded(true);
    }
  }, [iterationId]);

  const seenRef = useRef(seen);
  useEffect(() => {
    (seenRef.current ?? postSeen(iterationId))()
      .then((d) => setPreviousSeen(d.previous_seen_at))
      .catch(() => setPreviousSeen(Infinity));
    void Promise.resolve().then(reload);
  }, [iterationId, reload]);

  const mineQueued = useCallback(() => queue.list().some((e) => e.username === username), [username]);
  const running = useRef(false);
  const again = useRef(false);
  const flushNow = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    let sent = false;
    try {
      do {
        again.current = false;
        await queue.flush(async (e) => {
          try {
            await editorApi(
              e.kind === "comment" ? `/iterations/${e.iterationId}/comments` : `/comments/${e.commentId}/replies`,
              { method: "POST", body: { ...e.payload, client_id: e.client_id } },
            );
            sent = true;
            return "sent";
          } catch (err) {
            // 4xx is the server's final answer, except 401: editorApi is already sending the browser to login, and the entry must survive to be sent after it
            if (err instanceof EditorApiError && err.status >= 400 && err.status < 500 && err.status !== 401) {
              setFailed((f) => [...f, { client_id: e.client_id, message: err.message, body: String(e.payload.body ?? "") }]);
              return "drop";
            }
            return "retry";
          }
        }, username);
      } while (again.current);
    } finally {
      running.current = false;
      if (!sent) setAll(queue.list());
    }
    if (sent) await reload();
  }, [reload, username]);

  useEffect(() => {
    const online = () => void flushNow();
    window.addEventListener("online", online);
    const stop = schedule(() => {
      if (document.visibilityState === "visible" && mineQueued()) void flushNow();
    }, EVERY_MS);
    if (mineQueued()) void Promise.resolve().then(flushNow);
    return () => {
      window.removeEventListener("online", online);
      stop();
    };
  }, [flushNow, schedule, mineQueued]);

  const enqueueAndFlush = (e: queue.Entry) => {
    queue.enqueue(e);
    setAll(queue.list());
    return flushNow();
  };

  /** True when the call went through; a failure is shown in `error`. */
  const act = async (fn: () => Promise<unknown>): Promise<boolean> => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
      return false;
    }
    await reload();
    return true;
  };

  return {
    role,
    comments,
    loaded,
    unsent: all.filter((e) => e.username === username && (e.kind === "reply" || e.iterationId === iterationId)),
    // Saved before entries had a username: nobody's flush sends them, so the person decides.
    legacy: all.filter((e) => !e.username && (e.kind === "reply" ? comments.some((c) => c.id === e.commentId) : e.iterationId === iterationId)),
    sendLegacyAsMe: (clientId: string) => {
      queue.claim(clientId, username);
      setAll(queue.list());
      return flushNow();
    },
    discardLegacy: (clientId: string) => {
      queue.remove(clientId);
      setAll(queue.list());
    },
    failed,
    error,
    dismissFailed: (id: string) => setFailed((f) => f.filter((x) => x.client_id !== id)),
    // an edit since the last visit is news too (only the author can edit; replies have no updated_at)
    isNew: (item: { author: string; created_at: number; updated_at?: number }) =>
      previousSeen !== undefined &&
      item.author !== username &&
      (item.created_at > (previousSeen ?? -Infinity) ||
        (item.updated_at !== undefined && item.updated_at !== item.created_at && item.updated_at > (previousSeen ?? -Infinity))),
    add: (draft: Draft) =>
      enqueueAndFlush({ client_id: queue.newClientId(), kind: "comment", iterationId, payload: { ...draft }, created_at: Date.now(), username }),
    reply: (commentId: number, body: string, attachment_ids: number[] = []) =>
      enqueueAndFlush({
        client_id: queue.newClientId(),
        kind: "reply",
        commentId,
        payload: attachment_ids.length ? { body, attachment_ids } : { body },
        created_at: Date.now(),
        username,
      }),
    edit: (id: number, patch: { body?: string; kind?: Comment["kind"] }) => act(() => editorApi(`/comments/${id}`, { method: "PATCH", body: patch })),
    setResolved: (id: number, resolved: boolean) =>
      act(() => editorApi(`/iterations/${iterationId}/comments/${id}/resolved`, { method: "PUT", body: { resolved } })),
    setFixed: (id: number, fixed: boolean) => act(() => editorApi(`/comments/${id}/fixed`, { method: "POST", body: { fixed } })),
    reload,
  };
}

export type CommentsApi = ReturnType<typeof useComments>;
