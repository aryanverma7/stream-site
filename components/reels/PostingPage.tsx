"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { BusyButton } from "@/components/BusyButton";
import { PLAIN, arrange, useView, type About, type View } from "@/lib/reelFinder";
import { useBusy } from "@/lib/useBusy";
import { sayError } from "@/lib/useReelOwner";
import { PLATFORMS, PLATFORM_IDS, TAGS_MAX, clock, dayName, needsOwner, originOf, parseTags, postOf, type Account, type Origin, type Platform, type Post, type Posting, type PostingReel, type ReelPosting, type Slot, type Texts, type TextsDraft } from "@/lib/useReelPosting";
import { gameName, postingHash, titleHash, type PostingTab } from "@/lib/useReels";
import { Finder } from "./Finder";
import { Game, Glyph, Rule, Tabs, langOf, panelProps } from "./Parts";
import { useKeyboardInset } from "./RateReel";
import { CoverPic, MissingList, TitleField } from "./ReelPosting";
import { PlatformState, ReelStats } from "./ReelStats";

type P = { data: Posting; posting: ReelPosting };
const SLOTS_AT_ONCE = 8;

/** Starting is the one thing here that makes something public, so it says what goes out first. */
function StartDialog({ dialog, data, onStart }: { dialog: RefObject<HTMLDialogElement | null>; data: Posting; onStart: () => Promise<void> }) {
  const first = data.schedule.filter((s) => s.key).slice(0, 3);
  return (
    <dialog ref={dialog} className="rr-dialog" aria-labelledby="rr-start">
      <p className="rr-strip">
        <Glyph name="sound" />
        Public
      </p>
      <div>
        <h2 id="rr-start" className="rr-title">
          Start posting?
        </h2>
        <p>
          Reels go out by themselves on YouTube as <strong className="rr-name">{data.accounts.youtube.name}</strong> and on Instagram as <strong className="rr-name">{data.accounts.instagram.name}</strong>.
        </p>
        {first.length ? (
          <>
            <p className="rr-k">First out</p>
            <ol className="rr-first">
              {first.map((s) => (
                <li key={s.at}>
                  <b>
                    {dayName(s.at)}, {clock(s.at)}
                  </b>
                  <span className="rr-text" lang={langOf(s.title ?? "")}>
                    {s.title}
                  </span>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p>No reel is ready yet, so nothing goes out until one is.</p>
        )}
        <div className="rr-actions">
          <BusyButton
            className="rr-main"
            onClick={async () => {
              await onStart();
              dialog.current?.close();
            }}
          >
            Start posting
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

function SlotCard({ s, data }: { s: Slot; data: Posting }) {
  const reel = data.reels.find((r) => r.key === s.key);
  const inside = (
    <>
      <CoverPic cover={reel?.cover} />
      <span className="rr-slot-in">
        <b>{clock(s.at)}</b>
        {s.key ? (
          <>
            <Game game={s.game ?? ""} />
            <span className="rr-slot-title" lang={langOf(s.title ?? "")}>
              {s.title}
            </span>
          </>
        ) : (
          <span className="rr-hint">Empty. No reel is ready for it.</span>
        )}
      </span>
    </>
  );
  if (!s.key)
    return (
      <li>
        <div className="rr-slot" data-empty>
          {inside}
        </div>
      </li>
    );
  return (
    <li>
      <a className="rr-slot" href={postingHash(s.key)}>
        {inside}
      </a>
      <a className="rr-slot-change" href={titleHash(s.key)}>
        <span>
          Change title<span className="sr-only"> of {s.title}</span>
        </span>
        <Glyph name="changes" />
      </a>
    </li>
  );
}

const JUST_NOW_S = 60;
function whenChecked(at: number, now = Date.now() / 1000) {
  if (now - at < JUST_NOW_S) return "checked just now";
  const day = dayName(at, now);
  return `checked ${day === "Today" ? "today" : day}, ${clock(at)}`;
}

/** Whether one login works, in words. */
function AccountBox({ id, a, posting }: { id: Platform; a: Account; posting: ReelPosting }) {
  const [busy, run] = useBusy();
  const [said, setSaid] = useState<{ at?: number; error: string } | null>(null); // the reason of the last test here; the list does not carry it
  const [, redraw] = useState(0);
  const at = a.checked_at;
  useEffect(() => {
    if (!at) return;
    const left = (at + JUST_NOW_S) * 1000 - Date.now();
    if (left <= 0) return;
    const t = setTimeout(() => redraw((n) => n + 1), Math.min(left, JUST_NOW_S * 1000) + 50); // "just now" does not stay
    return () => clearTimeout(t);
  }, [at]);
  const name = PLATFORMS[id];
  const lost = a.ok === false;
  const good = a.connected && !lost;
  const testable = a.connected && a.ok !== undefined; // an older backend cannot test
  const silent = testable && a.ok === null && !!at;
  const test = async () => {
    setSaid(null);
    await posting.checkAccount(id).then(
      (got) => setSaid(got.ok === false && got.error ? { at: got.checked_at, error: got.error } : null),
      (e) => setSaid({ error: sayError(e) }),
    );
  };
  const why = said && (said.at === undefined || said.at === at) ? said : null;
  let line: string | null = null;
  if (busy) line = `Asking ${name}`;
  else if (why) line = why.error;
  else if (silent) line = `No answer from ${name}, try again`;
  else if (testable) line = !at ? "Not tested yet" : lost ? `Not working, ${whenChecked(at)}` : `Working, ${whenChecked(at)}`;
  return (
    <li data-state={!good ? "closed" : silent ? "unsure" : "done"}>
      <div role="status" className="rr-account">
        <span className="rr-k">{name}</span>
        <strong className="rr-account-state">
          <Glyph name={good ? "done" : "closed"} />
          {good ? "Connected" : lost ? "Login stopped working, connect again" : "Not connected"}
        </strong>
        {a.connected && a.name && <span className="rr-name">{a.name}</span>}
        {line && (
          <span className="rr-hint" data-wrong={(!busy && (!!why || silent || lost)) || undefined}>
            {line}
          </span>
        )}
      </div>
      {/* Test stays first and as wide: a login found lost must not put its link under the pointer that just tested */}
      <div className="rr-account-do">
        {testable && (
          <button type="button" className={good ? "rr-ghost rr-strong" : "rr-ghost"} aria-busy={busy} aria-disabled={busy || undefined} onClick={() => void run(test)}>
            <span>
              Test <span className="sr-only">{name}</span>
            </span>
          </button>
        )}
        {!good && (
          <a className="rr-main" href={`/auth/${id}/login`}>
            <span>
              {lost ? "Reconnect" : "Connect"} <span className="sr-only">{name}</span>
            </span>
            <Glyph name="arrow" />
          </a>
        )}
        {good && (
          <a className="rr-ghost rr-quiet" href={`/auth/${id}/login`}>
            <span>
              Reconnect <span className="sr-only">{name}</span>
            </span>
          </a>
        )}
      </div>
    </li>
  );
}

function Schedule({ data, posting }: P) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [all, setAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enable = async (on: boolean) => {
    setError(null);
    await posting.enable(on).catch((e) => setError(sayError(e)));
  };
  const next = data.schedule[0];
  const ready = data.reels.filter((r) => r.ready).length;
  const [view, setView] = useView("schedule");
  const about = (s: Slot): About => ({ name: s.title ?? "", also: [data.reels.find((r) => r.key === s.key)?.name], game: s.game });
  const filled = data.schedule.filter((s) => s.key);
  const found = arrange(filled, about, view);
  const slots = found.length === filled.length ? data.schedule : found; // an empty slot has nothing to be found by
  const shown = slots.slice(0, all ? undefined : SLOTS_AT_ONCE);
  const days = [...new Set(shown.map((s) => dayName(s.at)))];
  return (
    <>
      <div className="rr-head">
        <h1 tabIndex={-1}>{data.enabled ? "Posting is on" : "Posting is paused"}</h1>
        {data.enabled ? (
          <BusyButton className="rr-ghost rr-pause" onClick={() => enable(false)}>
            <Glyph name="pause" />
            Pause
          </BusyButton>
        ) : (
          data.connected && (
            <button type="button" className="rr-main" onClick={() => dialog.current?.showModal()}>
              Start posting
              <Glyph name="play" />
            </button>
          )
        )}
      </div>
      {error && (
        <p role="alert" className="rr-alert">
          {error}
        </p>
      )}
      <dl className="rr-tally">
        <div data-state="approved">
          <dt>Ready</dt>
          <dd>{ready}</dd>
        </div>
        <div>
          <dt>Good to go</dt>
          <dd>{data.left}</dd>
        </div>
        <div data-state={data.titled < data.left ? "changes" : undefined}>
          <dt>No title</dt>
          <dd>{data.left - data.titled}</dd>
        </div>
      </dl>
      <ul className="rr-accounts" aria-label="Accounts">
        {PLATFORM_IDS.map((id) => (
          <AccountBox key={id} id={id} a={data.accounts[id]} posting={posting} />
        ))}
      </ul>
      {!data.connected && <p className="rr-hint">Posting can start once both are connected.</p>}

      <section aria-label="Coming up" className="rr-stack">
        <Rule title="Coming up" label="India time" />
        {!data.enabled && next?.key && <p className="rr-hint">This is what would go out. A slot that passes while posting is paused is skipped.</p>}
        {!next && <p>No slots.</p>}
        <Finder view={view} set={setView} all={filled.map(about)} found={found.length} />
        <div className="rr-days">
        {days.map((d) => (
          <section key={d} aria-label={d} className="rr-day">
            <h3>{d}</h3>
            <ul>
              {shown
                .filter((s) => dayName(s.at) === d)
                .map((s) => (
                  <SlotCard key={s.at} s={s} data={data} />
                ))}
            </ul>
          </section>
        ))}
        </div>
        {shown.length < slots.length && (
          <button type="button" className="rr-ghost" onClick={() => setAll(true)}>
            Show all {slots.length}
          </button>
        )}
      </section>
      <StartDialog dialog={dialog} data={data} onStart={() => enable(true)} />
    </>
  );
}

type Show = "all" | Origin;
const SHOW: Record<Show, string> = { all: "All", suggested: "Suggested", own: "Yours", none: "No title" };

/** Every reel not posted yet, the next one out first. Enter saves a title and goes to the next reel without one. `at`: the reel whose box the link asked for. */
function Titles({ data, posting, at }: P & { at?: string }) {
  const slotOf = (key: string) => data.schedule.find((s) => s.key === key)?.at;
  const has = (r: PostingReel, show: string) => show === "all" || originOf(r) === show;
  const about = (r: PostingReel): About => ({ name: r.name, also: [r.title, posting.drafts.titles[r.key]], game: r.game, at: r.created_at, length: r.duration_s });
  const matching = (view: View) => arrange(data.reels, about, view).filter((r) => has(r, view.show));
  const count = (show: Show) => data.reels.filter((r) => has(r, show)).length;
  // The order and the reels are those of the moment it was picked: a saved title changes both, and the list would jump under the typing.
  const pick = (view: View) => {
    const inLine = [...data.reels].sort((a, b) => (slotOf(a.key) ?? Infinity) - (slotOf(b.key) ?? Infinity) || Number(b.good_to_go) - Number(a.good_to_go));
    return { view, order: arrange(inLine, about, { ...view, q: "", game: "" }).map((r) => r.key), kept: new Set(matching(view).map((r) => r.key)) };
  };
  const [before, keepView] = useView("titles");
  // the link asked for one reel: what was filtered before must not hide it
  const [picked, setPicked] = useState(() => pick(at && !matching(before).some((r) => r.key === at) ? PLAIN : before));
  const fits = new Set(matching(picked.view).map((r) => r.key));
  const place = (r: PostingReel) => (picked.order.includes(r.key) ? picked.order.indexOf(r.key) : picked.order.length);
  const reels = data.reels.filter((r) => picked.kept.has(r.key) || fits.has(r.key)).sort((a, b) => place(a) - place(b));
  const left = count("none");
  // an older backend does not say whose a title is
  const known: Show[] = data.reels.some((r) => r.own_title !== undefined) ? ["all", "suggested", "own", "none"] : ["all", "none"];
  const shows = known.filter((x) => x !== "none" || left > 0 || picked.view.show === x);
  const list = useRef<HTMLUListElement>(null);
  const goTo = (box: HTMLElement | null | undefined) => {
    box?.focus({ preventScroll: true });
    box?.closest("li")?.scrollIntoView({ block: "center" });
  };
  useEffect(() => {
    if (at) goTo(document.getElementById(`title-${at}`));
  }, [at]);
  const goOn = (key: string) => {
    const boxes = [...(list.current?.querySelectorAll("textarea") ?? [])];
    const from = boxes.findIndex((b) => b.id === `title-${key}`);
    goTo([...boxes.slice(from + 1), ...boxes.slice(0, from)].find((b) => !b.value.trim()));
  };
  return (
    <>
      <h1 tabIndex={-1}>{left ? `${left} without a title` : "Every reel has a title"}</h1>
      {data.reels.length === 0 ? (
        <p>Nothing is waiting to be posted.</p>
      ) : (
        <>
          <Finder
            view={picked.view}
            set={(v) => {
              setPicked(pick(v));
              keepView(v);
            }}
            all={data.reels.map(about)}
            found={reels.length}
            first="Posting time"
            show={shows.map((x) => ({ id: x, word: SHOW[x], n: count(x) }))}
          />
          {left > 1 && <p className="rr-hint">Press Enter to save a title and go to the next reel without one.</p>}
          <ul className="rr-titles" ref={list}>
            {reels.map((r) => {
              const slot = slotOf(r.key);
              return (
                <li key={r.key} data-state={r.ready ? "approved" : "changes"}>
                  <a href={postingHash(r.key)} aria-label={`Open ${r.name}`}>
                    <CoverPic cover={r.cover} />
                  </a>
                  <div className="rr-titles-in">
                    <p className="rr-titles-at" data-none={slot === undefined || undefined}>
                      {slot === undefined ? "No slot yet" : `${dayName(slot)}, ${clock(slot)}`}
                    </p>
                    <p className="rr-titles-name">
                      <Game game={r.game} />
                      <span lang={langOf(r.name)}>{r.name}</span>
                    </p>
                    <TitleField r={r} posting={posting} onEnter={() => goOn(r.key)} />
                    {r.ready ? (
                      <p className="rr-lacks" data-ready>
                        <Glyph name="done" /> Ready to post
                      </p>
                    ) : (
                      r.missing.some((m) => m !== "title") && <MissingList r={{ ...r, missing: r.missing.filter((m) => m !== "title") }} />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}

const tagText = (tags: string[] = []) => tags.map((t) => `#${t}`).join(" ");
/** The saved texts as the form has them: a line for every game there is, whatever its capitals. */
export function textsForm(texts: Texts, games: string[]): TextsDraft {
  const known = Object.keys(texts.hashtags);
  const more = new Map(games.filter((g) => g && !known.some((k) => k.toLowerCase() === g.toLowerCase())).map((g) => [g.toLowerCase(), g]));
  return { description: texts.description, hashtags: Object.fromEntries([...known.map((g) => [g, tagText(texts.hashtags[g])]), ...[...more.values()].map((g) => [g, ""])]), default_hashtags: tagText(texts.default_hashtags) };
}

function TagField({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (v: string) => void }) {
  const n = parseTags(value).length;
  return (
    <label className="rr-tags">
      <span className="rr-titling-top">
        <strong>{label}</strong>
        <span className="rr-k" data-over={n > TAGS_MAX || undefined}>
          {n} / {TAGS_MAX}
        </span>
      </span>
      <textarea className="rr-input" rows={2} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="#shorts #gaming" value={value} aria-invalid={n > TAGS_MAX || undefined} onChange={(e) => onChange(e.target.value)} />
      {hint && <span className="rr-hint">{hint}</span>}
    </label>
  );
}

function TextsTab({ data, posting }: P) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const draft = posting.drafts.texts;
  const clean = textsForm(data.texts, [...data.reels, ...data.posts].map((r) => r.game));
  const now = draft ? { ...draft, hashtags: { ...clean.hashtags, ...draft.hashtags } } : clean;
  const type = (change: Partial<TextsDraft>) => {
    setSaved(false);
    posting.typeTexts({ ...now, ...change });
  };
  const tooMany = [now.default_hashtags, ...Object.values(now.hashtags)].some((t) => parseTags(t).length > TAGS_MAX);
  return (
    <>
      <h1 tabIndex={-1}>Texts for every reel</h1>
      <div className="rr-texts">
        <label className="rr-tags">
          <span className="rr-titling-top">
            <strong>Description</strong>
            <span className="rr-k">{now.description.length}</span>
          </span>
          <textarea className="rr-input" rows={7} value={now.description} onChange={(e) => type({ description: e.target.value })} />
          <span className="rr-hint">The same for every reel, on YouTube only. The hashtags go after the title on YouTube, and under the title on Instagram, below four dots.</span>
        </label>
        <section aria-label="Hashtags" className="rr-stack">
          <Rule title="Hashtags" label="By game" />
          {Object.entries(now.hashtags).map(([game, tags]) => (
            <TagField key={game} label={gameName(game)} value={tags} onChange={(v) => type({ hashtags: { ...now.hashtags, [game]: v } })} />
          ))}
          <TagField label="Any other game" hint="Also for a game whose own list is empty." value={now.default_hashtags} onChange={(default_hashtags) => type({ default_hashtags })} />
        </section>
      </div>
      {error && (
        <p role="alert" className="rr-alert">
          Not saved. {error}
        </p>
      )}
      {draft ? (
        <div className="rr-send rr-send-on">
          <div className="rr-actions">
            <BusyButton
              className="rr-main"
              aria-disabled={tooMany || undefined}
              onClick={async () => {
                if (tooMany) return setError(`At most ${TAGS_MAX} hashtags for one game.`);
                setError(null);
                posting.typeTexts(now); // what is shown is what is saved: the backend replaces every list
                await posting.saveTexts(now).then(
                  () => setSaved(true),
                  (e) => setError(sayError(e)),
                );
              }}
            >
              Save
              <Glyph name="arrow" />
            </BusyButton>
            <button
              type="button"
              className="rr-ghost"
              onClick={() => {
                setError(null);
                posting.typeTexts(null);
              }}
            >
              Undo
            </button>
          </div>
        </div>
      ) : (
        <p role="status" className="rr-hint">
          {saved && "Saved"}
        </p>
      )}
    </>
  );
}

const postTitle = (post: Post) => PLATFORM_IDS.map((id) => post.platforms[id]).find((x) => x)?.title || post.name;
function PostCard({ post, posting, here }: { post: Post; posting: ReelPosting; here: boolean }) {
  const done = PLATFORM_IDS.map((id) => post.platforms[id]).find((x) => x);
  const title = postTitle(post);
  const views = PLATFORM_IDS.flatMap((id) => {
    const n = post.platforms[id]?.snapshots?.findLast((s) => typeof s.values.views === "number")?.values.views;
    return typeof n === "number" ? [`${n.toLocaleString("en-GB")} on ${PLATFORMS[id]}`] : [];
  });
  const head = (
    <>
      <CoverPic cover={done?.cover} />
      <span className="rr-post-in">
        <span className="rr-k">
          {dayName(post.slot_at)}, {clock(post.slot_at)}
        </span>
        <span className="rr-slot-title" lang={langOf(title)}>
          {title}
        </span>
        <Game game={post.game} />
        {views.length > 0 && <span className="rr-post-views">Views: {views.join(", ")}</span>}
        {here && (
          <span className="rr-post-go">
            Statistics
            <Glyph name="arrow" />
          </span>
        )}
      </span>
    </>
  );
  return (
    <li className="rr-post" data-state={needsOwner(post) ? "changes" : "done"}>
      {here ? <a className="rr-post-head" href={postingHash(post.key)}>{head}</a> : <div className="rr-post-head">{head}</div>}
      <div className="rr-post-platforms">
        {PLATFORM_IDS.map((id) => (
          <PlatformState key={id} post={post} id={id} posting={posting} />
        ))}
      </div>
      {!here && (
        <details className="rr-details">
          <summary>Statistics (the reel was taken down)</summary>
          <div className="rr-side">
            <ReelStats post={post} posting={posting} />
          </div>
        </details>
      )}
    </li>
  );
}

function Posted({ data, posting, known }: P & { known: Set<string> }) {
  const { loadStats } = posting;
  useEffect(() => void loadStats(), [loadStats]);
  const wait = data.posts.filter(needsOwner).length;
  // what needs a word first, then the newest; the statistics also know the ones older than the newest 50
  const keys = [...new Set([...data.posts, ...(posting.stats ?? [])].map((p) => p.key))];
  const posts = keys.flatMap((k) => postOf(posting, k) ?? []).sort((a, b) => Number(needsOwner(b)) - Number(needsOwner(a)) || b.slot_at - a.slot_at);
  const [view, setView] = useView("posted");
  const about = (p: Post): About => ({ name: postTitle(p), also: [p.name, ...PLATFORM_IDS.map((id) => p.platforms[id]?.title)], game: p.game, at: p.slot_at });
  const rows = arrange(posts, about, view);
  return (
    <>
      <h1 tabIndex={-1}>{wait ? `${wait} ${wait === 1 ? "needs" : "need"} your word` : `${posts.length} posted`}</h1>
      {posts.length === 0 ? (
        <p>Nothing is posted yet. Each post shows up here, with its numbers after 48 hours.</p>
      ) : (
        <>
          <Finder view={view} set={setView} all={posts.map(about)} found={rows.length} first={wait ? "Needs you first" : "Newest"} />
          <ul className="rr-posts">
            {rows.map((p) => (
              <PostCard key={p.id} post={p} posting={posting} here={known.has(p.key)} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** Everything about what goes out, for all reels together. `known`: the reels that are still on the site; `titleKey`: the one whose title is asked for. */
export function PostingPage({ data, posting, tab, known, titleKey }: P & { tab: PostingTab; known: Set<string>; titleKey?: string }) {
  useKeyboardInset();
  const wait = data.posts.filter(needsOwner).length;
  return (
    <main className="rr-home rr-posting">
      <Tabs
        label="Posting"
        current={tab}
        tabs={[
          { id: "schedule", href: "#/posting", label: "Schedule" },
          { id: "titles", href: "#/posting/titles", label: "Titles" },
          { id: "texts", href: "#/posting/texts", label: "Texts" },
          {
            id: "posted",
            href: "#/posting/posted",
            label: (
              <>
                Posted{" "}
                {wait > 0 && (
                  <b className="rr-new" data-state="changes">
                    {wait}
                    <span className="sr-only"> to look at</span>
                  </b>
                )}
              </>
            ),
          },
        ]}
      />
      <div className="rr-page" {...panelProps(tab)}>
        {tab === "schedule" && <Schedule data={data} posting={posting} />}
        {tab === "titles" && <Titles key={titleKey} data={data} posting={posting} at={titleKey} />}
        {tab === "texts" && <TextsTab data={data} posting={posting} />}
        {tab === "posted" && <Posted data={data} posting={posting} known={known} />}
      </div>
    </main>
  );
}
