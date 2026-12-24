"use client";

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { BusyButton } from "@/components/BusyButton";
import { formatTime } from "@/lib/timecode";
import { friendsHash, loginHref, reelHash, type OwnerComment, type Reel, type ReelsHub, type Verdict, type Version } from "@/lib/useReels";
import { commentsFor, sayError, unsentId, type ReelOwner, type Unsent } from "@/lib/useReelOwner";
import { Glyph, Rule, STAGE_WORD, Tabs, langOf, panelProps, stageOf, two } from "./Parts";
import { Player, Scores, useKeyboardInset } from "./RateReel";
import { Sheet } from "./Ratings";

/** The version friends talk about while `v` is on screen: itself, else the newest they can see. */
const seenByFriends = (reel: Reel, v: Version) => (v.released_at ? v : (reel.versions.find((x) => x.released_at && x.version < v.version) ?? reel.versions.find((x) => x.released_at)));

/** The tabs of one reel. `pinned`: the version in the address, if any. Compare is a screen of its own under the same tabs. */
export function ReelTabs({ reel, v, pinned, current }: { reel: Reel; v: Version; pinned?: number; current: "review" | "friends" | "compare" }) {
  const seen = seenByFriends(reel, v);
  const other = reel.versions.find((x) => x.version < v.version) ?? reel.versions.find((x) => x !== v);
  return (
    <Tabs
      label="This reel"
      current={current}
      tabs={[
        { id: "review", href: reelHash(reel.key, pinned), label: "My review" },
        { id: "friends", href: friendsHash(reel.key, pinned), label: seen ? `Friends (${seen.rated}/${seen.total})` : "Friends" },
        ...(other ? [{ id: "compare", href: reelHash(reel.key, Math.min(other.version, v.version), Math.max(other.version, v.version)), label: "Compare" }] : []),
      ]}
    />
  );
}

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

/** Writing a comment, new or changed: when in the reel, and what. `at`: the moment to offer, null for none. */
function CommentForm({ u, at, label, focus, form, onChange, onSave, onCancel }: { u: Extract<Unsent, { text: string }>; at: number | null; label: string; focus?: boolean; form?: RefObject<HTMLFormElement | null>; onChange: (u: Unsent) => void; onSave: () => void; onCancel: () => void }) {
  const [first] = useState(u.start_s); // "Whole reel" and back again must not lose the moment
  const time = u.start_s ?? first ?? at;
  const name = `when-${unsentId(u)}`;
  return (
    <form
      ref={form}
      className="rr-compose"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        if (u.text.trim()) onSave();
      }}
    >
      <fieldset className="rr-yesno">
        <legend className="sr-only">About</legend>
        {(time === null ? [false] : [true, false]).map((timed) => (
          <label key={String(timed)} className="rr-cell" data-on={(u.start_s !== null) === timed || undefined}>
            <input type="radio" name={name} checked={(u.start_s !== null) === timed} onChange={() => onChange({ ...u, start_s: timed ? time : null })} />
            <span>{timed && time !== null ? `At ${formatTime(time)}` : "Whole reel"}</span>
          </label>
        ))}
      </fieldset>
      <textarea className="rr-input" autoFocus={focus} rows={3} maxLength={2000} aria-label="Comment" placeholder="What should change?" value={u.text} onChange={(e) => onChange({ ...u, text: e.target.value })} />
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
function Comment({ c, shown, reelKey, at, owner, ended, onJump }: { c: OwnerComment; shown: number; reelKey: string; at: number; owner: ReelOwner; ended: boolean; onJump: (c: OwnerComment) => void }) {
  const [asking, setAsking] = useState(false);
  const [editing, setEditing] = useState(false); // pressed here just now: a half-written change that was only restored takes no focus
  const [error, setError] = useState<string | null>(null);
  const edit = owner.unsent[`edit.${c.id}`];
  const act = (what: () => Promise<unknown>) => async () => {
    setError(null);
    await what().catch((e) => setError(sayError(e)));
  };
  if (edit?.kind === "edit" && !edit.queued)
    return (
      <li className="rr-comment">
        {/* `at` is a moment of the version on screen: a comment of another one has only its own */}
        <CommentForm u={edit} at={c.version === shown ? at : c.start_s} label="Change the comment" focus={editing} onChange={owner.keep} onSave={() => owner.send(edit)} onCancel={() => owner.drop(edit)} />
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
            {formatTime(now.start_s)}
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
          {waitingText(edit, ended)}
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
            {/* not while a change waits to go out: opening it again would take it back */}
            {!edit && (
              <button
                type="button"
                className="rr-ghost"
                onClick={() => {
                  setEditing(true);
                  owner.keep({ kind: "edit", key: reelKey, version: c.version, id: c.id, text: c.text, start_s: c.start_s, queued: false });
                }}
              >
                Edit
              </button>
            )}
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

/** What friends said about the version on screen (or the newest they can see), who is missing, and the versions before it. */
function FriendsPanel({ reel, v, onPlay }: { reel: Reel; v: Version; onPlay: (version: number, s: number) => void }) {
  const seen = seenByFriends(reel, v);
  if (!seen) return <p className="rr-lead">Friends have not seen any version yet.</p>;
  const all = (x: Version) => [...(x.mine ? [x.mine] : []), ...(x.ratings ?? [])];
  // GitHub names are the same whatever their capitals
  const voted = new Set(seen.ratings?.map((r) => r.name.toLowerCase()));
  const missing = (reel.reviewers ?? []).filter((p) => !voted.has(p.toLowerCase()));
  const older = reel.versions.filter((x) => x.released_at && x !== seen);
  const sheet = (x: Version) => <Sheet ratings={all(x)} me={x.mine} average={x.average} rated={x.rated} total={x.total} duration={x.duration_s} onSeek={(s) => onPlay(x.version, s)} clamp />;
  return (
    <>
      <section aria-label="What friends said" className="rr-stack">
        <Rule title={`About version ${seen.version}`} label={`Votes // ${two(seen.rated)}`} />
        {seen !== v && <p className="rr-hint">Friends cannot see version {v.version}.</p>}
        {seen.rated ? sheet(seen) : <p>No votes yet.</p>}
        {missing.length > 0 && (
          <div className="rr-missing">
            <h3 className="rr-k">Not voted yet</h3>
            <ul className="rr-seers">
              {missing.map((p) => (
                <li key={p} className="rr-name">
                  {p}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      {older.length > 0 && (
        <section aria-label="Other versions">
          {older.map((x) => (
            <details key={x.version} className="rr-details">
              <summary>
                Version {x.version}: {x.average === null ? "no average" : `average ${x.average.toFixed(1)}`}, {x.rated} of {x.total} voted
              </summary>
              {x.rated ? sheet(x) : <p className="rr-hint">No votes.</p>}
            </details>
          ))}
        </section>
      )}
    </>
  );
}

/** The owner's review of one reel. The reel and its versions stay on screen; beside or under them one tab at a time. */
export function OwnerReel({ reel, hub, owner, version, friends }: { reel: Reel; hub: ReelsHub; owner: ReelOwner; version?: number; friends: boolean }) {
  useKeyboardInset();
  const newest = reel.versions[0];
  // With no version in the address, the one that was newest on arrival stays: never swapped under someone writing.
  const [first, setFirst] = useState(newest.version);
  const v = reel.versions.find((x) => x.version === (version ?? first)) ?? newest;
  const isNewest = v === newest;
  const video = useRef<HTMLVideoElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const asked = useRef(false);
  /** A jump made while the video was still loading, until it has landed: that is the position, whatever the video says. */
  const held = useRef<{ s: number; end: () => void } | null>(null);
  const now = () => held.current?.s ?? video.current?.currentTime ?? 0;
  const hashOf = friends ? friendsHash : reelHash;
  const [at, setAt] = useState(0);
  const [start, setStart] = useState<{ s: number; play: boolean }>();
  const [error, setError] = useState<{ at: "verdict" | "release"; text: string } | null>(null);

  const seek = (s: number, play = false) => {
    const el = video.current;
    if (!el) return;
    held.current?.end();
    if (el.readyState < 2) {
      // Safari still goes to the start in the address (#t=) after such a jump: put it right until it stays
      const over = new AbortController();
      const end = () => {
        over.abort();
        held.current = null;
      };
      held.current = { s, end };
      let tries = 0;
      const check = () => {
        if (Math.abs(el.currentTime - s) > 0.25 && ++tries < 4) el.currentTime = s;
        else if (el.readyState > 2) end();
      };
      el.addEventListener("loadedmetadata", () => (el.currentTime = s), { signal: over.signal });
      for (const e of ["seeked", "canplay", "playing"]) el.addEventListener(e, check, { signal: over.signal });
    }
    el.currentTime = s;
    setAt(s);
    if (play) el.play().catch(() => null);
  };
  /** To another version at the same moment (or at `s`), so two cuts can be compared by switching. */
  const go = (to: number, s?: number) => {
    const el = video.current;
    const from = { s: s ?? now(), play: s !== undefined || (!!el && !el.paused) };
    if (to === v.version) return seek(from.s, true);
    setStart(from);
    held.current?.end();
    setAt(from.s);
    setFirst(to);
    window.location.replace(hashOf(reel.key, to));
  };
  const play = (to: number, s: number) => {
    go(to, s);
    video.current?.scrollIntoView({ block: "nearest" });
  };
  const jump = (c: OwnerComment) => play(c.version, c.start_s ?? 0);

  const mine = Object.values(owner.unsent).filter((u) => u.key === reel.key);
  const score = mine.find((u) => u.kind === "score" && u.version === v.version);
  const comments = commentsFor(reel, v.version);
  const open = comments.filter((c) => c.done_in === null);
  const done = comments.filter((c) => c.done_in !== null);
  const draft = mine.find((u) => u.kind === "comment" && u.version === v.version && !u.queued && !u.error);
  // on their way or refused; also words for another version, and a change to a comment that is not listed here, so none are out of sight
  const known = new Set(reel.versions.flatMap((x) => (x.owner_comments ?? []).map((c) => c.id)));
  const isGone = (u: Unsent) => u.kind === "edit" && !known.has(u.id);
  const pending = mine.filter((u) => (u.kind === "comment" && u !== draft && (u.version === v.version || !!u.text.trim())) || (u.kind === "edit" && !comments.some((c) => c.id === u.id)));
  const whose = (u: Unsent) => (u.version === v.version || isGone(u) ? "" : ` It is for version ${u.version}.`);
  const own = v.owner_comments ?? [];

  /** The form on screen by the shortest way, so as much of the picture as fits stays there too. */
  const showForm = () => {
    form.current?.querySelector("textarea")?.focus({ preventScroll: true });
    form.current?.scrollIntoView({ block: "nearest" });
  };
  const compose = () => {
    const el = video.current;
    el?.pause();
    if (!draft) {
      const s = Math.min(Math.floor(now() * 10) / 10, v.duration_s);
      owner.keep({ kind: "comment", key: reel.key, version: v.version, client_id: crypto.randomUUID(), text: "", start_s: s, queued: false });
    }
    if (form.current) return showForm();
    asked.current = true; // the form comes with the next render, from the Friends tab after the change of tab
    if (friends) window.location.assign(reelHash(reel.key, version));
  };
  useEffect(() => {
    if (!asked.current || !form.current) return;
    asked.current = false;
    showForm();
  });
  /** The form closes: the focus goes back to the button that opened it. */
  const closeForm = (how: (u: Unsent) => void, u: Unsent) => {
    how(u);
    addButton.current?.focus({ preventScroll: true });
  };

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
  const next = (className: string) => (
    <a className={className} href={waiting.length ? reelHash(waiting[0].key) : "#/home"}>
      {waiting.length ? `Review the next one (${waiting.length} left)` : "Back to home"}
      <Glyph name="arrow" />
    </a>
  );
  const showButton = (className: string) => (
    <button type="button" className={className} onClick={() => dialog.current?.showModal()}>
      Show to friends
      <Glyph name={className === "rr-main" ? "arrow" : "with_friends"} />
    </button>
  );

  return (
    <main className="rr-reel rr-own">
      <div className="rr-left">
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
          <Player
            key={v.version}
            v={v}
            title={reel.title}
            video={video}
            at={at}
            onTime={(s) => !held.current && setAt(s)}
            onRetry={hub.refresh}
            start={start}
            action={
              reel.open && (
                <button ref={addButton} type="button" className="rr-playbar rr-say" onClick={compose}>
                  <Glyph name="plus" />
                  {draft ? "Finish comment" : `Comment at ${formatTime(at)}`}
                </button>
              )
            }
          >
            <Timeline at={at} duration={v.duration_s} marks={own.flatMap((c) => (c.start_s === null ? [] : [{ id: c.id, s: c.start_s, done: c.done_in !== null }]))} onSeek={seek} />
          </Player>
        </div>
        <div className="rr-versions">
          {reel.versions.length === 1 ? (
            <p className="rr-k">Version {v.version}</p>
          ) : (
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
          )}
        </div>
      </div>

      <div className="rr-work">
        <ReelTabs reel={reel} v={v} pinned={version} current={friends ? "friends" : "review"} />
        <div className="rr-side" {...panelProps(friends ? "friends" : "review")}>
          {hub.ended && (
            <section className="rr-notice" data-state="closed">
              <p role="alert" className="rr-title">
                You were signed out
              </p>
              <p>{owner.unstored ? "Sign in from another tab, then come back here." : "What you wrote is saved on this device."}</p>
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

          {friends ? (
            <FriendsPanel reel={reel} v={v} onPlay={play} />
          ) : (
            <>
              {draft?.kind === "comment" && <CommentForm form={form} u={draft} at={at} label="New comment" onChange={owner.keep} onSave={() => closeForm(owner.send, draft)} onCancel={() => closeForm(owner.drop, draft)} />}
              {v.what_changed && (
                <p className="rr-text rr-was">
                  <strong>What changed: </strong>
                  {v.what_changed}
                </p>
              )}

              <fieldset className="rr-field">
                <legend className="rr-label">My score</legend>
                <Scores score={score?.kind === "score" ? score.score : (v.mine?.score ?? null)} onPick={(n) => owner.send({ kind: "score", key: reel.key, version: v.version, score: n, queued: true })} />
                <p role="status" className="rr-hint rr-saved">
                  {score?.error ?? (score ? waitingText(score, hub.ended) : v.mine ? "Saved" : "Saves as you tap")}
                </p>
              </fieldset>

              <section aria-label="My comments" className="rr-stack">
                <Rule title="My comments" label={`Open // ${two(open.length)}`} />
                {pending.length + open.length + done.length === 0 && <p className="rr-hint">{reel.open ? "None yet. Stop the reel where something should change and press Comment." : "None."}</p>}
                {pending.length > 0 && (
                  <ul className="rr-comments">
                    {pending.map((u) => (
                      <li key={unsentId(u)} className="rr-comment" data-unsent>
                        <p className="rr-text">{u.kind !== "score" && u.text}</p>
                        {!u.queued ? (
                          <>
                            {/* without an error: a second draft from another tab, or words for another version */}
                            {isGone(u) || u.error ? (
                              <p role="alert" className="rr-alert">
                                Not saved. {isGone(u) ? "This comment is gone." : u.error}
                                {whose(u)}
                              </p>
                            ) : (
                              <p className="rr-hint">
                                Not sent yet.{whose(u)}
                                {u.kind !== "score" && !u.text.trim() && " Nothing is written in it."}
                              </p>
                            )}
                            <div className="rr-comment-do">
                              {u.kind !== "score" && !isGone(u) && u.text.trim() && (
                                <button type="button" className="rr-ghost" onClick={() => owner.send(u)}>
                                  {u.error ? "Try again" : "Send it"}
                                </button>
                              )}
                              <button type="button" className="rr-ghost" onClick={() => owner.drop(u)}>
                                Throw it away
                              </button>
                            </div>
                          </>
                        ) : (
                          <p role="status" className="rr-hint">
                            {waitingText(u, hub.ended)}
                            {whose(u)}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {open.length > 0 && (
                  <ul className="rr-comments" aria-label="Open comments">
                    {open.map((c) => (
                      <Comment key={c.id} c={c} shown={v.version} reelKey={reel.key} at={at} owner={owner} ended={hub.ended} onJump={jump} />
                    ))}
                  </ul>
                )}
                {done.length > 0 && (
                  <>
                    <h3 className="rr-k">Fixed, check them</h3>
                    <ul className="rr-comments" aria-label="Fixed comments">
                      {done.map((c) => (
                        <Comment key={c.id} c={c} shown={v.version} reelKey={reel.key} at={at} owner={owner} ended={hub.ended} onJump={jump} />
                      ))}
                    </ul>
                  </>
                )}
              </section>

              <section aria-label="My verdict" className="rr-stack rr-verdict">
                <Rule title="My verdict" label={`Version // ${two(v.version)}`} />
                {reel.open ? (
                  <div role="group" aria-label="Verdict">
                    {VERDICTS.map(([what, word]) => (
                      <BusyButton key={what} data-state={what} aria-pressed={verdict === what} onClick={() => act("verdict", () => owner.verdict(reel.key, v.version, verdict === what ? "none" : (what as Verdict)))}>
                        <Glyph name={what} />
                        {word}
                      </BusyButton>
                    ))}
                  </div>
                ) : (
                  <p>This reel is closed, so it takes no new comments and no verdict.</p>
                )}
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

              {!hub.ended && (showIsMain || reviewed) && (
                <div className="rr-next">
                  {showIsMain && showButton("rr-main")}
                  {next(showIsMain ? "rr-ghost" : "rr-main")}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <ShowDialog dialog={dialog} reel={reel} v={v} onShow={() => act("release", () => owner.release(reel.key, v.version, true))} />
    </main>
  );
}
