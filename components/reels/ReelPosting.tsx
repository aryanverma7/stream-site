"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { BusyButton } from "@/components/BusyButton";
import { drawCover, COVER_H, COVER_W, grabFrame, jpegOf } from "@/lib/reelCover";
import { formatTime, parseTime } from "@/lib/timecode";
import { sayError } from "@/lib/useReelOwner";
import { TITLE_MAX, clock, dayName, needsOwner, originOf, postOf, titleProblem, type Cover, type Missing, type PostingReel, type ReelPosting } from "@/lib/useReelPosting";
import { postingHash, reelHash, reelsApi, type ReelsHub, type Version } from "@/lib/useReels";
import { Glyph, Rule, langOf } from "./Parts";
import { ReelStats } from "./ReelStats";

/** A thumbnail, or its empty place. */
export function CoverPic({ cover }: { cover: Pick<Cover, "url"> | null | undefined }) {
  return (
    <span className="rr-cover" data-none={!cover || undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server */}
      {cover ? <img src={cover.url} alt="" loading="lazy" /> : <Glyph name="box" />}
    </span>
  );
}

const MISSING: Record<Missing, string> = { approval: "Not good to go yet", release: "Friends cannot see it", comments: "Comments still open", title: "No title", cover: "No thumbnail", file: "No posting file", held: "Held back" };
const fileWord = (r: PostingReel) => (r.file && !r.file.done ? `Posting file: ${Math.floor((r.file.received / (r.file.size || 1)) * 100)}% here` : MISSING.file);
/** What keeps a reel from being posted. `links`: what is settled on the review tab leads there. */
export function MissingList({ r, links }: { r: PostingReel; links?: boolean }) {
  return (
    <ul className="rr-lacks">
      {(Object.keys(MISSING) as Missing[])
        .filter((m) => r.missing.includes(m))
        .map((m) => (
          <li key={m}>
            <Glyph name="cross" />
            {links && (m === "approval" || m === "release" || m === "comments") ? (
              <a className="rr-link" href={reelHash(r.key)}>
                {MISSING[m]}
              </a>
            ) : (
              <span>{m === "file" ? fileWord(r) : MISSING[m]}</span>
            )}
          </li>
        ))}
    </ul>
  );
}

/** The title one reel is posted with: the owner's own, else the suggestion. Enter saves, and `onEnter` may go on to the next one. */
export function TitleField({ r, posting, onEnter }: { r: PostingReel; posting: ReelPosting; onEnter?: () => void }) {
  const typed = posting.drafts.titles[r.key];
  const { saving, saved, error, back } = posting.titleState[r.key] ?? {};
  const text = back ? (r.suggested_title ?? "") : (typed ?? r.title);
  const problem = titleProblem(text);
  const dirty = !back && typed !== undefined && typed.trim() !== r.title;
  const old = r.own_title === undefined; // a backend without suggestions
  const origin = old || dirty || back ? "none" : originOf(r);
  const id = `title-${r.key}`;
  const save = () => {
    if (problem) return;
    if (dirty) void posting.saveTitle(r.key);
    if (text.trim()) onEnter?.();
  };
  return (
    <form
      className="rr-titling"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="rr-titling-top">
        <label htmlFor={id} className="rr-k">
          Title
        </label>
        <span className="rr-k" data-over={text.trim().length > TITLE_MAX || undefined}>
          {text.trim().length} / {TITLE_MAX}
        </span>
      </div>
      <textarea
        id={id}
        className="rr-input"
        rows={2}
        enterKeyHint={onEnter ? "next" : "done"}
        placeholder="What people read under the reel"
        lang={langOf(text)}
        value={text}
        aria-invalid={!!problem || undefined}
        aria-describedby={`${id}-say`}
        onChange={(e) => posting.typeTitle(r.key, e.target.value.replace(/\s*\n\s*/g, " "))}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return; // Enter also picks a word while Hindi is typed
          e.preventDefault();
          save();
        }}
      />
      <div className="rr-titling-end">
        <p id={`${id}-say`} role="status" className="rr-hint" data-wrong={!!(problem || error) || undefined}>
          {origin !== "none" && (
            <>
              <span className="rr-origin" data-origin={origin}>
                {origin === "own" ? "Yours" : "Suggested, change it if you like"}
              </span>{" "}
            </>
          )}
          {problem ?? (error ? `Not saved. ${error}` : saving ? "Saving" : dirty ? (!text.trim() && r.suggested_title ? "Save it empty to use the suggestion" : "Not saved yet") : saved || (old && r.title) ? "Saved" : "")}
        </p>
        {!!r.own_title && !!r.suggested_title && r.own_title !== r.suggested_title && !back && (
          <button type="button" className="rr-ghost rr-back" aria-disabled={saving} onClick={() => void posting.dropTitle(r.key)}>
            Use the suggestion
          </button>
        )}
        {dirty && !problem && (
          <button type="submit" className="rr-ghost rr-strong" aria-disabled={saving}>
            Save title
          </button>
        )}
      </div>
    </form>
  );
}

function Switch({ on, label, hint, onChange }: { on: boolean; label: string; hint: string; onChange: (on: boolean) => Promise<unknown> }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <BusyButton
        role="switch"
        aria-checked={on}
        className="rr-switch"
        onClick={async () => {
          setError(null);
          await onChange(!on).catch((e) => setError(sayError(e)));
        }}
      >
        <span>
          <strong>{label}</strong>
          <span className="rr-hint">{hint}</span>
        </span>
        <i aria-hidden />
      </BusyButton>
      {error && (
        <p role="alert" className="rr-alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** The thumbnail being cut: the picture of one moment, and where the 9:16 window sits on it. It belongs to the version on screen and goes when another one is shown, however that came about. */
export function useCoverDraft(video: RefObject<HTMLVideoElement | null>, seek: (s: number) => void, version: number) {
  const [draft, setDraft] = useState<{ frame: HTMLCanvasElement; s: number; x: number; version: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (draft && draft.version !== version) setDraft(null); // also a picture that was still being taken when the version changed
  return {
    draft,
    error,
    take: async (s: number, x = 0.5) => {
      const el = video.current;
      if (!el) return;
      setError(null);
      try {
        el.pause();
        seek(s);
        setDraft({ ...(await grabFrame(el, s)), x, version });
      } catch (e) {
        setError((e as Error).message);
      }
    },
    move: (x: number) => setDraft((d) => d && { ...d, x }),
    drop: () => {
      setDraft(null);
      setError(null);
    },
  };
}
export type CoverDraft = ReturnType<typeof useCoverDraft>;

function CoverEditor({ r, v, at, cut, posting, onSaved }: { r: PostingReel; v: Version; at: number; cut: CoverDraft; posting: ReelPosting; onSaved: (c: Cover) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [time, setTime] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { draft } = cut;
  const frame = draft?.frame;
  useEffect(() => {
    if (draft && canvas.current) drawCover(canvas.current, draft.frame, draft.x);
  }, [draft]);
  useEffect(() => {
    if (frame) box.current?.scrollIntoView({ block: "nearest" }); // on a phone the button is far above it
  }, [frame]);
  if (r.version !== v.version)
    return (
      <p>
        Version {r.version} is the one that gets posted.{" "}
        <a className="rr-link" href={postingHash(r.key, r.version)}>
          Pick its thumbnail
        </a>
      </p>
    );
  const typed = parseTime(time);
  const wrong = time.trim() !== "" && (typed === null || typed > v.duration_s);
  const save = async () => {
    if (!draft || draft.version !== r.version || !canvas.current) return;
    setError(null);
    try {
      onSaved(await posting.saveCover(r, draft.s, Math.round(draft.x * 1000) / 1000, await jpegOf(canvas.current)));
      cut.drop();
    } catch (e) {
      setError(sayError(e));
    }
  };
  return (
    <div className="rr-cutter" ref={box}>
      {draft ? (
        <span className="rr-cover">
          <canvas ref={canvas} width={COVER_W} height={COVER_H} role="img" aria-label={`The thumbnail at ${formatTime(draft.s, true)}, not saved yet`} />
        </span>
      ) : (
        <CoverPic cover={r.cover} />
      )}
      <div className="rr-cutter-do">
        {draft ? (
          <>
            <p className="rr-lead">The moment at {formatTime(draft.s, true)}</p>
            <label className="rr-slide">
              <span className="rr-k">Move it sideways</span>
              <input type="range" min={0} max={1} step={0.01} value={draft.x} aria-valuetext={`${Math.round(draft.x * 100)}% from the left`} onChange={(e) => cut.move(Number(e.target.value))} />
            </label>
            <BusyButton className="rr-main" onClick={save}>
              Save thumbnail
              <Glyph name="arrow" />
            </BusyButton>
            <button type="button" className="rr-ghost" onClick={cut.drop}>
              {r.cover ? "Keep the old one" : "Cancel"}
            </button>
          </>
        ) : (
          <>
            {r.cover ? (
              <p>
                Picked by <strong>{r.cover.by === "owner" ? "you" : "Antigravity"}</strong>, at {formatTime(r.cover.s, true)}
              </p>
            ) : (
              <p>No thumbnail yet. Stop the reel at a good moment, or type its time.</p>
            )}
            <BusyButton className="rr-ghost rr-strong" onClick={() => cut.take(at)}>
              Use this moment as thumbnail
            </BusyButton>
            <form
              className="rr-goto"
              onSubmit={(e) => {
                e.preventDefault();
                if (typed !== null && !wrong) void cut.take(typed);
              }}
            >
              <label>
                <span className="rr-k">Or type a time</span>
                <input className="rr-input" placeholder="0:12.4" autoComplete="off" value={time} aria-invalid={wrong || undefined} onChange={(e) => setTime(e.target.value)} />
              </label>
              <button type="submit" className="rr-ghost" aria-disabled={typed === null || wrong || undefined}>
                Show it
              </button>
            </form>
            {wrong && <p className="rr-hint">A time like 0:12.4, up to {formatTime(v.duration_s)}.</p>}
            {r.cover && (
              <BusyButton className="rr-ghost" onClick={() => cut.take(r.cover!.s, r.cover!.x)}>
                Move it sideways
              </BusyButton>
            )}
          </>
        )}
        {(error ?? cut.error) && (
          <p role="alert" className="rr-alert">
            {error ?? cut.error}
          </p>
        )}
      </div>
    </div>
  );
}

/** When it goes out, or what is still missing. */
function Outlook({ r, posting }: { r: PostingReel; posting: ReelPosting }) {
  const data = posting.data === "old" ? null : posting.data;
  const slot = data?.schedule.find((s) => s.key === r.key);
  return (
    <section className="rr-outlook" data-state={r.ready ? "approved" : r.held ? "closed" : "changes"} aria-label="When it is posted">
      <p className="rr-k">{r.ready ? (data?.enabled ? "Goes out" : "Would go out, but posting is paused") : r.held && r.missing.length === 1 ? "Not in the queue" : "Before it can be posted"}</p>
      {r.ready ? <p className="rr-title">{slot ? `${dayName(slot.at)}, ${clock(slot.at)}` : "In the queue"}</p> : <MissingList r={r} links />}
      {slot?.youtube_title && (
        <p className="rr-hint rr-text">
          On YouTube: <span lang={langOf(slot.youtube_title)}>{slot.youtube_title}</span>
        </p>
      )}
    </section>
  );
}

function Details({ r, v, at, cut, posting, onChanged }: { r: PostingReel; v: Version; at: number; cut: CoverDraft; posting: ReelPosting; onChanged?: (r: PostingReel) => void }) {
  const patch = async (body: { ai_made?: boolean; held?: boolean }) => onChanged?.(await posting.patchReel(r.key, body));
  return (
    <>
      <section aria-label="Thumbnail" className="rr-stack">
        <Rule title="Thumbnail" label="9 : 16" />
        <CoverEditor r={r} v={v} at={at} cut={cut} posting={posting} onSaved={(cover) => onChanged?.({ ...r, cover })} />
      </section>
      <section aria-label="Title" className="rr-stack">
        <Rule title="Title" label="Both platforms" />
        <TitleField r={r} posting={posting} />
      </section>
      <section aria-label="Options" className="rr-stack">
        <Rule title="Options" label="This reel" />
        <div className="rr-switches">
          <Switch on={r.ai_made} label="Made with AI" hint="Marks the post as AI-made on both platforms" onChange={(ai_made) => patch({ ai_made })} />
          <Switch on={r.held} label="Hold back" hint="Leaves it out of the queue until you switch this off" onChange={(held) => patch({ held })} />
        </div>
      </section>
    </>
  );
}

/** The Posting tab of a reel: what goes out with it and, once it is posted, how it does. */
export function PostingPanel({ hub, posting, reelKey, v, at, cut, duration, onPlay }: { hub: ReelsHub; posting: ReelPosting; reelKey: string; v: Version; at: number; cut: CoverDraft; duration: (version: number) => number | undefined; onPlay: (version: number, s: number) => void }) {
  const { data, stats, loadStats } = posting;
  const row = data && data !== "old" ? data.reels.find((r) => r.key === reelKey) : undefined;
  const post = postOf(posting, reelKey);
  const known = !!data;
  const posted = known && !row;
  useEffect(() => {
    if (posted) void loadStats();
  }, [posted, loadStats]);

  // tried but not out everywhere: the title and thumbnail can still be put right before Try again
  const [again, setAgain] = useState<PostingReel | null>(null);
  const redo = !!post && needsOwner(post);
  const savedTitle = posting.titleState[reelKey]?.saved;
  useEffect(() => {
    if (!redo) return;
    let gone = false;
    reelsApi<PostingReel>(`/${reelKey}/posting`)
      .then((r) => !gone && setAgain(r))
      .catch(() => null);
    return () => {
      gone = true;
    };
  }, [redo, reelKey, savedTitle]); // a title saved here is read back too

  if (row)
    return (
      <>
        <Outlook r={row} posting={posting} />
        <Details r={row} v={v} at={at} cut={cut} posting={posting} onChanged={() => void hub.loadReel(reelKey)} />
      </>
    );
  if (post) {
    const version = post.platforms.youtube?.version ?? v.version;
    return (
      <>
        <ReelStats post={post} posting={posting} duration={duration(version)} at={at} onPlay={(s) => onPlay(version, s)} />
        {redo && again && <Details r={again} v={v} at={at} cut={cut} posting={posting} onChanged={setAgain} />}
      </>
    );
  }
  if (posting.failed || (posted && posting.statsFailed))
    return (
      <>
        <p>The site did not answer.</p>
        <BusyButton className="rr-ghost" onClick={() => Promise.all([posting.load(), posted ? loadStats() : null])}>
          Try again
        </BusyButton>
      </>
    );
  return <p role="status">{stats ? "Nothing is known about posting this reel." : "Loading"}</p>;
}
