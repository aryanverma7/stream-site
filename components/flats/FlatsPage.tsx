"use client";

import { Backdrop, FootWord, TitleShards } from "./Backdrop";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import "./flats.css";
import { SITE_NAMES, siteName, useFlatImport } from "@/lib/flatImport";
import {
  arrange,
  DEFAULT_QUERY,
  fetchingWhat,
  lakhCrore,
  NEARBY,
  useFlatMe,
  useFlatSearch,
  type FlatJob,
  type FlatMe,
  type FlatQuery,
  type FlatResult,
  type Listing,
  type SortKey,
  type SourceStatus,
} from "@/lib/useFlatSearch";
import { inList, LIST_KINDS, useFlatLists, useFlatMarks, useHousehold, type FlatMarks, type ListKind } from "@/lib/useHousehold";
import { FlatCard, FURNISHING_LABEL, words } from "./FlatCard";
import { CardHousehold, ContactBook, HouseholdPanel, ReadError, UndoToast } from "./Household";
import { ImportPanel } from "./ImportPanel";
import { Suggest } from "./Suggest";
import { PageLoader } from "@/components/PageLoader";
import { WidgetLoader } from "@/components/WidgetLoader";

const FONTS = "https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,700;1,700;1,800;1,900&family=Barlow:wght@400;500;600;700&family=Archivo:wght@800;900&display=swap";

const SOCIETY = [
  { id: "strict", label: "Society only", line: "Only flats the evidence clearly puts in a society (score 4+)." },
  { id: "likely", label: "Likely too", line: "Also flats that are probably in a society (score 2-3)." },
  { id: "any", label: "Any", line: "Every building, standalone ones included." },
] as const;
const TENANTS: [string, string][] = [["", "Any"], ["family", "Family"], ["bachelor_male", "Bachelors (men)"], ["bachelor_female", "Bachelors (women)"]];
const POSTED: [string | null, string][] = [[null, "Both"], ["owner", "Owner"], ["agent", "Agent"]];
const SORTS: [SortKey, string][] = [["sent", "Best match"], ["society", "Society score"], ["price", "Price, low first"], ["area", "Area, large first"], ["newest", "Newest"]];
const ERROR_NAMES: Record<string, string> = { nearby: "Nearby places", commute: "Commute" };
/** An `errors` key as a person reads it: the hub sends `site:area` for one area of a site ("squareyards:Whitefield"). */
export function errorLabel(k: string): string {
  const [site, ...rest] = k.split(":");
  const name = Object.hasOwn(ERROR_NAMES, site) ? ERROR_NAMES[site] : siteName(site);
  return rest.length ? `${name} · ${rest.join(":")}` : name;
}

/** A hub error in plain words: never a Python type name or a raw HTTP message. */
export function plainReason(v: string): string {
  if (/hub restarted/i.test(v)) return "stopped: the hub restarted";
  if (/timeout|timed out/i.test(v)) return "timed out";
  if (/\b5\d\d\b/.test(v)) return "site error";
  if (/block/i.test(v)) return "blocked by the site";
  if (/page limit/i.test(v)) return "hourly page limit reached";
  return "could not load";
}

/**
 * The Problems box's lines. Site keys (`site` or `site:area`) are grouped per site: every area failed (or a bare
 * `site` key) is one "all areas" line, some areas with one reason is one line naming them, mixed reasons one line per
 * area. Any other key (nearby, commute, geocode:<area>, office ...) is shown as the hub sent it.
 */
export function problemLines(errors: Record<string, string>, sources?: Record<string, SourceStatus>): { label: string; reason: string }[] {
  const out: { label: string; reason: string }[] = [];
  const sites = new Map<string, { whole?: string; areas: [string, string][] }>();
  for (const [k, v] of Object.entries(errors)) {
    const [site, ...rest] = k.split(":");
    if (!Object.hasOwn(SITE_NAMES, site) && !Object.hasOwn(sources ?? {}, site)) {
      out.push({ label: errorLabel(k), reason: v });
      continue;
    }
    const g = sites.get(site) ?? { areas: [] };
    if (rest.length) g.areas.push([rest.join(":"), plainReason(v)]);
    else g.whole = plainReason(v);
    sites.set(site, g);
  }
  const lines: { label: string; reason: string }[] = [];
  for (const [site, g] of sites) {
    const name = siteName(site);
    const reasons = [...new Set(g.areas.map(([, r]) => r))];
    const total = (sources && Object.hasOwn(sources, site) ? sources[site].areas_total : 0) ?? 0;
    if (g.whole || (total > 0 && g.areas.length >= total)) {
      lines.push({ label: `${name} – all areas:`, reason: g.whole ?? (reasons.length === 1 ? reasons[0] : "could not load") });
    } else if (reasons.length === 1) {
      lines.push({ label: `${name} – ${g.areas.map(([a]) => a).join(", ")}`, reason: reasons[0] });
    } else {
      for (const [a, r] of g.areas) lines.push({ label: `${name} – ${a}:`, reason: r });
    }
  }
  return [...lines, ...out];
}

type View = "search" | "results" | "detail" | "lists" | "household";
type Section = "search" | "lists" | "household";
const HINTS: Record<View, string> = {
  search: "Set the search, then Search",
  results: "Details, reveal a contact or open the listing",
  detail: "Every site's price for this flat",
  lists: "What the household marked",
  household: "Who is in, and the sites you signed in to",
};

const SECTIONS: [Section, string][] = [
  ["search", "Find flats"],
  ["lists", "Our lists"],
  ["household", "Household"],
];

const TOUR_KEY = "flats.tour.done";
const tourDue = () => {
  try {
    return localStorage.getItem(TOUR_KEY) !== "1";
  } catch {
    return false; // storage blocked: no tour
  }
};
const onStorage = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

/** First visit only: three short steps above the form, never in its way; closing it is remembered. */
export function FirstVisit() {
  // The static render (server snapshot) never shows the tour; the browser reads the stored flag.
  const due = useSyncExternalStore(onStorage, tourDue, () => false);
  const [closed, setClosed] = useState(false);
  if (!due || closed) return null;
  const close = () => {
    setClosed(true);
    try {
      localStorage.setItem(TOUR_KEY, "1");
    } catch {
      /* storage blocked: closes for this visit only */
    }
  };
  return (
    <aside className="p3r-tour" aria-label="How this works">
      <ol>
        <li>Pick rent or buy, a city, and the areas you like (or your offices, to find areas by travel time).</li>
        <li>Press Search. It takes a minute or two; each site shows its progress.</li>
        <li>Mark flats you like. To see an owner&apos;s number, sign in to that site under Household.</li>
      </ol>
      <button type="button" className="p3r-small" onClick={close}>
        Got it
      </button>
    </aside>
  );
}

/** The flat finder in its Persona 3 Reload-style look: sign-in, then search -> results -> one listing. */
export function FlatsPage() {
  const me = useFlatMe();
  // The click effects (lib/sakuga) switch to their moonlight variants while <html> wears .p3r-on (not .p3r, or every .p3r rule would hit the root).
  useEffect(() => {
    document.documentElement.classList.add("p3r-on");
    return () => document.documentElement.classList.remove("p3r-on");
  }, []);
  return (
    <div className="p3r">
      {/* React hoists this into <head>; only this page loads these faces. */}
      <link rel="stylesheet" href={FONTS} precedence="default" />
      <Backdrop />
      <FootWord />
      <main className="p3r-main">
        {me === undefined ? (
          <PageLoader label="Checking who you are" />
        ) : me === null ? (
          <SignedOut />
        ) : (
          <Finder me={me} />
        )}
      </main>
    </div>
  );
}

function Title() {
  return (
    <div className="p3r-titlebox">
      <h1 className="p3r-title">
        Flat <span>finder</span>
      </h1>
      <TitleShards />
    </div>
  );
}

function SignedOut() {
  return (
    <section className="p3r-gate p3r-in" aria-label="Sign in">
      <Title />
      <p className="p3r-sub">Rental and resale flats in societies, from several sites at once, with the commute to two offices.</p>
      <a className="p3r-go" href="/auth/login?next=/flats">
        Sign in with GitHub
      </a>
    </section>
  );
}

function Finder({ me }: { me: FlatMe }) {
  const s = useFlatSearch();
  const imp = useFlatImport();
  const hh = useHousehold();
  const marks = useFlatMarks(me.username, hh.reload);
  const { loadBook } = marks;
  const [view, setView] = useState<View>("search");
  const [detail, setDetail] = useState<Listing | null>(null);
  const [detailFrom, setDetailFrom] = useState<"results" | "lists">("results");
  // Kept here, not in Results, so coming back from a listing keeps the sort, filter, hidden toggle and list tab.
  const [sort, setSort] = useState<SortKey | null>(null);
  const [text, setText] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [tab, setTab] = useState<ListKind>("liked");
  useEffect(() => {
    if (hh.mem) void loadBook();
  }, [hh.mem, loadBook]);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  // A view change moves focus to the new view's heading, so a screen reader hears where it landed.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [view]);
  const go = (v: View) => {
    setView(v);
    window.scrollTo({ top: 0 });
  };
  const open = (l: Listing, from: "results" | "lists") => {
    setDetail(l);
    setDetailFrom(from);
    marks.viewed(l);
    go("detail");
  };
  const extra = (l: Listing, clearDislike = false, hint = false) => (
    <CardHousehold
      l={l}
      marks={marks}
      canReveal={hh.canReveal(l.source)}
      clearDislike={clearDislike}
      revealHint={hint && hh.sites.some((s) => s.site === l.source) ? "To see the owner's number, sign in to this site under Household." : undefined}
    />
  );
  const section: Section = view === "lists" || view === "household" ? view : view === "detail" && detailFrom === "lists" ? "lists" : "search";
  // A page from the bookmarklet needs an answer on the search view, where the import panel is.
  // Adjusted during render (React's pattern for state that follows other state), not in an effect.
  const arrived = !!(imp.pending || imp.askMode);
  const [wasArrived, setWasArrived] = useState(false);
  if (arrived !== wasArrived) {
    setWasArrived(arrived);
    if (arrived) setView("search");
  }
  // A Show hidden rerun the hub took but whose job then failed: the toggle goes back off beside the failure.
  const [seenJob, setSeenJob] = useState(s.job);
  if (s.job !== seenJob) {
    setSeenJob(s.job);
    if (s.job?.status === "failed" && s.withHidden) setShowHidden(false);
  }

  return (
    <>
      <div className="p3r-top">
        <DateStrip />
        <div className="p3r-who">
          {me.role === "admin" && (
            <a href="/admin" className="p3r-back">
              Control room
            </a>
          )}
          <span>{me.username}</span>
          <form method="post" action="/auth/logout">
            <button type="submit" className="p3r-small">
              Log out
            </button>
          </form>
        </div>
      </div>
      <div className="p3r-stage">
      <nav aria-label="Flat finder" className="p3r-nav">
        <Title />
        <Menu small label="Sections" items={SECTIONS} value={section} onPick={(v) => go(v)} />
      </nav>
      <div key={`v-${view}`} className="p3r-view">
        {view === "search" && (
          <>
            <h2 ref={heading} tabIndex={-1} className="p3r-viewname">
              Search
            </h2>
            <FirstVisit />
            <SearchPanel
                {...s}
                admin={me.role === "admin"}
                onSearch={async () => {
                  if (await s.search()) {
                    setSort(null);
                    setText("");
                    setShowHidden(false);
                    marks.newSearch();
                    go("results");
                  }
                }}
                onResults={s.job ? () => go("results") : undefined}
              />
            <ImportToggle imp={imp} open={arrived} />
          </>
        )}
        {view === "results" && (
          <>
            <ViewBar heading={heading} name="Results" back="‹ Change search" onBack={() => go("search")} />
            <Results
              job={s.job}
              error={s.error}
              sessionExpired={s.sessionExpired}
              restarted={s.restarted}
              reconnecting={s.reconnecting}
              mode={s.lastMode ?? s.query.mode}
              sort={sort}
              setSort={setSort}
              text={text}
              setText={setText}
              showHidden={showHidden}
              setShowHidden={async (v) => {
                setShowHidden(v);
                // The hub sends hidden flats only when asked, so showing them runs the last search again with them;
                // if the hub refuses, the toggle goes back off and Results shows its error.
                if (v && !s.withHidden) {
                  if (await s.search(true, true)) marks.newSearch();
                  else setShowHidden(false);
                }
              }}
              withHidden={s.withHidden}
              marks={marks}
              extra={extra}
              onOpen={(l) => open(l, "results")}
              onSearch={() => go("search")}
            />
          </>
        )}
        {view === "detail" && detail && (
          <>
            <ViewBar heading={heading} name="Listing" back={detailFrom === "lists" ? "‹ Lists" : "‹ Results"} onBack={() => go(detailFrom)} />
            <FlatCard l={marks.view(detail)} mode={detail.mode ?? s.query.mode} i={0} detail extra={extra(marks.view(detail), false, true)} />
          </>
        )}
        {view === "lists" && (
          <>
            <h2 ref={heading} tabIndex={-1} className="p3r-viewname">
              Lists
            </h2>
            <Lists marks={marks} tab={tab} setTab={setTab} extra={extra} onOpen={(l) => open(l, "lists")} onFind={() => go("search")} />
          </>
        )}
        {view === "household" && (
          <>
            <h2 ref={heading} tabIndex={-1} className="p3r-viewname">
              Household
            </h2>
            <div className="p3r-grid">
              <HouseholdPanel hh={hh} me={me.username} />
              {hh.mem && <ContactBook marks={marks} />}
            </div>
          </>
        )}
      </div>
      </div>
      <p className="p3r-hint" aria-hidden="true">
        <span>{view === "results" && s.job?.status === "running" ? "Searching the sites" : HINTS[view]}</span>
      </p>
      <UndoToast marks={marks} />
    </>
  );
}

/** The household's lists, one tab each with its count; a mark changes them at once. */
const LIST_EMPTY: Record<string, string> = {
  liked: "Like a flat in the results and it lands here.",
  disliked: "Flats someone marked Not for us land here, hidden from the results.",
  called: "Mark called on a flat once you have phoned it.",
};

function Lists({ marks, tab, setTab, extra, onOpen, onFind }: { marks: FlatMarks; tab: ListKind; setTab: (k: ListKind) => void; extra: (l: Listing, clearDislike?: boolean) => ReactNode; onOpen: (l: Listing) => void; onFind: () => void }) {
  const { lists, readAt, error, retry } = useFlatLists(marks.version);
  const of = (k: ListKind) => (lists[k] ?? []).map((l) => ({ ...marks.view(l, readAt), hidden: false })).filter((l) => inList(l, k));
  const items = LIST_KINDS.map(([k, label]) => [k, `${label} (${lists[k] ? of(k).length : "…"})`] as [ListKind, string]);
  const shown = of(tab);
  return (
    <section aria-label="Lists">
      <div className="p3r-tabs">
        <Menu small tabs label="Lists" items={items} value={tab} onPick={setTab} />
      </div>
      {error && <ReadError what="your lists" error={error} onRetry={retry} />}
      {!lists[tab] && !error ? (
        <WidgetLoader label="Reading your lists…" className="p3r-wl" />
      ) : lists[tab] && shown.length === 0 ? (
        <Empty text="Nothing here yet." line={LIST_EMPTY[tab] ?? "Mark flats in the results and they land here."} action="Find flats" onAction={onFind} />
      ) : (
        <div className="p3r-cards" style={{ marginTop: "1rem" }}>
          {shown.map((l, i) => (
            <FlatCard key={`${l.source}:${l.id}`} l={l} mode={l.mode} i={i} onOpen={() => onOpen(l)} extra={extra(l, tab === "disliked")} />
          ))}
        </div>
      )}
    </section>
  );
}

/** An empty or stopped state: what happened, what to do next, and the button for it. */
function Empty({ text, line, action, onAction }: { text: ReactNode; line?: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <div className="p3r-empty p3r-in">
      <p className="p3r-empty-h">{text}</p>
      {line && <p className="p3r-note">{line}</p>}
      {action && onAction && (
        <button type="button" className="p3r-small is-main" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  );
}

function ViewBar({ heading, name, back, onBack }: { heading: React.RefObject<HTMLHeadingElement | null>; name: string; back: string; onBack: () => void }) {
  return (
    <div className="p3r-viewbar">
      <button type="button" className="p3r-small" onClick={onBack}>
        {back}
      </button>
      <h2 ref={heading} tabIndex={-1} className="p3r-viewname">
        {name}
      </h2>
    </div>
  );
}

function Field({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="p3r-field" role="group" aria-label={label}>
      <span className="p3r-label">{label}</span>
      {children}
      {note && <p className="p3r-note">{note}</p>}
    </div>
  );
}

function Chip({ on, onClick, children, label }: { on: boolean; onClick: () => void; children: ReactNode; label?: string }) {
  return (
    <button type="button" className="p3r-chip" aria-pressed={on} aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
}

/**
 * A slanted menu. One cyan highlight sits behind the buttons and slides to the chosen one (transform only: the
 * highlight is 100px wide and scaled to the button). Until it has been measured the chosen button keeps its own fill.
 */
export function Menu<T extends string>({ label, items, value, onPick, small = false, tabs = false }: { label: string; items: [T, string][]; value: T; onPick: (v: T) => void; small?: boolean; tabs?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [slide, setSlide] = useState(false);
  const key = items.map(([, l]) => l).join("|");
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      const b = el.querySelector<HTMLElement>('button[aria-pressed="true"], button[aria-selected="true"]');
      setBar(b && b.offsetWidth ? { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight } : null);
    };
    // Placed from a frame callback, never in the effect body, so no state is set synchronously inside the effect.
    const id = requestAnimationFrame(place);
    // The display face loads late and widens every button, and a resize can wrap the row: follow both.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    ro?.observe(el);
    el.querySelectorAll("button").forEach((b) => ro?.observe(b));
    return () => {
      cancelAnimationFrame(id);
      ro?.disconnect();
    };
  }, [value, key]);
  // The first placement lands without sliding; every later one slides.
  useEffect(() => {
    if (!bar || slide) return;
    const id = requestAnimationFrame(() => setSlide(true));
    return () => cancelAnimationFrame(id);
  }, [bar, slide]);
  const style: CSSProperties | undefined = bar ? { transform: `translate(${bar.x}px, ${bar.y}px) scaleX(${bar.w / 100})`, height: bar.h } : undefined;
  return (
    <div ref={box} className={`p3r-menu${small ? " is-small" : ""}${bar ? " has-bar" : ""}`} role={tabs ? "tablist" : "group"} aria-label={label}>
      {bar && <span className={`p3r-menu-bar${slide ? " is-sliding" : ""}`} style={style} aria-hidden="true" />}
      {items.map(([v, l], i) => (
        <button key={v} type="button" {...(tabs ? { role: "tab", "aria-selected": value === v } : { "aria-pressed": value === v })} style={{ ["--i" as string]: i }} onClick={() => onPick(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

const PHASES = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
const SYNODIC = 29.530588853;
/** The moon's age as a fraction of its cycle (0 new, 0.5 full) and its name, counted from a known new moon (2000-01-06 18:14 UTC). */
export function moonPhase(d: Date): { p: number; name: string } {
  const days = (d.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000;
  const p = (((days % SYNODIC) + SYNODIC) % SYNODIC) / SYNODIC;
  return { p, name: PHASES[Math.round(p * 8) % 8] };
}

/** The lit part of a moon of radius r centred on (r, r): the lit half circle, then back along the terminator (a half ellipse). */
export function moonPath(p: number, r = 10): string {
  const waxing = p < 0.5;
  const rx = +(Math.abs(Math.cos(2 * Math.PI * p)) * r).toFixed(2);
  const back = waxing ? (p < 0.25 ? 0 : 1) : p > 0.75 ? 1 : 0;
  return `M${r} 0A${r} ${r} 0 0 ${waxing ? 1 : 0} ${r} ${2 * r}A${rx} ${r} 0 0 ${back} ${r} 0Z`;
}

/** Today's date and the moon's phase, top right. Rendered only after sign-in, so never in the static HTML. */
function DateStrip() {
  const [now] = useState(() => new Date());
  const m = moonPhase(now);
  return (
    <p className="p3r-date">
      <time dateTime={`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`}>
        <b>{now.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</b> <span>{now.toLocaleDateString("en-GB", { weekday: "short" })}</span>
      </time>
      <svg className="p3r-date-moon" viewBox="-1 -1 22 22" aria-hidden="true">
        <circle cx="10" cy="10" r="10" />
        <path d={moonPath(m.p)} />
      </svg>
      <span className="p3r-date-phase">{m.name}</span>
    </p>
  );
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const num = (v: string) => (v === "" ? null : Math.max(0, Math.round(Number(v))) || null);

function MinMax({ min, max, onMin, onMax, unit }: { min: number | null; max: number | null; onMin: (v: number | null) => void; onMax: (v: number | null) => void; unit: string }) {
  return (
    <div className="p3r-row">
      <input type="number" min={0} inputMode="numeric" placeholder={`Min ${unit}`} aria-label={`Minimum ${unit}`} value={min ?? ""} onChange={(e) => onMin(num(e.target.value))} />
      <input type="number" min={0} inputMode="numeric" placeholder={`Max ${unit}`} aria-label={`Maximum ${unit}`} value={max ?? ""} onChange={(e) => onMax(num(e.target.value))} />
    </div>
  );
}

/** A minutes box that may be cleared while typing: an empty box searches with the fallback and shows it again on blur. */
function Minutes({ min, label, value, fallback, onChange }: { min: number; label: string; value: number; fallback: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={min}
      max={240}
      aria-label={label}
      value={draft ?? value}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        onChange(v === "" || !Number.isFinite(Number(v)) ? fallback : Math.max(0, Math.round(Number(v))));
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

function Offices({ q, setQuery }: { q: FlatQuery; setQuery: (p: Partial<FlatQuery>) => void }) {
  const set = (i: number, patch: Partial<FlatQuery["offices"][number]>) => setQuery({ offices: q.offices.map((o, k) => (k === i ? { ...o, ...patch } : o)) });
  return (
    <>
      {q.offices.map((o, i) => (
        <Field key={i} label={`Office ${i + 1}`}>
          <div className="p3r-row p3r-office">
            <input type="text" value={o.label} aria-label={`Office ${i + 1} name`} placeholder={i ? "Roommate" : "Me"} onChange={(e) => set(i, { label: e.target.value })} />
            <Suggest kind="place" label={`Office ${i + 1} address`} placeholder="Office address" required value={o.address} onChange={(v) => set(i, { address: v })} />
          </div>
        </Field>
      ))}
      <Field label="Max travel time" note="Average of Wednesday 9 and 10 am to the office and 4:30 and 5:30 pm back.">
        <Minutes min={5} label="Max travel time in minutes" value={q.max_ttt_min} fallback={60} onChange={(v) => setQuery({ max_ttt_min: v })} />
      </Field>
      <Field label="Travel by">
        <div className="p3r-chips">
          <Chip on={q.travel_mode === "car"} onClick={() => setQuery({ travel_mode: "car" })}>
            Car
          </Chip>
          <Chip on={q.travel_mode === "motorcycle"} onClick={() => setQuery({ travel_mode: "motorcycle" })}>
            Bike
          </Chip>
        </div>
      </Field>
    </>
  );
}

/** The import panel, folded away: the hub reads every site itself now, so this is only a fallback (and the only way in for sites it may not search). */
function ImportToggle({ imp, open }: { imp: ReturnType<typeof useFlatImport>; open: boolean }) {
  const [pick, setPick] = useState<boolean | null>(null);
  // A page that just arrived opens it (dropping an older click); a click decides after that.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setPick(null);
  }
  const shown = pick ?? open;
  return (
    <div className="p3r-importbar">
      <button type="button" className="p3r-small" aria-expanded={shown} onClick={() => setPick(!shown)}>
        {shown ? "Hide import" : "Can’t find a site’s flats? Import a page"}
      </button>
      {shown && <ImportPanel imp={imp} />}
    </div>
  );
}

type SearchProps = ReturnType<typeof useFlatSearch> & { admin: boolean; onSearch: () => void; onResults?: () => void };

function SearchPanel({ options, query: q, setQuery, error, sessionExpired, keysMissing, running, onSearch, onResults, admin }: SearchProps) {
  const [area, setArea] = useState("");
  const [more, setMore] = useState(false);
  const buy = q.mode === "buy";
  const commute = q.search_mode === "commute";
  const addArea = (picked?: string) => {
    const a = (picked ?? area).trim();
    if (a && !q.areas.includes(a) && q.areas.length < 10) setQuery({ areas: [...q.areas, a] });
    setArea("");
  };
  // Filters hidden behind "More filters" that differ from their defaults, so a folded form never hides a narrowing.
  const extras = [
    q.carpet_min || q.carpet_max, q.furnishing.length, q.must_have.length, q.nearby_required.length, q.tenant, q.posted_by,
    q.society !== DEFAULT_QUERY.society, !commute && q.radius_km !== DEFAULT_QUERY.radius_km, commute && q.max_gap_min !== DEFAULT_QUERY.max_gap_min,
    q.sources.length !== DEFAULT_QUERY.sources.length || q.sources.some((x) => !DEFAULT_QUERY.sources.includes(x)) || !q.include_imported,
  ].filter(Boolean).length;
  // Every site offered, plus any saved one that no longer is (browser switched off, another account on this browser):
  // it keeps a checkbox so it can be unticked, instead of riding along in every search unseen.
  const base = [...(options?.scraped ?? ["magicbricks", "nobroker", "squareyards"]), ...(admin ? (options?.browser ?? []) : [])];
  const offered = [...base, ...q.sources.filter((x) => !base.includes(x))];
  const priceNote = buy && (q.price_min || q.price_max) ? `${q.price_min ? lakhCrore(q.price_min) : "any"} to ${q.price_max ? lakhCrore(q.price_max) : "any"}` : undefined;

  return (
    <form
      className="p3r-panel p3r-in p3r-form"
      aria-label="Search"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch();
      }}
    >
      <div className="p3r-choose">
        <span className="p3r-label" aria-hidden="true">Looking to</span>
        <Menu label="Rent or buy" items={[["rent", "Rent"], ["buy", "Buy"]]} value={q.mode} onPick={(m) => setQuery({ mode: m, ...(m === "buy" ? { tenant: null } : {}) })} />
      </div>
      <div className="p3r-choose">
        <span className="p3r-label" aria-hidden="true">Search by</span>
        <Menu small label="Search by" items={[["areas", "Areas"], ["commute", "Between two offices"]]} value={q.search_mode} onPick={(m) => setQuery({ search_mode: m })} />
      </div>

      <Field label="City">
        <Suggest kind="city" label="City" placeholder="Bangalore" value={q.city} onChange={(v) => setQuery({ city: v })} />
      </Field>

      {commute && <Offices q={q} setQuery={setQuery} />}

      <Field
        label={commute ? "Areas (optional)" : "Areas"}
        note={q.areas.length >= 10 ? "Ten areas at most." : commute ? "Leave empty to search the localities between the offices." : "Add each locality; press Enter after each."}
      >
        <div className="p3r-row">
          <Suggest kind="area" city={q.city} label="Add an area" placeholder="Baner" value={area} onChange={setArea} onPick={addArea} onEnter={addArea} />
          <button type="button" className="p3r-small" style={{ flex: "none" }} onClick={() => addArea()}>
            Add
          </button>
        </div>
        {q.areas.length > 0 && (
          <div className="p3r-chips" style={{ marginTop: "0.5rem" }}>
            {q.areas.map((a) => (
              <span key={a} className="p3r-chip is-on">
                {a}
                <button type="button" aria-label={`Remove ${a}`} onClick={() => setQuery({ areas: q.areas.filter((x) => x !== a) })}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </Field>

      <Field label="BHK">
        <div className="p3r-chips">
          {[1, 2, 3, 4, 5].map((b) => (
            <Chip key={b} on={q.bhk.includes(b)} onClick={() => setQuery({ bhk: toggle(q.bhk, b) })}>
              {b === 5 ? "5+" : b}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label={buy ? "Total price (₹)" : "Monthly rent (₹)"} note={priceNote}>
        <MinMax unit="₹" min={q.price_min} max={q.price_max} onMin={(v) => setQuery({ price_min: v })} onMax={(v) => setQuery({ price_max: v })} />
      </Field>

      <button type="button" className="p3r-more" aria-expanded={more} onClick={() => setMore(!more)}>
        <span>More filters</span>
        {!more && extras > 0 && <b aria-label={`${extras} filters set`}>{extras}</b>}
        <span aria-hidden="true">{more ? "−" : "+"}</span>
      </button>
      {more && <div className="p3r-extra">
      <Field label="Carpet area (sq ft)">
        <MinMax unit="sq ft" min={q.carpet_min} max={q.carpet_max} onMin={(v) => setQuery({ carpet_min: v })} onMax={(v) => setQuery({ carpet_max: v })} />
      </Field>

      <Field label="Furnishing">
        <div className="p3r-chips">
          {(options?.furnishing ?? Object.keys(FURNISHING_LABEL)).map((f) => (
            <Chip key={f} on={q.furnishing.includes(f)} onClick={() => setQuery({ furnishing: toggle(q.furnishing, f) })}>
              {FURNISHING_LABEL[f] ?? words(f)}
            </Chip>
          ))}
        </div>
      </Field>

      {options && options.amenities.length > 0 && (
        <Field label="Must-haves">
          <div className="p3r-chips">
            {options.amenities.map((a) => (
              <Chip key={a} on={q.must_have.includes(a)} onClick={() => setQuery({ must_have: toggle(q.must_have, a) })}>
                {words(a)}
              </Chip>
            ))}
          </div>
        </Field>
      )}

      <Field label="Must be near (500 m)">
        <div className="p3r-chips">
          {NEARBY.map(([k, label]) => (
            <Chip key={k} on={q.nearby_required.includes(k)} onClick={() => setQuery({ nearby_required: toggle(q.nearby_required, k) })}>
              {label}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label="Society">
        <div className="p3r-society">
          {SOCIETY.map((o) => (
            <label key={o.id}>
              <input type="radio" name="society" checked={q.society === o.id} onChange={() => setQuery({ society: o.id })} />
              <strong>{o.label}</strong>
              <span>{o.line}</span>
            </label>
          ))}
        </div>
      </Field>

      {!buy && (
        <Field label="Tenant">
          <select aria-label="Tenant" value={q.tenant ?? ""} onChange={(e) => setQuery({ tenant: e.target.value || null })}>
            {TENANTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      )}

      <Field label="Posted by">
        <div className="p3r-chips">
          {POSTED.map(([v, l]) => (
            <Chip key={l} on={q.posted_by === v} onClick={() => setQuery({ posted_by: v })}>
              {l}
            </Chip>
          ))}
        </div>
      </Field>

      {!commute && (
        <Field label={`Within ${q.radius_km} km of an area`}>
          <input type="range" min={0.5} max={15} step={0.5} aria-label="Radius in km" value={q.radius_km} onChange={(e) => setQuery({ radius_km: Number(e.target.value) })} />
        </Field>
      )}
      {commute && (
        <Field label="Max difference" note="Minutes between the two commutes.">
          <Minutes min={0} label="Max difference in minutes" value={q.max_gap_min} fallback={10} onChange={(v) => setQuery({ max_gap_min: v })} />
        </Field>
      )}

      <Field label="Sites">
        {offered.map((src) => (
          <label key={src} className="p3r-check">
            <input type="checkbox" checked={q.sources.includes(src)} onChange={() => setQuery({ sources: toggle(q.sources, src) })} />
            {siteName(src)}
          </label>
        ))}
        <label className="p3r-check">
          <input type="checkbox" checked={q.include_imported} onChange={(e) => setQuery({ include_imported: e.target.checked })} />
          Include imported pages (last 14 days)
        </label>
      </Field>
      </div>}

      <div className="p3r-actions">
        <button type="submit" className="p3r-go" disabled={running}>
          {running ? "Searching…" : "Search"}
        </button>
        {onResults && (
          <button type="button" className="p3r-small" onClick={onResults}>
            {running ? "Watch the search ›" : "Last results ›"}
          </button>
        )}
      </div>
      {error && (
        <p className="p3r-error" role="alert">
          {error}
          {sessionExpired && (
            <>
              {" "}
              <a href="/auth/login?next=/flats">Log in</a>
            </>
          )}
          {keysMissing && admin && (
            <>
              {" "}
              <a href="/admin">Open Settings</a>
            </>
          )}
        </p>
      )}
    </form>
  );
}

const LATER = ["Nearby places", "Commute routes", "Photos"];
const STATE_WORD: Record<SourceStatus["state"], string> = { waiting: "Waiting", fetching: "Reading", done: "Done", failed: "Failed", skipped: "Skipped" };

/** One site's row: name, state, how many areas, listings found so far. */
function SourceRow({ name, s }: { name: string; s: SourceStatus }) {
  const total = s.areas_total ?? 0;
  const done = Math.min(s.areas_done ?? 0, total);
  return (
    <li className={`p3r-src is-${s.state}`}>
      <span className="p3r-src-name">{siteName(name)}</span>
      <span className="p3r-src-state">
        {s.state === "failed" && s.error ? plainReason(s.error) : (STATE_WORD[s.state] ?? s.state)}
        {s.state === "fetching" && s.area ? ` ${s.area}` : ""}
      </span>
      <span className="p3r-src-bar" aria-hidden="true">
        <i style={{ width: `${total ? (done / total) * 100 : s.state === "done" ? 100 : 0}%` }} />
      </span>
      <span className="p3r-src-num">{total ? `${done} of ${total} areas` : ""}</span>
      <span className="p3r-src-num">{s.listings ?? 0} found</span>
    </li>
  );
}

/**
 * The search in progress: one row per site (hub task 122's `sources`), the sites that failed or were skipped in a
 * small red box, then the later steps as a checklist. An older hub sends only `progress` lines: those are shown.
 */
export function LoadingScreen({ progress, sources, reconnecting }: { progress: string[]; sources?: Record<string, SourceStatus>; reconnecting: boolean }) {
  const line = progress.at(-1);
  const what = fetchingWhat(line);
  const all = sources ? Object.entries(sources) : [];
  const ok = all.filter(([, s]) => s.state !== "failed" && s.state !== "skipped");
  const bad = all.filter(([, s]) => s.state === "failed" || s.state === "skipped");
  const seen = new Set(progress.map((p) => fetchingWhat(p)));
  const steps = LATER.filter((x) => x !== "Commute routes" || seen.has(x));
  return (
    <section className="p3r-loading p3r-panel" aria-label="Searching">
      <div className="p3r-loadhead">
        <span className="p3r-moonload" aria-hidden="true" />
        <div role="status" aria-live="polite">
          <p className="p3r-loadword">{reconnecting ? "Reconnecting" : what ? `Fetching ${what}` : "Searching"}</p>
          {(reconnecting || !sources) && <p className="p3r-loadline">{reconnecting ? "Lost touch with the hub, trying again…" : (line ?? "Starting…")}</p>}
        </div>
      </div>
      {sources ? (
        <div className="p3r-loadbody">
          <div>
            <ul className="p3r-srcs" aria-label="Sites">
              {ok.map(([k, s]) => (
                <SourceRow key={k} name={k} s={s} />
              ))}
            </ul>
            <ol className="p3r-later" aria-label="After the sites">
              {steps.map((x) => {
                const state = what === x ? "is-now" : seen.has(x) ? "is-done" : "";
                return (
                  <li key={x} className={state}>
                    {x}: {state === "is-now" ? "working" : state === "is-done" ? "done" : "waiting"}
                  </li>
                );
              })}
            </ol>
          </div>
          {bad.length > 0 && (
            <aside className="p3r-srcbad" aria-label="Sites not searched">
              <p className="p3r-srcbad-h">Not searched</p>
              <ul>
                {bad.map(([k, s]) => (
                  <li key={k}>
                    <b>{siteName(k)} – all areas:</b> {s.error || STATE_WORD[s.state]}
                  </li>
                ))}
              </ul>
              <p className="p3r-srcbad-n">The other sites carry on. Search again later to include these.</p>
            </aside>
          )}
        </div>
      ) : (
        progress.length > 1 && (
          <ul className="p3r-progress" aria-hidden="true">
            {progress.slice(-5, -1).map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}

export function Results({
  job,
  error,
  sessionExpired,
  restarted,
  reconnecting,
  mode,
  sort,
  setSort,
  text,
  setText,
  showHidden,
  setShowHidden,
  withHidden,
  marks,
  extra,
  onOpen,
  onSearch,
}: {
  job: FlatJob | null;
  error: string | null;
  sessionExpired: boolean;
  restarted?: boolean;
  reconnecting: boolean;
  mode: FlatQuery["mode"];
  sort: SortKey | null;
  setSort: (v: SortKey) => void;
  text: string;
  setText: (v: string) => void;
  showHidden: boolean;
  setShowHidden: (v: boolean) => void;
  withHidden: boolean;
  marks: FlatMarks;
  extra: (l: Listing) => ReactNode;
  onOpen: (l: Listing) => void;
  onSearch: () => void;
}) {
  const commute = !!job?.result?.offices?.length;
  if (!job) return <Empty text="No search yet." line="Set the city, areas and budget, then Search." action="Start a search" onAction={onSearch} />;
  if (job.status === "running") return <LoadingScreen progress={job.progress} sources={job.sources} reconnecting={reconnecting} />;
  // A failed job shows its error, except the hub restart, which keeps what was found (with the banner below).
  if ((job.status === "failed" && !restarted) || !job.result) {
    return (
      <section className="p3r-panel p3r-in" aria-label="Results">
        <p className="p3r-error" role="alert">
          {error ?? `The search failed${job.error ? `: ${job.error}` : "."}`}
          {sessionExpired && (
            <>
              {" "}
              <a href="/auth/login?next=/flats">Log in</a>
            </>
          )}
        </p>
        {job.status === "failed" && job.sources && (
          <ul className="p3r-srcs" aria-label="Sites" style={{ marginTop: "0.75rem" }}>
            {Object.entries(job.sources).map(([k, s]) => (
              <SourceRow key={k} name={k} s={s} />
            ))}
          </ul>
        )}
        {!sessionExpired && (
          <>
            <p className="p3r-note">Nothing was lost: change the search or run it again.</p>
            <button type="button" className="p3r-small is-main" style={{ marginTop: "0.75rem" }} onClick={onSearch}>
              Back to the search
            </button>
          </>
        )}
      </section>
    );
  }
  const r: FlatResult = job.result;
  const by = sort ?? (commute ? "sent" : "society");
  const all = r.listings.map((l) => marks.view(l));
  // The hub's count of what it left out, plus what this page has hidden since (marked here, still in the list).
  const hiddenN = (withHidden ? 0 : (r.hidden_count ?? 0)) + all.filter((l) => l.hidden).length;
  const shown = arrange(showHidden ? all : all.filter((l) => !l.hidden), by, text);
  const perSite = Object.entries(r.counts.by_source).map(([k, v]) => `${siteName(k)} ${v}`).join(", ");
  return (
    <section aria-label="Results">
      <div className="p3r-panel p3r-in">
        <div className="p3r-loadbody">
          <div>
            <p className="p3r-counts">
              <span className="p3r-wallet">
                <b>{r.counts.found}</b> <small>scraped</small>
              </span>
              <span className="p3r-wallet">
                <b>{r.counts.in_areas}</b> <small>in your areas</small>
              </span>
              <span className="p3r-wallet">
                <b>{r.counts.shown}</b> <small>shown</small>
              </span>
            </p>
            {perSite && <p className="p3r-note">{perSite}</p>}
            {r.offices && r.offices.length > 0 && <p className="p3r-note">Commute to: {r.offices.map((o) => o.label).join(" and ")}</p>}
            {r.commute_areas && r.commute_areas.length > 0 && <p className="p3r-note">Localities searched: {r.commute_areas.join(", ")}</p>}
          </div>
          {Object.keys(r.errors).length > 0 && (
            <aside className="p3r-srcbad" aria-label="Problems">
              <p className="p3r-srcbad-h">Problems</p>
              <ul>
                {problemLines(r.errors, job.sources).map((p) => (
                  <li key={p.label}>
                    <b>{p.label}</b> {p.reason}
                  </li>
                ))}
              </ul>
              <p className="p3r-srcbad-n">What the other sites found is below. Search again later to retry these.</p>
            </aside>
          )}
        </div>
        {error && (
          <p className="p3r-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="p3r-tools" role="group" aria-label="Sort and filter">
        <select aria-label="Sort" value={by} onChange={(e) => setSort(e.target.value as SortKey)}>
          {SORTS.map(([v, l]) => (
            <option key={v} value={v}>
              Sort: {v === "sent" && commute ? "Best commute" : l}
            </option>
          ))}
        </select>
        <input type="text" placeholder="Filter: society, locality…" aria-label="Filter results" value={text} onChange={(e) => setText(e.target.value)} />
        {(hiddenN > 0 || showHidden) && (
          <button type="button" className="p3r-chip" aria-pressed={showHidden} onClick={() => setShowHidden(!showHidden)}>
            Show hidden ({hiddenN})
          </button>
        )}
      </div>
      {shown.length === 0 ? (
        text ? (
          <Empty text="Nothing matches the filter." line={`No flat here mentions “${text}”.`} action="Clear the filter" onAction={() => setText("")} />
        ) : (
          <Empty text="Nothing matched." line="Try a wider radius, a longer travel time or a looser society filter." action="Change the search" onAction={onSearch} />
        )
      ) : (
        <div className="p3r-cards" style={{ marginTop: "1rem" }}>
          {shown.map((l, i) => (
            <FlatCard key={`${l.source}:${l.id}`} l={l} mode={mode} i={i} onOpen={() => onOpen(l)} extra={extra(l)} />
          ))}
        </div>
      )}
    </section>
  );
}
