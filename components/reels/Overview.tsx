"use client";

import { useCallback, useEffect, useState } from "react";
import { BusyButton } from "@/components/BusyButton";
import { arrange, useView, type About } from "@/lib/reelFinder";
import { formatTime } from "@/lib/timecode";
import { reelHash, reelsApi, type Rating } from "@/lib/useReels";
import { Finder } from "./Finder";
import { Glyph, Rule, Waiting, langOf, two, type State } from "./Parts";
import { RATINGS, TITLE } from "./Placeholders";
import { Sheet } from "./Ratings";

type OverviewVersion = { version: number; duration_s: number; uploaded_at?: number; what_changed: string; rated: number; total: number; average: number | null; ratings: Rating[] };
type OverviewReel = { key: string; title: string; type: string; game?: string; open: boolean; not_rated: string[]; versions: OverviewVersion[] };

/** What the bars are drawn from while the real ones load. */
const STAND_IN: OverviewReel[] = ["a", "b"].map((key) => ({
  key,
  title: TITLE,
  type: "clutch",
  game: "valorant",
  open: true,
  not_rated: ["Somebody"],
  versions: [{ version: 1, duration_s: 30, what_changed: "", rated: 3, total: 5, average: 7, ratings: RATINGS }],
}));

function VersionFeedback({ v }: { v: OverviewVersion }) {
  if (v.ratings.length === 0) return <p className="rr-hint">Nobody has rated this version yet.</p>;
  return <Sheet ratings={[...v.ratings].sort((a, b) => a.score - b.score)} average={v.average} rated={v.rated} total={v.total} duration={v.duration_s} />;
}

/** The owner's view on a backend without the testing stage (OwnerHome replaces it): every reel with its average, who said what (lowest score first), notes by time, who is missing. */
export function Overview() {
  const [reels, setReels] = useState<OverviewReel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      // the versions array is newest first on every other route; sort so this page never depends on it
      const got = (await reelsApi<{ reels: OverviewReel[] }>("/overview")).reels;
      setReels(got.map((r) => ({ ...r, versions: [...r.versions].sort((a, b) => b.version - a.version) })));
      setError(null);
    } catch (e) {
      setError((e as { status?: number }).status ? (e as Error).message : "The site did not answer.");
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  if (reels || error) return <Modules reels={reels} error={error} load={load} />;
  return (
    <Waiting label="Loading the overview">
      <Modules reels={STAND_IN} error={null} load={load} />
    </Waiting>
  );
}

const about = (r: OverviewReel): About => ({ name: r.title, game: r.game, at: r.versions[0]?.uploaded_at, length: r.versions[0]?.duration_s, average: r.versions[0]?.average });

function Modules({ reels, error, load }: { reels: OverviewReel[] | null; error: string | null; load: () => Promise<void> }) {
  const [view, setView] = useView("overview");
  const numbered = (reels ?? []).map((r, i) => ({ r, n: i + 1 }));
  const rows = arrange(numbered, ({ r }) => about(r), view);
  return (
    <main className="rr-page">
      <div className="rr-head">
        <h1 tabIndex={-1}>Overview</h1>
        <BusyButton className="rr-ghost" onClick={load}>
          Refresh
        </BusyButton>
      </div>
      {error && (
        <p role="alert" className="rr-alert">
          {error}
        </p>
      )}
      {reels?.length === 0 && <p>No reels yet. They show up here when the pipeline uploads one.</p>}
      {!!reels?.length && <Finder view={view} set={setView} all={reels.map(about)} found={rows.length} first="By number" />}
      {!!rows.length && <Rule title="What everyone said" label={`Reels // ${two(rows.length)}`} />}
      {rows.map(({ r, n }) => {
        const [latest, ...older] = r.versions;
        const missing = r.not_rated.length;
        const state: State = !r.open ? "closed" : missing ? "to_do" : "done";
        return (
          <section key={r.key} className="rr-module" data-state={state} aria-label={r.title}>
            <p className="rr-strip">
              <b>{two(n)}</b>
              <Glyph name={state} />
              {!r.open ? "Closed" : missing ? `Waiting for ${missing}` : "Everyone rated"}
              {latest && <span className="rr-strip-end">Version {latest.version}</span>}
            </p>
            <div className="rr-module-in">
              <header>
                <h2 className="rr-title" lang={langOf(r.title)}>
                  <a href={reelHash(r.key)}>{r.title}</a>
                </h2>
                <dl className="rr-specs">
                  <div>
                    <dt>Type</dt>
                    <dd>{r.type}</dd>
                  </div>
                  {latest && (
                    <div>
                      <dt>Length</dt>
                      <dd>{formatTime(latest.duration_s)}</dd>
                    </div>
                  )}
                </dl>
                {missing > 0 && (
                  <div>
                    <h3 className="rr-k">Still to rate</h3>
                    <p className="rr-text">{r.not_rated.join(", ")}</p>
                  </div>
                )}
              </header>
              <div className="rr-module-data">
                {latest && <VersionFeedback v={latest} />}
                {older.map((v) => (
                  <details key={v.version} className="rr-details">
                    <summary>
                      Version {v.version}: {v.average === null ? "no average" : `average ${v.average.toFixed(1)}`}, {v.rated} rated
                    </summary>
                    <VersionFeedback v={v} />
                  </details>
                ))}
              </div>
            </div>
          </section>
        );
      })}
    </main>
  );
}
