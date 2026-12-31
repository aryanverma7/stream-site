"use client";

import { useRef, useState, type ChangeEvent, type CSSProperties, type PointerEvent } from "react";
import { BusyButton } from "@/components/BusyButton";
import { formatTime } from "@/lib/timecode";
import { useBusy } from "@/lib/useBusy";
import { sayError } from "@/lib/useReelOwner";
import { PLATFORMS, PLATFORM_IDS, SHOTS_MAX, clock, curveFacts, curveOf, dayName, type Platform, type PlatformPost, type Point, type Post, type ReelPosting, type ReportRow, type Values } from "@/lib/useReelPosting";
import { Glyph, Rule } from "./Parts";

const POST_WORD: Record<PlatformPost["state"], string> = { running: "Posting now", done: "Posted", failed: "Not posted", unsure: "Not sure" };
const POST_GLYPH = { running: "sound", done: "done", failed: "closed", unsure: "changes" } as const;

/** Where one post stands on one platform and, when it failed or nobody knows, what the owner can say about it. */
export function PlatformState({ post, id, posting }: { post: Post; id: Platform; posting: ReelPosting }) {
  const [asking, setAsking] = useState<"posted" | "retry" | null>(null);
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const x = post.platforms[id];
  if (!x) return null;
  const name = PLATFORMS[id];
  const settle = async (what: "posted" | "retry") => {
    setError(null);
    try {
      await posting.settle(post.id, id, what, link.trim());
      setAsking(null);
    } catch (e) {
      setError(sayError(e));
    }
  };
  const open = x.state === "failed" || x.state === "unsure";
  return (
    <div className="rr-platform" data-state={x.state} role="group" aria-label={name}>
      <p className="rr-platform-head">
        <strong>{name}</strong>
        <span className="rr-chip rr-chip-on">
          <Glyph name={POST_GLYPH[x.state]} />
          {POST_WORD[x.state]}
        </span>
        {x.state === "done" && x.url && (
          <a className="rr-link" href={x.url} target="_blank" rel="noreferrer">
            Open <span className="sr-only">on {name}</span>
          </a>
        )}
      </p>
      {x.state === "unsure" && <p>{name} did not say whether it went through. Look there first.</p>}
      {x.error && <p className="rr-hint rr-text">{x.error}</p>}
      {x.warning && <p className="rr-hint rr-text">Posted, but: {x.warning}</p>}
      {open && !asking && (
        <div className="rr-actions">
          <button type="button" className="rr-ghost" onClick={() => setAsking("posted")}>
            It is posted
          </button>
          <button type="button" className="rr-ghost" onClick={() => setAsking("retry")}>
            Try again
          </button>
        </div>
      )}
      {open && asking && (
        <div className="rr-ask">
          {asking === "posted" ? (
            <label>
              <span className="rr-k">Its link, if you have it</span>
              <input autoFocus className="rr-input" type="url" inputMode="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
            </label>
          ) : (
            <p>{x.state === "unsure" ? `Only when it is not on ${name}. If it is, people would see it twice.` : `It goes to ${name} again within a minute, with the title and thumbnail as they are now.`}</p>
          )}
          <div className="rr-actions">
            <BusyButton className={asking === "retry" && x.state === "unsure" ? "rr-ghost rr-danger" : "rr-ghost rr-strong"} onClick={() => settle(asking)}>
              {asking === "posted" ? "Yes, it is posted" : x.state === "unsure" ? "It is not there, post it" : "Post it again"}
            </BusyButton>
            <button type="button" className="rr-ghost" onClick={() => setAsking(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="rr-alert">
          {error}
        </p>
      )}
    </div>
  );
}

const percent = (n: number) => `${Math.round(n * 10) / 10}%`;
const whole = (share: number) => `${Math.round(share * 100)}%`;

/**
 * How many are still watching, second by second. A tap, a click or Enter plays the reel from there. Without a `duration` (the
 * reel was taken down) it is told in percent of the reel, and nothing plays.
 */
export function Retention({ points, duration, at, onPlay }: { points: Point[]; duration?: number; at?: number; onPlay?: (s: number) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const last = useRef("");
  const place = (p: Point) => (duration ? formatTime(p.ratio * duration) : `${whole(p.ratio)} in`);
  const top = Math.max(1, Math.ceil(Math.max(...points.map((p) => p.watching)) * 2) / 2);
  const step = top > 2 ? 1 : 0.5;
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
  const y = (p: Point) => 100 - (p.watching / top) * 100;
  const line = points.map((p, i) => `${i ? "L" : "M"}${(p.ratio * 100).toFixed(2)} ${y(p).toFixed(2)}`).join("");
  const near = (e: PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - left) / width;
    return points.reduce((best, p, i) => (Math.abs(p.ratio - ratio) < Math.abs(points[best].ratio - ratio) ? i : best), 0);
  };
  const play = (p: Point) => duration && onPlay?.(p.ratio * duration);
  const now = picked === null ? null : points[Math.min(picked, points.length - 1)];
  const { end, half, drop } = curveFacts(points);
  const moment = (p: Point) =>
    duration && onPlay ? (
      <button type="button" className="rr-time" aria-label={`Play from ${place(p)}`} onClick={() => play(p)}>
        {place(p)}
      </button>
    ) : (
      <span className="rr-time">{place(p)}</span>
    );
  return (
    <figure className="rr-curve">
      <figcaption>
        <h3>Still watching</h3>
        <p className="rr-hint">Share of views at each moment.{duration && onPlay ? " Tap the curve to play the reel from there." : ""}</p>
      </figcaption>
      <div className="rr-curve-in">
        <div className="rr-curve-y" aria-hidden>
          {ticks.map((t) => (
            <span key={t} style={{ bottom: `${(t / top) * 100}%` }}>
              {whole(t)}
            </span>
          ))}
        </div>
        <div
          className="rr-curve-plot"
          data-play={(duration && onPlay) || undefined ? true : undefined}
          onPointerMove={(e) => {
            // the page scrolling under a mouse that rests here is no choice, and must not undo the one made by keys
            const spot = `${e.clientX} ${e.clientY}`;
            if (spot !== last.current) setPicked(near(e));
            last.current = spot;
          }}
          onPointerLeave={(e) => e.pointerType === "mouse" && setPicked(null)}
          onClick={(e) => {
            const i = near(e);
            setPicked(i);
            play(points[i]);
          }}
        >
          {ticks.map((t) => (
            <i key={t} className="rr-curve-grid" style={{ bottom: `${(t / top) * 100}%` }} />
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <path className="rr-curve-area" d={`${line}L${points[points.length - 1].ratio * 100} 100L${points[0].ratio * 100} 100Z`} />
            <path className="rr-curve-line" d={line} />
          </svg>
          {!!duration && !!at && at <= duration && <i className="rr-curve-at" style={{ left: `${(at / duration) * 100}%` }} />}
          <input
            type="range"
            min={0}
            max={points.length - 1}
            step={1}
            value={picked ?? 0}
            aria-label={duration && onPlay ? "Moment on the curve, Enter plays it" : "Moment on the curve"}
            aria-valuetext={`${place(now ?? points[0])}: ${whole((now ?? points[0]).watching)} still watching`}
            onFocus={(e) => e.currentTarget.matches(":focus-visible") && setPicked((p) => p ?? 0)}
            onBlur={() => setPicked(null)}
            onChange={(e) => setPicked(Number(e.target.value))}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              play(points[picked ?? 0]);
            }}
          />
          {now && (
            <>
              <i className="rr-curve-cross" style={{ left: `${now.ratio * 100}%` }} />
              <b className="rr-curve-dot" style={{ left: `${now.ratio * 100}%`, top: `${y(now)}%` }} />
              <p className="rr-curve-tip" data-left={now.ratio > 0.5 || undefined} style={{ "--x": `${now.ratio * 100}%` } as CSSProperties} aria-hidden>
                <strong>{whole(now.watching)}</strong>
                <span>at {place(now)}</span>
                {now.relative !== null && <span>Better than {whole(now.relative)} of similar videos</span>}
              </p>
            </>
          )}
        </div>
        <div className="rr-curve-x" aria-hidden>
          {[0, 0.25, 0.5, 0.75, 1].map((r) => (
            <span key={r} style={{ left: `${r * 100}%` }}>
              {duration ? formatTime(r * duration) : whole(r)}
            </span>
          ))}
        </div>
      </div>
      <ul className="rr-facts">
        {drop && (
          <li>
            {moment(drop)} <span>Most people leave here</span>
          </li>
        )}
        <li>{half ? moment(half) : <span className="rr-time">Never</span>} <span>Fewer than half are left</span></li>
        {end && (
          <li>
            <span className="rr-time">{whole(end.watching)}</span> <span>See the end</span>
          </li>
        )}
      </ul>
      <details className="rr-details">
        <summary>The curve as a table</summary>
        <div className="rr-scroll" tabIndex={0} role="region" aria-label="The curve as a table">
          <table className="rr-table">
            <thead>
              <tr>
                <th scope="col">Moment</th>
                <th scope="col">Still watching</th>
                <th scope="col">Better than, of similar videos</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.ratio}>
                  <th scope="row">{duration ? formatTime(p.ratio * duration, true) : whole(p.ratio)}</th>
                  <td>{whole(p.watching)}</td>
                  <td>{p.relative === null ? "–" : whole(p.relative)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

const count = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 0 });
const seconds = (n: number) => `${n.toFixed(1)} s`;
type Line = [key: string, label: string, say: (n: number) => string];
/** The first four of each are the big ones. */
const NUMBERS: Record<Platform, Line[]> = {
  youtube: [
    ["views", "Views", count],
    ["engagedShare", "Engaged share", percent],
    ["averageViewPercentage", "Average watched", percent],
    ["subscribersGained", "New subscribers", count],
    ["averageViewDuration", "Average time", seconds],
    ["estimatedMinutesWatched", "Minutes watched", count],
    ["likes", "Likes", count],
    ["dislikes", "Dislikes", count],
    ["comments", "Comments", count],
    ["shares", "Shares", count],
    ["videosAddedToPlaylists", "Saved to a playlist", count],
    ["subscribersLost", "Subscribers lost", count],
  ],
  instagram: [
    ["views", "Views", count],
    ["reach", "People reached", count],
    ["reels_skip_rate", "Skipped", percent],
    ["shares", "Shares", count],
    // Instagram counts these two in milliseconds
    ["ig_reels_avg_watch_time", "Average time", (n) => seconds(n / 1000)],
    ["ig_reels_video_view_total_time", "Minutes watched", (n) => count(n / 60000)],
    ["likes", "Likes", count],
    ["comments", "Comments", count],
    ["saved", "Saves", count],
    ["total_interactions", "All interactions", count],
    ["reposts", "Reposts", count],
    ["follows", "New followers", count],
  ],
};
const BIG = 4;

function Numbers({ id, values }: { id: Platform; values: Values }) {
  const { views, engagedViews } = values;
  const all: Values = { ...values, engagedShare: typeof views === "number" && views > 0 && typeof engagedViews === "number" ? (engagedViews / views) * 100 : null };
  return (
    <dl className="rr-numbers">
      {NUMBERS[id].map(([key, label, say], i) => {
        const n = all[key];
        return (
          <div key={key} data-big={i < BIG || undefined}>
            <dt>{label}</dt>
            <dd>
              {typeof n === "number" ? (
                say(n)
              ) : (
                <>
                  <span aria-hidden>–</span>
                  <span className="sr-only">not given</span>
                </>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

const plain = (v: unknown) => {
  const s = String(v ?? "").replace(/^age/, "").replaceAll("_", " ").toLowerCase().replace(/^yt /, "YouTube ").replace(/^unsubscribed$/, "not subscribed");
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const country = (v: unknown) => {
  try {
    return new Intl.DisplayNames("en", { type: "region" }).of(String(v)) ?? String(v);
  } catch {
    return String(v);
  }
};
const REPORTS: [key: string, title: string, label: (r: ReportRow) => string, value: string][] = [
  ["traffic_sources", "Where they came from", (r) => plain(r.insightTrafficSourceType), "views"],
  ["countries", "Countries", (r) => country(r.country), "views"],
  ["devices", "Devices", (r) => plain(r.deviceType), "views"],
  ["subscribed_status", "Subscribers or not", (r) => plain(r.subscribedStatus), "views"],
  ["age_gender", "Age and gender", (r) => `${plain(r.ageGroup)}, ${String(r.gender ?? "").toLowerCase()}`, "viewerPercentage"],
];
const AT_MOST = 5;

/** YouTube's lists of rows as bars, the longest first; what is past the fifth is one line together. */
function Reports({ values }: { values: Values }) {
  const reports = REPORTS.flatMap(([key, title, label, value]) => {
    const got = values[key];
    const rows = (Array.isArray(got) ? got : []).map((r) => ({ name: label(r), n: typeof r[value] === "number" ? r[value] : 0 })).sort((a, b) => b.n - a.n);
    const total = rows.reduce((s, r) => s + r.n, 0);
    if (!total) return [];
    const rest = rows.slice(AT_MOST).reduce((s, r) => s + r.n, 0);
    return [{ key, title, rows: [...rows.slice(0, AT_MOST), ...(rest ? [{ name: "Others", n: rest }] : [])].map((r) => ({ ...r, share: r.n / total })), counted: value === "views" }];
  });
  if (!reports.length) return null;
  return (
    <details className="rr-details">
      <summary>Who watched, and from where</summary>
      <div className="rr-reports">
        {reports.map((r) => (
          <section key={r.key} aria-label={r.title}>
            <h3>{r.title}</h3>
            <ul>
              {r.rows.map((x) => (
                <li key={x.name} style={{ "--s": whole(x.share) } as CSSProperties}>
                  <span>{x.name}</span>
                  <span>
                    {r.counted && `${count(x.n)} / `}
                    <b>{whole(x.share)}</b>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </details>
  );
}

/** Pictures of the app's own statistics, for what the platforms tell no program. What was read from one is kept apart and says so. */
function Shots({ post, id, posting }: { post: Post; id: Platform; posting: ReelPosting }) {
  const [busy, run] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const all = post.screenshots ?? [];
  const mine = all.filter((s) => s.platform === id);
  const act = async (what: () => Promise<unknown>) => {
    setError(null);
    await what().catch((e) => setError(sayError(e)));
  };
  const add = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = ""; // the same file can be picked again after a failure
    void run(() =>
      act(async () => {
        for (const f of files) {
          if (f.size > 10e6) throw Object.assign(new Error(`${f.name} is over 10 MB.`), { status: 413 });
          await posting.addShot(post.id, id, f);
        }
      }),
    );
  };
  return (
    <section className="rr-shots" aria-label={`Screenshots of ${PLATFORMS[id]}`}>
      <h3>Screenshots from the app</h3>
      {mine.length === 0 && <p className="rr-hint">Optional. {id === "instagram" ? "Good ones: the retention curve, when people liked it, top sources, age and country." : "Good ones: stayed to watch, unique viewers, search terms."}</p>}
      {mine.length > 0 && (
        <ul>
          {mine.map((s, i) => (
            <li key={s.id}>
              <a href={s.url} target="_blank" rel="noreferrer" aria-label={`Open screenshot ${i + 1}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server */}
                <img src={s.url} alt="" loading="lazy" />
              </a>
              <div>
                {s.read_from_screenshot ? (
                  <>
                    <p className="rr-k">Read from this screenshot</p>
                    <dl>
                      {Object.entries(s.read_from_screenshot).map(([k, v]) => (
                        <div key={k}>
                          <dt>{plain(k)}</dt>
                          <dd>{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd>
                        </div>
                      ))}
                    </dl>
                  </>
                ) : (
                  <p className="rr-hint">Not read yet</p>
                )}
                {asking === s.id ? (
                  <div className="rr-actions">
                    <BusyButton className="rr-ghost rr-danger" autoFocus onClick={() => act(() => posting.removeShot(post.id, s.id))}>
                      Yes, remove
                    </BusyButton>
                    <button type="button" className="rr-ghost" onClick={() => setAsking(null)}>
                      Keep
                    </button>
                  </div>
                ) : (
                  <button type="button" className="rr-ghost" onClick={() => setAsking(s.id)}>
                    Remove
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {all.length < SHOTS_MAX ? (
        <>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={add} aria-label={`Add screenshots of ${PLATFORMS[id]}`} />
          <button type="button" className="rr-ghost rr-add" aria-busy={busy} aria-disabled={busy || undefined} onClick={() => !busy && input.current?.click()}>
            <Glyph name="plus" />
            {busy ? "Sending" : "Add screenshots"}
          </button>
        </>
      ) : (
        <p className="rr-hint">{SHOTS_MAX} screenshots is the most for one reel.</p>
      )}
      {error && (
        <p role="alert" className="rr-alert">
          {error}
        </p>
      )}
    </section>
  );
}

const AGES: [hours: number, word: string][] = [
  [48, "48 hours"],
  [96, "4 days"],
  [168, "7 days"],
  [672, "28 days"],
];

/** One posted reel, YouTube and Instagram apart, at one age. */
export function ReelStats({ post, posting, duration, at, onPlay }: { post: Post; posting: ReelPosting; duration?: number; at?: number; onPlay?: (s: number) => void }) {
  const [age, setAge] = useState<number | null>(null);
  const valuesAt = (id: Platform, h: number) => {
    const values = post.platforms[id]?.snapshots?.find((s) => s.age_h === h)?.values;
    return values && Object.values(values).some((v) => v !== null) ? values : null;
  };
  const has = (h: number) => PLATFORM_IDS.some((id) => valuesAt(id, h));
  const shown = age ?? AGES.findLast(([h]) => has(h))?.[0] ?? null;
  return (
    <>
      <p className="rr-hint">
        Posted for the {clock(post.slot_at)} slot, {dayName(post.slot_at).toLowerCase() === "today" ? "today" : dayName(post.slot_at)}.
      </p>
      {posting.statsFailed && (
        <div className="rr-stack">
          <p role="alert" className="rr-alert">
            The site did not answer with the {posting.stats ? "newest " : ""}numbers.
          </p>
          <BusyButton className="rr-ghost" onClick={posting.loadStats}>
            Try again
          </BusyButton>
        </div>
      )}
      {shown !== null && (
        <div role="group" aria-label="Age of the numbers" className="rr-filter">
          {AGES.map(([h, word]) => (
            <button key={h} type="button" aria-pressed={h === shown} disabled={!has(h)} onClick={() => setAge(h)}>
              {word}
            </button>
          ))}
        </div>
      )}
      {PLATFORM_IDS.map((id) => {
        const x = post.platforms[id];
        if (!x) return null;
        const values = shown === null ? null : valuesAt(id, shown);
        const points = values ? curveOf(values) : [];
        return (
          <section key={id} aria-label={`${PLATFORMS[id]} statistics`} className="rr-stack rr-stats">
            <Rule title={PLATFORMS[id]} label={AGES.find(([h]) => h === shown)?.[1] ?? "No numbers yet"} />
            <PlatformState post={post} id={id} posting={posting} />
            {x.state === "done" && (
              <>
                {values ? (
                  <Numbers id={id} values={values} />
                ) : posting.stats ? (
                  <p>{shown === null ? "The first numbers come 48 hours after posting." : "No numbers at this age."}</p>
                ) : (
                  !posting.statsFailed && <p>Loading the numbers</p>
                )}
                {points.length > 1 && <Retention points={points} duration={duration} at={at} onPlay={onPlay} />}
                {values && <Reports values={values} />}
                <Shots post={post} id={id} posting={posting} />
              </>
            )}
          </section>
        );
      })}
    </>
  );
}
