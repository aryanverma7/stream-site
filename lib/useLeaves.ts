"use client";

import { useCallback, useEffect, useState } from "react";
import { editorApi } from "./editorApi";

export type LeaveKind = "sick" | "exam";

export interface Leave {
  id: number;
  kind: LeaveKind;
  /** YYYY-MM-DD */
  day: string;
  note: string | null;
  created_by: string;
  created_at: number;
  cancelled_at: number | null;
}

/** GET /api/editor/leaves, as editor/leaves.view returns it. */
export interface LeaveData {
  leaves: Leave[];
  balance: {
    sick: { used: number; allowed: number; month: string };
    exam: { used: number; allowed: number; quarter: string };
  };
}

/** Today as YYYY-MM-DD in local time (the backend's days are local too). */
export function today(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Editor: only their own days not yet past. Streamer: any. The server checks again. */
export function canCancel(l: Leave, role: "admin" | "editor", username: string, day = today()): boolean {
  if (l.cancelled_at != null) return false;
  return role === "admin" || (l.created_by === username && l.day >= day);
}

/**
 * The editor's leave and what is left of it. Every POST answers the whole
 * view, so the list and balance come straight from the reply.
 * `take` and `cancel` resolve true on success; a refusal sets `error` to the
 * server's own text.
 */
export function useLeaves(): {
  data: LeaveData | null;
  error: string | null;
  take: (kind: LeaveKind, from: string, to: string, note: string) => Promise<boolean>;
  cancel: (id: number) => Promise<boolean>;
} {
  const [data, setData] = useState<LeaveData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (call: () => Promise<LeaveData>) => {
    try {
      setData(await call());
      setError(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; state is set after the await
    run(() => editorApi<LeaveData>("/leaves"));
  }, [run]);

  return {
    data,
    error,
    take: (kind, from, to, note) =>
      run(() => editorApi<LeaveData>("/leaves", { method: "POST", body: { kind, from, to: to || from, note } })),
    cancel: (id) => run(() => editorApi<LeaveData>(`/leaves/${id}/cancel`, { method: "POST" })),
  };
}
