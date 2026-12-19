"use client";

import { useCallback, useEffect, useState } from "react";
import { editorApi } from "./editorApi";
import type { EditKind } from "./useProject";

export type QuotaCounts = { videos: number; reels: number };

export interface QuotaEdit {
  id: number;
  name: string;
  kind: EditKind;
  project_id: number;
  project_name: string;
  final_upload_at: number;
}

/** One line of a format: `count` shorts or videos a week, of one game (null = any game). */
export interface QuotaItem {
  kind: "short" | "video";
  game: string | null;
  count: number;
  minutes: number;
}

export interface QuotaFormat {
  id: number;
  name: string;
  items: QuotaItem[];
  /** Local YYYY-MM-DD; end is inclusive, null = until stopped. */
  start_date: string;
  end_date: string | null;
  created_at: number;
  active: boolean;
}

/** The part of a week one format applied to; target is pro-rated by days and already a whole number
 * (the backend rounds count * days / 7), so it renders as is. */
export interface QuotaSegment {
  format_id: number | null;
  name: string;
  days: number;
  items: (QuotaItem & { target: number; done: number })[];
}

export interface QuotaWeek {
  /** The Monday, YYYY-MM-DD. */
  week: string;
  target: QuotaCounts;
  done: QuotaCounts;
  short: QuotaCounts;
  status: "met" | "missed" | "excused" | "in_progress";
  excused: boolean;
  note: string;
  edits: QuotaEdit[];
  /** Older backends leave these out. */
  segments?: QuotaSegment[];
  target_minutes?: number;
  done_minutes?: number;
  /** Editor leave days that week (targets scaled by (7 - n)/7). */
  leave_days?: number;
  /** The leave days themselves, local YYYY-MM-DD (stream-backend task 138; older backends leave it out). */
  leave_dates?: string[];
}

/** GET /quota, as editor_quota.summary returns it: weeks newest first, from the start week. */
export interface Quota {
  start_week: string;
  current_week: string;
  week_ends_at: number;
  targets: QuotaCounts;
  weeks: QuotaWeek[];
  /** Newest start first; older backends leave these out. */
  formats?: QuotaFormat[];
  default?: { name: string; items: QuotaItem[] };
}

export type NewFormat = { name: string; items: QuotaItem[]; start_date: string; end_date: string | null };

/** "21 GTA clips & reels", "1 video". */
export function itemLabel(item: Pick<QuotaItem, "kind" | "game">, n: number): string {
  const noun = item.kind === "video" ? (n === 1 ? "video" : "videos") : n === 1 ? "clip or reel" : "clips & reels";
  return `${n} ${item.game ? `${item.game} ` : ""}${noun}`;
}

/** Local YYYY-MM-DD for today. */
export function today(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** A calendar date plus n days. */
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

/** "14 Dec". */
export function dayLabel(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** Game names already used, for a datalist; [] when the backend can't say. */
export function useGames(): string[] {
  const [games, setGames] = useState<string[]>([]);
  useEffect(() => {
    editorApi<string[] | { games: string[] }>("/games")
      .then((g) => setGames(Array.isArray(g) ? g : (g.games ?? [])))
      .catch(() => setGames([]));
  }, []);
  return games;
}

/** The weekly quota, and the streamer's settings (each answers the fresh table or targets). */
export function useQuota() {
  const [quota, setQuota] = useState<Quota | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setQuota(await editorApi<Quota>("/quota"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    editorApi<Quota>("/quota")
      .then(setQuota)
      .catch((e: Error) => setError(e.message));
  }, []);

  const send = useCallback(
    async (path: string, method: string, body?: unknown) => {
      await editorApi(path, { method, body });
      await refresh();
    },
    [refresh],
  );
  const createFormat = useCallback((f: NewFormat) => send("/quota/formats", "POST", f), [send]);
  /** Stop *on* `date`: the backend (editor_quota.stop_format) sets end_date = date - 1, so `date` itself is already
   * back on the default. "Stop today" therefore sends today. Stopping on or before the start deletes the format. */
  const stopFormat = useCallback((id: number, date: string) => send(`/quota/formats/${id}/stop`, "POST", { date }), [send]);
  const deleteFormat = useCallback((id: number) => send(`/quota/formats/${id}`, "DELETE"), [send]);
  const setDefault = useCallback((d: { name: string; items: QuotaItem[] }) => send("/quota/default", "PUT", d), [send]);
  const setStart = useCallback(async (week: string) => setQuota(await editorApi<Quota>("/quota/start", { method: "PUT", body: { week } })), []);
  const setExcused = useCallback(
    async (week: string, excused: boolean, note = "") =>
      setQuota(await editorApi<Quota>("/quota/excused", { method: "PUT", body: { week, excused, note } })),
    [],
  );
  return { quota, error, refresh, createFormat, stopFormat, deleteFormat, setDefault, setStart, setExcused };
}

/** "16 Nov - 22 Nov" for the week starting that Monday. Dates are calendar dates, so read in UTC. */
export function weekLabel(week: string): string {
  const start = new Date(`${week}T00:00:00Z`);
  const end = new Date(start.getTime() + 6 * 86400000);
  const f = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${f(start)} - ${f(end)}`;
}

/** Whole days left in the week, at least 1 while it runs. */
export function daysLeft(weekEndsAt: number, nowMs = Date.now()): number {
  return Math.max(1, Math.ceil((weekEndsAt * 1000 - nowMs) / 86400000));
}
