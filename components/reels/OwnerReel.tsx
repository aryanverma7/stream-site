"use client";

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { BusyButton } from "@/components/BusyButton";
import { formatTime } from "@/lib/timecode";
import { loginHref, reelHash, type OwnerComment, type Reel, type ReelsHub, type Verdict, type Version } from "@/lib/useReels";
import { commentsFor, sayError, unsentId, type ReelOwner, type Unsent } from "@/lib/useReelOwner";
import { Glyph, Rule, STAGE_WORD, langOf, stageOf, two } from "./Parts";
import { Player, Scores, useKeyboardInset } from "./RateReel";
import { Sheet, clock } from "./Ratings";

type Mark = { id: number; s: number; done: boolean };

/** The reel's length with a mark per comment. A real range input, so it drags, taps and takes the arrow keys. */
export function Timeline({ at, duration, marks, onSeek }: { at: number; duration: number; marks: Mark[]; onSeek: (s: number) => void }) {
  return (
    <div className="rr-timeline" style={{ "--at": `${Math.min(100, (at / (duration || 1)) * 100)}%` } as CSSProperties}>
      <span aria-hidden>
        {marks.map((m) => (
          <i key={m.id} data-done={m.done || undefined} style={{ left: `${Math.min(100, (m.s / (duration || 1)) * 100)}%` }} />
        ))}
      </span>
      <input type="range" min={0} max={duration} step={0.1} value={Math.min(at, duration)} aria-label="Position in the reel" aria-valuetext={formatTime(at)} onChange={(e) => onSeek(Number(e.target.value))} />
    </div>
  );
}

/** Writing a comment, new or changed: when in the reel, and what. */
function CommentForm({ u, at, label, onChange, onSave, onCancel }: { u: Extract<Unsent, { text: string }>; at: number; label: string; onChange: (u: Unsent) => void; onSave: () => void; onCancel: () => void }) {
  const [first] = useState(u.start_s); // "Whole reel" and back again must not lose the moment
  const time = u.start_s ?? first ?? at;
  const name = `when-${unsentId(u)}`;
  return (
    <form
      className="rr-compose"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        if (u.text.trim()) onSave();
      }}
    >
      <fieldset className="rr-yesno">
        <legend className="sr-only">About</legend>
        {[true, false].map((timed) => (
          <label key={String(timed)} className="rr-cell" data-on={(u.start_s !== null) === timed || undefined}>
            <input type="radio" name={name} checked={(u.start_s !== null) === timed} onChange={() => onChange({ ...u, start_s: timed ? time : null })} />
            <span>{timed ? `At ${formatTime(time)}` : "Whole reel"}</span>
          </label>
        ))}
      </fieldset>
      <textarea className="rr-input" autoFocus rows={3} maxLength={2000} aria-label="Comment" placeholder="What should change?" value={u.text} onChange={(e) => onChange({ ...u, text: e.target.value })} />
      <div className="rr-actions">
        <button type="submit" className="rr-main" aria-disabled={!u.text.trim() || undefined}>
          Save comment
          <Glyph name="arrow" />
        </button>
        <button type="button" className="rr-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

const waitingText = (u: Unsent, ended = false) => (ended ? "Not sent yet. It goes out after you sign in." : u.tried ? "Not sent yet. It goes out by itself when the site answers." : "Saving");

/** One saved comment, with the pipeline's answer and what the owner can do about it. */
function Comment({ c, shown, reelKey, at, owner, onJump }: { c: OwnerComment; shown: number; reelKey: string; at: number; owner: ReelOwner; onJump: (c: OwnerComment) => void }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const edit = owner.unsent[`edit.${c.id}`];
  const act = (what: () => Promise<unknown>) => async () => {
    setError(null);
    await what().catch((e) => setError(sayError(e)));
  };
  if (edit?.kind === "edit" && !edit.queued)
    return (
      <li className="rr-comment">
        <CommentForm u={edit} at={at} label="Change the comment" onChange={owner.keep} onSave={() => owner.send(edit)} onCancel={() => owner.drop(edit)} />
        {edit.error && (
          <p role="alert" className="rr-alert">
            {edit.error}
          </p>
        )}
      </li>
    );
  const now = edit?.kind === "edit" ? edit : c;
  const older = c.version !== shown;
  return (
    <li className="rr-comment" data-done={c.done_in !== null || undefined}>
      <p className="rr-comment-at">
        {now.start_s === null ? (
          <span className="rr-k">Whole reel</span>
        ) : (
          <button type="button" className="rr-time" onClick={() => onJump(c)} aria-label={`Play ${older ? `version ${c.version} ` : ""}from ${formatTime(now.start_s)}`}>
            T+ {clock(now.start_s)}
          </button>
        )}
        {older && <span className="rr-chip">From V{c.version}</span>}
        {c.done_in !== null && (
          <span className="rr-chip rr-fixed">
            <Glyph name="done" />
            Fixed in V{c.done_in}
          </span>
        )}
      </p>
      <p className="rr-text" lang={langOf(now.text)}>
        {now.text}
      </p>
      {c.reply && (
        <p className="rr-reply rr-text">
          <strong>Answer: </strong>
          {c.reply}
        </p>
      )}
      {edit && (
        <p role="status" className="rr-hint">
          {waitingText(edit)}
        </p>
      )}
      {error && (
        <p role="alert" className="rr-alert">
          {error}
        </p>
      )}
      <div className="rr-comment-do">
        {asking ? (
          <>
            <BusyButton className="rr-ghost rr-danger" autoFocus onClick={act(() => owner.remove(reelKey, c.id))}>
              Yes, delete it
            </BusyButton>
            <button type="button" className="rr-ghost" onClick={() => setAsking(false)}>
              Keep it
            </button>
          </>
        ) : (
          <>
            {c.done_in !== null && (
              <BusyButton className="rr-ghost" onClick={act(() => owner.reopen(reelKey, c.id))}>
                Not fixed, reopen
              </BusyButton>
            )}
            <button type="button" className="rr-ghost" onClick={() => owner.keep({ kind: "edit", key: reelKey, version: c.version, id: c.id, text: now.text, start_s: now.start_s, queued: false })}>
              Edit
            </button>
            <button type="button" className="rr-ghost" onClick={() => setAsking(true)}>
              Delete
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/** Says exactly who gets to see what, then shows the version to the friends. */
function ShowDialog({ dialog, reel, v, onShow }: { dialog: RefObject<HTMLDialogElement | null>; reel: Reel; v: Version; onShow: () => Promise<unknown> }) {
  const people = reel.reviewers ?? [];
  const n = people.length;
  return (
    <dialog ref={dialog} className="rr-dialog" aria-labelledby="rr-show">
      <p className="rr-strip">
        <Glyph name="with_friends" />
        Version {v.version}
      </p>
      <div>
        <h2 id="rr-show" className="rr-title">
          {n ? `Show it to ${n === 1 ? "1 friend" : `${n} friends`}?` : "Nobody would see it yet"}
        </h2>
        {n ? (
          <ul className="rr-seers">
            {people.map((p) => (
              <li key={p} className="rr-name">
                {p}
              </li>
            ))}
          </ul>
        ) : (
          <p>No friends are on the list. You can add them in Settings, under Reel ratings.</p>
        )}
        <p>
          They see the video, the title{v.what_changed && ", what changed"} and, once they have voted, your score. Your comments and your verdict stay private.
        </p>
        {!reel.open && <p>This reel is closed, so they can watch it but not vote.</p>}
        <div className="rr-actions">
          <BusyButton
            className="rr-main"
            onClick={async () => {
              await onShow();
              dialog.current?.close();
            }}
          >
            {n ? "Show it" : "Show it anyway"}
            <Glyph name="arrow" />
          </BusyButton>
          <button type="button" className="rr-ghost" onClick={() => dialog.current?.close()}>
            Not yet
          </button>
        </div>
      </div>
    </dialog>
  );
}

const VERDICTS = [
  ["changes", "Needs changes"],
  ["approved", "Good to go"],
] as const;

/** The owner's review of one reel, version by version: score, comments, verdict, and showing it to the friends. */
export function OwnerReel({ reel, hub, owner, version }: { reel: Reel; hub: ReelsHub; owner: ReelOwner; version?: number }) {
  useKeyboardInset();
  const newest = reel.versions[0];
  // With no version in the address, the one that was newest on arrival stays: never swapped under someone writing.
  const [first, setFirst] = useState(newest.version);
  const v = reel.versions.find((x) => x.version === (version ?? first)) ?? newest;
  const isNewest = v === newest;
  const video = useRef<HTMLVideoElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState(0);
  const [start, setStart] = useState<{ s: number; play: boolean }>();
  const [error, setError] = useState<{ at: "verdict" | "release"; text: string } | null>(null);

  const seek = (s: number, play = false) => {
    const el = video.current;
    if (!el) return;
    // before the video has loaded its length a jump would be forgotten
    if (el.readyState === 0) el.addEventListener("loadedmetadata", () => (el.currentTime = s), { once: true });
    el.currentTime = s;
    setAt(s);
    if (play) el.play().catch(() => null);
  };
  /** To another version at the same moment (or at `s`), so two cuts can be compared by switching. */
  const go = (to: number, s?: number) => {
    const el = video.current;
    const from = { s: s ?? el?.currentTime ?? 0, play: s !== undefined || (!!el && !el.paused) };
    if (to === v.version) return seek(from.s, true);
    setStart(from);
    setAt(from.s);
    setFirst(to);
    window.location.replace(reelHash(reel.key, to));
  };
  const jump = (c: OwnerComment) => {
    go(c.version, c.start_s ?? 0);
    video.current?.scrollIntoView({ block: "nearest" });
  };

  const mine = Object.values(owner.unsent).filter((u) => u.key === reel.key);
  const score = mine.find((u) => u.kind === "score" && u.version === v.version);
  const comments = commentsFor(reel, v.version);
  const open = comments.filter((c) => c.done_in === null);
  const done = comments.filter((c) => c.done_in !== null);
  const draft = mine.find((u) => u.kind === "comment" && u.version === v.version && !u.queued && !u.error);
  // on their way or refused; also a change to a comment that is not there any more, so its words are never lost
  const known = new Set(reel.versions.flatMap((x) => (x.owner_comments ?? []).map((c) => c.id)));
  const pending = mine.filter((u) => (u.kind === "comment" && u.version === v.version && u !== draft) || (u.kind === "edit" && !known.has(u.id)));
  const own = v.owner_comments ?? [];

  const compose = () => {
    const el = video.current;
    el?.pause();
    const s = Math.min(Math.floor((el?.currentTime ?? 0) * 10) / 10, v.duration_s);
    owner.keep({ kind: "comment", key: reel.key, version: v.version, client_id: crypto.randomUUID(), text: "", start_s: s, queued: false });
  };
  // The form closed: the focus goes back to the button that opened it.
  const composing = !!draft;
  const was = useRef(composing);
  useEffect(() => {
    if (was.current && !composing) addButton.current?.focus({ preventScroll: true });
    was.current = composing;
  }, [composing]);

  const act = async (where: "verdict" | "release", what: () => Promise<unknown>) => {
    setError(null);
    try {
      await what();
    } catch (e) {
      setError({ at: where, text: sayError(e) });
      const { status } = e as { status?: number };
      if (status === 401 || status === 403) void hub.refresh();
      else if (status) void hub.loadReel(reel.key); // a newer version, or a vote that came in: show it
    }
  };

  const home = hub.home && hub.home !== "old" ? hub.home : null;
  const waiting = home?.waiting_review.filter((w) => w.key !== reel.key) ?? [];
  const index = (home?.reels.findIndex((r) => r.key === reel.key) ?? -1) + 1;
  const stage = stageOf(v, reel.open);
  const released = !!v.released_at;
  const verdict = v.verdict ?? "none";
  const canShow = isNewest && !released;
  const showIsMain = canShow && reel.open && verdict === "approved";
  const reviewed = verdict !== "none" || released || !reel.open;
  const all = [...(v.mine ? [v.mine] : []), ...(v.ratings ?? [])];
  const previous = reel.versions.find((x) => x.version < v.version) ?? reel.versions.find((x) => x !== v);
  const showButton = (className: string) => (
    <button type="button" className={className} onClick={() => dialog.current?.showModal()}>
      Show to friends
      <Glyph name={className === "rr-main" ? "arrow" : "with_friends"} />
    </button>
  );

  return (
    <main className="rr-reel rr-own">
      <div className="rr-reel-head" data-state={stage}>
        <p className="rr-strip">
          {index > 0 && <b>{two(index)}</b>}
          <Glyph name={stage} />
          {STAGE_WORD[stage]}
          <span className="rr-strip-end">
            <span className="rr-type">{reel.type}</span>
          </span>
        </p>
        <h1 tabIndex={-1} className="rr-title" data-long={reel.title.length > 60 || undefined} lang={langOf(reel.title)}>
          {reel.title}
        </h1>
      </div>

      <div className="rr-stage">
        <Player key={v.version} v={v} title={reel.title} video={video} at={at} onTime={setAt} onRetry={hub.refresh} start={start}>
          <Timeline at={at} duration={v.duration_s} marks={own.flatMap((c) => (c.start_s === null ? [] : [{ id: c.id, s: c.start_s, done: c.done_in !== null }]))} onSeek={seek} />
        </Player>
      </div>

      <div className="rr-side">
        {hub.ended && (
          <section className="rr-notice" data-state="closed">
            <p role="alert" className="rr-title">
              You were signed out
            </p>
            <p>What you wrote is saved on this device.</p>
            <a className="rr-main" href={loginHref()}>
              Sign in again
              <Glyph name="arrow" />
            </a>
          </section>
        )}
        {newest.version > v.version && version === undefined && (
          <section className="rr-notice" data-state="new_version" role="status">
            <p className="rr-title">Version {newest.version} just came in</p>
            <button type="button" className="rr-ghost" onClick={() => go(newest.version, 0)}>
              Watch version {newest.version}
              <Glyph name="arrow" />
            </button>
          </section>
        )}

        <section aria-label="Versions" className="rr-versions">
          <div role="group" aria-label="Version">
            {[...reel.versions].reverse().map((x) => (
              <button key={x.version} type="button" data-state={stageOf(x)} aria-pressed={x === v} onClick={() => x !== v && go(x.version)}>
                <b>
                  <span aria-hidden>V</span>
                  <span className="sr-only">Version </span>
                  {x.version}
                </b>
                <span>{STAGE_WORD[stageOf(x)]}</span>
              </button>
            ))}
          </div>
          {v.what_changed && (
            <p className="rr-text">
              <strong>What changed: </strong>
              {v.what_changed}
            </p>
          )}
          {previous && (
            <a className="rr-ghost" href={reelHash(reel.key, Math.min(previous.version, v.version), Math.max(previous.version, v.version))}>
              <Glyph name="compare" />
              Compare with version {previous.version}
            </a>
          )}
        </section>

        <fieldset className="rr-field">
          <legend className="rr-label">My score</legend>
          <Scores score={score?.kind === "score" ? score.score : (v.mine?.score ?? null)} onPick={(n) => owner.send({ kind: "score", key: reel.key, version: v.version, score: n, queued: true })} />
          <p role="status" className="rr-hint rr-saved">
            {score?.error ?? (score ? waitingText(score, hub.ended) : v.mine ? "Saved" : "Saves as you tap")}
          </p>
        </fieldset>

        <section aria-label="My comments" className="rr-stack">
          <Rule title="My comments" label={`Open // ${two(open.length)}`} />
          {draft?.kind === "comment" ? (
            <CommentForm u={draft} at={at} label="New comment" onChange={owner.keep} onSave={() => owner.send(draft)} onCancel={() => owner.drop(draft)} />
          ) : (
            <button ref={addButton} type="button" className="rr-ghost rr-add" onClick={compose}>
              <Glyph name="plus" />
              Comment at {formatTime(at)}
            </button>
          )}
          {pending.length > 0 && (
            <ul className="rr-comments">
              {pending.map((u) => (
                <li key={unsentId(u)} className="rr-comment" data-unsent>
                  <p className="rr-text">{u.kind !== "score" && u.text}</p>
                  {u.error ? (
                    <>
                      <p role="alert" className="rr-alert">
                        Not saved. {u.error}
                      </p>
                      <div className="rr-comment-do">
                        <button type="button" className="rr-ghost" onClick={() => owner.send(u)}>
                          Try again
                        </button>
                        <button type="button" className="rr-ghost" onClick={() => owner.drop(u)}>
                          Throw it away
                        </button>
                      </div>
                    </>
                  ) : (
                    <p role="status" className="rr-hint">
                      {waitingText(u, hub.ended)}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {open.length > 0 && (
            <ul className="rr-comments" aria-label="Open comments">
              {open.map((c) => (
                <Comment key={c.id} c={c} shown={v.version} reelKey={reel.key} at={at} owner={owner} onJump={jump} />
              ))}
            </ul>
          )}
          {done.length > 0 && (
            <>
              <h3 className="rr-k">Fixed, check them</h3>
              <ul className="rr-comments" aria-label="Fixed comments">
                {done.map((c) => (
                  <Comment key={c.id} c={c} shown={v.version} reelKey={reel.key} at={at} owner={owner} onJump={jump} />
                ))}
              </ul>
            </>
          )}
        </section>

        <section aria-label="My verdict" className="rr-stack rr-verdict">
          <Rule title="My verdict" label={`Version // ${two(v.version)}`} />
          <div role="group" aria-label="Verdict">
            {VERDICTS.map(([what, word]) => (
              <BusyButton key={what} data-state={what} aria-pressed={verdict === what} onClick={() => act("verdict", () => owner.verdict(reel.key, v.version, verdict === what ? "none" : (what as Verdict)))}>
                <Glyph name={what} />
                {word}
              </BusyButton>
            ))}
          </div>
          {error?.at === "verdict" && (
            <p role="alert" className="rr-alert">
              {error.text}
            </p>
          )}
          <p className="rr-hint">
            {released
              ? v.rated
                ? `Friends can see this version. ${v.rated} of ${v.total} voted, so it cannot be hidden any more.`
                : "Friends can see this version. Nobody has voted yet."
              : isNewest
                ? "Only you can see this version."
                : "Friends cannot see this version. Only the newest one can be shown."}
          </p>
          {canShow && !showIsMain && showButton("rr-ghost")}
          {isNewest && released && !v.rated && (
            <BusyButton className="rr-ghost" onClick={() => act("release", () => owner.release(reel.key, v.version, false))}>
              Hide from friends
            </BusyButton>
          )}
          {error?.at === "release" && (
            <p role="alert" className="rr-alert">
              {error.text}
            </p>
          )}
        </section>

        {released && (
          <section aria-label="What friends said" className="rr-stack">
            <Rule title="What friends said" label={`Votes // ${two(v.rated)}`} />
            {all.length ? <Sheet ratings={all} me={v.mine} average={v.average} rated={v.rated} total={v.total} duration={v.duration_s} onSeek={(s) => seek(s, true)} /> : <p className="rr-hint">No votes yet.</p>}
          </section>
        )}

        {/* one main action at a time: while a comment is being written that is saving it */}
        {!composing && !hub.ended && (showIsMain || reviewed) && (
          <div className="rr-send rr-send-on">
            {showIsMain ? (
              showButton("rr-main")
            ) : (
              <a className="rr-main" href={waiting.length ? reelHash(waiting[0].key) : "#/home"}>
                {waiting.length ? `Review the next one (${waiting.length} left)` : "Back to home"}
                <Glyph name="arrow" />
              </a>
            )}
          </div>
        )}
      </div>
      <ShowDialog dialog={dialog} reel={reel} v={v} onShow={() => act("release", () => owner.release(reel.key, v.version, true))} />
    </main>
  );
}
