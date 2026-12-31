import type { CSSProperties } from "react";
import type { Posting } from "@/lib/useReelPosting";
import type { Home, HomeRow, Rating, ReelRow, Stage } from "@/lib/useReels";
import { Game, Glyph, Rule, STAGE_WORD, STATE_WORD, Tabs, Waiting, langOf, stateOf, two } from "./Parts";
import { Sheet } from "./Ratings";
import { Scores } from "./RateReel";

/** Stand-in data for <Waiting>: nobody ever reads it, it only gives the bars their lengths. */
export const TITLE = "A reel with a name";
export const RATINGS: Rating[] = [8, 6, 7].map((score, i) => ({ name: `Friend ${i}`, owner: false, score, reason: "What they thought of this reel", would_share: true, notes: [], updated_at: 0 }));
export const REELS: ReelRow[] = Array.from({ length: 6 }, (_, i) => ({
  key: `${i}`,
  title: TITLE,
  type: "clutch",
  game: "valorant",
  open: true,
  version: 1,
  duration_s: 30,
  what_changed: "",
  rated: 2,
  total: 5,
  average: null,
  my_score: null,
  status: i < 5 ? "to_do" : "done",
  released_at: 1,
}));
const FRIENDS = Array.from({ length: 5 }, (_, i) => `Friend ${i}`);
const homeRow =(i: number): HomeRow => ({
  key: `${i}`,
  title: TITLE,
  type: "clutch",
  game: "valorant",
  version: 1,
  uploaded_at: 0,
  stage: "testing",
  my_score: 7,
  open_comments: 0,
  friends: { version: 1, average: 7, rated: 2, total: 5, votes: [], not_rated: FRIENDS },
});
const listed = (i: number) => ({ key: `${i}`, title: TITLE, version: 1, uploaded_at: 0 });
/** `seen_up_to` stays null: OwnerHome must not mark anything as seen from here. */
export const HOME: Home = {
  waiting_review: [0, 1, 2].map(listed),
  approved_not_shown: [listed(3)],
  new_ratings: [4, 5].map((i) => ({ ...listed(i), name: "Friend", score: 7, updated_at: 0 })),
  seen_up_to: null,
  reels: Array.from({ length: 8 }, (_, i) => homeRow(i)),
  people: FRIENDS.map((name) => ({ name, listed: true, given: 3, average: 7, to_rate: 8 })),
};

export const POSTING: Posting = {
  enabled: true,
  connected: true,
  left: 8,
  titled: 6,
  accounts: { youtube: { connected: true, name: "A channel", ok: null, checked_at: null }, instagram: { connected: true, name: "An account", ok: null, checked_at: null } },
  schedule: Array.from({ length: 6 }, (_, i) => ({ at: 1e9 + (i >> 1) * 86400 + (i % 2) * 28800, key: `${i}`, title: TITLE, game: "valorant", youtube_title: null })),
  texts: { description: "", hashtags: { valorant: [], deadlock: [] }, default_hashtags: [] },
  reels: Array.from({ length: 6 }, (_, i) => ({ key: `${i}`, name: TITLE, title: "", own_title: "", suggested_title: "", game: "valorant", version: 1, duration_s: 30, ai_made: false, held: false, cover: null, file: null, good_to_go: true, missing: ["title" as const], ready: false })),
  posts: [],
};

const TABS = { review: "My review", friends: "Friends (2/5)", posting: "Posting", compare: "Compare" };
type View = "rate" | keyof typeof TABS;

const ratings = (title: string) => (
  <section className="rr-stack">
    <Rule title={title} label="Votes // 03" />
    <Sheet ratings={RATINGS} average={7} rated={3} total={5} duration={30} />
  </section>
);
const playbar = (
  <div className="rr-playbar">
    <Glyph name="play" />
    <span>Play</span>
    <span className="rr-strip-end">0:00 / 0:30</span>
  </div>
);
const timeline = <div className="rr-timeline" style={{ "--at": "0%" } as CSSProperties} />;
const score = (label: string) => (
  <div className="rr-field">
    <p className="rr-label">
      <span>{label}</span>
    </p>
    <Scores score={null} onPick={() => {}} />
  </div>
);

/** What the list already told about the reel is shown as it is; without that, bars. */
function Head({ row, n }: { row?: ReelRow | HomeRow; n: number }) {
  const state = !row ? "to_do" : "stage" in row ? row.stage : stateOf(row);
  const title = row?.title ?? TITLE;
  const changed = row && "what_changed" in row && row.what_changed;
  return (
    <div className={row ? "rr-reel-head rr-known" : "rr-reel-head"} data-state={state}>
      <p className="rr-strip">
        <b>{two(n)}</b>
        <Glyph name={state} />
        <span>{{ ...STAGE_WORD, ...STATE_WORD }[state as Stage]}</span>
        <span className="rr-strip-end">
          <span className="rr-type">{row?.type ?? "clutch"}</span>
        </span>
      </p>
      <Game game={row ? row.game : "valorant"} />
      <p className="rr-title" data-long={title.length > 60 || undefined} lang={langOf(title)}>
        {title}
      </p>
      {changed && (
        <details className="rr-changed">
          <summary>
            <span>
              <strong>What changed: </strong>
              {changed}
            </span>
          </summary>
        </details>
      )}
    </div>
  );
}

function Rate({ row, n }: { row?: ReelRow; n: number }) {
  return (
    <main className="rr-reel">
      <Head row={row} n={n} />
      <div className="rr-stage">
        <div className="rr-player">
          <div className="rr-frame" />
          {playbar}
          {timeline}
        </div>
      </div>
      <div className="rr-side">
        {row?.status === "done" ? (
          <>
            <section className="rr-sent">
              <div>
                <h2 className="rr-title">You rated it</h2>
                <div className="rr-ghost">Change my rating</div>
              </div>
              <p>
                <span className="rr-big">7</span>
                <span className="rr-k">/10</span>
              </p>
            </section>
            {ratings("What everyone said")}
          </>
        ) : (
          <div className="rr-form">
            {score("Your score")}
            <div className="rr-field">
              <p className="rr-label">
                <span>Why this score?</span>
              </p>
              <textarea className="rr-input" rows={3} />
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

function Review({ row, n, view }: { row?: HomeRow; n: number; view: keyof typeof TABS }) {
  const tabs = <Tabs label="This reel" current={view} tabs={Object.entries(TABS).filter(([id]) => id !== "posting" || view === id).map(([id, label]) => ({ id, href: "#/", label }))} />;
  if (view === "compare")
    return (
      <main>
        {tabs}
        <div className="rr-page rr-compare">
          <div className="rr-head">
            <p className="rr-k">{row?.title ?? TITLE}</p>
            <h1>V1 next to V2</h1>
          </div>
          <div className="rr-bench" style={{ "--ar": 0.8 } as CSSProperties}>
            <div className="rr-pair">
              {[1, 2].map((v) => (
                <figure key={v}>
                  <select>
                    <option>Version {v}</option>
                  </select>
                  <div className="rr-frame" />
                  <p className="rr-pane-end">
                    <span>With friends</span>
                  </p>
                </figure>
              ))}
            </div>
            {timeline}
            <div className="rr-actions">
              <div className="rr-main">
                <span>Play both</span>
              </div>
              <div className="rr-ghost">Sound: V2</div>
            </div>
          </div>
        </div>
      </main>
    );
  return (
    <main className="rr-reel rr-own">
      <div className="rr-left">
        <Head row={row} n={n} />
        <div className="rr-stage">
          <div className="rr-player">
            <div className="rr-frame" />
            {row?.stage === "closed" ? (
              playbar
            ) : (
              <div className="rr-controls">
                {playbar}
                <div className="rr-playbar rr-say">Comment at 0:00</div>
              </div>
            )}
            {timeline}
          </div>
        </div>
        <div className="rr-versions">
          <p className="rr-k">
            <span>Version 1</span>
          </p>
        </div>
      </div>
      <div className="rr-work">
        {tabs}
        <div className="rr-side">
          {view === "friends" ? (
            ratings("About version 1")
          ) : (
            <>
              {score("My score")}
              <section className="rr-stack">
                <Rule title="My comments" label="Open // 02" />
                <ul className="rr-comments">
                  {[0, 1].map((i) => (
                    <li key={i} className="rr-comment">
                      <p className="rr-comment-at">
                        <span className="rr-k">Whole reel</span>
                      </p>
                      <p>
                        <span>What should change here</span>
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

/** One reel on its way, in the layout it will have. `row` is its line in the list, once that is known, and `n` its number there. */
export function ReelWaiting({ row, n, view }: { row?: ReelRow | HomeRow; n: number; view: View }) {
  return <Waiting label="Loading the reel">{view === "rate" ? <Rate row={row as ReelRow | undefined} n={n} /> : <Review row={row as HomeRow | undefined} n={n} view={view} />}</Waiting>;
}
