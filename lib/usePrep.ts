"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { applyOp, normalize, type Op, type PrepData } from "./prepPlan";

const CACHE_KEY = "prep.cache";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Only ops applyOp can safely run; anything else in a cached queue is dropped. */
function validOp(o: unknown): o is Op {
  if (!isObj(o)) return false;
  if (o.t === "item") return typeof o.id === "string" && o.id !== "__proto__" && isObj(o.patch);
  if (o.t === "settings") return isObj(o.patch);
  if (o.t === "log") return isObj(o.entry);
  if (o.t === "replace") return isObj(o.data);
  return false;
}

function readCache(): { rev: number; data: PrepData; pending: Op[]; canEdit: boolean } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null");
    if (raw && typeof raw.rev === "number") {
      return { rev: raw.rev, data: normalize(raw.data), pending: Array.isArray(raw.pending) ? raw.pending.filter(validOp) : [], canEdit: raw.canEdit !== false };
    }
  } catch {
    /* no cache: fine */
  }
  return null;
}

/** Replays edits; if any throws, the unsaved edits are dropped rather than crashing every load. */
function replay(data: PrepData, ops: Op[]): PrepData {
  try {
    return ops.reduce(applyOp, data);
  } catch {
    ops.length = 0;
    return data;
  }
}

/** `data` is the last copy the server confirmed; `pending` the edits not saved yet. */
function writeCache(rev: number, data: PrepData, pending: Op[], canEdit = true) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ rev, data, pending, canEdit }, (_k, v) => (v === undefined ? null : v)));
  } catch {
    /* private window or full: the server copy is the real one */
  }
}

export type SaveState = "idle" | "saving" | "error";

/**
 * /prep state. Every change is an Op applied locally at once (optimistic) and
 * then saved with the revision we last saw. A 409 means another device saved
 * first: take its data, re-apply the ops not yet saved, and save again.
 * localStorage keeps a copy so the page opens offline.
 */
export function usePrep() {
  const [data, setData] = useState<PrepData>(() => normalize(null));
  const [loading, setLoading] = useState(true);
  const [save, setSave] = useState<SaveState>("idle");
  const rev = useRef(0);
  const pending = useRef<Op[]>([]);
  const server = useRef<PrepData>(normalize(null));
  const flushing = useRef(false);
  // Anyone can read the page; only the admin's session may change it (the server says which: canEdit).
  const [canEdit, setCanEdit] = useState(true);
  const edit = useRef(true);

  const flush = useCallback(async () => {
    if (flushing.current || !edit.current) return;
    flushing.current = true;
    try {
      while (pending.current.length) {
        const batch = pending.current.length;
        const next = replay(server.current, pending.current.slice(0, batch));
        const res = await fetch("/api/prep", {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rev: rev.current, data: next }),
        });
        if (res.status === 409) {
          const body = await res.json().catch(() => null);
          if (!body || typeof body.rev !== "number") throw new Error("conflict without data");
          rev.current = body.rev;
          server.current = normalize(body.data);
          setData(replay(server.current, pending.current));
          continue; // save again on top of the other device's data
        }
        if (!res.ok) throw new Error(`prep save failed: ${res.status}`);
        const ok = await res.json();
        rev.current = typeof ok.rev === "number" ? ok.rev : rev.current + 1;
        server.current = next;
        pending.current = pending.current.slice(batch);
        writeCache(rev.current, next, pending.current, edit.current);
      }
      setSave("idle");
    } catch {
      setSave("error");
    } finally {
      flushing.current = false;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const cached = readCache();
    if (cached) {
      server.current = cached.data;
      rev.current = cached.rev;
      pending.current = cached.pending; // kept even when view only: an expired admin session must not lose edits
      edit.current = cached.canEdit;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-time load from the offline copy
      setCanEdit(cached.canEdit);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-time load from the offline copy
      setData(replay(cached.data, cached.pending));
    }
    fetch("/api/prep", { credentials: "same-origin" })
      .then((res) => {
        if (!res.ok) throw new Error(`prep load failed: ${res.status}`);
        return res.json();
      })
      .then((body) => {
        if (!alive) return;
        edit.current = body.canEdit !== false; // an older backend only ever answered the admin
        setCanEdit(edit.current);
        rev.current = typeof body.rev === "number" ? body.rev : 0;
        server.current = normalize(body.data);
        setData(replay(server.current, pending.current));
        writeCache(rev.current, server.current, pending.current, edit.current);
        if (pending.current.length && edit.current) {
          setSave("saving");
          void flush(); // edits that did not save last time
        }
      })
      .catch(() => alive && setSave("error"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [flush]);

  const dispatch = useCallback(
    (op: Op) => {
      if (!edit.current) return; // view only: nothing is applied, queued or sent
      pending.current.push(op);
      writeCache(rev.current, server.current, pending.current, edit.current);
      setData((d) => applyOp(d, op));
      setSave("saving");
      void flush();
    },
    [flush],
  );

  return { data, loading, save, dispatch, retry: flush, canEdit };
}
