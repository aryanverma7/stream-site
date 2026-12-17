"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import "./prep-theme.css";
import { ROADMAP, videoNote, type Block, type Problem } from "@/lib/prepRoadmap";
import {
  NO_FILTERS,
  REVISION_DAYS,
  allBlocks,
  blockFraction,
  dayOf,
  forecast,
  isDone,
  looksLikePrep,
  nextUp,
  normalize,
  phaseDates,
  progress,
  revisedPatch,
  revisionQueue,
  solvedByDifficulty,
  statusPatch,
  streak,
  days,
  todayPlan,
  visibleProblems,
  type Bar,
  type Filters,
  type ItemState,
  type Status,
} from "@/lib/prepPlan";
import { usePrep } from "@/lib/usePrep";

const pct = (b: Bar) => (b.total ? Math.round((100 * b.done) / b.total) : 0);
const h1 = (n: number) => `${Math.round(n * 10) / 10}h`;
const lc = (p: Problem) => p.url ?? `https://leetcode.com/problems/${p.slug}/`;
const freeCopy = (p: Problem) => p.url && <span className="text-xs text-dim">(free copy: LeetCode&apos;s is Premium)</span>;
const DIFF = { E: "Easy", M: "Medium", H: "Hard" } as const;

function BarView({ label, bar, text }: { label: string; bar: Bar; text?: string }) {
  return (
    <div className="mb-2">
      <div className="flex justify-between text-xs text-dim">
        <span>{label}</span>
        <span>{text ?? `${pct(bar)}%`}</span>
      </div>
      <div className="h-2 bg-bezel-2" role="progressbar" aria-label={label} aria-valuenow={pct(bar)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-2 bg-field" style={{ width: `${pct(bar)}%` }} />
      </div>
    </div>
  );
}

/** Keeps what is typed until blur, so "0.5" can be typed through "0." without snapping back. */
function HoursInput({ value, onCommit }: { value: number; onCommit: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const n = Number(text);
    if (text !== null && Number.isFinite(n) && n >= 0.25) onCommit(Math.min(24, n));
    setText(null);
  };
  return <input type="number" min={0.25} max={24} step={0.25} className="bg-bezel-2 p-1" value={text ?? value} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />;
}

/** Applications open on this day (the owner's plan). */
export const APPLY_DAY = "2027-01-15";

/** The header's calendar card for a YYYY-MM-DD day: weekday, day, month and the countdown to APPLY_DAY. */
export function dateCard(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  const n = Math.round((Date.parse(`${APPLY_DAY}T00:00:00Z`) - d.getTime()) / 864e5);
  const fmt = (o: Intl.DateTimeFormatOptions, at = d) => at.toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
  const apply = fmt({ day: "numeric", month: "short" }, new Date(`${APPLY_DAY}T00:00:00Z`));
  return {
    weekday: fmt({ weekday: "short" }),
    date: d.getUTCDate(),
    month: fmt({ month: "short" }),
    countdown: n > 0 ? `${n} day${n === 1 ? "" : "s"} to ${apply}` : n === 0 ? "Applying today" : "Applying now",
    // decoration only, like the game's calendar: a fixed pick per day, no forecast
    weather: WEATHER[Math.floor(d.getTime() / 864e5) % WEATHER.length],
  };
}

const WEATHER = ["sun", "cloud", "rain", "fog"] as const;

/** Small line icon for the date card's weather (decorative). */
function WeatherIcon({ kind }: { kind: (typeof WEATHER)[number] }) {
  return (
    <svg className="p4-date-weather" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      {kind === "sun" && (
        <>
          <circle cx="12" cy="12" r="4.5" fill="currentColor" />
          <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
        </>
      )}
      {kind !== "sun" && kind !== "fog" && <path d="M7 16a4 4 0 1 1 .8-7.9A5 5 0 0 1 17.5 9 3.5 3.5 0 0 1 17 16Z" fill="currentColor" stroke="none" />}
      {kind === "rain" && <path d="M8 19l-1 2.5M12 19l-1 2.5M16 19l-1 2.5" />}
      {kind === "fog" && <path d="M4 8h13M6 12h14M3 16h12M8 20h10" />}
    </svg>
  );
}

export const STOPWATCH_KEY = "prep.stopwatch";

/** The running timer saved in localStorage, or null when absent or malformed. */
export function readStopwatch(raw: string | null): { block: string; from: number } | null {
  try {
    const v = JSON.parse(raw ?? "null");
    return v && typeof v.block === "string" && typeof v.from === "number" && Number.isFinite(v.from) ? { block: v.block, from: v.from } : null;
  } catch {
    return null;
  }
}

type Run = { block: string; from: number };

/** The saved run; undefined when site data is blocked (localStorage throws). */
function loadRun(): Run | null | undefined {
  try {
    return readStopwatch(localStorage.getItem(STOPWATCH_KEY));
  } catch {
    return undefined;
  }
}

/** Saves or clears the run; false when localStorage throws (blocked or full). */
function saveRun(run: Run | null): boolean {
  try {
    if (run) localStorage.setItem(STOPWATCH_KEY, JSON.stringify(run));
    else localStorage.removeItem(STOPWATCH_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Whole minutes to log for a run, at least 1. */
export const runMinutes = (secs: number) => Math.max(1, Math.round(secs / 60));

function Stopwatch({ blocks, onLog }: { blocks: Block[]; onLog: (block: string, minutes: number) => void }) {
  const [block, setBlock] = useState("");
  const [from, setFrom] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [pending, setPending] = useState<{ block: string; minutes: string } | null>(null);
  const [note, setNote] = useState("");
  // Whether this tab's run is in localStorage, so Stop can check another tab has not logged it.
  const saved = useRef(false);
  useEffect(() => {
    const run = loadRun();
    if (!run) return;
    saved.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore a run from a closed tab
    setBlock(run.block);
    setFrom(run.from);
  }, []);
  useEffect(() => {
    // Another tab started or stopped the run: follow it.
    const sync = (e: StorageEvent) => {
      if (e.key !== STOPWATCH_KEY && e.key !== null) return;
      const run = readStopwatch(e.key === null ? null : e.newValue);
      saved.current = run !== null;
      setFrom(run ? run.from : null);
      if (run) setBlock(run.block);
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    if (from === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- start the display at once
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [from]);
  const guard = from !== null || pending !== null;
  useEffect(() => {
    if (!guard) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [guard]);
  const secs = from === null ? 0 : Math.max(0, Math.floor((now - from) / 1000));
  // A restored run keeps its block even if today's plan no longer lists it.
  const target = (from !== null && block) || blocks.some((b) => b.id === block) ? block : blocks[0]?.id || "";
  const start = () => {
    const f = Date.now();
    saved.current = saveRun({ block: target, from: f });
    setNote("");
    setBlock(target);
    setFrom(f);
  };
  const stop = () => {
    // undefined = storage unreadable (or never saved): nothing to compare, so log.
    const run = saved.current ? loadRun() : undefined;
    // Clear storage only when it holds this tab's run: a newer run from another tab must survive.
    if (run === undefined || run?.from === from) saveRun(null);
    saved.current = false;
    setFrom(null);
    if (run !== undefined && run?.from !== from) {
      setNote("Already logged in another tab.");
      return;
    }
    setPending({ block: target, minutes: String(runMinutes(Math.floor((Date.now() - (from ?? Date.now())) / 1000))) });
  };
  const logMinutes = pending ? Math.round(Number(pending.minutes)) : 0;
  if (pending)
    return (
      <div className="p4-edit flex flex-wrap items-center gap-2 text-sm">
        <label>
          Minutes
          <input type="number" min={1} step={1} className="ml-1 w-20 bg-bezel-2 p-1" value={pending.minutes} onChange={(e) => setPending({ ...pending, minutes: e.target.value })} />
        </label>
        <button
          className="bg-field px-3 py-1 text-ink"
          disabled={!(logMinutes >= 1)}
          onClick={() => {
            onLog(pending.block, logMinutes);
            setPending(null);
          }}
        >
          Log
        </button>
        <button className="px-3 py-1 underline" onClick={() => setPending(null)}>
          Discard
        </button>
      </div>
    );
  return (
    <div className="p4-edit flex flex-wrap items-center gap-2 text-sm">
      <select aria-label="Block to time" value={target} onChange={(e) => setBlock(e.target.value)} disabled={from !== null} className="bg-bezel-2 p-1">
        {blocks.map((b) => (
          <option key={b.id} value={b.id}>
            {b.title}
          </option>
        ))}
      </select>
      <span className="font-mono">{`${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`}</span>
      {from === null ? (
        <button className="bg-field px-3 py-1 text-ink" disabled={!target} onClick={start}>
          Start
        </button>
      ) : (
        <button className="bg-field px-3 py-1 text-ink" onClick={stop}>
          Stop and log
        </button>
      )}
      {note && <span className="text-dim">{note}</span>}
    </div>
  );
}

/** Company tags shown on a problem row before "+N"; the full list is under Details. */
const COMPANIES_SHOWN = 4;

/** A checkbox inside a 44px label, so the touch target is big while the box stays small. */
function Tick({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="p4-hit">
      <input type="checkbox" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function ProblemRow({ p, it, onPatch }: { p: Problem; it: ItemState | undefined; onPatch: (patch: Partial<ItemState>) => void }) {
  const [open, setOpen] = useState(false);
  const status: Status = it?.status ?? (it?.done ? "solved" : "todo");
  const more = p.companies.length - COMPANIES_SHOWN;
  return (
    <li className="p4-row border-t border-seam py-1">
      <Tick label={`Solved ${p.title}`} checked={status === "solved"} onChange={(on) => onPatch(statusPatch(on ? "solved" : "todo", Date.now(), it))} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <a href={lc(p)} target="_blank" rel="noreferrer" className={status === "solved" ? "text-dim line-through" : ""}>
            {p.num}. {p.title}
          </a>
          <span className={`text-xs ${p.difficulty === "H" ? "text-rec" : p.difficulty === "M" ? "text-amber" : "text-signal"}`}>{DIFF[p.difficulty]}</span>
          {freeCopy(p)}
        </div>
        {p.video?.url && (
          <div className="text-xs">
            <a href={p.video.url} target="_blank" rel="noreferrer">
              Video: {p.video.title}
            </a>{" "}
            <span className="text-dim">({p.video.channel}) {videoNote(p.video)}</span>
          </div>
        )}
        {p.companies.length > 0 && (
          <div className="p4-tags text-xs text-dim">
            {p.companies.slice(0, COMPANIES_SHOWN).map((c) => (
              <span key={c} className="bg-bezel-2">
                {c}
              </span>
            ))}
            {more > 0 && <span className="bg-bezel-2" aria-label={`and ${more} more companies (in Details)`}>+{more}</span>}
          </div>
        )}
      </div>
      <div className="p4-row-side">
        <select aria-label={`Status of ${p.title}`} value={status} onChange={(e) => onPatch(statusPatch(e.target.value as Status, Date.now(), it))} className="bg-bezel-2 text-xs">
          <option value="todo">To do</option>
          <option value="solved">Solved</option>
          <option value="revisit">Revisit</option>
        </select>
        <button data-nav className="text-xs underline" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "Hide" : "Details"}
        </button>
      </div>
      {open && (
        <div className="p4-row-more mt-1 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
          {more > 0 && <p className="text-dim sm:col-span-4">Asked at: {p.companies.join(", ")}</p>}
          <label>
            Attempts
            <input type="number" min={0} className="ml-1 w-14 bg-bezel-2" value={it?.attempts ?? 0} onChange={(e) => onPatch({ attempts: Math.max(0, Number(e.target.value) || 0) })} />
          </label>
          <label>
            Minutes
            <input type="number" min={0} className="ml-1 w-16 bg-bezel-2" value={it?.minutes ?? 0} onChange={(e) => onPatch({ minutes: Math.max(0, Number(e.target.value) || 0) })} />
          </label>
          <label>
            Felt (1-5)
            <input type="number" min={1} max={5} className="ml-1 w-12 bg-bezel-2" value={it?.feel ?? ""} onChange={(e) => onPatch({ feel: e.target.value === "" ? undefined : Math.min(5, Math.max(1, Number(e.target.value) || 1)) })} />
          </label>
          <textarea aria-label={`Notes on ${p.title}`} className="bg-bezel-2 p-1 sm:col-span-4" rows={2} placeholder="What was the trick?" value={it?.note ?? ""} onChange={(e) => onPatch({ note: e.target.value })} />
        </div>
      )}
    </li>
  );
}

function BlockView({ block, items, filters, onPatch }: { block: Block; items: Record<string, ItemState>; filters: Filters; onPatch: (id: string, patch: Partial<ItemState>) => void }) {
  const shown = visibleProblems(block, items, filters);
  const [open, setOpen] = useState(false);
  if (shown === null) return null;
  const frac = blockFraction(block, items);
  const filtering = filters.topic || filters.difficulty || filters.company || filters.status || filters.q;
  return (
    <section className="p4-block mb-3 border border-seam bg-bezel p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Tick label={`Finished ${block.title}`} checked={isDone(items[block.id])} onChange={(on) => onPatch(block.id, on ? { done: Date.now(), status: "solved" } : { done: undefined, status: "todo" })} />
        <h4 className="font-bold">{block.title}</h4>
        <span className="text-xs text-dim">
          {block.topic} · {h1(block.hours)} · {Math.round(frac * 100)}%
        </span>
        <button data-nav className="ml-auto text-xs underline" onClick={() => setOpen(!open)} aria-expanded={open || !!filtering}>
          {open || filtering ? "Collapse" : "Open"}
        </button>
      </div>
      {(open || filtering) && (
        <div className="mt-2">
          {block.videos.length > 0 && block.problems.length > 0 && <p className="text-xs text-dim">Order: watch the theory, solve the problems yourself, use solution videos only when stuck.</p>}
          {block.note && <p className="mb-2 text-xs text-dim">{block.note}</p>}
          {block.videos.length > 0 && (
            <ul className="mb-2 text-sm">
              {block.videos.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-2">
                  <Tick label={`Watched ${v.title}`} checked={isDone(items[v.id])} onChange={(on) => onPatch(v.id, on ? { done: Date.now(), status: "solved" } : { done: undefined, status: "todo" })} />
                  <a href={v.url} target="_blank" rel="noreferrer">
                    {v.channel}: {v.title}
                  </a>
                  <span className="text-xs text-dim">{videoNote(v, block)}</span>
                </li>
              ))}
            </ul>
          )}
          <ul>
            {shown.map((p) => (
              <ProblemRow key={p.id} p={p} it={items[p.id]} onPatch={(patch) => onPatch(p.id, patch)} />
            ))}
          </ul>
          <textarea aria-label={`Notes on ${block.title}`} className="mt-2 w-full bg-bezel-2 p-1 text-xs" rows={2} placeholder="Block notes" value={items[block.id]?.note ?? ""} onChange={(e) => onPatch(block.id, { note: e.target.value })} />
        </div>
      )}
    </section>
  );
}

export function PrepPage() {
  const { data, loading, save, dispatch, retry, canEdit } = usePrep();
  const root = useRef<HTMLDivElement>(null);
  const [today] = useState(() => dayOf(new Date()));
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [resetText, setResetText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState("");

  const prog = useMemo(() => progress(ROADMAP, data.items), [data.items]);
  const fc = useMemo(() => forecast(ROADMAP, data, today), [data, today]);
  const dates = useMemo(
    () => Object.fromEntries(phaseDates(ROADMAP, data.settings).map((d) => [d.id, `${d.from} - ${d.to}`])),
    [data.settings],
  );
  const diff = useMemo(() => solvedByDifficulty(ROADMAP, data.items), [data.items]);
  const queue = useMemo(() => revisionQueue(ROADMAP, data.items, today), [data.items, today]);
  const plan = useMemo(() => todayPlan(ROADMAP, data.items, data.settings.hoursPerDay), [data.items, data.settings.hoursPerDay]);
  const next = useMemo(() => nextUp(ROADMAP, data.items), [data.items]);
  const topics = useMemo(() => [...new Set(allBlocks(ROADMAP).map((b) => b.topic))], []);
  const companies = useMemo(() => [...new Set(allBlocks(ROADMAP).flatMap((b) => b.problems.flatMap((p) => p.companies)))].sort(), []);
  const s = data.settings;
  const patch = (id: string, p: Partial<ItemState>) => dispatch({ t: "item", id, patch: p });
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const nextPhase = next && ROADMAP.find((p) => p.weeks.some((w) => w.blocks.includes(next)));
  const card = dateCard(today);

  function exportJson() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `prep-progress-${today}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function importJson(file: File | undefined) {
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      if (!looksLikePrep(raw)) {
        setImportError("That file is not a progress export.");
        return;
      }
      if (!window.confirm("Replace ALL your progress with this file?")) return;
      dispatch({ t: "replace", data: normalize(raw) });
      setImportError("");
    } catch {
      setImportError("That file is not a progress export.");
    }
  }

  useEffect(() => {
    const el = root.current;
    if (canEdit || !el) return;
    // View only (the server enforces it too: PUT /api/prep is admin only in stream-backend prep_api.put_state).
    // Disable every edit control, including those that mount later (an expanded block or row).
    const lock = () =>
      el.querySelectorAll<HTMLInputElement>("input, select, textarea, button").forEach((c) => {
        if (!c.hasAttribute("data-nav")) c.disabled = true;
      });
    lock();
    const watch = new MutationObserver(lock);
    watch.observe(el, { childList: true, subtree: true });
    return () => watch.disconnect();
  });

  useEffect(() => {
    const el = root.current;
    if (loading || !el) return;
    // Click: a scanline flash on the button or checkbox (CSS .p4-flash, hidden under reduced motion).
    const flash = (e: MouseEvent) => {
      const t = (e.target as Element).closest?.("button, .p4-hit");
      if (!t) return;
      t.classList.remove("p4-flash");
      void (t as HTMLElement).offsetWidth; // restart the animation on a second click
      t.classList.add("p4-flash"); // left on: the flash ends at opacity 0
    };
    el.addEventListener("click", flash);
    // Progress bars fill the first time each comes into view.
    const bars = el.querySelectorAll('[role="progressbar"]');
    const seen = (b: Element) => b.classList.add("p4-seen");
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === "undefined") bars.forEach(seen);
    else {
      io = new IntersectionObserver((es) => es.forEach((x) => x.isIntersecting && (seen(x.target), io?.unobserve(x.target))), { threshold: 0.5 });
      bars.forEach((b) => io?.observe(b));
    }
    return () => {
      el.removeEventListener("click", flash);
      io?.disconnect();
    };
  }, [loading]);

  if (loading)
    return (
      <div className="p4">
        <p className="p4-tuning" role="status">
          <span>Loading the plan…</span>
        </p>
      </div>
    );

  return (
    <div className={canEdit ? "p4" : "p4 p4-ro"} ref={root}>
    <div className="p4-power" aria-hidden="true">
      <i />
      <b />
    </div>
    <main className="mx-auto w-full max-w-[1800px] px-4 py-6 text-paper sm:px-8 xl:px-12">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-3xl font-bold uppercase">Interview prep</h1>
          <p className="text-dim">SDE-2 roadmap · {Math.round(prog.pct)}% done · {h1(prog.remaining)} left</p>
        </div>
        <div className="p4-side">
          <div className="p4-date">
            <span className="p4-date-month">{card.month}</span>
            <span className="p4-date-day">{card.date}</span>
            <span className="p4-date-weekday">{card.weekday}</span>
            <WeatherIcon kind={card.weather} />
            <span className="p4-date-count">{card.countdown}</span>
          </div>
          {!canEdit && <p className="text-dim">View only</p>}
          {canEdit && (
            <p role="status" className={save === "error" ? "text-rec" : "text-dim"}>
              {save === "saving" ? "Saving…" : save === "error" ? "Not saved. " : "Saved"}
              {save === "error" && (
                <button className="underline" onClick={() => void retry()}>
                  Retry
                </button>
              )}
            </p>
          )}
        </div>
      </header>

      <div className="p4-ticker" aria-hidden="true">
        {[0, 1].map((k) => (
          <span key={k}>{Array(4).fill(next ? `Next up ◆ ${next.title} ◆ ${nextPhase?.title ?? ""} ◆ ${h1(next.hours)}` : "Everything is done ◆ go do mocks").join(" ✦ ")} ✦ </span>
        ))}
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="p4-stat border border-seam bg-bezel p-3">
          <div className="text-xs text-dim">Finish date</div>
          <div className="text-xl font-bold">{fc.finish}</div>
          <div className="text-xs text-dim">planned {fc.plannedFinish}</div>
        </div>
        <div className="p4-stat border border-seam bg-bezel p-3">
          <div className="text-xs text-dim">Pace</div>
          <div className={`text-xl font-bold ${fc.behindDays > 0 ? "text-rec" : "text-signal"}`}>
            {fc.behindDays > 0 ? `Behind ${days(fc.behindDays)}` : fc.behindDays < 0 ? `Ahead ${days(fc.behindDays)}` : "On track"}
          </div>
        </div>
        <div className="p4-stat border border-seam bg-bezel p-3">
          <div className="text-xs text-dim">Streak</div>
          <div className="text-xl font-bold">{days(streak(data, today))}</div>
        </div>
        <div className="p4-stat border border-seam bg-bezel p-3">
          <div className="text-xs text-dim">Time logged</div>
          <div className="text-xl font-bold">{h1(fc.loggedHours)}</div>
        </div>
      </div>

      <section className="mb-4 border border-seam bg-bezel p-3" aria-label="Today">
        <h2 className="mb-2 font-bold uppercase">Today ({h1(s.hoursPerDay)})</h2>
        {queue.length > 0 && (
          <div className="mb-3">
            <h3 className="text-sm text-amber">Revise today ({queue.length})</h3>
            <ul>
              {queue.map((p) => (
                <li key={p.id} className="flex items-center gap-2 text-sm">
                  <a href={lc(p)} target="_blank" rel="noreferrer">
                    {p.num}. {p.title}
                  </a>
                  {freeCopy(p)}
                  <button className="p4-edit ml-auto bg-bezel-2 px-2" onClick={() => patch(p.id, revisedPatch(data.items[p.id], today))}>
                    Revised
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-dim">Gaps: {REVISION_DAYS.join(", ")} days.</p>
          </div>
        )}
        {plan.length === 0 ? (
          <p>Everything is done. Go do mocks.</p>
        ) : (
          <ul className="mb-3 text-sm">
            {plan.map(({ block, hoursLeft }) => (
              <li key={block.id}>
                {block.title} <span className="text-dim">({h1(hoursLeft)} left)</span>
              </li>
            ))}
          </ul>
        )}
        <Stopwatch blocks={plan.map((x) => x.block)} onLog={(block, minutes) => dispatch({ t: "log", entry: { at: Date.now(), block, minutes } })} />
        {next && (
          <button data-nav className="mt-2 text-sm underline" onClick={() => document.getElementById(`b-${next.id}`)?.scrollIntoView?.({ behavior: "smooth" })}>
            Next up: {next.title} ({nextPhase?.title})
          </button>
        )}
      </section>

      <section className="mb-4 grid gap-4 border border-seam bg-bezel p-3 sm:grid-cols-2" aria-label="Progress">
        <div>
          <h2 className="mb-2 font-bold uppercase">Phases</h2>
          {prog.byPhase.map((b) => (
            <BarView key={b.key} label={ROADMAP.find((p) => p.id === b.key)?.title ?? b.key} bar={b} />
          ))}
        </div>
        <div>
          <h2 className="mb-2 font-bold uppercase">Problems solved</h2>
          {(["E", "M", "H"] as const).map((d) => (
            <BarView key={d} label={DIFF[d]} bar={diff[d]} text={`${diff[d].done}/${diff[d].total}`} />
          ))}
        </div>
        {/* a full-width row under the two short lists, in columns, so no tall column leaves a gap beside it */}
        <div className="sm:col-span-2">
          <h2 className="mb-2 font-bold uppercase">Topics</h2>
          <div className="p4-topics gap-x-6 sm:columns-2 lg:columns-3">
            {prog.byTopic.map((b) => (
              <BarView key={b.key} label={b.key} bar={b} />
            ))}
          </div>
        </div>
      </section>

      <section className="mb-4 border border-seam bg-bezel p-3 text-sm" aria-label="Settings">
        <h2 className="mb-2 font-bold uppercase">Settings</h2>
        <div className="p4-set-fields p4-edit">
          <label>
            Start
            <input type="date" className="bg-bezel-2 p-1" value={s.start} onChange={(e) => e.target.value && dispatch({ t: "settings", patch: { start: e.target.value } })} />
          </label>
          <label>
            Hours/day
            <HoursInput value={s.hoursPerDay} onCommit={(n) => dispatch({ t: "settings", patch: { hoursPerDay: n } })} />
          </label>
          <label>
            Days off/week
            <input type="number" min={0} max={6} className="bg-bezel-2 p-1" value={s.daysOff} onChange={(e) => dispatch({ t: "settings", patch: { daysOff: Math.min(6, Math.max(0, Math.round(Number(e.target.value) || 0))) } })} />
          </label>
          <label>
            Language
            <input className="bg-bezel-2 p-1" placeholder="Java / Python" value={s.language} onChange={(e) => dispatch({ t: "settings", patch: { language: e.target.value } })} />
          </label>
        </div>
        <div className="p4-set-files">
          <button data-nav className="bg-bezel-2 px-3 py-1" onClick={exportJson}>
            Export
          </button>
          <button className="p4-edit bg-bezel-2 px-3 py-1" onClick={() => fileRef.current?.click()}>
            Import
          </button>
          <input ref={fileRef} type="file" accept="application/json" hidden aria-label="Import progress file" onChange={(e) => void importJson(e.target.files?.[0])} />
          {importError && <span className="text-rec">{importError}</span>}
        </div>
        <div className="p4-danger p4-edit">
          <h3 className="mb-1 font-bold uppercase">Reset progress</h3>
          <p className="mb-2 text-xs text-dim">Clears every tick, status and log entry. Settings stay.</p>
          <div className="flex flex-wrap items-end gap-3">
            <label>
              Reset: type RESET
              <input className="bg-bezel-2 p-1" value={resetText} onChange={(e) => setResetText(e.target.value)} />
            </label>
            <button
              className="bg-rec px-3 py-1 text-ink disabled:opacity-40"
              disabled={resetText !== "RESET"}
              onClick={() => {
                dispatch({ t: "replace", data: normalize({ settings: s }) });
                setResetText("");
              }}
            >
              Reset progress
            </button>
          </div>
        </div>
      </section>

      <section className="mb-4 flex flex-wrap gap-2 text-sm" aria-label="Filters">
        <input data-nav aria-label="Search" placeholder="Search" className="bg-bezel-2 p-1" value={filters.q} onChange={(e) => set("q", e.target.value)} />
        <select data-nav aria-label="Topic" className="bg-bezel-2 p-1" value={filters.topic} onChange={(e) => set("topic", e.target.value)}>
          <option value="">All topics</option>
          {topics.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select data-nav aria-label="Difficulty" className="bg-bezel-2 p-1" value={filters.difficulty} onChange={(e) => set("difficulty", e.target.value as Filters["difficulty"])}>
          <option value="">Any difficulty</option>
          <option value="E">Easy</option>
          <option value="M">Medium</option>
          <option value="H">Hard</option>
        </select>
        <select data-nav aria-label="Company" className="bg-bezel-2 p-1" value={filters.company} onChange={(e) => set("company", e.target.value)}>
          <option value="">Any company</option>
          {companies.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select data-nav aria-label="Status" className="bg-bezel-2 p-1" value={filters.status} onChange={(e) => set("status", e.target.value as Filters["status"])}>
          <option value="">Any status</option>
          <option value="todo">To do</option>
          <option value="solved">Solved</option>
          <option value="revisit">Revisit</option>
        </select>
        <button data-nav className="underline" onClick={() => setFilters(NO_FILTERS)}>
          Clear
        </button>
      </section>

      {ROADMAP.map((phase) => (
        <section key={phase.id} className="mb-6">
          <button data-nav className="p4-phase mb-2 w-full text-left text-xl font-bold uppercase" aria-expanded={!collapsed[phase.id]} onClick={() => setCollapsed((c) => ({ ...c, [phase.id]: !c[phase.id] }))}>
            {collapsed[phase.id] ? "▸" : "▾"} {phase.title} <span className="text-sm font-normal text-dim">{dates[phase.id]}</span>
          </button>
          {!collapsed[phase.id] &&
            phase.weeks.map((w) => (
              <div key={w.id} className="mb-3">
                <h3 className="p4-week mb-1 text-sm uppercase text-dim">{w.title}</h3>
                {w.blocks.map((b) => (
                  <div key={b.id} id={`b-${b.id}`}>
                    <BlockView block={b} items={data.items} filters={filters} onPatch={patch} />
                  </div>
                ))}
              </div>
            ))}
        </section>
      ))}
    </main>
    </div>
  );
}
