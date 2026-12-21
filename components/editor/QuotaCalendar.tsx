"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { addDays, dayLabel, today, type QuotaWeek } from "@/lib/useQuota";

type DayStatus = QuotaWeek["status"] | "none";

export interface CalDay {
  date: string;
  inMonth: boolean;
  /** The day's week result; "none" before the start week or after today. */
  status: DayStatus;
  /** Names of the edits whose Final was uploaded that local day. */
  uploads: string[];
  leave: boolean;
}

export interface CalRow {
  week: string;
  status: QuotaWeek["status"] | null;
  days: CalDay[];
}

/** "2026-12" plus n months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Monday-first rows covering `month` ("YYYY-MM"), each day coloured by its quota week. `now` is local YYYY-MM-DD. */
export function monthGrid(weeks: QuotaWeek[], month: string, now: string): CalRow[] {
  const byWeek = new Map(weeks.map((w) => [w.week, w]));
  const uploads = new Map<string, string[]>();
  const leave = new Set<string>();
  for (const w of weeks) {
    for (const e of w.edits) {
      const d = today(new Date(e.final_upload_at * 1000));
      uploads.set(d, [...(uploads.get(d) ?? []), e.name]);
    }
    for (const d of w.leave_dates ?? []) leave.add(d);
  }
  const first = `${month}-01`;
  const rows: CalRow[] = [];
  for (let start = addDays(first, -((new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7)); start.slice(0, 7) <= month; start = addDays(start, 7)) {
    const w = byWeek.get(start);
    rows.push({
      week: start,
      status: w?.status ?? null,
      days: Array.from({ length: 7 }, (_, i) => {
        const date = addDays(start, i);
        return {
          date,
          inMonth: date.slice(0, 7) === month,
          // a leave day is not judged: no Met/Missed dot, only the L
          status: w && date <= now && !leave.has(date) ? w.status : "none",
          uploads: uploads.get(date) ?? [],
          leave: leave.has(date),
        };
      }),
    });
  }
  return rows;
}

/** "Weeks: 3 met · 1 missed · 1 excused" over the rows' weeks (in progress and zero counts left out); "" when none. */
export function monthTally(rows: CalRow[]): string {
  const parts = (["met", "missed", "excused"] as const)
    .map((s) => [rows.filter((r) => r.status === s).length, s] as const)
    .filter(([n]) => n > 0)
    .map(([n, s]) => `${n} ${s}`);
  return parts.length ? `Weeks: ${parts.join(" · ")}` : "";
}

const LABEL: Record<DayStatus, string> = { met: "Met", missed: "Missed", excused: "Excused", in_progress: "In progress", none: "No result" };
const DOT: Record<DayStatus, string> = {
  met: "bg-signal",
  missed: "bg-rec",
  excused: "bg-dim",
  in_progress: "border-2 border-phosphor",
  none: "border border-dim/50",
};

/** "3 Dec: Met. 2 Finals: Ace, Clutch." or "17 Dec: On leave." */
export function dayText(d: CalDay): string {
  const parts = [`${dayLabel(d.date)}: ${d.leave ? "On leave" : LABEL[d.status]}.`];
  if (d.uploads.length) parts.push(`${d.uploads.length} Final${d.uploads.length === 1 ? "" : "s"}: ${d.uploads.join(", ")}.`);
  return parts.join(" ");
}

function Dot({ status }: { status: DayStatus }) {
  return <span aria-hidden className={`inline-block h-4 w-4 shrink-0 rounded-full md:h-5 md:w-5 ${DOT[status]}`} />;
}

const navBtn = "label h-11 min-w-11 border-2 border-phosphor bg-ink px-3 text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-30 disabled:hover:bg-ink disabled:hover:text-phosphor";

/** Every week's result as a month calendar, from the start week's month to this one. */
export function QuotaCalendar({ weeks, startWeek, now = today() }: { weeks: QuotaWeek[]; startWeek: string; now?: string }) {
  const last = now.slice(0, 7);
  const firstMonth = startWeek.slice(0, 7) < last ? startWeek.slice(0, 7) : last;
  const [month, setMonth] = useState(last);
  const [picked, setPicked] = useState<CalDay | null>(null);
  const [focus, setFocus] = useState(now);
  const grid = useRef<HTMLDivElement>(null);
  const rows = monthGrid(weeks, month, now);
  const tally = monthTally(rows);
  const go = (n: number) => {
    setMonth(addMonths(month, n));
    setPicked(null);
  };
  // Roving tabindex: the grid is one Tab stop; arrows move a day (left/right) or a week (up/down) within the month.
  const lastDay = addDays(`${addMonths(month, 1)}-01`, -1);
  const active = focus.slice(0, 7) === month ? focus : now.slice(0, 7) === month ? now : `${month}-01`;
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = addDays(active, step);
    const to = next < `${month}-01` ? `${month}-01` : next > lastDay ? lastDay : next;
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${to}"]`)?.focus();
  };
  const title = new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <section className="slab relative space-y-3 p-4" aria-label="Quota calendar">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={navBtn} onClick={() => go(-1)} disabled={month <= firstMonth} aria-label="Previous month">
          ‹
        </button>
        <div className="text-center" aria-live="polite">
          <h3 className="label text-sm">{title}</h3>
          {tally && <p className="text-xs text-dim">{tally}</p>}
        </div>
        <button type="button" className={navBtn} onClick={() => go(1)} disabled={month >= last} aria-label="Next month">
          ›
        </button>
      </div>
      <div ref={grid} onKeyDown={onKey} className="mx-auto max-w-md space-y-1 md:max-w-[640px]">
        <div aria-hidden className="label grid grid-cols-7 gap-1 text-center text-xs text-dim md:text-sm">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        {rows.map((r) => (
          <div key={r.week} className="relative grid grid-cols-7 gap-1">
            {r.days.map((d) =>
              d.inMonth ? (
                <button
                  key={d.date}
                  type="button"
                  data-date={d.date}
                  tabIndex={d.date === active ? 0 : -1}
                  onFocus={() => setFocus(d.date)}
                  title={dayText(d)}
                  aria-label={dayText(d)}
                  aria-pressed={picked?.date === d.date}
                  onClick={() => setPicked(picked?.date === d.date ? null : d)}
                  className={`relative flex h-11 min-w-11 flex-col items-center justify-center gap-0.5 border ${picked?.date === d.date ? "border-phosphor" : "border-transparent"} ${d.date === now ? "bg-bezel-2" : ""} hover:border-seam md:h-16 md:gap-1`}
                >
                  <span aria-hidden className="text-[0.65rem] leading-none text-dim md:text-sm">
                    {Number(d.date.slice(8))}
                    {d.leave && <span className="ml-0.5 font-bold text-amber">L</span>}
                  </span>
                  <Dot status={d.status} />
                  {d.uploads.length > 0 && (
                    <span aria-hidden className="absolute right-0.5 bottom-0.5 min-w-4 md:right-auto md:bottom-1.5 md:left-[calc(50%+0.75rem)] bg-phosphor px-0.5 text-center text-[0.6rem] leading-4 font-bold text-ink md:text-xs md:leading-5">
                      {d.uploads.length}
                    </span>
                  )}
                </button>
              ) : (
                <span key={d.date} aria-hidden />
              ),
            )}
            <span className="sr-only">Week of {dayLabel(r.week)}: {r.status ? LABEL[r.status] : "no result"}</span>
          </div>
        ))}
      </div>
      <p className="min-h-5 text-sm" aria-live="polite">
        {picked ? dayText(picked) : <span className="text-dim">Tap a day to see what was uploaded (arrow keys move between days).</span>}
      </p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-dim" aria-label="Legend">
        {(["met", "missed", "excused", "in_progress", "none"] as const).map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <Dot status={s} />
            {LABEL[s]}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="min-w-4 bg-phosphor px-0.5 text-center leading-4 font-bold text-ink">2</span>Finals uploaded
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-4 w-4 bg-bezel-2" />Today
        </li>
        <li className="flex items-center gap-1.5">
          <span className="font-bold text-amber">L</span>Leave
        </li>
      </ul>
    </section>
  );
}
