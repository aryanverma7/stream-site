import { describe, expect, it } from "vitest";
import type { Phase } from "./prepRoadmap";
import {
  DEFAULT_SETTINGS, NO_FILTERS, looksLikePrep, addDays, days, applyOp, finishDate, forecast, isWorkDay, normalize, phaseDates, progress, revisedPatch,
  revisionQueue, statusPatch, streak, todayPlan, visibleProblems, workDaysBetween, type PrepData,
} from "./prepPlan";

const tiny: Phase[] = [
  { id: "p", title: "P", weeks: [{ id: "w", title: "W", blocks: [
    { id: "b1", title: "B1", topic: "T", hours: 4, videos: [{ id: "v1", channel: "c", title: "t", url: "https://www.youtube.com/watch?v=aaaaaaaaaaa" }], problems: [
      { id: "lc-1", num: 1, slug: "a", title: "A", difficulty: "E", pattern: "T", companies: ["Google"] },
      { id: "lc-2", num: 2, slug: "b", title: "B", difficulty: "H", pattern: "T", companies: [] },
    ] },
    { id: "b2", title: "B2", topic: "U", hours: 6, videos: [], problems: [] },
  ] }] },
];
const data = (over: Partial<PrepData> = {}): PrepData => ({ settings: { ...DEFAULT_SETTINGS, start: "2026-12-14", hoursPerDay: 2, daysOff: 0 }, items: {}, log: [], ...over });

describe("normalize and applyOp", () => {
  it("repairs junk into defaults", () => {
    expect(normalize(null).settings).toEqual(DEFAULT_SETTINGS);
    expect(normalize({ settings: { hoursPerDay: -3, start: "x" }, items: [], log: [{}] })).toMatchObject({ items: {}, log: [], settings: { hoursPerDay: 2.5 } });
  });
  it("applies item, settings, log and replace ops without mutating", () => {
    const d = data();
    const a = applyOp(d, { t: "item", id: "x", patch: { attempts: 2 } });
    expect(a.items.x.attempts).toBe(2);
    expect(d.items.x).toBeUndefined();
    expect(applyOp(a, { t: "settings", patch: { hoursPerDay: 4 } }).settings.hoursPerDay).toBe(4);
    expect(applyOp(a, { t: "log", entry: { at: 1, block: "b1", minutes: 5 } }).log).toHaveLength(1);
    expect(applyOp(a, { t: "replace", data: d })).toEqual(d);
  });
  it("moves saved state of moved videos to their new ids, never over existing state", () => {
    const n = normalize({ items: { "dsa-arrays-01-yt-N0MgLvceX7M": { done: 5 }, "dsa-stack-01-yt-z9bJUPxzFOw": { done: 7 } } });
    expect(n.items).toEqual({ "dsa-matrix-01-yt-N0MgLvceX7M": { done: 5 }, "dsa-list-01-yt-z9bJUPxzFOw": { done: 7 } });
    const kept = normalize({ items: { "dsa-arrays-01-yt-N0MgLvceX7M": { done: 5 }, "dsa-matrix-01-yt-N0MgLvceX7M": { done: 9 } } });
    expect(kept.items["dsa-matrix-01-yt-N0MgLvceX7M"]).toEqual({ done: 9 });
    expect(normalize({ items: { "dsa-backtrack-01-yt-kvRjNm4rVBE": { done: 3 } } }).items).toEqual({ "dsa-recursion-01-yt-kvRjNm4rVBE": { done: 3 } });
  });
});

describe("days", () => {
  it("adds days across month ends and counts work days with days off", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(isWorkDay("2026-12-13", 1)).toBe(false); // Sunday off
    expect(isWorkDay("2026-12-12", 1)).toBe(true);
    expect(workDaysBetween("2026-12-14", "2026-12-21", 1)).toBe(6);
  });
  it("says 1 day, never 1 days", () => {
    expect([0, 1, -1, 2, -3].map(days)).toEqual(["0 days", "1 day", "1 day", "2 days", "3 days"]);
  });
});

describe("progress and forecast", () => {
  it("weights by hours and counts a ticked block whole", () => {
    expect(progress(tiny, {}).pct).toBe(0);
    const items = { "lc-1": { status: "solved" as const, done: 1 }, v1: { done: 1 } };
    expect(progress(tiny, items).done).toBeCloseTo(4 * (2 / 3));
    expect(progress(tiny, { b1: { done: 1 } }).done).toBe(4);
    expect(progress(tiny, {}).byTopic.map((b) => b.key)).toEqual(["T", "U"]);
  });
  it("projects the finish date and the pace", () => {
    expect(finishDate(10, data().settings, "2026-12-14")).toBe("2026-12-18");
    expect(forecast(tiny, data(), "2026-12-10").behindDays).toBeLessThanOrEqual(0);
    expect(forecast(tiny, data(), "2026-12-17").behindDays).toBe(3); // Dec 14-16 planned: 6h, none done, 2h/day
  });
  it("dates each phase from the settings, back to back", () => {
    const two: Phase[] = [...tiny, { id: "q", title: "Q", weeks: [{ id: "w2", title: "W2", blocks: [{ id: "b3", title: "B3", topic: "T", hours: 3, videos: [], problems: [] }] }] }];
    const s = data().settings;
    expect(phaseDates(two, s)).toEqual([
      { id: "p", from: "2026-12-14", to: "2026-12-18" },
      { id: "q", from: "2026-12-19", to: "2026-12-20" },
    ]);
    // 4h a day: p ends mid-day Dec 16, so q starts that same day
    expect(phaseDates(two, { ...s, hoursPerDay: 4 }).map((d) => [d.from, d.to])).toEqual([["2026-12-14", "2026-12-16"], ["2026-12-16", "2026-12-17"]]);
    // Sunday off, starting on a Saturday
    expect(phaseDates(two, { ...s, start: "2026-12-12", daysOff: 1 })[0]).toEqual({ id: "p", from: "2026-12-12", to: "2026-12-17" });
  });
});

describe("streak", () => {
  it("counts consecutive active days ending today or yesterday", () => {
    const at = (day: string) => new Date(`${day}T12:00:00`).getTime();
    const d = data({ items: { a: { done: at("2026-12-10") }, b: { done: at("2026-12-11") } }, log: [{ at: at("2026-12-12"), block: "x", minutes: 5 }] });
    expect(streak(d, "2026-12-12")).toBe(3);
    expect(streak(d, "2026-12-13")).toBe(3);
    expect(streak(d, "2026-12-15")).toBe(0);
  });
});

describe("revision", () => {
  it("revisit starts the queue and each revision moves to the next gap, then back to solved", () => {
    const now = new Date("2026-12-10T12:00:00").getTime();
    const p = statusPatch("revisit", now);
    expect(p).toMatchObject({ status: "revisit", stage: 0, due: "2026-12-11" });
    const r1 = revisedPatch({ ...p }, "2026-12-11");
    expect(r1).toMatchObject({ stage: 1, due: "2026-12-14" });
    expect(revisedPatch({ stage: 3 }, "2027-01-01")).toMatchObject({ status: "solved", due: undefined });
    expect(statusPatch("todo", now)).toMatchObject({ done: undefined, due: undefined });
    const items = { "lc-1": { status: "revisit" as const, due: "2026-12-11" }, "lc-2": { status: "revisit" as const, due: "2026-12-20" } };
    expect(revisionQueue(tiny, items, "2026-12-12").map((x) => x.id)).toEqual(["lc-1"]);
  });
});

describe("today plan and filters", () => {
  it("fills one day with unfinished blocks in order", () => {
    expect(todayPlan(tiny, {}, 2).map((x) => x.block.id)).toEqual(["b1"]);
    expect(todayPlan(tiny, { b1: { done: 1 } }, 2).map((x) => x.block.id)).toEqual(["b2"]);
  });
  it("filters problems by difficulty, company, status and text", () => {
    const b = tiny[0].weeks[0].blocks[0];
    expect(visibleProblems(b, {}, { ...NO_FILTERS, difficulty: "H" })?.map((p) => p.id)).toEqual(["lc-2"]);
    expect(visibleProblems(b, {}, { ...NO_FILTERS, company: "Google" })?.map((p) => p.id)).toEqual(["lc-1"]);
    expect(visibleProblems(b, { "lc-1": { status: "solved" } }, { ...NO_FILTERS, status: "solved" })?.map((p) => p.id)).toEqual(["lc-1"]);
    expect(visibleProblems(b, {}, { ...NO_FILTERS, topic: "U" })).toBeNull();
    expect(visibleProblems(b, {}, { ...NO_FILTERS, q: "zzz" })).toBeNull();
  });
});

describe("normalize hardening", () => {
  it("drops non-object items, coerces field types and rejects an impossible start date", () => {
    const n = normalize({
      settings: { start: "2026-99-99" },
      items: { a: null, b: "x", c: { minutes: "30", done: "1", due: 5, attempts: 2, feel: 9, stage: 99 }, d: { minutes: 30, due: "2026-12-11" } },
      log: [{ at: 1, block: "b", minutes: "5" }, { at: 1, block: "b", minutes: 5 }],
    });
    expect(n.settings.start).toBe(DEFAULT_SETTINGS.start);
    expect(Object.keys(n.items).sort()).toEqual(["c", "d"]);
    expect(Object.keys(normalize(JSON.parse(`{"items":{"__proto__":{"attempts":1}}}`)).items)).toEqual([]);
    expect(n.items.c).toEqual({ attempts: 2 });
    expect(n.items.d).toEqual({ minutes: 30, due: "2026-12-11" });
    expect(n.log).toHaveLength(1);
    expect(forecast(tiny, n, "2026-12-14").loggedHours).toBeCloseTo((5 + 30) / 60);
  });
  it("tells a progress export from other json", () => {
    expect(looksLikePrep({ items: {} })).toBe(true);
    expect(looksLikePrep({})).toBe(false);
    expect(looksLikePrep([])).toBe(false);
  });
});
