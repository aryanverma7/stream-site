"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { syncVideos } from "@/lib/compareSync";
import { reelHash, type Reel, type Version } from "@/lib/useReels";
import { formatTime } from "@/lib/timecode";
import { useSeek } from "@/lib/useSeek";
import { ReelTabs } from "./OwnerReel";
import { Frame, Glyph, Rule, STAGE_WORD, Timeline, langOf, panelProps, stageOf, two } from "./Parts";
import { TimeChip } from "./Ratings";

/** Two versions of one reel side by side on one clock, with the older one's comments to check against. */
export function CompareReel({ reel, left, right, postingWord }: { reel: Reel; left: Version; right: Version; postingWord?: string }) {
  const videos = useRef<Record<"left" | "right", HTMLVideoElement | null>>({ left: null, right: null });
  const [playing, setPlaying] = useState(false);
  const [sound, setSound] = useState<"left" | "right">("right");
  const [failed, setFailed] = useState<number[]>([]);
  const [shape, setShape] = useState(0.8);
  // the longer one leads, so its end can be reached
  const lead = left.duration_s > right.duration_s ? "left" : "right";
  const { at, seek, hold, onTime, reset } = useSeek(() => videos.current[lead]);
  const duration = Math.max(left.duration_s, right.duration_s);

  useEffect(() => {
    const { left: l, right: r } = videos.current;
    if (l && r) return lead === "left" ? syncVideos(l, r) : syncVideos(r, l);
  }, [lead, left.version, right.version]);

  /** Both pictures on screen: to see them, and because Safari does not run a muted video that is scrolled away. */
  const reveal = () => videos.current[lead]?.scrollIntoView({ block: "nearest" });
  const toggle = () => {
    const el = videos.current[lead];
    if (!el?.paused) return el?.pause();
    reveal();
    el.play().catch(() => null);
  };

  const pane = (v: Version, side: "left" | "right") => {
    const other = side === "left" ? right : left;
    return (
      <figure data-state={stageOf(v)}>
        <figcaption>
          <select
            aria-label={side === "left" ? "Left version" : "Right version"}
            value={v.version}
            onChange={(e) => {
              const to = Number(e.target.value);
              for (const el of Object.values(videos.current)) el?.pause();
              setPlaying(false);
              reset(at);
              // replace: Back leaves the comparison instead of stepping through every pair tried
              window.location.replace(side === "left" ? reelHash(reel.key, to, other.version) : reelHash(reel.key, other.version, to));
            }}
          >
            {reel.versions
              .filter((x) => x !== other)
              .map((x) => (
                <option key={x.version} value={x.version}>
                  Version {x.version}
                </option>
              ))}
          </select>
        </figcaption>
        <Frame>
          <video
            key={v.version}
            ref={(el) => {
              videos.current[side] = el;
            }}
            src={`${v.video_url}#t=0.001`}
            aria-label={`Version ${v.version}`}
            muted={sound !== side}
            playsInline
            preload="auto"
            onLoadedMetadata={(e) => {
              const { videoWidth: w, videoHeight: h } = e.currentTarget;
              if (at) e.currentTarget.currentTime = Math.min(at, e.currentTarget.duration || at); // picked in the middle of watching
              if (w && h) setShape(Math.min(1.8, Math.max(0.5, w / h)));
              setFailed((f) => f.filter((x) => x !== v.version));
            }}
            onError={() => setFailed((f) => [...f, v.version])}
            {...(side === lead && {
              onTimeUpdate: (e: React.SyntheticEvent<HTMLVideoElement>) => onTime(e.currentTarget.currentTime),
              onPlay: () => setPlaying(true),
              onPause: () => setPlaying(false),
            })}
          />
          {failed.includes(v.version) && (
            <div role="alert" className="rr-broken">
              <p>Version {v.version} did not load. Check your connection and reload.</p>
            </div>
          )}
        </Frame>
        <p className="rr-pane-end">
          <span>{STAGE_WORD[stageOf(v)]}</span>
          <span>{v.mine ? `Me ${v.mine.score}` : "No score"}</span>
          {v.average !== null && <span>Friends {v.average.toFixed(1)}</span>}
        </p>
      </figure>
    );
  };

  const [older, newer] = left.version < right.version ? [left, right] : [right, left];
  const asked = older.owner_comments ?? [];
  return (
    <main>
      <ReelTabs reel={reel} v={newer} pinned={newer.version} current="compare" posting={postingWord} />
      <div className="rr-page rr-compare" {...panelProps("compare")}>
        <div className="rr-head">
          <p className="rr-k" lang={langOf(reel.title)}>
            {reel.title}
          </p>
          <h1 tabIndex={-1}>
            V{left.version} next to V{right.version}
          </h1>
        </div>
        <div className="rr-bench" style={{ "--ar": shape } as CSSProperties}>
          <div className="rr-pair">
            {pane(left, "left")}
            {pane(right, "right")}
          </div>
          <Timeline at={at} duration={duration} marks={asked.flatMap((c) => (c.start_s === null ? [] : [{ id: c.id, s: c.start_s, done: c.done_in !== null }]))} onSeek={seek} onHold={hold} />
          <div className="rr-actions">
            <button type="button" className="rr-main" onClick={toggle}>
              {playing ? "Pause both" : "Play both"}
              <span aria-hidden className="rr-strip-end">
                {formatTime(at)} / {formatTime(duration)}
              </span>
            </button>
            <button type="button" className="rr-ghost" onClick={() => setSound(sound === "left" ? "right" : "left")}>
              <Glyph name="sound" />
              Sound: V{(sound === "left" ? left : right).version}
            </button>
          </div>
        </div>
        {newer.what_changed && (
          <p className="rr-text rr-was">
            <strong>What changed in version {newer.version}: </strong>
            {newer.what_changed}
          </p>
        )}
        <section className="rr-stack" aria-label={`What I asked for in version ${older.version}`}>
          <Rule title={`What I asked for in V${older.version}`} label={`Comments // ${two(asked.length)}`} />
          {asked.length === 0 && <p className="rr-hint">No comments on that version.</p>}
          <ul className="rr-comments">
            {asked.map((c) => (
              <li key={c.id} className="rr-comment" data-done={c.done_in !== null || undefined}>
                <p className="rr-comment-at">
                  {c.start_s === null ? <span className="rr-k">Whole reel</span> : (
                    <TimeChip
                      s={c.start_s}
                      onSeek={(s) => {
                        seek(s);
                        reveal();
                      }}
                    />
                  )}
                  <span className={c.done_in === null ? "rr-chip" : "rr-chip rr-fixed"}>{c.done_in !== null ? `Fixed in V${c.done_in}` : c.reply ? "Not fixed yet" : "Open"}</span>
                </p>
                <p className="rr-text" lang={langOf(c.text)}>
                  {c.text}
                </p>
                {c.reply && (
                  <p className="rr-reply rr-text">
                    <strong>Answer: </strong>
                    {c.reply}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
