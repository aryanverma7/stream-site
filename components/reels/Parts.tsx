import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type SyntheticEvent } from "react";
import { Kept } from "@/lib/reelFinder";
import { formatTime } from "@/lib/timecode";
import { gameName, type ReelRow, type Stage, type Version } from "@/lib/useReels";

/** Line-drawn marks on a 24 unit grid, one stroke width. Always beside the words that say the same. */
const GLYPHS = {
  to_do: "M12 1v6M12 17v6M1 12h6M17 12h6M7 7h10v10H7z",
  new_version: "M3 8h13v13H3zM8 8V3h13v13h-5M9.5 11v7M6 14.5h7",
  done: "M3 3h18v18H3zM7 12.500l3.500 3.500L17 8.500",
  closed: "M3 3h18v18H3zM8 8l8 8M16 8l-8 8",
  box: "M3 3h18v18H3z",
  watch: "M1 6V2h4M19 2h4v4M23 18v4h-4M5 22H1v-4M8 6.500v11l9-5.500z",
  gauge: "M2 18a10 10 0 0 1 20 0zM12 18l5-7M12 4v3M5 7.500l2 2M2 21.500h20",
  others: "M2 2v20h20M6 7h13M6 12h8M6 17h11M16.500 10v4",
  arrow: "M2 12h19M14 5l7 7-7 7",
  find: "M3 3h13v13H3zM16 16l6 6",
  knobs: "M2 7h9M17 7h5M11 4h6v6h-6zM2 17h3M11 17h11M5 14h6v6H5z",
  plus: "M12 3v18M3 12h18",
  cross: "M5 5l14 14M19 5L5 19",
  play: "M6 3v18l14-9z",
  pause: "M7 3v18M17 3v18",
  testing: "M8 2h8M10 2v7L4 21h16L14 9V2M7 15h10",
  changes: "M3 21v-5L16 3l5 5L8 21zM13 6l5 5",
  approved: "M3 3h18v18H3zM7 12.500l3.500 3.500L17 8.500",
  with_friends: "M5 4h6v6H5zM2 21v-7h12v7M15 4h4v6h-4M17 14h5v7",
  compare: "M2 4h8v16H2zM14 4h8v16h-8z",
  game: "M6 6h12l4 12h-4l-3-4H9l-3 4H2zM9 8v4M7 10h4M15.500 10h2",
  sound: "M3 9h4l6-5v16l-6-5H3zM17 8v8M21 5v14",
} as const;

export function Glyph({ name }: { name: keyof typeof GLYPHS }) {
  return (
    <svg className="rr-glyph" viewBox="0 0 24 24" aria-hidden>
      <path d={GLYPHS[name]} />
    </svg>
  );
}

export type State = ReelRow["status"] | "closed";
export const STATE_WORD: Record<State, string> = { to_do: "To rate", new_version: "New version", done: "Rated", closed: "Closed" };
export const stateOf = (r: ReelRow): State => (r.open ? r.status : "closed");

export const STAGE_WORD: Record<Stage, string> = { testing: "Testing", changes: "Changes asked", approved: "Good to go", with_friends: "With friends", closed: "Closed" };
export const stageOf = (v: Version, open = true): Stage => (!open ? "closed" : v.released_at ? "with_friends" : v.verdict === "changes" || v.verdict === "approved" ? v.verdict : "testing");
export const day = (at: number) => new Date(at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export const two = (n: number) => String(n).padStart(2, "0");
/** Devanagari needs its own tracking and line height (and a screen reader its own voice). */
export const langOf = (text: string) => (/[\u0900-\u097f]/.test(text) ? "hi" : undefined);

/** Which game a reel is of. Nothing at all while that is not known. */
export function Game({ game }: { game?: string }) {
  const name = gameName(game);
  return name ? (
    <span className="rr-game">
      <span className="sr-only">Game: </span>
      <Glyph name="game" />
      {name}
    </span>
  ) : null;
}

export type Mark = { id: number; s: number; done?: boolean };

/**
 * The reel's length with a mark per comment or note. The keys and screen readers use a real range input. A pointer is read here
 * instead: iOS moves a range only by its thumb, never by a touch elsewhere on it, and lets the page scroll away meanwhile.
 */
export function Timeline({ at, duration, marks, onSeek, onHold }: { at: number; duration: number; marks: Mark[]; onSeek: (s: number) => void; onHold: (on: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const share = (s: number) => `${Math.min(100, (s / (duration || 1)) * 100)}%`;
  const follow = (e: PointerEvent<HTMLElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    onSeek(Math.round(Math.min(1, Math.max(0, (e.clientX - left) / width)) * duration * 10) / 10);
  };
  return (
    <div
      className="rr-timeline"
      style={{ "--at": share(at) } as CSSProperties}
      onPointerDown={(e) => {
        if (e.button || !e.isPrimary) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(true);
        follow(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && follow(e)}
      onLostPointerCapture={() => onHold(false)}
      onMouseDown={(e) => {
        e.preventDefault(); // selects no text, and leaves the focus where the arrow keys go on from here
        input.current?.focus({ preventScroll: true });
      }}
    >
      <span aria-hidden>
        {marks.map((m) => (
          <i key={m.id} data-done={m.done || undefined} style={{ left: share(m.s) }} />
        ))}
      </span>
      <input ref={input} type="range" min={0} max={duration} step={0.1} value={Math.min(at, duration)} aria-label="Position in the reel" aria-valuetext={formatTime(at)} onChange={(e) => onSeek(Number(e.target.value))} />
    </div>
  );
}

/** The divider between major sections: heading, stripes, stencil label. */
export function Rule({ title, label }: { title: string; label: string }) {
  return (
    <div className="rr-rule">
      <h2>{title}</h2>
      <span aria-hidden className="rr-stripes" />
      <span aria-hidden className="rr-k">
        {label}
      </span>
    </div>
  );
}

const PANEL = "rr-panel";
type Tab= { id: string; href: string; label: ReactNode };

/** The owner's tabs. Each is an address, so reload and Back keep it; the panel is the element with id PANEL. */
export function Tabs({ label, tabs, current }: { label: string; tabs: Tab[]; current: string }) {
  const list = useRef<HTMLDivElement>(null);
  const before = useRef(current); // on arrival nothing happens here: then the page puts the focus on its heading
  // Arrow keys and Back change the tab while the focus is on another one, or on something that went away with its panel.
  useEffect(() => {
    if (before.current === current) return;
    before.current = current;
    const at = document.activeElement;
    if (at === document.body || list.current?.contains(at)) list.current?.querySelector<HTMLElement>("[aria-selected=true]")?.focus({ preventScroll: true });
  }, [current]);
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")];
    const i = all.indexOf(e.target as HTMLElement);
    const to = { ArrowRight: (i + 1) % all.length, ArrowLeft: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1, " ": i }[e.key];
    if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return; // Alt and an arrow is the browser's Back
    e.preventDefault();
    all[to].click();
  };
  return (
    <div ref={list} role="tablist" aria-label={label} className="rr-tabs" onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <a key={t.id} id={`rr-tab-${t.id}`} role="tab" href={t.href} aria-selected={t.id === current} aria-controls={t.id === current ? PANEL : undefined} tabIndex={t.id === current ? 0 : -1}>
          {t.label}
        </a>
      ))}
    </div>
  );
}
export const panelProps = (current: string) => ({ id: PANEL, role: "tabpanel", "aria-labelledby": `rr-tab-${current}` });

/** Four calibration marks that hunt for focus and light up in turn. Still under reduced motion. */
function Marks() {
  return (
    <span aria-hidden className="rr-marks">
      <i />
      <i />
      <i />
      <i />
      <Glyph name="plus" />
    </span>
  );
}

/**
 * Waiting for the page itself, over all of it. Once `on` ends it opens like a shutter onto what came, unless nobody saw it
 * yet (the CSS shows it only after 150 ms).
 */
export function Loader({ label, on }: { label: string; on: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const [before, setBefore] = useState(on);
  const [leaving, setLeaving] = useState(false);
  if (before !== on) {
    setBefore(on);
    setLeaving(!on);
  }
  useLayoutEffect(() => {
    if (leaving && el.current && getComputedStyle(el.current).opacity === "0") setLeaving(false);
  }, [leaving]);
  if (!on && !leaving) return null;
  return (
    <div ref={el} className="rr-loader" data-leaving={leaving || undefined} aria-hidden={leaving || undefined} onAnimationEnd={(e) => e.animationName === "rr-open-up" && setLeaving(false)}>
      <div role={leaving ? undefined : "status"} className="rr-loader-in">
        <Marks />
        <span>{label}</span>
        <span aria-hidden className="rr-gauge" />
      </div>
    </div>
  );
}

/** Waiting for a part. `children` is the real markup with stand-in words, which the CSS draws as bars: so it has the size of what is coming. */
export function Waiting({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <p role="status" className="sr-only">
        {label}
      </p>
      <div className="rr-wait rr-bones" aria-hidden inert>
        <Kept.Provider value={null}>{children}</Kept.Provider>
      </div>
    </>
  );
}

/**
 * The box round a <video>, with the marks over it while its first frame is on the way or, as it plays, more of it. Otherwise
 * never while paused; `suspend` is a browser that saves data and loads nothing before Play. Media events do not bubble, hence
 * the capture.
 */
export function Frame({ children }: { children: ReactNode }) {
  const [first, setFirst] = useState(true);
  const [more, setMore] = useState(false);
  const dryAt = useRef(0);
  const gotFirst = () => setFirst(false);
  const gotMore = () => setMore(false);
  const video = (e: SyntheticEvent) => e.target as HTMLVideoElement;
  return (
    <div
      className="rr-frame"
      aria-busy={first || more}
      data-first={first || undefined}
      onLoadStartCapture={() => setFirst(true)}
      onLoadedDataCapture={gotFirst}
      onSuspendCapture={gotFirst}
      onWaitingCapture={(e) => {
        dryAt.current = video(e).currentTime;
        setMore(!video(e).paused);
      }}
      // Safari can play on after a seek without `playing`, `canplay` or a readyState that says so: the time moving is the proof
      onTimeUpdateCapture={(e) => video(e).currentTime !== dryAt.current && gotMore()}
      onPlayingCapture={() => {
        gotFirst();
        gotMore();
      }}
      onCanPlayCapture={gotMore}
      onPauseCapture={gotMore}
      onErrorCapture={() => {
        gotFirst();
        gotMore();
      }}
    >
      {children}
      {(first || more) && (
        <span className="rr-buffer">
          <Marks />
        </span>
      )}
    </div>
  );
}

/** A drawing of a reel running past a gauge, for the plates of the one-message screens. */
function Drawing() {
  const hole = [0, 60, 120, 180, 240, 300].map((a) => [110 + 38 * Math.cos((a * Math.PI) / 180), 110 + 38 * Math.sin((a * Math.PI) / 180)].map((n) => n.toFixed(1)));
  return (
    <svg className="rr-drawing" viewBox="0 0 420 220" aria-hidden>
      <circle cx="110" cy="110" r="82" />
      <circle cx="110" cy="110" r="74" />
      <circle cx="110" cy="110" r="9" />
      {hole.map(([x, y]) => (
        <circle key={x + y} cx={x} cy={y} r="14" />
      ))}
      <path d="M110 8v204M8 110h204" strokeDasharray="8 5" />
      <path d="M110 192h286M110 184h286M396 176v24" />
      {Array.from({ length: 10 }, (_, i) => (
        <path key={i} d={`M${222 + i * 18} 172v${i < 7 ? -44 : -14}h11v${i < 7 ? 44 : 14}z`} className={i < 7 ? "rr-solid" : undefined} />
      ))}
      <path d="M340 122v-24M334 98h12M396 20v14M389 27h14M222 20v14M215 27h14" />
    </svg>
  );
}

/** A screen that says one thing and offers one main action. The plate's colour is its meaning, the tag says it in words. */
export function Message({ title, tag, tone, children }: { title: string; tag: string; tone?: "done" | "closed"; children: ReactNode }) {
  return (
    <main className="rr-message">
      <div className="rr-poster" data-state={tone}>
        <div className="rr-plate">
          <span aria-hidden className="rr-stripes" />
          <p className="rr-k">{tag}</p>
          <Drawing />
          <h1 tabIndex={-1}>{title}</h1>
        </div>
        <div className="rr-brief">{children}</div>
      </div>
    </main>
  );
}
