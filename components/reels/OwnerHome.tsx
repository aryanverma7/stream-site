"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { friendsHash, reelHash, reelsApi, type Home, type HomeRow, type HomeTab, type Person, type Stage, type Waiting } from "@/lib/useReels";
import { Game, Glyph, STAGE_WORD, Tabs, day, langOf, panelProps, two } from "./Parts";

const STAGES = Object.keys(STAGE_WORD) as Stage[];
const SORTS = { newest: "Newest", average: "Best average" };
type Sort = keyof typeof SORTS;
const AT_ONCE = 3;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

type Item = { id: string; href: string; name: ReactNode; end: ReactNode };

/** One of the things that may need the owner: a big count and the reels behind it. */
function Queue({ title, tone, items }: { title: string; tone: string; items: Item[] }) {
  const [all, setAll] = useState(false);
  return (
    <section className="rr-queue" data-tone={tone}>
      <h2>
        <span className="rr-big">{items.length}</span>
        <span>{title}</span>
      </h2>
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

const waitingItem = (w: Waiting, game?: string): Item => ({
  id: w.key,
  href: reelHash(w.key),
  name: (
    <>
      <Game game={game} />
      <span lang={langOf(w.title)}>{w.title}</span>
    </>
  ),
  end: `V${w.version} / ${day(w.uploaded_at)}`,
});

function Todo({ home, posts }: { home: Home; posts?: boolean }) {
  const { waiting_review: waiting, approved_not_shown: approved, new_ratings: ratings } = home;
  const items = (list: Waiting[]) => list.map((w) => waitingItem(w, home.reels.find((r) => r.key === w.key)?.game));
  const main = waiting[0] ?? approved[0];
  const queues = [
    { title: "Waiting for my review", none: "Nothing to review.", tone: "testing", items: items(waiting) },
    { title: "Good to go, friends cannot see it yet", none: "Nothing held back.", tone: "approved", items: items(approved) },
    {
      title: "New votes from friends",
      none: "No new votes.",
      tone: "with_friends",
      items: ratings.map((v) => ({
        id: `${v.key} ${v.version} ${v.name}`,
        href: friendsHash(v.key, v.version),
        name: (
          <>
            <strong>{v.name}</strong> on <span lang={langOf(v.title)}>{v.title}</span>
          </>
        ),
        end: `${v.score}/10`,
      })),
    },
  ];
  const empty = queues.filter((q) => !q.items.length);
  return (
    <>
      <div className="rr-head">
        <h1 tabIndex={-1}>{waiting.length ? `${waiting.length} to review` : approved.length ? `${approved.length} to show` : ratings.length ? plural(ratings.length, "new vote") : "All clear"}</h1>
        {main && (
          <a className="rr-main" href={reelHash(main.key)}>
            {waiting.length ? "Review the next one" : "Show it to friends"}
            <Glyph name="arrow" />
          </a>
        )}
      </div>
      {posts && (
        <a className="rr-link rr-alone" href="#/posting/titles">
          Titles and schedule
        </a>
      )}
      {empty.length < queues.length && (
        <div className="rr-queues">
          {queues.filter((q) => q.items.length).map((q) => (
            <Queue key={q.tone} {...q} />
          ))}
        </div>
      )}
      {empty.length > 0 && <p className="rr-hint">{empty.length === queues.length ? "Nothing to review, show or read." : empty.map((q) => q.none).join(" ")}</p>}
    </>
  );
}

/** One reel, one link: where it stands and the numbers. Everything else is on the reel itself. */
function Row({ r, n }: { r: HomeRow; n: number }) {
  const f = r.friends;
  return (
    <li>
      <a className="rr-row" href={reelHash(r.key)} data-state={r.stage}>
        <span className="rr-row-stage">
          <b>{two(n)}</b>
          <Glyph name={r.stage} />
          {STAGE_WORD[r.stage]}
        </span>
        <span className="rr-row-title" title={r.title}>
          <Game game={r.game} />
          <span lang={langOf(r.title)}>{r.title}</span>
        </span>
        <span className="rr-row-open">{r.open_comments > 0 && plural(r.open_comments, "open comment")}</span>
        <span className="rr-row-nums">
          <span>
            Me <b>{r.my_score ?? "–"}</b>
          </span>
          {f ? (
            <>
              <span>
                Friends <b>{f.average?.toFixed(1) ?? "–"}</b>
              </span>
              <span>
                {f.rated} of {f.total} voted{f.version !== r.version && ` on V${f.version}`}
              </span>
            </>
          ) : (
            <span>Not shown yet</span>
          )}
        </span>
      </a>
    </li>
  );
}

function Reels({ reels }: { reels: HomeRow[] }) {
  const [filter, setFilter] = useState<Stage | "all">("all");
  const [sort, setSort] = useState<Sort>("newest");
  const count = (s: Stage | "all") => (s === "all" ? reels.length : reels.filter((r) => r.stage === s).length);
  const word = (s: Stage | "all") => (s === "all" ? "All" : STAGE_WORD[s]);
  const filters = ["all", ...STAGES] as const;
  const shown = count(filter) ? filter : "all";
  const rows = reels
    .map((r, i) => ({ r, n: i + 1 })) // the number stays the reel's own
    .filter(({ r }) => shown === "all" || r.stage === shown)
    .sort((a, b) => (sort === "average" ? (b.r.friends?.average ?? -1) - (a.r.friends?.average ?? -1) : 0) || b.r.uploaded_at - a.r.uploaded_at);
  return (
    <>
      <h1 tabIndex={-1}>{plural(reels.length, "reel")}</h1>
      {reels.length === 0 ? (
        <p>No reels yet. They show up here when the pipeline uploads one.</p>
      ) : (
        <>
          {/* the same two choices twice: pickers where it is narrow, a bar where there is room (the CSS shows one) */}
          <div className="rr-picks">
            <label>
              <span className="rr-k">Show</span>
              <select value={shown} onChange={(e) => setFilter(e.target.value as Stage | "all")}>
                {filters.map((s) => (
                  <option key={s} value={s} disabled={!count(s)}>
                    {word(s)} ({count(s)})
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="rr-k">Sort by</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                {Object.entries(SORTS).map(([s, name]) => (
                  <option key={s} value={s}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="rr-tools">
            <div role="group" aria-label="Show" className="rr-filter">
              {filters.map((s) => (
                <button key={s} type="button" data-state={s} aria-pressed={shown === s} disabled={!count(s)} onClick={() => setFilter(s)}>
                  {word(s)} <b>{count(s)}</b>
                </button>
              ))}
            </div>
            <div role="group" aria-label="Sort by" className="rr-filter">
              {Object.entries(SORTS).map(([s, name]) => (
                <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s as Sort)}>
                  {name}
                </button>
              ))}
            </div>
          </div>
          <ul className="rr-rows">
            {rows.map(({ r, n }) => (
              <Row key={r.key} r={r} n={n} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Friends({ people, reels }: { people: Person[]; reels: HomeRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <h1 tabIndex={-1}>{plural(people.length, "friend")}</h1>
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
            {people.map((p) => {
              const due = p.listed ? reels.filter((r) => r.stage !== "closed" && r.friends?.not_rated.includes(p.name)) : [];
              return (
                <Fragment key={p.name}>
                  <tr data-open={open === p.name || undefined}>
                    <th scope="row" className="rr-name">
                      {due.length ? (
                        <button type="button" aria-expanded={open === p.name} onClick={() => setOpen(open === p.name ? null : p.name)}>
                          <span aria-hidden className="rr-sign">
                            {open === p.name ? "−" : "+"}
                          </span>
                          {p.name}
                          <span className="sr-only">, still to rate</span>
                        </button>
                      ) : (
                        <>
                          {p.name} {!p.listed && <span className="rr-hint">(removed)</span>}
                        </>
                      )}
                    </th>
                    <td>{p.given}</td>
                    <td>{p.average?.toFixed(1) ?? "–"}</td>
                    <td data-due={p.to_rate > 0 || undefined}>{p.to_rate}</td>
                  </tr>
                  {open === p.name && (
                    <tr className="rr-due">
                      <td colSpan={4}>
                        <p className="rr-k">Not rated yet</p>
                        <ul>
                          {due.map((r) => (
                            <li key={r.key}>
                              <a href={friendsHash(r.key, r.friends?.version)} lang={langOf(r.title)}>
                                <span>{r.title}</span>
                                <Glyph name="arrow" />
                              </a>
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

/** The owner's first screen, one thing at a time: what needs them now, every reel, who votes. `posts`: the backend posts reels. */
export function OwnerHome({ home, tab, posts }: { home: Home; tab: HomeTab; posts?: boolean }) {
  const { waiting_review: waiting, approved_not_shown: approved, new_ratings: ratings, seen_up_to: seen, reels, people } = home;

  // Seen only once they were really on screen; the hub keeps listing them until the page is reloaded.
  const news = tab === "todo" && ratings.length > 0;
  useEffect(() => {
    if (news && seen !== null && document.visibilityState === "visible") void reelsApi("/home/seen", { up_to: seen }, "POST").catch(() => null);
  }, [news, seen, home]);

  return (
    <main className="rr-home">
      <Tabs
        label="Home"
        current={tab}
        tabs={[
          {
            id: "todo",
            href: "#/home",
            label: (
              <>
                To do ({waiting.length + approved.length}){" "}
                {ratings.length > 0 && (
                  <b className="rr-new">
                    {ratings.length}
                    <span className="sr-only"> {ratings.length === 1 ? "new vote" : "new votes"}</span>
                  </b>
                )}
              </>
            ),
          },
          { id: "reels", href: "#/home/reels", label: `Reels (${reels.length})` },
          { id: "friends", href: "#/home/friends", label: `Friends (${people.length})` },
        ]}
      />
      <div className="rr-page" {...panelProps(tab)}>
        {tab === "todo" && <Todo home={home} posts={posts} />}
        {tab === "friends" && <Friends people={people} reels={reels} />}
        {/* kept while hidden, so a filter is still set on the way back; last, so the first heading is the one on screen */}
        <div className="rr-panel-in" hidden={tab !== "reels"}>
          <Reels reels={reels} />
        </div>
      </div>
    </main>
  );
}
