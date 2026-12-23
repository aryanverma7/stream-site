"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BusyButton } from "@/components/BusyButton";
import { formatTime } from "@/lib/timecode";
import { draftId, hasSavedText, leftToRate, loginHref, nextReel, reelHash, useOnline, useReelRoute, useReels, type ReelRow, type ReelsHub } from "@/lib/useReels";
import { Overview } from "./Overview";
import { Glyph, Loader, Message, STATE_WORD, langOf, stateOf, two, type State } from "./Parts";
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

type Filter = "all" | ReelRow["status"];
const FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["to_do", "To rate"],
  ["new_version", "New version"],
  ["done", "Rated"],
];
const ORDER: State[] = ["to_do", "new_version", "done", "closed"];
const ACTION: Record<State, string> = { to_do: "Rate it", new_version: "Rate the new version", done: "See the ratings", closed: "Open it" };

function Card({ r, n, unsent }: { r: ReelRow; n: number; unsent: boolean }) {
  const state = stateOf(r);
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
        </dl>
        <div className="rr-card-go">
          {ACTION[state]}
          <Glyph name="arrow" />
        </div>
      </a>
    </li>
  );
}

function List({ reels, drafts, filter, setFilter }: { reels: ReelRow[]; drafts: ReelsHub["drafts"]; filter: Filter; setFilter: (f: Filter) => void }) {
  const next = nextReel(reels);
  const count = (f: Filter) => (f === "all" ? reels.length : reels.filter((r) => stateOf(r) === f).length);
  const useful = new Set(reels.map(stateOf)).size > 1; // all in one state: every filter would show the same
  const shown = useful && count(filter) ? filter : "all";
  const rows = reels
    .map((r, i) => ({ r, n: i + 1 })) // the number stays the reel's own, whatever is filtered
    .filter(({ r }) => shown === "all" || stateOf(r) === shown)
    .sort((a, b) => ORDER.indexOf(stateOf(a.r)) - ORDER.indexOf(stateOf(b.r)));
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
      {useful && (
        <div role="group" aria-label="Show" className="rr-filter">
          {FILTERS.map(([f, word]) => (
            <button key={f} type="button" aria-pressed={shown === f} disabled={!count(f)} onClick={() => setFilter(f)}>
              {word} <b>{count(f)}</b>
            </button>
          ))}
        </div>
      )}
      <ul className="rr-cards">
        {rows.map(({ r, n }) => (
          <Card key={r.key} r={r} n={n} unsent={!!drafts[draftId(r.key, r.version)]} />
        ))}
      </ul>
    </main>
  );
}

/** How many of the open reels are rated, as text and as a segmented bar. */
function Progress({ reels }: { reels: ReelRow[] }) {
  const open = reels.filter((r) => r.open);
  if (!open.length) return null;
  const done = open.length - leftToRate(open);
  const cells = Math.min(open.length, 40);
  return (
    <p className="rr-progress">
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

/** /reels: friends watch a reel, score it and say why; the owner also gets the overview. */
export function ReelsPage() {
  const route = useReelRoute();
  const openKey = route.view === "reel" ? route.key : null;
  const hub = useReels(openKey);
  const online = useOnline();
  const [filter, setFilter] = useState<Filter>("all");
  const { me, reels } = hub;
  const inside = me?.state === "reviewer" || me?.state === "admin";
  const next = reels && nextReel(reels);

  // No address of its own: land on the first reel not rated yet (Back skips this hop).
  useEffect(() => {
    if (inside && route.view === "next" && next) window.location.replace(reelHash(next.key));
  }, [inside, route.view, next]);

  // A new screen starts at its top with its heading focused, so a screen reader hears where it is.
  const place = `${me?.state ?? ""} ${route.view} ${openKey ?? ""}`;
  const was = useRef("");
  const root = useRef<HTMLDivElement>(null);
  const drawn = !!me && (!inside || (openKey ? !!hub.details[openKey] : !!reels));
  useEffect(() => {
    if (!drawn || was.current === place) return;
    const first = !was.current;
    was.current = place;
    if (first) return;
    window.scrollTo(0, 0);
    root.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  }, [drawn, place]);

  let body: ReactNode;
  const loader = <Loader label="Loading the reels" />;
  const cannotReach = (
    <Message title={online ? "No answer" : "You are offline"} tag="Not connected" tone="closed">
      <p className="rr-lead">{online ? "The site did not answer. It may be restarting." : "Connect to the internet and this page carries on by itself."}</p>
      <BusyButton className="rr-main" onClick={hub.refresh}>
        Try again
      </BusyButton>
    </Message>
  );
  const detail = openKey ? hub.details[openKey] : undefined;
  if (!me) body = hub.unreachable ? cannotReach : loader;
  else if (me.state === "signed_out") body = <SignedOut ended={false} />;
  else if (me.state === "not_listed") body = <NotListed username={me.username} refresh={hub.refresh} />;
  else if (hub.ended && !(detail && detail !== "gone")) body = <SignedOut ended />;
  else if (route.view === "overview" && me.state === "admin") body = <Overview />;
  else if (openKey) {
    if (detail === "gone")
      body = (
        <Message title="Reel not found" tag="Wrong link" tone="closed">
          <p className="rr-lead">This reel was taken down, or the link is wrong.</p>
          <a className="rr-main" href="#/">
            Go to the next reel
            <Glyph name="arrow" />
          </a>
        </Message>
      );
    else if (detail) body = <RateReel key={openKey} reel={detail} hub={hub} />;
    else body = hub.unreachable ? cannotReach : loader;
  } else if (!reels) body = hub.unreachable ? cannotReach : loader;
  else if (reels.length === 0)
    body = (
      <Message title="No reels yet" tag="Nothing to rate">
        <p className="rr-lead">There is nothing to rate right now. Come back when DualBladeX tells you a new one is up.</p>
        <BusyButton className="rr-main" onClick={hub.refresh}>
          Check again
        </BusyButton>
      </Message>
    );
  else if (route.view === "next")
    body = next ? (
      loader
    ) : (
      <Message title="All done" tag="Every reel rated" tone="done">
        <p className="rr-lead">You rated every reel. Thank you! New ones show up here when they are ready.</p>
        <a className="rr-main" href="#/list">
          See what others said
          <Glyph name="arrow" />
        </a>
      </Message>
    );
  else body = <List reels={reels} drafts={hub.drafts} filter={filter} setFilter={setFilter} />;

  return (
    <div className="rr" ref={root}>
      {inside && (
        <header className="rr-top">
          <a href="#/" className="rr-mark" aria-label="Reel ratings, next reel">
            <Glyph name="to_do" />
            Reel ratings
          </a>
          <p className="rr-who">
            <span className="rr-k">Signed in as</span>
            <strong className="rr-name">{me.username}</strong>
          </p>
          {reels && <Progress reels={reels} />}
          <nav aria-label="Reel ratings">
            {me.state === "admin" && (
              <a href="#/overview" aria-current={route.view === "overview" ? "page" : undefined}>
                Overview
              </a>
            )}
            <a href="#/list" aria-current={route.view === "list" ? "page" : undefined}>
              All reels
            </a>
            {!hub.ended && (
              <button type="button" className="rr-out" onClick={() => void signOut()}>
                Sign out
              </button>
            )}
          </nav>
        </header>
      )}
      {inside && !online && (
        <p role="status" className="rr-offline">
          You are offline. Keep writing, it is saved on this device.
        </p>
      )}
      {body}
      {/* the same two things, where a small screen has no room for them in the header */}
      {inside && !hub.ended && (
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
