/**
 * Pure maths for /prep: progress, forecast, streak, the revision queue and
 * the edits `usePrep` stores. Days are local `YYYY-MM-DD` strings; day
 * arithmetic runs in UTC on those strings so a DST change cannot skip a day.
 */
import type { Block, Difficulty, Phase, Problem } from "./prepRoadmap";

export type Status = "todo" | "solved" | "revisit";

export interface ItemState {
  /** ms timestamp when ticked; problems also set it when solved or marked revisit. */
  done?: number;
  status?: Status;
  attempts?: number;
  minutes?: number;
  /** 1 (easy) to 5 (brutal). */
  feel?: number;
  note?: string;
  /** Revision stage (index into REVISION_DAYS) and the day it is due. */
  stage?: number;
  due?: string;
}

export interface Settings {
  start: string;
  hoursPerDay: number;
  /** 0-6; the last days of the week (Sunday first, then Saturday...) are off. */
  daysOff: number;
  language: string;
}

export interface LogEntry {
  at: number;
  block: string;
  minutes: number;
}

export interface PrepData {
  settings: Settings;
  items: Record<string, ItemState>;
  log: LogEntry[];
}

export type Op =
  | { t: "item"; id: string; patch: Partial<ItemState> }
  | { t: "settings"; patch: Partial<Settings> }
  | { t: "log"; entry: LogEntry }
  | { t: "replace"; data: PrepData };

export const REVISION_DAYS = [1, 3, 7, 21];
export const DEFAULT_SETTINGS: Settings = { start: "2026-12-10", hoursPerDay: 2.5, daysOff: 1, language: "" };

const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : fallback;

const validDay = (v: unknown): v is string => typeof v === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const optNum = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);

/** One stored item with every field forced to its type; junk fields are dropped. */
function cleanItem(raw: unknown): ItemState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: ItemState = {};
  const done = optNum(r.done, 1, 1e14);
  if (done !== undefined) out.done = done;
  if (r.status === "todo" || r.status === "solved" || r.status === "revisit") out.status = r.status;
  const attempts = optNum(r.attempts, 0, 1e6);
  if (attempts !== undefined) out.attempts = attempts;
  const minutes = optNum(r.minutes, 0, 1e7);
  if (minutes !== undefined) out.minutes = minutes;
  const feel = optNum(r.feel, 1, 5);
  if (feel !== undefined) out.feel = feel;
  if (typeof r.note === "string") out.note = r.note.slice(0, 5000);
  const stage = optNum(r.stage, 0, REVISION_DAYS.length - 1);
  if (stage !== undefined) out.stage = Math.floor(stage);
  if (validDay(r.due)) out.due = r.due;
  return out;
}

/** True when a parsed file looks like a progress export (an object with `items` or `settings`). */
export const looksLikePrep = (raw: unknown) =>
  !!raw && typeof raw === "object" && !Array.isArray(raw) && ("items" in raw || "settings" in raw);

/** Anything (server data, an imported file, nothing) into a usable PrepData. */
// videos that moved to another block keep their saved state under the new id
const RENAMED: Record<string, string> = {
  ...Object.fromEntries(
    ["e30joxK7UxM", "N0MgLvceX7M", "Z0R2u6gd3GU", "3Zv-s9UUrFM"].map((v) => [`dsa-arrays-01-yt-${v}`, `dsa-matrix-01-yt-${v}`]),
  ),
  "dsa-stack-01-yt-z9bJUPxzFOw": "dsa-list-01-yt-z9bJUPxzFOw",
  ...Object.fromEntries(
    ["yVdKa8dnKiE", "kvRjNm4rVBE", "kHi1DUhp9kM"].map((v) => [`dsa-backtrack-01-yt-${v}`, `dsa-recursion-01-yt-${v}`]),
  ),
};

export function normalize(raw: unknown): PrepData {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<PrepData>;
  const s = (r.settings && typeof r.settings === "object" ? r.settings : {}) as Partial<Settings>;
  const items: Record<string, ItemState> = Object.create(null);
  if (r.items && typeof r.items === "object" && !Array.isArray(r.items)) {
    for (const [id, v] of Object.entries(r.items)) {
      if (id === "__proto__") continue;
      const it = cleanItem(v);
      if (it) items[id] = it;
    }
  }
  for (const [from, to] of Object.entries(RENAMED)) {
    if (items[from] && !items[to]) {
      items[to] = items[from];
      delete items[from];
    }
  }
  return {
    settings: {
      start: validDay(s.start) ? s.start : DEFAULT_SETTINGS.start,
      hoursPerDay: num(s.hoursPerDay, 0.25, 24, DEFAULT_SETTINGS.hoursPerDay),
      daysOff: Math.round(num(s.daysOff, 0, 6, DEFAULT_SETTINGS.daysOff)),
      language: typeof s.language === "string" ? s.language.slice(0, 40) : "",
    },
    items,
    log: Array.isArray(r.log)
      ? r.log.filter((e) => e && typeof e.minutes === "number" && Number.isFinite(e.minutes) && e.minutes >= 0 && typeof e.block === "string" && typeof e.at === "number" && Number.isFinite(e.at))
      : [],
  };
}

export function applyOp(data: PrepData, op: Op): PrepData {
  // normalize last: a cached op with null fields (JSON drops undefined) or odd shapes can never leave bad data behind
  switch (op.t) {
    case "item":
      return normalize({ ...data, items: { ...data.items, [op.id]: { ...data.items[op.id], ...op.patch } } });
    case "settings":
      return normalize({ ...data, settings: { ...data.settings, ...op.patch } });
    case "log":
      return normalize({ ...data, log: [...data.log, op.entry] });
    case "replace":
      return normalize(op.data);
  }
}

// ---- days ----

const pad = (n: number) => String(n).padStart(2, "0");
export const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
export function addDays(day: string, n: number): string {
  const d = utc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86400000);

/** Monday..Sunday is 0..6; with N days off, the last N of those are off. */
export function isWorkDay(day: string, daysOff: number): boolean {
  return (utc(day).getUTCDay() + 6) % 7 < 7 - daysOff;
}

/** Work days in [from, to). */
export function workDaysBetween(from: string, to: string, daysOff: number): number {
  let n = 0;
  for (let d = from; d < to; d = addDays(d, 1)) if (isWorkDay(d, daysOff)) n++;
  return n;
}

// ---- progress ----

export const isDone = (it: ItemState | undefined) => !!it?.done || it?.status === "solved" || it?.status === "revisit";

/** 0..1: a ticked block is whole; otherwise the share of its videos and problems done. */
export function blockFraction(block: Block, items: Record<string, ItemState>): number {
  if (isDone(items[block.id])) return 1;
  const parts = [...block.videos, ...block.problems];
  return parts.length ? parts.filter((p) => isDone(items[p.id])).length / parts.length : 0;
}

export const allBlocks = (roadmap: Phase[]) => roadmap.flatMap((p) => p.weeks.flatMap((w) => w.blocks));
export const allProblems = (roadmap: Phase[]) => allBlocks(roadmap).flatMap((b) => b.problems);

export interface Bar {
  key: string;
  total: number;
  done: number;
}

function hoursBars(blocks: Block[], items: Record<string, ItemState>, key: (b: Block) => string): Bar[] {
  const bars = new Map<string, Bar>();
  for (const b of blocks) {
    const bar = bars.get(key(b)) ?? { key: key(b), total: 0, done: 0 };
    bar.total += b.hours;
    bar.done += b.hours * blockFraction(b, items);
    bars.set(bar.key, bar);
  }
  return [...bars.values()];
}

/** Hours-weighted progress overall, per phase (key = phase id) and per topic. */
export function progress(roadmap: Phase[], items: Record<string, ItemState>) {
  const [overall] = hoursBars(allBlocks(roadmap), items, () => "all");
  return {
    total: overall?.total ?? 0,
    done: overall?.done ?? 0,
    remaining: (overall?.total ?? 0) - (overall?.done ?? 0),
    pct: overall?.total ? (100 * overall.done) / overall.total : 0,
    byPhase: roadmap.map((p) => hoursBars(p.weeks.flatMap((w) => w.blocks), items, () => p.id)[0] ?? { key: p.id, total: 0, done: 0 }),
    byTopic: hoursBars(allBlocks(roadmap), items, (b) => b.topic),
  };
}

export function solvedByDifficulty(roadmap: Phase[], items: Record<string, ItemState>): Record<Difficulty, Bar> {
  const out: Record<Difficulty, Bar> = { E: { key: "E", total: 0, done: 0 }, M: { key: "M", total: 0, done: 0 }, H: { key: "H", total: 0, done: 0 } };
  for (const p of allProblems(roadmap)) {
    out[p.difficulty].total++;
    if (isDone(items[p.id])) out[p.difficulty].done++;
  }
  return out;
}

// ---- forecast ----

/** The day the remaining hours run out at hoursPerDay on work days, counting from max(today, start). */
export function finishDate(remaining: number, s: Settings, today: string): string {
  let day = today > s.start ? today : s.start;
  let left = remaining;
  for (let i = 0; i < 3650; i++, day = addDays(day, 1)) {
    if (!isWorkDay(day, s.daysOff)) continue;
    left -= s.hoursPerDay;
    if (left <= 1e-9) return day;
  }
  return day;
}

/**
 * Each phase's planned [first, last] work day from the settings: the phases' hours
 * worked back to back from `start`, same day logic as `finishDate`. A phase that
 * begins mid-day shares that day with the one before.
 */
export function phaseDates(roadmap: Phase[], s: Settings): { id: string; from: string; to: string }[] {
  let before = 0;
  return roadmap.map((p) => {
    const hours = p.weeks.reduce((n, w) => n + w.blocks.reduce((m, b) => m + b.hours, 0), 0);
    const from = finishDate(before + 1e-6, s, s.start);
    before += hours;
    return { id: p.id, from, to: finishDate(before, s, s.start) };
  });
}

export function forecast(roadmap: Phase[], data: PrepData, today: string) {
  const s = data.settings;
  const prog = progress(roadmap, data.items);
  // Planned through yesterday, so a fresh morning is not "behind".
  const planned = Math.min(prog.total, s.hoursPerDay * (today > s.start ? workDaysBetween(s.start, today, s.daysOff) : 0));
  const loggedMinutes =
    data.log.reduce((n, e) => n + e.minutes, 0) + Object.values(data.items).reduce((n, it) => n + (it.minutes ?? 0), 0);
  return {
    remaining: prog.remaining,
    finish: finishDate(prog.remaining, s, today),
    plannedFinish: finishDate(prog.total, s, s.start),
    planned,
    done: prog.done,
    /** Work days behind the plan (negative: ahead). */
    behindDays: Math.ceil((planned - prog.done) / s.hoursPerDay - 1e-9),
    loggedHours: loggedMinutes / 60,
  };
}

/** "1 day", "3 days" (the sign is dropped: callers say Behind/Ahead). */
export function days(n: number): string {
  const a = Math.abs(n);
  return `${a} ${a === 1 ? "day" : "days"}`;
}

/** Days in a row with something ticked or logged, ending today (or yesterday, if today is still open). */
export function streak(data: PrepData, today: string): number {
  const active = new Set<string>();
  for (const it of Object.values(data.items)) if (it.done) active.add(dayOf(new Date(it.done)));
  for (const e of data.log) active.add(dayOf(new Date(e.at)));
  let day = active.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (active.has(day)) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}

// ---- revision ----

/** The patch for setting a problem's status; "revisit" starts the queue at stage 0. */
export function statusPatch(status: Status, now: number, prev?: ItemState): Partial<ItemState> {
  if (status === "todo") return { status, done: undefined, stage: undefined, due: undefined };
  const done = prev?.done ?? now;
  if (status === "solved") return { status, done, stage: undefined, due: undefined };
  return { status, done, stage: 0, due: addDays(dayOf(new Date(now)), REVISION_DAYS[0]) };
}

/** Revised today: next stage, or back to solved after the last one. */
export function revisedPatch(item: ItemState, today: string): Partial<ItemState> {
  const stage = (item.stage ?? 0) + 1;
  if (stage >= REVISION_DAYS.length) return { status: "solved", stage: undefined, due: undefined };
  return { stage, due: addDays(today, REVISION_DAYS[stage]) };
}

/** Problems marked revisit and due by today, most overdue first. */
export function revisionQueue(roadmap: Phase[], items: Record<string, ItemState>, today: string): Problem[] {
  return allProblems(roadmap)
    .filter((p) => items[p.id]?.status === "revisit" && (items[p.id].due ?? today) <= today)
    .sort((a, b) => (items[a.id].due ?? "").localeCompare(items[b.id].due ?? ""));
}

// ---- today ----

/** Unfinished blocks in roadmap order, enough to fill one day. */
export function todayPlan(roadmap: Phase[], items: Record<string, ItemState>, hoursPerDay: number) {
  const out: { block: Block; hoursLeft: number }[] = [];
  let sum = 0;
  for (const block of allBlocks(roadmap)) {
    if (sum >= hoursPerDay) break;
    const hoursLeft = block.hours * (1 - blockFraction(block, items));
    if (hoursLeft <= 1e-9) continue;
    out.push({ block, hoursLeft });
    sum += hoursLeft;
  }
  return out;
}

export const nextUp = (roadmap: Phase[], items: Record<string, ItemState>) =>
  allBlocks(roadmap).find((b) => blockFraction(b, items) < 1);

// ---- filters ----

export interface Filters {
  topic: string;
  difficulty: "" | Difficulty;
  company: string;
  status: "" | Status;
  q: string;
}
export const NO_FILTERS: Filters = { topic: "", difficulty: "", company: "", status: "", q: "" };

const statusOf = (it: ItemState | undefined): Status => it?.status ?? (it?.done ? "solved" : "todo");

export function problemMatches(p: Problem, it: ItemState | undefined, f: Filters): boolean {
  const q = f.q.trim().toLowerCase();
  return (
    (!f.difficulty || p.difficulty === f.difficulty) &&
    (!f.company || p.companies.includes(f.company)) &&
    (!f.status || statusOf(it) === f.status) &&
    (!q || `${p.num} ${p.title} ${p.pattern}`.toLowerCase().includes(q))
  );
}

/** The problems to show for a block, or null when the block itself is filtered out. */
export function visibleProblems(block: Block, items: Record<string, ItemState>, f: Filters): Problem[] | null {
  if (f.topic && block.topic !== f.topic) return null;
  const byProblem = !!(f.difficulty || f.company || f.status);
  const q = f.q.trim().toLowerCase();
  const titleHit = !!q && `${block.title} ${block.topic} ${block.videos.map((v) => `${v.channel} ${v.title}`).join(" ")}`.toLowerCase().includes(q);
  const shown = block.problems.filter((p) => problemMatches(p, items[p.id], titleHit ? { ...f, q: "" } : f));
  if (byProblem || q) return shown.length || (titleHit && !byProblem) ? shown : null;
  return shown;
}
