"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BusyButton } from "@/components/BusyButton";
import { Kept, arrange, useView, type About, type View } from "@/lib/reelFinder";
import { formatTime } from "@/lib/timecode";
import { draftId, hasSavedText, leftToRate, loginHref, nextReel, reelHash, useOnline, useReelRoute, useReels, type ReelRow, type ReelsHub } from "@/lib/useReels";
import { PLATFORM_IDS, needsOwner, useReelPosting } from "@/lib/useReelPosting";
import { unsentId, useReelOwner, type ReelOwner, type Unsent } from "@/lib/useReelOwner";
import { CompareReel } from "./CompareReel";
import { Finder, shownOf, type Choice } from "./Finder";
import { Overview } from "./Overview";
import { OwnerHome } from "./OwnerHome";
import { OwnerReel } from "./OwnerReel";
import { Game, Glyph, Loader, Message, STATE_WORD, Waiting, day, langOf, stateOf, two, type State } from "./Parts";
import { PostingPage } from "./PostingPage";
import { HOME, POSTING, REELS, ReelWaiting } from "./Placeholders";
import { RateReel } from "./RateReel";
import "./reels.css";

async function signOut() {
  await fetch("/auth/logout", { method: "POST" }).catch(() => null);
  window.location.reload(); // signed out now, so this is the sign-in screen
}

function SignedOut({ ended }: { ended: boolean }) {
  return (
    <Message title="Rate the reels" tag="Watch, score, say why">
      <p className="rr-lead">{ended ? "You were signed out. Sign in again to carry on." : "DualBladeX wants your honest opinion on short videos before they are posted."}</p>
      {hasSavedText() && <p className="rr-hint">What you wrote is still saved on this device.</p>}
      {!ended && (
        <ol className="rr-steps">
          <li>
            <Glyph name="watch" />
            Watch a short reel
          </li>
          <li>
            <Glyph name="gauge" />
            Score it and say why
          </li>
          <li>
            <Glyph name="others" />
            See what the others said
          </li>
        </ol>
      )}
      <a className="rr-main" href={loginHref()}>
        Sign in with GitHub
        <Glyph name="arrow" />
      </a>
      <p className="rr-hint">
        No GitHub account?{" "}
        <a className="rr-link" href="https://github.com/signup" target="_blank" rel="noreferrer">
          Make one for free
        </a>
        , then come back here.
      </p>
    </Message>
  );
}

function NotListed({ username, refresh }: { username: string | null; refresh: () => Promise<void> }) {
  return (
    <Message title="Almost there" tag="Not on the list yet">
      <p className="rr-lead">
        You are signed in as <strong className="rr-name">{username}</strong>, but that name is not on the list yet.
      </p>
      <p>Send DualBladeX that name and ask DualBladeX to add you.</p>
      <BusyButton className="rr-main" onClick={refresh}>
        Check again
      </BusyButton>
      {/* no session here to sign out of: the backend makes GitHub ask which account */}
      <a className="rr-ghost" href={`${loginHref()}&switch=1`}>
        Use a different account
      </a>
    </Message>
  );
}

const FILTERS = ["to_do", "new_version", "done"] as const;
const ORDER: State[] = ["to_do", "new_version", "done", "closed"];
const ACTION: Record<State, string> = { to_do: "Rate it", new_version: "Rate the new version", done: "See the ratings", closed: "Open it" };

/** Ratings are blind: what the others gave is neither shown nor sorted by before the caller has rated this version. */
const averageOf = (r: ReelRow) => (r.status === "done" ? r.average : null);
const about = (r: ReelRow): About => ({ name: r.title, game: r.game, at: r.released_at, length: r.duration_s, average: averageOf(r), mine: r.my_score });

function Card({ r, n, unsent }: { r: ReelRow; n: number; unsent: boolean }) {
  const state = stateOf(r);
  const average = averageOf(r);
  return (
    <li>
      <a href={reelHash(r.key)} className="rr-module rr-card" data-state={state}>
        <div className="rr-strip">
          <b>{two(n)}</b>
          <Glyph name={state} />
          {STATE_WORD[state]}
          {unsent && <span className="rr-strip-end">Not sent</span>}
        </div>
        <div className="rr-card-in">
          <Game game={r.game} />
          <h2 className="rr-title" lang={langOf(r.title)}>
            {r.title}
          </h2>
          {r.my_score !== null && (
            <p className="rr-mine">
              <span className="sr-only">Your score: </span>
              <span className="rr-big">{r.my_score}</span>
              <span className="rr-k">/10</span>
            </p>
          )}
          {state === "new_version" && r.what_changed && <p className="rr-hint rr-text">Changed: {r.what_changed}</p>}
        </div>
        <dl className="rr-specs">
          <div>
            <dt>Type</dt>
            <dd>{r.type}</dd>
          </div>
          <div>
            <dt>Length</dt>
            <dd>{formatTime(r.duration_s)}</dd>
          </div>
          <div>
            <dt>Version</dt>
            <dd>{r.version}</dd>
          </div>
          <div>
            <dt>Rated by</dt>
            <dd>
              {r.rated} of {r.total}
            </dd>
          </div>
          {!!r.released_at && (
            <div>
              <dt>Added</dt>
              <dd>{day(r.released_at)}</dd>
            </div>
          )}
          {average !== null && (
            <div>
              <dt>Average</dt>
              <dd>{average.toFixed(1)}</dd>
            </div>
          )}
        </dl>
        <div className="rr-card-go">
          {ACTION[state]}
          <Glyph name="arrow" />
        </div>
      </a>
    </li>
  );
}

function List({ reels, drafts }: { reels: ReelRow[]; drafts: ReelsHub["drafts"] }) {
  const [kept, setView] = useView("list");
  const next = nextReel(reels);
  const useful = new Set(reels.map(stateOf)).size > 1; // all in one state: every filter would show the same
  const show: Choice[] = useful ? [{ id: "all", word: "All", n: reels.length }, ...FILTERS.map((f) => ({ id: f, word: STATE_WORD[f], n: reels.filter((r) => stateOf(r) === f).length }))] : [];
  const view: View = { ...kept, show: shownOf(show, kept.show) };
  const inLine = reels
    .map((r, i) => ({ r, n: i + 1 })) // the number stays the reel's own, whatever is filtered
    .sort((a, b) => ORDER.indexOf(stateOf(a.r)) - ORDER.indexOf(stateOf(b.r)));
  const rows = arrange(inLine, ({ r }) => about(r), view).filter(({ r }) => view.show === "all" || stateOf(r) === view.show);
  return (
    <main className="rr-page">
      <div className="rr-head">
        <h1 tabIndex={-1}>All reels</h1>
        {next && (
          <a className="rr-main" href={reelHash(next.key)}>
            Rate the next reel
            <Glyph name="arrow" />
          </a>
        )}
      </div>
      <Finder view={view} set={setView} all={reels.map(about)} found={rows.length} first="To rate first" show={show} />
      <ul className="rr-cards">
        {rows.map(({ r, n }) => (
          <Card key={r.key} r={r} n={n} unsent={!!drafts[draftId(r.key, r.version)]} />
        ))}
      </ul>
    </main>
  );
}

/** How many of the open reels are rated, as text and as a segmented bar. `waiting`: only its place, so the page under it does not move. */
function Progress({ reels, waiting }: { reels: ReelRow[]; waiting: boolean }) {
  const open = reels.filter((r) => r.open);
  if (!open.length) return null;
  const done = open.length - leftToRate(open);
  const cells = Math.min(open.length, 40);
  return (
    <p className={waiting ? "rr-progress rr-bones" : "rr-progress"} aria-hidden={waiting || undefined}>
      <span>
        {done} / {open.length} rated
      </span>
      <span aria-hidden className="rr-seg">
        {Array.from({ length: cells }, (_, i) => (
          <i key={i} data-on={i < Math.floor((done / open.length) * cells) || undefined} />
        ))}
      </span>
    </p>
  );
}

/** What the owner wrote that did not go out, where its reel is not on screen: a link to the reel, or (`gone`) a way to throw it away. */
function NotSent({ items, titles, gone, drop }: { items: Unsent[]; titles?: Map<string, string>; gone?: boolean; drop: ReelOwner["drop"] }) {
  return (
    <ul className="rr-comments" aria-label="Not sent yet">
      {items.map((u) => {
        const words = u.kind === "score" ? `Score ${u.score}` : u.text;
        const title = titles?.get(u.key);
        return (
          <li key={unsentId(u)} className="rr-comment" data-unsent>
            {title && (
              <p className="rr-hint" lang={langOf(title)}>
                {title}
              </p>
            )}
            <p className="rr-text" lang={langOf(words)}>
              {words}
            </p>
            <p className="rr-hint">{gone ? "Not sent, and the reel is gone." : u.error ? `Not saved. ${u.error}` : "Not sent yet."}</p>
            <div className="rr-comment-do">
              {gone ? (
                <button type="button" className="rr-ghost" onClick={() => drop(u)}>
                  Throw it away
                </button>
              ) : (
                <a className="rr-ghost" href={reelHash(u.key, u.version)}>
                  Open the reel
                </a>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** /reels: friends watch a reel, score it and say why; the owner reviews every version and decides what they see. */
export function ReelsPage() {
  const route = useReelRoute();
  const openKey = route.view === "reel" ? route.key : null;
  const hub = useReels(openKey);
  const online = useOnline();
  const kept = useState<Record<string, View>>({});
  const { me, reels } = hub;
  const inside = me?.state === "reviewer" || me?.state === "admin";
  // An older backend has no home for the owner: then everything is as it was before there was one.
  const ownerHome = me?.state === "admin" && hub.home !== "old" ? hub.home : null;
  const isOwner = me?.state === "admin" && hub.home !== "old";
  const owner = useReelOwner(hub, isOwner);
  const next = !isOwner && reels && nextReel(reels);
  const landing = route.view === "next" || route.view === "home" || route.view === "posting";
  const posts = useReelPosting(hub, isOwner, route.view === "posting" || (route.view === "reel" && route.posting) ? `posting ${openKey ?? ""}` : "");
  const unstored = owner.unstored || posts.unstored;
  const posting = posts.data === "old" ? null : posts.data; // a backend that does not post: nothing on the page speaks of it
  const onPosting = route.view === "posting" && posts.data !== "old";
  const postsWait = posting?.posts.filter(needsOwner).length ?? 0;

  // No address of its own: land on the first reel not rated yet (Back skips this hop). The owner lands on Home.
  useEffect(() => {
    if (inside && landing && next) window.location.replace(reelHash(next.key));
  }, [inside, landing, next]);

  // A new screen starts at its top with its heading focused, so a screen reader hears where it is. In the same step as it is
  // drawn: a moment later it could take the focus from somebody who has already moved on.
  const versus = route.view === "reel" ? (route.vs ?? "") : "";
  const place = `${me?.state ?? ""} ${isOwner && !openKey ? (onPosting ? "posting" : "home") : route.view} ${openKey ?? ""} ${versus && "compare"}`;
  const was = useRef("");
  const root = useRef<HTMLDivElement>(null);
  /** The last click was on a tab: the Compare tab is a screen of its own, and the focus stays on the tabs there too. */
  const tabbed = useRef(false);
  const drawn = !!me && (!inside || (openKey ? !!hub.details[openKey] : !!reels || (onPosting && isOwner ? !!posting : !!ownerHome)));
  useLayoutEffect(() => {
    if (was.current === place) return;
    if (!drawn) {
      if (was.current) window.scrollTo(0, 0); // the placeholder starts at its top too
      return;
    }
    const first = !was.current;
    was.current = place;
    const byTab = tabbed.current;
    tabbed.current = false;
    if (first) return;
    window.scrollTo(0, 0);
    const target = (byTab && root.current?.querySelector<HTMLElement>("[role=tab][aria-selected=true]")) || root.current?.querySelector<HTMLElement>("h1");
    target?.focus({ preventScroll: true });
  }, [drawn, place]);

  // not what is only just on its way, nor a comment with nothing in it
  const left = Object.values(owner.unsent).filter((u) => (!u.queued || u.tried) && (u.kind === "score" || u.text.trim()));
  const leftHere = left.filter((u) => u.key === openKey);

  /** Null while it is not known which screen this is: until then the loader stands over everything. */
  let body: ReactNode;
  const reelWaiting = (key: string) => {
    const rows = ownerHome?.reels ?? reels ?? [];
    const i = rows.findIndex((r) => r.key === key);
    const view = !isOwner ? "rate" : versus ? "compare" : route.view === "reel" && route.friends ? "friends" : route.view === "reel" && route.posting ? "posting" : "review";
    return <ReelWaiting row={rows[i]} n={i + 1} view={view} />;
  };
  const cannotReach = (
    <Message title={online ? "No answer" : "You are offline"} tag="Not connected" tone="closed">
      <p className="rr-lead">{online ? "The site did not answer. It may be restarting." : "Connect to the internet and this page carries on by itself."}</p>
      <BusyButton className="rr-main" onClick={() => Promise.all([hub.refresh(), onPosting && posts.load()])}>
        Try again
      </BusyButton>
    </Message>
  );
  const detail = openKey ? hub.details[openKey] : undefined;
  if (!me) body = hub.unreachable ? cannotReach : null;
  else if (me.state === "signed_out") body = <SignedOut ended={false} />;
  else if (me.state === "not_listed") body = <NotListed username={me.username} refresh={hub.refresh} />;
  else if (hub.ended && !(detail && detail !== "gone")) body = <SignedOut ended />;
  else if (isOwner && onPosting) {
    if (posting && ownerHome) body = <PostingPage data={posting} posting={posts} tab={route.tab} titleKey={route.key} known={new Set(ownerHome.reels.map((r) => r.key))} />;
    else if (posts.failed || hub.unreachable)
      body = cannotReach;
    else
      body = (
        <Waiting label="Loading the schedule">
          <PostingPage data={POSTING} posting={{ ...posts, data: POSTING, stats: [], statsFailed: false, loadStats: async () => {} }} tab={route.tab} known={new Set()} />
        </Waiting>
      );
  } else if (isOwner && !openKey) {
    const tab = route.view === "home" ? route.tab : "todo";
    const titles = new Map((posting?.posts ?? []).map((p) => [p.key, PLATFORM_IDS.map((x) => p.platforms[x]?.title ?? "").join(" ")]));
    for (const r of posting?.reels ?? []) titles.set(r.key, r.title);
    if (ownerHome) body = <OwnerHome home={ownerHome} tab={tab} posts={!!posting} titles={titles} />;
    else if (hub.unreachable) body = cannotReach;
    else
      body = (
        <Waiting label="Loading the reels">
          <OwnerHome home={HOME} tab={tab} />
        </Waiting>
      );
  } else if (route.view === "overview" && me.state === "admin") body = <Overview />;
  else if (openKey) {
    if (detail === "gone")
      body = (
        <Message title="Reel not found" tag="Wrong link" tone="closed">
          <p className="rr-lead">This reel was taken down, or the link is wrong.</p>
          {isOwner && leftHere.length > 0 && <NotSent items={leftHere} gone drop={owner.drop} />}
          <a className="rr-main" href="#/">
            {isOwner ? "Go to home" : "Go to the next reel"}
            <Glyph name="arrow" />
          </a>
        </Message>
      );
    else if (detail && me.state === "admin" && detail.versions[0].released_at !== undefined) {
      const { version, vs, friends, posting: wantsPosting } = route as { version?: number; vs?: number; friends?: true; posting?: true };
      const word = posting ? (posting.reels.some((r) => r.key === openKey) ? "Posting" : "Stats") : wantsPosting && posts.data === null ? "Posting" : undefined;
      const [left, right] = [version, vs].map((n) => detail.versions.find((v) => v.version === n));
      body =
        left && right && left !== right ? (
          <CompareReel key={openKey} reel={detail} left={left} right={right} postingWord={word} />
        ) : (
          <OwnerReel key={openKey} reel={detail} hub={hub} owner={owner} posting={posts} postingWord={word} version={version} tab={friends ? "friends" : wantsPosting && word ? "posting" : "review"} />
        );
    } else if (detail) body = <RateReel key={openKey} reel={detail} hub={hub} />;
    else body = hub.unreachable ? cannotReach : reelWaiting(openKey);
  } else if (!reels) {
    if (hub.unreachable) body = cannotReach;
    else if (!landing)
      body = (
        <Waiting label="Loading the reels">
          <List reels={REELS} drafts={{}} />
        </Waiting>
      );
  } else if (reels.length === 0)
    body = (
      <Message title="No reels yet" tag="Nothing to rate">
        <p className="rr-lead">There is nothing to rate right now. Come back when DualBladeX tells you a new one is up.</p>
        <BusyButton className="rr-main" onClick={hub.refresh}>
          Check again
        </BusyButton>
      </Message>
    );
  else if (landing)
    body = next ? (
      reelWaiting(next.key)
    ) : (
      <Message title="All done" tag="Every reel rated" tone="done">
        <p className="rr-lead">You rated every reel. Thank you! New ones show up here when they are ready.</p>
        <a className="rr-main" href="#/list">
          See what others said
          <Glyph name="arrow" />
        </a>
      </Message>
    );
  else body = <List reels={reels} drafts={hub.drafts} />;

  return (
    <div
      className="rr"
      ref={root}
      onClickCapture={(e) => {
        tabbed.current = !!(e.target as Element).closest("[role=tab]");
      }}
    >
      <Loader label="Loading the reels" on={!body} />
      {inside && body && (
        <header className="rr-top">
          <a href="#/" className="rr-mark" aria-label={isOwner ? "Reel ratings, home" : "Reel ratings, next reel"}>
            <Glyph name="to_do" />
            Reel ratings
          </a>
          <p className="rr-who">
            <span className="rr-k">Signed in as</span>
            <strong className="rr-name">{me.username}</strong>
          </p>
          {!isOwner && (reels || (!hub.unreachable && !hub.ended)) && <Progress reels={reels ?? REELS} waiting={!reels} />}
          <nav aria-label="Reel ratings">
            {isOwner && (
              <a href="#/home" aria-current={openKey || onPosting ? undefined : "page"}>
                Home
              </a>
            )}
            {isOwner && posting && (
              <a href="#/posting" aria-current={onPosting ? "page" : undefined}>
                Posting
                {postsWait > 0 && (
                  <b className="rr-new" data-state="changes">
                    {postsWait}
                    <span className="sr-only"> to look at</span>
                  </b>
                )}
              </a>
            )}
            {!isOwner && me.state === "admin" && (
              <a href="#/overview" aria-current={route.view === "overview" ? "page" : undefined}>
                Overview
              </a>
            )}
            {!isOwner && (
              <a href="#/list" aria-current={route.view === "list" ? "page" : undefined}>
                All reels
              </a>
            )}
            {!hub.ended && (
              <button type="button" className="rr-out" onClick={() => void signOut()}>
                Sign out
              </button>
            )}
          </nav>
        </header>
      )}
      {inside && (!online || unstored) && (
        <p role="status" className="rr-offline">
          {unstored ? "This device has no room to keep what you wrote. Do not close this page until it is sent." : "You are offline. Keep writing, it is saved on this device."}
        </p>
      )}
      {ownerHome && !openKey && !hub.ended && left.length > 0 && (
        <section className="rr-page" style={{ paddingBottom: "1.5rem" }} aria-label="Not sent yet">
          <NotSent items={left} titles={new Map(ownerHome.reels.map((r) => [r.key, r.title]))} drop={owner.drop} />
        </section>
      )}
      <Kept.Provider value={kept}>{body}</Kept.Provider>
      {/* the same two things, where a small screen has no room for them in the header */}
      {inside && body && !hub.ended && (
        <footer className="rr-foot">
          <p>
            <span className="rr-k">Signed in as</span>
            <strong className="rr-name">{me.username}</strong>
          </p>
          <button type="button" className="rr-ghost" onClick={() => void signOut()}>
            Sign out
          </button>
        </footer>
      )}
    </div>
  );
}
