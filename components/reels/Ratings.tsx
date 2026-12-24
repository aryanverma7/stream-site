"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { formatTime } from "@/lib/timecode";
import type { Rating } from "@/lib/useReels";
import { Glyph } from "./Parts";

/** A moment in the reel: jumps the player there when there is one. */
export function TimeChip({ s, onSeek }: { s: number; onSeek?: (s: number) => void }) {
  if (!onSeek) return <span className="rr-time">{formatTime(s)}</span>;
  return (
    <button type="button" className="rr-time" onClick={() => onSeek(s)} aria-label={`Play from ${formatTime(s)}`}>
      {formatTime(s)}
    </button>
  );
}

/** What somebody wrote; with `clamp` only its first five lines until "Show all" is pressed. */
function Words({ text, clamp }: { text: string; clamp?: boolean }) {
  const words = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const el = words.current;
    if (!clamp || all || !el) return;
    const watch = new ResizeObserver(() => setLong(el.scrollHeight > el.clientHeight + 1));
    watch.observe(el);
    return () => watch.disconnect();
  }, [clamp, all]);
  return (
    <>
      <p ref={words} className="rr-text" data-clamp={(clamp && !all) || undefined}>
        {text}
      </p>
      {long && (
        <button type="button" className="rr-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show less" : "Show all"}
        </button>
      )}
    </>
  );
}

const pct = (n: number) => `${Math.min(100, Math.max(0, n * 100))}%`;

/**
 * Every rating of one version on one shared 1 to 10 scale, the average as a tick through the bars (the owner's own
 * rating is never in it), then all notes by time.
 */
export function Sheet({ ratings, me, average, rated, total, duration, onSeek, clamp }: { ratings: Rating[]; me?: Rating | null; average: number | null; rated: number; total: number; duration: number; onSeek?: (s: number) => void; clamp?: boolean }) {
  const notes = ratings.flatMap((r) => r.notes.map((n) => ({ ...n, name: r === me ? "You" : r.name }))).sort((a, b) => a.start_s - b.start_s);
  return (
    <div className="rr-sheet" style={average === null ? undefined : ({ "--avg": pct(average / 10) } as CSSProperties)}>
      <p className="rr-average">
        <span className="rr-big">{average === null ? "–" : average.toFixed(1)}</span>
        <span className="rr-k">
          {average !== null && <i aria-hidden className="rr-tick" />}
          {average === null ? "No average yet" : "Average"}
          <br />
          {rated} of {total} rated
        </span>
      </p>
      {ratings.length > 0 && (
        <>
          <div aria-hidden className="rr-axis">
            {Array.from({ length: 10 }, (_, i) => (
              <span key={i}>{i + 1}</span>
            ))}
          </div>
          <ul className="rr-lines">
            {ratings.map((r) => (
              <li key={r.name} className="rr-line" data-me={r === me || undefined} data-owner={r.owner || undefined}>
                <strong className="rr-name">
                  {r === me ? "You" : r.name}
                  {r.owner && r !== me && <span className="rr-chip">Owner</span>}
                </strong>
                <span className="rr-line-score">
                  <span className="sr-only">Score: </span>
                  {r.score}
                </span>
                <span aria-hidden className="rr-bar" style={{ "--s": pct(r.score / 10) } as CSSProperties} />
                {/* the owner may give a score alone */}
                {(r.reason || r.would_share !== null) && (
                  <div className="rr-line-text">
                    {r.reason && <Words text={r.reason} clamp={clamp} />}
                    {r.would_share !== null && (
                      <p className="rr-share">
                        <Glyph name={r.would_share ? "done" : "closed"} />
                        {r.would_share ? "Would share it" : "Would not share it"}
                      </p>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {notes.length > 0 && (
        <div className="rr-notes">
          <h3 className="rr-k">Notes by time</h3>
          <div aria-hidden className="rr-track">
            {notes.map((n, i) => (
              <i key={i} style={{ left: pct(n.start_s / (duration || 1)) }} />
            ))}
          </div>
          <ul>
            {notes.map((n, i) => (
              <li key={i}>
                <TimeChip s={n.start_s} onSeek={onSeek} />
                <span className="rr-text">
                  <strong className="rr-name">{n.name}: </strong>
                  {n.text}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
