"use client";

import { Backdrop } from "./Backdrop";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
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
import { flatHash, forgetScroll, goFlat, restoreScroll, useFlatRoute, type FlatRoute } from "@/lib/useFlatRoute";
import { inList, LIST_KINDS, SIGN_IN_SITES, useFlatLists, useFlatMarks, useHousehold, type FlatMarks, type ListKind } from "@/lib/useHousehold";
import { FlatCard, FlatDetail, flatName, flatPlace, FURNISHING_LABEL, words, type Extra } from "./FlatCard";
import { CardHousehold, ContactBook, HouseholdPanel, ReadError, UndoToast } from "./Household";
import { ImportPanel } from "./ImportPanel";
import { Suggest } from "./Suggest";
import { PageLoader } from "@/components/PageLoader";
import { WidgetLoader } from "@/components/WidgetLoader";

const FONTS = "https://fonts.googleapis.com/css2?family=Kanit:ital,wght@1,600;1,700;1,800;1,900&family=Barlow:wght@400;500;600;700&display=swap";

const SOCIETY = [
  { id: "strict", label: "Society only", line: "Only flats the evidence clearly puts in a society (score 4+)." },
  { id: "likely", label: "Likely too", line: "Also flats that are probably in a society (score 2-3)." },
  { id: "any", label: "Any", line: "Every building, standalone ones included." },
] as const;
const TENANTS: [string, string][] = [["", "Any"], ["family", "Family"], ["bachelor_male", "Bachelors (men)"], ["bachelor_female", "Bachelors (women)"]];
const POSTED: [string, string][] = [["", "Both"], ["owner", "Owner"], ["agent", "Agent"]];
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

type Section = "search" | "lists" | "household";

const SECTIONS: [Section, string][] = [
  ["search", "Find flats"],
  ["lists", "Our lists"],
  ["household", "Household"],
];

const SECTION_HASH: Record<Section, string> = { search: "", lists: "#/lists", household: "#/household" };
const TITLE = "Flat finder";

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

/** The flat finder: sign-in, then search -> results -> one listing. The sea steps back (`data-view="work"`) behind anything to read. */
export function FlatsPage() {
  const me = useFlatMe();
  const { route, hash } = useFlatRoute();
  // The click effects (lib/sakuga) switch to their moonlight variants while <html> wears .p3r-on (not .p3r, or every .p3r rule would hit the root).
  useEffect(() => {
    document.documentElement.classList.add("p3r-on");
    return () => document.documentElement.classList.remove("p3r-on");
  }, []);
  // The tab's title and the browser's own scroll memory are given back on leaving.
  useEffect(() => {
    const before = { title: document.title, scroll: window.history.scrollRestoration };
    document.title = TITLE;
    window.history.scrollRestoration = "manual";
    return () => {
      document.title = before.title;
      window.history.scrollRestoration = before.scroll;
    };
  }, []);
  const moon = !me || route.view === "search";
  return (
    <div className="p3r" data-view={moon ? "search" : "work"}>
      {/* React hoists this into <head>; only this page loads these faces. */}
      <link rel="stylesheet" href={FONTS} precedence="default" />
      <Backdrop moon={moon} />
      <main className="p3r-main">
        {me === undefined ? (
          <PageLoader label="Checking who you are" />
        ) : me === null ? (
          <SignedOut />
        ) : (
          <Finder me={me} route={route} hash={hash} />
        )}
      </main>
    </div>
  );
}

function Brand() {
  return (
    <h1 className="p3r-brand">
      Flat <span>finder</span>
    </h1>
  );
}

function SignedOut() {
  return (
    <>
      <header className="p3r-top">
        <Brand />
      </header>
      <section className="p3r-search is-signin p3r-in" aria-label="Sign in">
        <h2 className="p3r-viewname">Find a flat</h2>
        <p className="p3r-lede">Rental and resale flats in societies, from several sites at once, with the commute to two offices.</p>
        <a className="p3r-go" href="/auth/login?next=/flats">
          Sign in with GitHub
        </a>
      </section>
    </>
  );
}

function Finder({ me, route, hash }: { me: FlatMe; route: FlatRoute; hash: string }) {
  const s = useFlatSearch({ user: me.username });
  const imp = useFlatImport();
  const hh = useHousehold();
  const marks = useFlatMarks(me.username, hh.reload);
  const { loadBook } = marks;
  // The flats opened since the page loaded, by hash, as they were in the view they were opened from.
  const [opened, setOpened] = useState<Record<string, { l: Listing; from: "results" | "lists" }>>({});
  const origin = opened[hash];
  const flat = route.view === "flat" ? (origin?.l ?? s.job?.result?.listings.find((l) => l.source === route.source && l.id === route.id)) : undefined;
  const hasJob = !!s.job || s.running;
  // A flat that is not loaded shows the results (a resumed search may still bring it), and results need a search.
  const view = flat ? "detail" : route.view === "flat" || route.view === "results" ? (hasJob ? "results" : "search") : route.view;
  const lost = !s.running && ((route.view === "flat" && !flat) || (route.view === "results" && !hasJob));
  useEffect(() => {
    if (lost) goFlat(hasJob ? "#/results" : "", true);
  }, [lost, hasJob]);
  const want = route.view === "household" ? route.site : undefined;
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
  // Results and lists come back where they were left (lists once they are read, in Lists); the other views start at the top.
  useLayoutEffect(() => {
    if (first.current) return;
    if (view === "results") restoreScroll("#/results");
    else window.scrollTo({ top: 0, behavior: "instant" });
  }, [view, hash]);
  // A view change moves focus to the new view's heading, so a screen reader hears where it landed.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // A wanted sign-in row takes the focus itself (HouseholdPanel).
    if (!want) heading.current?.focus({ preventScroll: true });
  }, [view, hash, want]);
  const open = (l: Listing, from: "results" | "lists") => {
    setOpened((m) => ({ ...m, [flatHash(l)]: { l, from } }));
    marks.viewed(l);
    goFlat(flatHash(l));
  };
  // The entry before a flat opened here is the view it came from. After a reload that is not known: replace, so Back never loops.
  const back = () => (origin ? window.history.back() : goFlat("#/results", true));
  const signInSites = hh.mem ? hh.sites.map((x) => x.site) : hh.mem === null ? SIGN_IN_SITES : [];
  const extra = (l: Listing, o: { clearDislike?: boolean; detail?: boolean } = {}): Extra =>
    function withHousehold(buttons) {
      return (
        <CardHousehold
          key={`${l.source}:${l.id}`}
          l={l}
          marks={marks}
          canReveal={hh.canReveal(l.source)}
          {...o}
          onSignIn={signInSites.includes(l.source) ? () => goFlat(`#/household/${l.source}`) : undefined}
          canSave={hh.mem !== undefined}
          onNoHousehold={hh.mem === null ? () => goFlat("#/household/save") : undefined}
        >
          {buttons}
        </CardHousehold>
      );
    };
  const section: Section = view === "lists" || view === "household" ? view : view === "detail" && origin?.from === "lists" ? "lists" : "search";
  // A page from the bookmarklet needs an answer on the search view, where the import panel is.
  const arrived = !!(imp.pending || imp.askMode);
  const wasArrived = useRef(false);
  useEffect(() => {
    if (arrived && !wasArrived.current) goFlat("");
    wasArrived.current = arrived;
  }, [arrived]);
  // A Show hidden rerun the hub took but whose job then failed: the toggle goes back off beside the failure.
  // Adjusted during render (React's pattern for state that follows other state), not in an effect.
  const [seenJob, setSeenJob] = useState(s.job);
  if (s.job !== seenJob) {
    setSeenJob(s.job);
    if (s.job?.status === "failed" && s.withHidden) setShowHidden(false);
  }
  const listed = s.job?.status === "done" || s.restarted ? s.job?.result?.listings : undefined;
  const count = listed?.filter((l) => showHidden || !marks.view(l).hidden).length;
  const title = s.running ? `Searching… · ${TITLE}` : count === undefined ? TITLE : `${count} flat${count === 1 ? "" : "s"} · ${TITLE}`;
  useEffect(() => {
    document.title = title;
  }, [title]);
  const shown = flat && marks.view(flat);

  return (
    <>
      <header className="p3r-top">
        <Brand />
        <nav aria-label="Flat finder" className="p3r-nav">
          <Seg className="p3r-menu is-nav" label="Sections" items={SECTIONS} value={section} onPick={(v) => goFlat(SECTION_HASH[v])} />
        </nav>
        <div className="p3r-who">
          {me.role === "admin" && <a href="/admin">Control room</a>}
          <b>{me.username}</b>
          <form method="post" action="/auth/logout">
            <button type="submit">Log out</button>
          </form>
        </div>
      </header>
      <div key={`v-${view}`} className={`p3r-view is-${view}`}>
        {view === "search" && (
          <section className="p3r-search">
            <ViewHead
              heading={heading}
              title="Find a flat"
              sub="Searches every site at once and checks the commute. Takes a minute or two."
              action={s.job ? (s.running ? "Watch the search" : "Last results") : undefined}
              onAction={() => goFlat("#/results")}
            />
            <FirstVisit />
            <SearchPanel
              {...s}
              admin={me.role === "admin"}
              onSearch={async (patch) => {
                if (await s.search(false, false, patch)) {
                  setSort(null);
                  setText("");
                  setShowHidden(false);
                  marks.newSearch();
                  forgetScroll("#/results");
                  goFlat("#/results");
                }
              }}
            />
            <ImportToggle imp={imp} open={arrived} />
          </section>
        )}
        {view === "results" && (
          <Results
            heading={heading}
            job={s.job}
            error={s.error}
            sessionExpired={s.sessionExpired}
            restarted={s.restarted}
            reconnecting={s.reconnecting}
            query={s.lastQuery ?? s.query}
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
            onSearch={() => goFlat("")}
          />
        )}
        {view === "detail" && shown && (
          <>
            <ViewHead heading={heading} title={flatName(shown)} sub={flatPlace(shown)} action={origin?.from === "lists" ? "Back to lists" : "Back to results"} onAction={back} />
            <FlatDetail l={shown} mode={shown.mode ?? (s.lastQuery ?? s.query).mode} extra={extra(shown, { detail: true })} />
          </>
        )}
        {view === "lists" && (
          <>
            <ViewHead heading={heading} title="Our lists" />
            <Lists marks={marks} tab={tab} setTab={setTab} extra={extra} onOpen={(l) => open(l, "lists")} onFind={() => goFlat("")} />
          </>
        )}
        {view === "household" && (
          <>
            <ViewHead heading={heading} title="Household" />
            <div className="p3r-grid">
              <HouseholdPanel hh={hh} me={me.username} want={want} />
              {hh.mem && <ContactBook marks={marks} />}
            </div>
          </>
        )}
      </div>
      <UndoToast marks={marks} />
    </>
  );
}

type Heading = React.RefObject<HTMLHeadingElement | null>;

/** A view's heading (it takes the focus when the view opens), one line under it, and the one way onward or back. */
function ViewHead({ heading, title, sub, action, onAction, children }: { heading?: Heading; title: string; sub?: string; action?: string; onAction?: () => void; children?: ReactNode }) {
  return (
    <div className="p3r-reshead">
      <div>
        <h2 ref={heading} tabIndex={-1} className="p3r-viewname">
          {title}
        </h2>
        {sub && <p className="p3r-lede">{sub}</p>}
        {children}
      </div>
      {action && (
        <button type="button" className="p3r-small" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  );
}

const LIST_EMPTY: Record<string, string> = {
  liked: "Like a flat in the results and it lands here.",
  disliked: "Flats someone marked Not for us land here, hidden from the results.",
  called: "Mark called on a flat once you have phoned it.",
};

type ExtraFor = (l: Listing, o?: { clearDislike?: boolean }) => Extra;

/** The household's lists, one tab each with its count; a mark changes them at once. */
function Lists({ marks, tab, setTab, extra, onOpen, onFind }: { marks: FlatMarks; tab: ListKind; setTab: (k: ListKind) => void; extra: ExtraFor; onOpen: (l: Listing) => void; onFind: () => void }) {
  const { lists, readAt, error, retry } = useFlatLists(marks.version);
  const of = (k: ListKind) => (lists[k] ?? []).map((l) => ({ ...marks.view(l, readAt), hidden: false })).filter((l) => inList(l, k));
  const items = LIST_KINDS.map(([k, label]) => [k, `${label} (${lists[k] ? of(k).length : "…"})`] as [ListKind, string]);
  const shown = of(tab);
  const read = !!lists.liked; // all four are read together
  useLayoutEffect(() => {
    if (read) restoreScroll("#/lists");
  }, [read]);
  return (
    <section className="p3r-lists" aria-label="Lists">
      <Seg tabs className="p3r-seg is-tabs" label="Lists" items={items} value={tab} onPick={setTab} />
      {error && <ReadError what="your lists" error={error} onRetry={retry} />}
      {!lists[tab] && !error ? (
        <WidgetLoader label="Reading your lists…" className="p3r-wl" />
      ) : lists[tab] && shown.length === 0 ? (
        <Empty text="Nothing here yet." line={LIST_EMPTY[tab] ?? "Mark flats in the results and they land here."} action="Find flats" onAction={onFind} />
      ) : (
        <div className="p3r-cards">
          {shown.map((l, i) => (
            <FlatCard key={`${l.source}:${l.id}`} l={l} mode={l.mode} i={i} onOpen={() => onOpen(l)} extra={extra(l, { clearDislike: tab === "disliked" })} />
          ))}
        </div>
      )}
    </section>
  );
}

/** An empty or stopped state: what happened, what to do next, and the button for it. */
function Empty({ text, line, action, onAction }: { text: string; line: string; action: string; onAction: () => void }) {
  return (
    <div className="p3r-panel p3r-empty p3r-in">
      <p className="p3r-h">{text}</p>
      <p className="p3r-note">{line}</p>
      <button type="button" className="p3r-small is-main" onClick={onAction}>
        {action}
      </button>
    </div>
  );
}

function Field({ label, name, note, span = "s3", children }: { label: string; name?: string; note?: ReactNode; span?: "s2" | "s3" | "s4" | "s6"; children: ReactNode }) {
  return (
    <div className={`p3r-field ${span}`} role="group" aria-label={name ?? label}>
      <span className="p3r-label">{label}</span>
      {children}
      {note && <p className="p3r-note">{note}</p>}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`p3r-chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

/** One choice out of a few: the page's segmented control, and (with its own class) the top bar's sections. */
export function Seg<T extends string>({ label, items, value, onPick, tabs = false, className = "p3r-seg" }: { label: string; items: [T, string][]; value: T; onPick: (v: T) => void; tabs?: boolean; className?: string }) {
  return (
    <div className={className} role={tabs ? "tablist" : "group"} aria-label={label}>
      {items.map(([v, l]) => (
        <button key={v} type="button" {...(tabs ? { role: "tab", "aria-selected": value === v } : { "aria-pressed": value === v })} onClick={() => onPick(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const num = (v: string) => (v === "" ? null : Math.max(0, Math.round(Number(v))) || null);

function MinMax({ min, max, onMin, onMax, unit }: { min: number | null; max: number | null; onMin: (v: number | null) => void; onMax: (v: number | null) => void; unit: string }) {
  return (
    <div className="p3r-row">
      <input type="number" min={0} inputMode="numeric" placeholder={unit === "₹" ? "₹ Min" : `Min ${unit}`} aria-label={`Minimum ${unit}`} value={min ?? ""} onChange={(e) => onMin(num(e.target.value))} />
      <input type="number" min={0} inputMode="numeric" placeholder={unit === "₹" ? "₹ Max" : `Max ${unit}`} aria-label={`Maximum ${unit}`} value={max ?? ""} onChange={(e) => onMax(num(e.target.value))} />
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
      <Field span="s2" label="Max travel time" note="Minutes, one way">
        <Minutes min={5} label="Max travel time in minutes" value={q.max_ttt_min} fallback={60} onChange={(v) => setQuery({ max_ttt_min: v })} />
      </Field>
      <Field span="s2" label="Travel by">
        <Seg label="Travel by" items={[["car", "Car"], ["motorcycle", "Bike"]]} value={q.travel_mode} onPick={(m) => setQuery({ travel_mode: m })} />
      </Field>
      {q.offices.map((o, i) => (
        <Field key={i} span="s6" label={`Office ${i + 1}`} note={i ? "Travel time is the average of Wednesday 9 and 10 am to the office and 4:30 and 5:30 pm back." : undefined}>
          <div className="p3r-row p3r-office">
            <input type="text" value={o.label} aria-label={`Office ${i + 1} name`} placeholder={i ? "Roommate" : "Me"} onChange={(e) => set(i, { label: e.target.value })} />
            <Suggest kind="place" label={`Office ${i + 1} address`} placeholder="Office address" required value={o.address} onChange={(v) => set(i, { address: v })} />
          </div>
        </Field>
      ))}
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
    <>
      <p className="p3r-import">
        Missing a site?{" "}
        <button type="button" className="p3r-link" aria-expanded={shown} onClick={() => setPick(!shown)}>
          {shown ? "Hide import" : "Import a page yourself"}
        </button>
      </p>
      {shown && <ImportPanel imp={imp} />}
    </>
  );
}

type SearchProps = ReturnType<typeof useFlatSearch> & { admin: boolean; onSearch: (patch: Partial<FlatQuery>) => void };

function SearchPanel({ options, query: q, setQuery, error, sessionExpired, keysMissing, running, onSearch, admin }: SearchProps) {
  const [area, setArea] = useState("");
  const [more, setMore] = useState(false);
  const buy = q.mode === "buy";
  const commute = q.search_mode === "commute";
  const addArea = (picked?: string) => {
    const a = (picked ?? area).trim();
    if (a && !q.areas.includes(a) && q.areas.length < 10) setQuery({ areas: [...q.areas, a] });
    setArea("");
  };
  // What Search sends: the chips and whatever is still typed in the box.
  const typed = area.trim();
  const areas = typed && !q.areas.includes(typed) ? [...q.areas, typed] : q.areas;
  const areaProblem = areas.length > 10 ? `Ten areas at most. Remove one to add ${typed}.` : !commute && !areas.length ? "Add at least one area to search in." : null;
  const [tried, setTried] = useState(false);
  const areaRow = useRef<HTMLDivElement>(null);
  const areaErrorId = useId();
  const areaError = tried ? areaProblem : null;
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
      className="p3r-panel p3r-form"
      aria-label="Search"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(!!areaProblem);
        if (areaProblem) return areaRow.current?.querySelector("input")?.focus();
        setQuery({ areas });
        setArea("");
        onSearch({ areas });
      }}
    >
      <div className="p3r-formgrid">
        <div className="s2">
          <Seg label="Rent or buy" items={[["rent", "Rent"], ["buy", "Buy"]]} value={q.mode} onPick={(m) => setQuery({ mode: m, ...(m === "buy" ? { tenant: null } : {}) })} />
        </div>
        <div className="s4">
          <Seg label="Search by" items={[["areas", "By area"], ["commute", "Between two offices"]]} value={q.search_mode} onPick={(m) => setQuery({ search_mode: m })} />
        </div>

        <Field span="s2" label="City">
          <Suggest kind="city" label="City" placeholder="Bangalore" value={q.city} onChange={(v) => setQuery({ city: v })} />
        </Field>

        {commute && <Offices q={q} setQuery={setQuery} />}

        <Field
          span={commute ? "s6" : "s4"}
          label={commute ? "Areas (optional)" : "Areas"}
          note={q.areas.length >= 10 ? "Ten areas at most." : commute ? "Leave empty to search the localities between the offices." : undefined}
        >
          <div className="p3r-row" ref={areaRow}>
            <Suggest kind="area" describedBy={areaError ? areaErrorId : undefined} city={q.city} label="Add an area" placeholder="Type an area, press Enter" value={area} onChange={setArea} onPick={addArea} onEnter={addArea} />
            <button type="button" className="p3r-small" onClick={() => addArea()}>
              Add
            </button>
          </div>
          {areaError && (
            <p id={areaErrorId} className="p3r-error" role="alert">
              {areaError}
            </p>
          )}
        </Field>
        {q.areas.length > 0 && (
          <div className="s6 p3r-chips p3r-picked">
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

        <Field label="Bedrooms (BHK)" name="BHK">
          <div className="p3r-seg">
            {[1, 2, 3, 4, 5].map((b) => (
              <button key={b} type="button" aria-pressed={q.bhk.includes(b)} onClick={() => setQuery({ bhk: toggle(q.bhk, b) })}>
                {b === 5 ? "5+" : b}
              </button>
            ))}
          </div>
        </Field>

        <Field label={buy ? "Total price" : "Monthly rent"} name={buy ? "Total price (₹)" : "Monthly rent (₹)"} note={priceNote}>
          <MinMax unit="₹" min={q.price_min} max={q.price_max} onMin={(v) => setQuery({ price_min: v })} onMax={(v) => setQuery({ price_max: v })} />
        </Field>
      </div>

      {more && (
        <div className="p3r-formgrid p3r-extra">
          <Field label="Carpet area (sq ft)">
            <MinMax unit="sq ft" min={q.carpet_min} max={q.carpet_max} onMin={(v) => setQuery({ carpet_min: v })} onMax={(v) => setQuery({ carpet_max: v })} />
          </Field>

          <Field label="Posted by">
            <Seg label="Posted by" items={POSTED} value={q.posted_by ?? ""} onPick={(v) => setQuery({ posted_by: v || null })} />
          </Field>

          {!commute && (
            <Field label={`Within ${q.radius_km} km of an area`}>
              <input type="range" min={0.5} max={15} step={0.5} aria-label="Radius in km" value={q.radius_km} style={{ "--at": (q.radius_km - 0.5) / 14.5 } as CSSProperties} onChange={(e) => setQuery({ radius_km: Number(e.target.value) })} />
            </Field>
          )}
          {commute && (
            <Field label="Max difference" note="Minutes between the two commutes.">
              <Minutes min={0} label="Max difference in minutes" value={q.max_gap_min} fallback={10} onChange={(v) => setQuery({ max_gap_min: v })} />
            </Field>
          )}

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

          <Field span="s6" label="Furnishing">
            <div className="p3r-chips">
              {(options?.furnishing ?? Object.keys(FURNISHING_LABEL)).map((f) => (
                <Chip key={f} on={q.furnishing.includes(f)} onClick={() => setQuery({ furnishing: toggle(q.furnishing, f) })}>
                  {FURNISHING_LABEL[f] ?? words(f)}
                </Chip>
              ))}
            </div>
          </Field>

          {options && options.amenities.length > 0 && (
            <Field span="s6" label="Must-haves">
              <div className="p3r-chips">
                {options.amenities.map((a) => (
                  <Chip key={a} on={q.must_have.includes(a)} onClick={() => setQuery({ must_have: toggle(q.must_have, a) })}>
                    {words(a)}
                  </Chip>
                ))}
              </div>
            </Field>
          )}

          <Field span="s6" label="Must be near (500 m)">
            <div className="p3r-chips">
              {NEARBY.map(([k, label]) => (
                <Chip key={k} on={q.nearby_required.includes(k)} onClick={() => setQuery({ nearby_required: toggle(q.nearby_required, k) })}>
                  {label}
                </Chip>
              ))}
            </div>
          </Field>

          <Field span="s6" label="Society">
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

          <Field span="s6" label="Sites">
            <div className="p3r-checks">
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
            </div>
          </Field>
        </div>
      )}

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
      <div className="p3r-actions">
        <button type="button" className="p3r-more" aria-expanded={more} onClick={() => setMore(!more)}>
          More filters
          {!more && extras > 0 && <b aria-label={`${extras} filters set`}>{extras}</b>}
          <span aria-hidden="true">{more ? "−" : "+"}</span>
        </button>
        <button type="submit" className="p3r-go" disabled={running}>
          {running ? "Searching…" : "Search"}
        </button>
      </div>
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
        <span className="p3r-moonload" aria-hidden="true">
          <i />
        </span>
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

/** The search a result belongs to, in one line: "Rent · 2 BHK · up to ₹45,000 · HSR Layout, Koramangala". */
export function querySummary(q: FlatQuery, localities: string[] = []): string {
  const rupees = (n: number) => (q.mode === "buy" ? lakhCrore(n) : `₹${n.toLocaleString("en-IN")}`);
  const { price_min: lo, price_max: hi } = q;
  const price = lo && hi ? `${rupees(lo)} to ${rupees(hi)}` : hi ? `up to ${rupees(hi)}` : lo ? `from ${rupees(lo)}` : null;
  const bhk = q.bhk.length ? `${[...q.bhk].sort((a, b) => a - b).map((b) => (b === 5 ? "5+" : b)).join(", ")} BHK` : null;
  const where = localities.length ? localities : q.areas.length ? q.areas : [q.city];
  return [q.mode === "buy" ? "Buy" : "Rent", bhk, price, where.join(", ")].filter(Boolean).join(" · ");
}

/** The Problems line while it is folded: "3 things could not be checked: MagicBricks, SquareYards (2 areas), Commute". */
export function problemSummary(errors: Record<string, string>, sources?: Record<string, SourceStatus>): string {
  const names = new Map<string, number>(); // the areas that failed; 0 = all of it
  for (const k of Object.keys(errors)) {
    const [site, ...rest] = k.split(":");
    const total = sources && Object.hasOwn(sources, site) ? sources[site].areas_total : 0;
    const before = names.get(site);
    const n = rest.length && before !== 0 ? (before ?? 0) + 1 : 0;
    names.set(site, n === total ? 0 : n);
  }
  const list = [...names].map(([k, n]) => `${errorLabel(k)}${n ? ` (${n} area${n === 1 ? "" : "s"})` : ""}`);
  return `${list.length} thing${list.length === 1 ? "" : "s"} could not be checked: ${list.join(", ")}`;
}

/** The sort and filter bar. It sticks to the window's top (not on a phone), and gets a solid background only once it is stuck. */
function StickyTools({ children }: { children: ReactNode }) {
  const mark = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    // The box reaches far below the window, so the mark leaves it only by going past the top.
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting), { rootMargin: "0px 0px 100000px 0px" });
    io.observe(mark.current!);
    return () => io.disconnect();
  }, []);
  return (
    <>
      <div ref={mark} className="p3r-toolsmark" />
      <div className={`p3r-tools${stuck ? " is-stuck" : ""}`} role="group" aria-label="Sort and filter">
        {children}
      </div>
    </>
  );
}

export function Results({
  heading,
  job,
  error,
  sessionExpired,
  restarted,
  reconnecting,
  query,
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
  heading?: Heading;
  job: FlatJob | null;
  error: string | null;
  sessionExpired: boolean;
  restarted?: boolean;
  reconnecting: boolean;
  query: FlatQuery;
  sort: SortKey | null;
  setSort: (v: SortKey) => void;
  text: string;
  setText: (v: string) => void;
  showHidden: boolean;
  setShowHidden: (v: boolean) => void;
  withHidden: boolean;
  marks: FlatMarks;
  extra: ExtraFor;
  onOpen: (l: Listing) => void;
  onSearch: () => void;
}) {
  // Every state starts with this same heading element, so the focus it was given stays when a search finishes.
  const head = (title: string, more?: ReactNode, localities?: string[], action = "Change search") => (
    <ViewHead heading={heading} title={title} sub={job ? querySummary(query, localities) : undefined} action={action} onAction={onSearch}>
      {more}
    </ViewHead>
  );
  if (!job)
    return (
      <>
        {head("Results")}
        <Empty text="No search yet." line="Set the city, areas and budget, then Search." action="Start a search" onAction={onSearch} />
      </>
    );
  if (job.status === "running")
    return (
      <>
        {head("Searching")}
        <LoadingScreen progress={job.progress} sources={job.sources} reconnecting={reconnecting} />
      </>
    );
  // A failed job shows its error, except the hub restart, which keeps what was found (with the banner below).
  if ((job.status === "failed" && !restarted) || !job.result) {
    return (
      <>
        {head("Search stopped", null, undefined, "") /* its one button is in the panel */}
        <section className="p3r-panel p3r-stopped p3r-in" aria-label="Results">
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
            <ul className="p3r-srcs" aria-label="Sites">
              {Object.entries(job.sources).map(([k, s]) => (
                <SourceRow key={k} name={k} s={s} />
              ))}
            </ul>
          )}
          {!sessionExpired && (
            <>
              <p className="p3r-note">Nothing was lost: change the search or run it again.</p>
              <button type="button" className="p3r-small is-main" onClick={onSearch}>
                Back to the search
              </button>
            </>
          )}
        </section>
      </>
    );
  }
  const r: FlatResult = job.result;
  const commute = !!r.offices?.length;
  const by = sort ?? (commute ? "sent" : "society");
  const all = r.listings.map((l) => marks.view(l));
  // The hub's count of what it left out, plus what this page has hidden since (marked here, still in the list).
  const hiddenN = (withHidden ? 0 : (r.hidden_count ?? 0)) + all.filter((l) => l.hidden).length;
  const matched = showHidden ? all : all.filter((l) => !l.hidden);
  const shown = arrange(matched, by, text);
  const narrowed = shown.length < matched.length; // by the text filter; the heading keeps the search's own count
  const perSite = Object.entries(r.counts.by_source).map(([k, v]) => `${siteName(k)} ${v}`).join(", ");
  const from = [perSite && `Read from ${perSite}`, r.offices?.length && `Commute to ${r.offices.map((o) => o.label).join(" and ")}`].filter(Boolean).join(" · ");
  return (
    <>
      {head(matched.length === 1 ? "1 flat matches" : `${matched.length || "No"} flats match`, from && <p className="p3r-note">{from}</p>, r.commute_areas)}
      <section aria-label="Results">
        {error && (
          <p className="p3r-error" role="alert">
            {error}
          </p>
        )}
        {Object.keys(r.errors).length > 0 && (
          <details className="p3r-problems" aria-label="Problems">
            <summary>{problemSummary(r.errors, job.sources)}</summary>
            <ul>
              {problemLines(r.errors, job.sources).map((p) => (
                <li key={p.label}>
                  <b>{p.label}</b> {p.reason}
                </li>
              ))}
            </ul>
            <p className="p3r-note">What the other sites found is below. Search again later to retry these.</p>
          </details>
        )}
        <StickyTools>
          <select aria-label="Sort" value={by} onChange={(e) => setSort(e.target.value as SortKey)}>
            {SORTS.map(([v, l]) => (
              <option key={v} value={v}>
                Sort: {v === "sent" && commute ? "Best commute" : l}
              </option>
            ))}
          </select>
          <input type="text" placeholder="Filter by society or locality" aria-label="Filter results" value={text} onChange={(e) => setText(e.target.value)} />
          {(hiddenN > 0 || showHidden) && (
            <button type="button" className="p3r-small" aria-pressed={showHidden} onClick={() => setShowHidden(!showHidden)}>
              Show hidden ({hiddenN})
            </button>
          )}
          <span className={`p3r-count2${narrowed ? " is-narrowed" : ""}`}>
            {narrowed ? `${shown.length} of ${matched.length} shown` : `${r.counts.found} read, ${r.counts.in_areas} in your areas`}
          </span>
        </StickyTools>
        {shown.length === 0 ? (
          text ? (
            <Empty text="Nothing matches the filter." line={`No flat here mentions “${text}”.`} action="Clear the filter" onAction={() => setText("")} />
          ) : (
            <Empty text="Nothing matched." line="Try a wider radius, a longer travel time or a looser society filter." action="Change the search" onAction={onSearch} />
          )
        ) : (
          <div className="p3r-cards">
            {shown.map((l, i) => (
              <FlatCard key={`${l.source}:${l.id}`} l={l} mode={query.mode} i={i} onOpen={() => onOpen(l)} extra={extra(l)} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}
