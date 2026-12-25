"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PlaybackBar, playbackProblem } from "@/components/editor/PlaybackBar";
import { formatTime } from "@/lib/timecode";
import { EMPTY, draftId, leftToRate, loginHref, missing, nextReel, reelHash, type Draft, type Reel, type ReelsHub, type Version } from "@/lib/useReels";
import { useSeek } from "@/lib/useSeek";
import { Frame, Game, Glyph, Rule, STATE_WORD, Timeline, langOf, two, type State } from "./Parts";
import { Sheet, TimeChip } from "./Ratings";

const NEEDS = {
  score: "Pick a score first",
  reason: "Write why. A few words is enough",
  share: "Choose Yes or No: would you share it?",
} as const;

/**
 * How much of the window the on-screen keyboard covers, as --kb on <html>. iOS (and Android by default)
 * draws the keyboard over the page without resizing it, so a bar stuck to the bottom would hide behind it.
 */
export function useKeyboardInset() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const measure = () => {
      const covered = vv.scale > 1.01 ? 0 : Math.max(0, window.innerHeight - vv.height - vv.offsetTop); // a pinch zoom is not a keyboard
      document.documentElement.style.setProperty("--kb", `${Math.round(covered)}px`);
    };
    const resized = () => {
      measure();
      const el = document.activeElement;
      if (el?.matches("textarea, input:not([type=radio])")) el.scrollIntoView({ block: "nearest" }); // clear of the Send bar (scroll-margin)
    };
    vv.addEventListener("resize", resized);
    vv.addEventListener("scroll", measure);
    measure();
    return () => {
      vv.removeEventListener("resize", resized);
      vv.removeEventListener("scroll", measure);
      document.documentElement.style.removeProperty("--kb");
    };
  }, []);
}

/** The reel itself: always inline, never playing by itself, and nothing drawn over the picture but the loader. */
export function Player({
  v,
  title,
  video,
  at,
  onTime,
  onRetry,
  start,
  action,
  children,
}: {
  v: Version;
  title: string;
  video: React.RefObject<HTMLVideoElement | null>;
  at: number;
  onTime: (s: number) => void;
  onRetry: () => Promise<void>;
  /** Where to begin, when another version was on screen before this one. Read once. */
  start?: { s: number; play: boolean };
  /** A button beside Play. */
  action?: ReactNode;
  /** What sits under the play bar. */
  children?: ReactNode;
}) {
  const [from] = useState(start);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [broken, setBroken] = useState(false);
  const [cannotDecode, setCannotDecode] = useState(false);
  /** Width / height of the real picture; the CSS assumes 4:5 until it is known. */
  const [shape, setShape] = useState<number | null>(null);
  const toggle = () => {
    const el = video.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => null); // a failed load arrives as onError
    else el.pause();
  };
  const retry = async () => {
    await onRetry(); // finds an ended session, which a <video> error cannot tell apart
    setBroken(false);
    video.current?.load();
  };
  const bar = broken ? (
    <button type="button" className="rr-playbar" onClick={() => void retry()}>
      Load it again
    </button>
  ) : (
    <button type="button" className="rr-playbar" onClick={toggle}>
      <Glyph name={playing ? "pause" : "play"} />
      {playing ? (buffering ? "Loading" : "Pause") : "Play"}
      <span aria-hidden className="rr-strip-end">
        {formatTime(at)} / {formatTime(v.duration_s)}
      </span>
    </button>
  );
  return (
    <div className="rr-player" style={shape ? ({ "--ar": shape } as CSSProperties) : undefined}>
      <PlaybackBar problem={playbackProblem(null, cannotDecode)} overlay={false} />
      <Frame>
        <video
          ref={video}
          // a hair past zero makes iOS draw the first frame instead of black
          src={`${v.video_url}#t=${from?.s || 0.001}`}
          aria-label={`Reel: ${title}`}
          controls={!broken}
          playsInline
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => {
            setPlaying(false);
            setBuffering(false);
          }}
          onWaiting={() => setBuffering(true)}
          onPlaying={() => setBuffering(false)}
          onCanPlay={() => setBuffering(false)}
          onTimeUpdate={(e) => onTime(e.currentTarget.currentTime)}
          onSeeked={(e) => onTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            const { videoWidth: w, videoHeight: h } = el;
            if (from?.s) el.currentTime = Math.min(from.s, el.duration || from.s);
            if (from?.play) el.play().catch(() => null);
            setBroken(false);
            if (w && h) setShape(Math.min(1.8, Math.max(0.5, w / h)));
            else setCannotDecode(true);
          }}
          onError={() => {
            setPlaying(false);
            setBuffering(false);
            setBroken(true);
          }}
        />
        {broken && (
          <div role="alert" className="rr-broken">
            <Glyph name="closed" />
            <p className="rr-title">The video did not load</p>
            <p>Check your connection. Your rating is safe.</p>
          </div>
        )}
      </Frame>
      {action ? (
        <div className="rr-controls">
          {bar}
          {action}
        </div>
      ) : (
        bar
      )}
      {children}
    </div>
  );
}

/** Ten real radios in a row; everything up to the chosen score is lit. */
export function Scores({ score, bad, onPick }: { score: number | null; bad?: boolean; onPick: (n: number) => void }) {
  return (
    <>
      <p aria-hidden className="rr-readout">
        <span className="rr-hint">1 is bad, 10 is great</span>
        <span>
          <span className="rr-big" data-empty={score === null || undefined}>
            {score ?? "–"}
          </span>
          <span className="rr-k">/10</span>
        </span>
      </p>
      <div className="rr-scores" data-bad={bad}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <label key={n} className="rr-cell" data-on={(score ?? 0) >= n || undefined}>
            <input
              type="radio"
              name="score"
              value={n}
              checked={score === n}
              onChange={() => onPick(n)}
              data-field={n === 1 ? "score" : undefined}
              aria-label={n === 1 ? "1, bad" : n === 10 ? "10, great" : String(n)}
            />
            <span aria-hidden>{n}</span>
          </label>
        ))}
      </div>
    </>
  );
}

/** One reel: watch it, score it, say why, send; then everyone else's ratings and the way to the next one. */
export function RateReel({ reel, hub }: { reel: Reel; hub: ReelsHub }) {
  useKeyboardInset();
  const newest = reel.versions[0];
  // The version on screen stays until the person chooses the newer one: never swapped under someone writing.
  const [seen, setSeen] = useState(newest.version);
  const v = reel.versions.find((x) => x.version === seen) ?? newest;
  const replaced = newest.version !== v.version;
  const id = draftId(reel.key, v.version);
  const saved = hub.drafts[id];
  const d = saved ?? EMPTY;
  const { setDraft, carry, send: hubSend } = hub;
  const sending = !!hub.sending[id];
  /** The note just added takes the focus; one restored from storage must not. */
  const [fresh, setFresh] = useState<number | null>(null);
  const [problem, setProblem] = useState<keyof typeof NEEDS | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const { at, now, seek, hold, onTime, reset } = useSeek(() => video.current);
  const form = useRef<HTMLFormElement>(null);
  const result = useRef<HTMLHeadingElement>(null);
  const rating = reel.open && !replaced && (!v.mine || !!saved);
  const stuck = saved && !rating; // written, but it cannot be sent as it is

  useEffect(() => carry(reel.key, v.version, v.duration_s), [carry, reel.key, v.version, v.duration_s]);

  // Sent: bring the answer into view and tell a screen reader.
  const wasRating = useRef(rating);
  useEffect(() => {
    if (wasRating.current && !rating && v.mine && !saved) {
      result.current?.focus({ preventScroll: true });
      result.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
    wasRating.current = rating;
  }, [rating, v.mine, saved]);

  const edit = (change: Partial<Draft>) => {
    setProblem(null);
    setDraft(id, { ...d, ...change, queued: false });
  };
  const play = (s: number) => {
    seek(s, true);
    video.current?.scrollIntoView({ block: "nearest" });
  };
  const addNote = () => {
    video.current?.pause();
    const s = Math.min(Math.floor(now() * 10) / 10, v.duration_s);
    setFresh(d.notes.length);
    edit({ notes: [...d.notes, { start_s: s, text: "" }] });
  };
  const submit = () => {
    if (sending) return; // the button stays enabled so the keyboard focus is not lost
    const need = missing(d);
    setProblem(need);
    if (need) {
      const field = form.current?.querySelector<HTMLElement>(`[data-field=${need}]`);
      field?.focus({ preventScroll: true });
      field?.closest(".rr-field")?.scrollIntoView({ block: "center" });
      return;
    }
    hubSend(id);
  };

  const rows = hub.reels ?? [];
  const next = nextReel(rows, reel.key);
  const left = leftToRate(rows.filter((r) => r.key !== reel.key));
  const index = rows.findIndex((r) => r.key === reel.key) + 1;
  const error = problem ? NEEDS[problem] : hub.errors[id];
  const all = [...(v.mine ? [v.mine] : []), ...(v.ratings ?? [])];
  const older = reel.versions.filter((x) => x.version < v.version && (x.mine || x.revealed));
  const state: State = !reel.open ? "closed" : v.mine ? "done" : reel.versions.some((x) => x.mine) ? "new_version" : "to_do";

  return (
    <main className="rr-reel">
      <div className="rr-reel-head" data-state={state}>
        <p className="rr-strip">
          {index > 0 && <b>{two(index)}</b>}
          <Glyph name={state} />
          {STATE_WORD[state]}
          <span className="rr-strip-end">
            <span className="rr-type">{reel.type}</span>
            {reel.versions.length > 1 && (
              <span>
                <span aria-hidden>
                  / <span className="rr-v-long">Version {v.version}</span>
                  <span className="rr-v-short">V{v.version}</span>
                </span>
                <span className="sr-only">Version {v.version}</span>
              </span>
            )}
          </span>
        </p>
        <Game game={reel.game} />
        <h1 tabIndex={-1} className="rr-title" data-long={reel.title.length > 60 || undefined} lang={langOf(reel.title)}>
          {reel.title}
        </h1>
        {v.what_changed && (
          <details className="rr-changed">
            <summary>
              <span>
                <strong>What changed: </strong>
                {v.what_changed}
              </span>
            </summary>
          </details>
        )}
      </div>

      <div className="rr-stage">
        <Player key={v.version} v={v} title={reel.title} video={video} at={at} onTime={onTime} onRetry={hub.refresh}>
          <Timeline at={at} duration={v.duration_s} marks={((rating ? d : v.mine)?.notes ?? []).map((n, id) => ({ id, s: n.start_s }))} onSeek={seek} onHold={hold} />
        </Player>
      </div>

      <div className="rr-side">
        {replaced && (
          <section className="rr-notice" data-state="new_version" role="status">
            <p className="rr-title">There is a newer version</p>
            <p>{saved ? "What you wrote comes with you. Watch the new one and check it still fits." : "Watch the new one and rate that."}</p>
            <button
              type="button"
              className="rr-main"
              onClick={() => {
                setSeen(newest.version);
                reset(0);
                window.scrollTo(0, 0);
              }}
            >
              Watch version {newest.version}
              <Glyph name="arrow" />
            </button>
          </section>
        )}
        {!reel.open && (
          <section className="rr-notice" data-state="closed" role="status">
            <p className="rr-title">This reel is closed</p>
            <p>{v.mine ? "Your rating counted. It cannot be changed any more." : "You can still watch it, but it takes no more ratings."}</p>
            {next && (
              <a className="rr-main" href={reelHash(next.key)}>
                Next reel
                <Glyph name="arrow" />
              </a>
            )}
          </section>
        )}
        {stuck && d.reason.trim() && (
          <section className="rr-unsent">
            <h2 className="rr-k">What you wrote, not sent</h2>
            <p className="rr-text">{d.reason}</p>
          </section>
        )}

        {rating && (
          <form
            ref={form}
            noValidate
            aria-label="Your rating"
            className="rr-form"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <fieldset disabled={sending} className="rr-fields">
              {d.from && <p className="rr-hint">You wrote this about version {d.from}. Check it still fits, then send it.</p>}
              <fieldset className="rr-field" aria-describedby={problem === "score" ? "rr-error" : undefined}>
                <legend className="rr-label">Your score</legend>
                <Scores score={d.score} bad={problem === "score"} onPick={(n) => edit({ score: n })} />
              </fieldset>

              <div className="rr-field">
                <label className="rr-label" htmlFor="rr-reason">
                  Why this score?
                </label>
                <textarea
                  id="rr-reason"
                  data-field="reason"
                  className="rr-input"
                  rows={3}
                  maxLength={2000}
                  value={d.reason}
                  aria-required
                  aria-invalid={problem === "reason"}
                  aria-describedby={problem === "reason" ? "rr-error" : undefined}
                  placeholder="What worked, what did not?"
                  onChange={(e) => edit({ reason: e.target.value })}
                />
              </div>

              <fieldset className="rr-field" aria-describedby={problem === "share" ? "rr-error" : undefined}>
                <legend className="rr-label">Would you share it?</legend>
                <div className="rr-yesno" data-bad={problem === "share"}>
                  {([true, false] as const).map((yes) => (
                    <label key={String(yes)} className="rr-cell" data-on={d.would_share === yes || undefined}>
                      <input type="radio" name="share" checked={d.would_share === yes} onChange={() => edit({ would_share: yes })} data-field={yes ? "share" : undefined} />
                      <span>
                        {/* the mark only once chosen: a tick or cross before that reads as already answered */}
                        <Glyph name={d.would_share !== yes ? "box" : yes ? "done" : "closed"} />
                        {yes ? "Yes" : "No"}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="rr-field">
                <h2 className="rr-label">
                  Notes <span className="rr-hint">optional</span>
                </h2>
                {d.notes.map((n, i) => (
                  <div key={i} className="rr-note">
                    <TimeChip s={n.start_s} onSeek={play} />
                    <input
                      className="rr-input"
                      autoFocus={fresh === i}
                      maxLength={1000}
                      aria-label={`Note at ${formatTime(n.start_s)}`}
                      placeholder="What about it?"
                      enterKeyHint="done"
                      value={n.text}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                        e.preventDefault(); // Enter ends the note; it must not send the rating
                        e.currentTarget.blur();
                      }}
                      onChange={(e) => edit({ notes: d.notes.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })}
                    />
                    <button
                      type="button"
                      className="rr-remove"
                      aria-label={`Remove the note at ${formatTime(n.start_s)}`}
                      onClick={() => {
                        setFresh(null);
                        edit({ notes: d.notes.filter((_, j) => j !== i) });
                      }}
                    >
                      <Glyph name="cross" />
                    </button>
                  </div>
                ))}
                {d.notes.length < 50 && (
                  <button type="button" className="rr-ghost rr-add" onClick={addNote}>
                    <Glyph name="plus" />
                    Add a note at {formatTime(at)}
                  </button>
                )}
              </div>
            </fieldset>

            <div className={`rr-send ${saved || problem ? "rr-send-on" : ""}`}>
              {hub.ended ? (
                <>
                  <p role="alert" className="rr-alert">
                    You were signed out. What you wrote is saved on this device.
                  </p>
                  <a className="rr-main" href={loginHref()}>
                    Sign in again
                    <Glyph name="arrow" />
                  </a>
                </>
              ) : (
                <>
                  {error && (
                    <p role="alert" id="rr-error" className="rr-alert">
                      {error}
                    </p>
                  )}
                  {d.queued && !sending && !error && <p role="status">Not sent yet. It goes out by itself when the site answers.</p>}
                  <div className="rr-actions">
                    <button type="submit" className="rr-main" aria-busy={sending}>
                      {sending ? "Sending" : d.queued ? "Try now" : v.mine ? "Save changes" : "Send rating"}
                      {!sending && <Glyph name="arrow" />}
                    </button>
                    {v.mine && !sending && (
                      <button type="button" className="rr-ghost" onClick={() => setDraft(id, null)}>
                        Cancel
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </form>
        )}

        {v.mine && !rating && (
          <section aria-labelledby="rr-sent" className="rr-sent">
            <div>
              <h2 id="rr-sent" ref={result} tabIndex={-1} className="rr-title">
                You rated it
              </h2>
              {reel.open && !replaced && (
                <button
                  type="button"
                  className="rr-ghost"
                  onClick={() => setDraft(id, { score: v.mine!.score, reason: v.mine!.reason, would_share: v.mine!.would_share, notes: v.mine!.notes })}
                >
                  Change my rating
                </button>
              )}
            </div>
            <p>
              <span className="sr-only">Your score: </span>
              <span className="rr-big">{v.mine.score}</span>
              <span className="rr-k">/10</span>
            </p>
          </section>
        )}

        {v.revealed ? (
          <section aria-label="What everyone said" className="rr-stack">
            <Rule title="What everyone said" label={`Ratings // ${two(all.length)}`} />
            <Sheet ratings={all} me={v.mine} average={v.average} rated={v.rated} total={v.total} duration={v.duration_s} onSeek={play} />
            {!v.ratings?.length && <p className="rr-hint">Nobody else yet. Their ratings show up here.</p>}
          </section>
        ) : (
          <p className="rr-hint">
            {v.rated} of {v.total} rated. {reel.open ? "You see what they said after you send yours." : "Only people who rated it can see what was said."}
          </p>
        )}

        {older.length > 0 && (
          <details className="rr-details">
            <summary>Earlier versions</summary>
            {older.map((o) => (
              <div key={o.version} className="rr-stack">
                <h3 className="rr-k">Version {o.version}</h3>
                <Sheet ratings={[...(o.mine ? [o.mine] : []), ...(o.ratings ?? [])]} me={o.mine} average={o.average} rated={o.rated} total={o.total} duration={o.duration_s} />
              </div>
            ))}
          </details>
        )}

        {v.mine && !rating && reel.open && !replaced && (
          <div className="rr-send rr-send-on">
            <a className="rr-main" href={next ? reelHash(next.key) : "#/"}>
              {next ? `Next reel (${left} left)` : "Finish"}
              <Glyph name="arrow" />
            </a>
          </div>
        )}
      </div>
    </main>
  );
}
