"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { reelHash, reelsApi, type Home, type HomeRow, type ReelsHub, type Stage, type Waiting } from "@/lib/useReels";
import { VersionFeedback } from "./Overview";
import { Glyph, Rule, STAGE_WORD, day, langOf, two } from "./Parts";

const STAGES = Object.keys(STAGE_WORD) as Stage[];
const AT_ONCE = 3;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One of the three things that may need the owner: a big count and the reels behind it. */
function Queue({ title, none, tone, items }: { title: string; none: string; tone: string; items: { id: string; href: string; name: ReactNode; end: ReactNode }[] }) {
  const [all, setAll] = useState(false);
  return (
    <section className="rr-queue" data-tone={items.length ? tone : undefined}>
      <h2>
        <span className="rr-big">{items.length}</span>
        <span>{title}</span>
      </h2>
      {items.length === 0 && <p className="rr-hint">{none}</p>}
      <ul>
        {items.slice(0, all ? undefined : AT_ONCE).map((x) => (
          <li key={x.id}>
            <a href={x.href}>
              <span className="rr-text">{x.name}</span>
              <span className="rr-queue-end">{x.end}</span>
            </a>
          </li>
        ))}
      </ul>
      {!all && items.length > AT_ONCE && (
        <button type="button" className="rr-ghost" onClick={() => setAll(true)}>
          Show all {items.length}
        </button>
      )}
    </section>
  );
}

const waitingItem = (w: Waiting) => ({
  id: w.key,
  href: reelHash(w.key),
  name: <span lang={langOf(w.title)}>{w.title}</span>,
  end: `V${w.version} / ${day(w.uploaded_at)}`,
});

/** Who gave what, on the 1 to 10 scale: one block per vote, the average as a tick. The names say the same in words. */
function Votes({ r }: { r: HomeRow }) {
  const f = r.friends;
  if (!f) return <p className="rr-hint rr-votes">Friends have not seen it yet.</p>;
  return (
    <div className="rr-votes">
      <h4 className="rr-k">
        Friends{f.version !== r.version && ` on version ${f.version}`}: {f.rated} of {f.total} voted
      </h4>
      {f.votes.length > 0 && (
        <>
          <div aria-hidden className="rr-plot" style={f.average === null ? undefined : ({ "--avg": `${((f.average - 0.5) / 10) * 100}%` } as CSSProperties)}>
            {Array.from({ length: 10 }, (_, i) => (
              <span key={i}>
                {f.votes.filter((v) => v.score === i + 1).map((v) => (
                  <i key={v.name} />
                ))}
                <b>{i + 1}</b>
              </span>
            ))}
          </div>
          <ul className="rr-voters">
            {[...f.votes]
              .sort((a, b) => b.score - a.score)
              .map((v) => (
                <li key={v.name}>
                  <b>{v.score}</b> <span className="rr-name">{v.name}</span>
                </li>
              ))}
          </ul>
        </>
      )}
      {f.not_rated.length > 0 && <p className="rr-hint rr-text">Not yet: {f.not_rated.join(", ")}</p>}
    </div>
  );
}

/** Everything friends said about every version they have seen. */
function Feedback({ r, hub }: { r: HomeRow; hub: ReelsHub }) {
  const { loadReel } = hub;
  useEffect(() => {
    void Promise.resolve().then(() => loadReel(r.key));
  }, [loadReel, r.key]);
  const reel = hub.details[r.key];
  if (reel === "gone") return <p className="rr-hint">This reel was taken down.</p>;
  if (!reel) return <p role="status">{hub.unreachable ? "The site did not answer. Close this and open it again." : "Loading what they said"}</p>;
  const [latest, ...older] = reel.versions.filter((v) => v.released_at).map((v) => ({ ...v, ratings: [...(v.mine ? [v.mine] : []), ...(v.ratings ?? [])] }));
  if (!latest) return <p className="rr-hint">Friends have not seen any version yet, so there is no feedback.</p>;
  return (
    <>
      <h4 className="rr-k">Version {latest.version}</h4>
      <VersionFeedback v={latest} />
      {older.map((v) => (
        <details key={v.version} className="rr-details">
          <summary>
            Version {v.version}: {v.average === null ? "no average" : `average ${v.average.toFixed(1)}`}, {v.rated} rated
          </summary>
          <VersionFeedback v={v} />
        </details>
      ))}
    </>
  );
}

function Row({ r, n, hub }: { r: HomeRow; n: number; hub: ReelsHub }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rr-module rr-row" data-state={r.stage}>
      <p className="rr-strip">
        <b>{two(n)}</b>
        <Glyph name={r.stage} />
        {STAGE_WORD[r.stage]}
        <span className="rr-strip-end">
          V{r.version} / {day(r.uploaded_at)}
        </span>
      </p>
      <div className="rr-row-in">
        <div className="rr-row-what">
          <h3 className="rr-title" lang={langOf(r.title)}>
            <a href={reelHash(r.key)}>{r.title}</a>
          </h3>
          <p className="rr-k">{r.type}</p>
          {r.open_comments > 0 && <p className="rr-open">{plural(r.open_comments, "open comment")}</p>}
        </div>
        <dl className="rr-duo">
          <div>
            <dt>Me</dt>
            <dd data-empty={r.my_score === null || undefined}>{r.my_score ?? "–"}</dd>
          </div>
          <div>
            <dt>Friends</dt>
            <dd data-empty={r.friends?.average == null || undefined}>{r.friends?.average?.toFixed(1) ?? "–"}</dd>
          </div>
        </dl>
        <Votes r={r} />
      </div>
      <div className="rr-row-go">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} aria-label={`Feedback: ${r.title}`}>
          <Glyph name={open ? "cross" : "others"} />
          Feedback
        </button>
        <a href={reelHash(r.key)} aria-label={`Review: ${r.title}`}>
          Review
          <Glyph name="arrow" />
        </a>
      </div>
      {open && (
        <div className="rr-row-more">
          <Feedback r={r} hub={hub} />
        </div>
      )}
    </li>
  );
}

/** The owner's first screen: what needs them now, then every reel, then who votes. */
export function OwnerHome({ home, hub }: { home: Home; hub: ReelsHub }) {
  const [filter, setFilter] = useState<Stage | "all">("all");
  const [sort, setSort] = useState<"newest" | "average">("newest");
  const { waiting_review: waiting, approved_not_shown: approved, new_ratings: ratings, seen_up_to: seen, reels, people } = home;

  // Seen only once they were really on screen; the hub keeps listing them until the page is reloaded.
  const news = ratings.length > 0;
  useEffect(() => {
    if (news && seen !== null && document.visibilityState === "visible") void reelsApi("/home/seen", { up_to: seen }, "POST").catch(() => null);
  }, [news, seen, home]);

  const main = waiting[0] ?? approved[0];
  const count = (s: Stage | "all") => (s === "all" ? reels.length : reels.filter((r) => r.stage === s).length);
  const shown = count(filter) ? filter : "all";
  const rows = reels
    .map((r, i) => ({ r, n: i + 1 })) // the number stays the reel's own
    .filter(({ r }) => shown === "all" || r.stage === shown)
    .sort((a, b) => (sort === "average" ? (b.r.friends?.average ?? -1) - (a.r.friends?.average ?? -1) : 0) || b.r.uploaded_at - a.r.uploaded_at);

  return (
    <main className="rr-page rr-home">
      <div className="rr-head">
        <h1 tabIndex={-1}>{waiting.length ? `${waiting.length} to review` : approved.length ? `${approved.length} to show` : ratings.length ? plural(ratings.length, "new vote") : "All clear"}</h1>
        {main && (
          <a className="rr-main" href={reelHash(main.key)}>
            {waiting.length ? "Review the next one" : "Show it to friends"}
            <Glyph name="arrow" />
          </a>
        )}
      </div>
      <div className="rr-queues">
        <Queue title="Waiting for my review" none="Nothing to review." tone="testing" items={waiting.map(waitingItem)} />
        <Queue title="Good to go, friends cannot see it yet" none="Nothing held back." tone="approved" items={approved.map(waitingItem)} />
        <Queue
          title="New votes from friends"
          none="No new votes since your last visit."
          tone="with_friends"
          items={ratings.map((v) => ({
            id: `${v.key} ${v.version} ${v.name}`,
            href: reelHash(v.key, v.version),
            name: (
              <>
                <strong>{v.name}</strong> on <span lang={langOf(v.title)}>{v.title}</span>
              </>
            ),
            end: `${v.score}/10`,
          }))}
        />
      </div>

      <Rule title="Every reel" label={`Reels // ${two(reels.length)}`} />
      {reels.length === 0 ? (
        <p>No reels yet. They show up here when the pipeline uploads one.</p>
      ) : (
        <>
          <div className="rr-tools">
            <div role="group" aria-label="Show" className="rr-filter">
              {(["all", ...STAGES] as const).map((s) => (
                <button key={s} type="button" data-state={s} aria-pressed={shown === s} disabled={!count(s)} onClick={() => setFilter(s)}>
                  {s === "all" ? "All" : STAGE_WORD[s]} <b>{count(s)}</b>
                </button>
              ))}
            </div>
            <div role="group" aria-label="Sort by" className="rr-filter">
              {(["newest", "average"] as const).map((s) => (
                <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)}>
                  {s === "newest" ? "Newest" : "Best average"}
                </button>
              ))}
            </div>
          </div>
          <ul className="rr-rows">
            {rows.map(({ r, n }) => (
              <Row key={r.key} r={r} n={n} hub={hub} />
            ))}
          </ul>
        </>
      )}

      <Rule title="By person" label={`People // ${two(people.length)}`} />
      {people.length === 0 ? (
        <p>Nobody is on the list yet. Add people in Settings, under Reel ratings.</p>
      ) : (
        <table className="rr-people">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Votes given</th>
              <th scope="col">Average given</th>
              <th scope="col">Still to rate</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.name}>
                <th scope="row" className="rr-name">
                  {p.name} {!p.listed && <span className="rr-hint">(removed)</span>}
                </th>
                <td>{p.given}</td>
                <td>{p.average?.toFixed(1) ?? "–"}</td>
                <td data-due={p.to_rate > 0 || undefined}>{p.to_rate}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
