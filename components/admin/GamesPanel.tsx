"use client";

import { WidgetLoader } from "@/components/WidgetLoader";
import { useState } from "react";
import { useMiniGames, type ActiveBet, type Dare, type Game } from "@/lib/useMiniGames";

const BUTTON =
  "menu-pop label border-2 border-phosphor bg-ink px-4 py-2.5 text-sm text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";
const QUIET =
  "menu-pop label border-2 border-seam bg-ink px-4 py-2.5 text-xs text-dim hover:border-dim disabled:opacity-40";
const HOT = "wallpaper label px-5 py-2.5 text-sm disabled:opacity-40";
const INPUT =
  "border-2 border-seam bg-ink px-3 py-2 text-sm text-phosphor hover:border-dim focus:border-phosphor focus:outline-none";

const GAMES: [Game, string][] = [
  ["valorant", "Valorant"],
  ["deadlock", "Deadlock"],
  ["gta6", "GTA 6"],
];

/** Which game is on: decides whether the B key reads credits or the screen settles bets. */
function GameSwitch({ game, busy, act }: { game: Game; busy: boolean; act: (p: string, b?: unknown) => Promise<boolean> }) {
  const [asked, setAsked] = useState<Game | null>(null);
  return (
    <div className="slab relative p-6">
      <h3 className="stencil tilt mb-4 text-4xl text-phosphor">Current game</h3>
      <div role="group" aria-label="Current game" className="mb-3 grid max-w-md grid-cols-3">
        {GAMES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={game === id}
            aria-busy={busy && asked === id}
            disabled={busy}
            className={`whitespace-nowrap !px-2 ${game === id ? HOT : QUIET} ${busy && asked === id ? "animate-pulse" : ""}`}
            onClick={async () => {
              if (id === game) return;
              setAsked(id);
              await act("game", { game: id });
              setAsked(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-sm text-dim">Valorant: B key reads credits. Deadlock / GTA 6: B key ignored, the screen settles bets.</p>
    </div>
  );
}

/**
 * Settling pays out points, so a result takes two clicks: the first arms
 * the button, the second (within a few seconds) fires it.
 */
function useArm(): [string | null, (id: string, run: () => void) => void] {
  const [armed, setArmed] = useState<string | null>(null);
  const tap = (id: string, run: () => void) => {
    if (armed === id) {
      setArmed(null);
      run();
      return;
    }
    setArmed(id);
    setTimeout(() => setArmed((current) => (current === id ? null : current)), 3000);
  };
  return [armed, tap];
}

function BetCard({ bet, busy, act }: { bet: ActiveBet; busy: boolean; act: (p: string, b?: unknown) => Promise<boolean> }) {
  const [armed, tap] = useArm();
  const total = Object.values(bet.pools).reduce((sum, p) => sum + p.total, 0);
  return (
    <div>
      <p className="text-xs uppercase tracking-widest text-dim">
        {bet.phase === "open" ? `Taking bets · ${bet.seconds_left}s left` : "Locked"} · {total} in the pot
      </p>
      <p className="mb-3 text-xl text-phosphor">{bet.question}</p>
      <ul className="mb-4 text-sm">
        {bet.options.map((o) => (
          <li key={o} className="flex gap-3">
            <span className="w-24 font-semibold uppercase text-field">{o}</span>
            <span className="text-dim">
              {bet.pools[o]?.total ?? 0} points · {bet.pools[o]?.count ?? 0} bettors
            </span>
          </li>
        ))}
      </ul>

      {bet.counter ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} aria-busy={busy} className={QUIET} onClick={() => act("bets/counter", { delta: -1 })}>
            −1
          </button>
          <span className="stencil px-3 text-5xl tabular-nums text-phosphor" aria-label={bet.counter.label}>
            {bet.counter.value}
          </span>
          <button type="button" disabled={busy} aria-busy={busy} className={HOT} onClick={() => act("bets/counter", { delta: 1 })}>
            +1 {bet.counter.label}
          </button>
          <span className="text-xs text-dim">
            line {bet.counter.line} · passing it pays “{bet.counter.over}” now
          </span>
          <button
            type="button"
            disabled={busy}
              aria-busy={busy}
            className={armed === "finish" ? HOT : BUTTON}
            onClick={() => tap("finish", () => void act("bets/finish"))}
          >
            {armed === "finish" ? "Click again: settle" : "Finish"}
          </button>
        </div>
      ) : (
        <div className="mb-3 flex flex-wrap gap-2">
          {bet.options.map((o) => (
            <button
              key={o}
              type="button"
              disabled={busy}
              aria-busy={busy}
              className={armed === o ? HOT : BUTTON}
              onClick={() => tap(o, () => void act("bets/resolve", { winner: o }))}
            >
              {armed === o ? `Click again: ${o} won` : `${o} won`}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {bet.phase === "open" && (
          <button type="button" disabled={busy} aria-busy={busy} className={QUIET} onClick={() => act("bets/lock")}>
            Lock now
          </button>
        )}
        <button
          type="button"
          disabled={busy}
              aria-busy={busy}
          className={QUIET}
          onClick={() => tap("cancel", () => void act("bets/cancel"))}
        >
          {armed === "cancel" ? "Click again: refund everyone" : "Cancel & refund"}
        </button>
      </div>

      {bet.stakes && bet.stakes.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-dim">{bet.stakes.length} stakes</summary>
          <ul className="mt-2">
            {bet.stakes.map((s) => (
              <li key={`${s.platform}:${s.username}`} className="text-dim">
                <span className="text-phosphor">{s.username}</span> ({s.platform}) · {s.amount} on {s.option}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function DareCard({ dare, busy, act }: { dare: Dare; busy: boolean; act: (p: string, b?: unknown) => Promise<boolean> }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-widest text-dim">
        {dare.phase === "pending" ? `Waiting for your answer · ${dare.seconds_left ?? 0}s` : "Accepted"} · {dare.cost} points
        from {dare.username}
      </p>
      <p className="mb-4 text-xl text-phosphor">{dare.text}</p>
      <div className="flex flex-wrap gap-2">
        {dare.phase === "pending" ? (
          <>
            <button type="button" disabled={busy} aria-busy={busy} className={HOT} onClick={() => act("dares/accept")}>
              Accept
            </button>
            <button type="button" disabled={busy} aria-busy={busy} className={BUTTON} onClick={() => act("dares/decline")}>
              Decline & refund
            </button>
            <button type="button" disabled={busy} aria-busy={busy} className={QUIET} onClick={() => act("dares/skip")}>
              Skip (stop the voice)
            </button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy} aria-busy={busy} className={HOT} onClick={() => act("dares/done")}>
              Done
            </button>
            <button type="button" disabled={busy} aria-busy={busy} className={BUTTON} onClick={() => act("dares/failed")}>
              Failed
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Bets and dares from the dashboard: everything chat's !bet and !dare
 * controls do, for when typing in chat mid-match is the last thing you want.
 * The same controls live on the iPad desk panel (/desk).
 */
export function GamesPanel() {
  const { state, error, busy, act } = useMiniGames();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState("yes, no");
  const optionList = options.split(",").map((o) => o.trim()).filter(Boolean);
  const customProblem = !question.trim()
    ? null
    : question.includes("|") || options.includes("|")
      ? "No | in the question or options"
      : optionList.length < 2 || optionList.length > 4
        ? "Give 2 to 4 options, comma separated"
        : null;

  const loading = !state && !error;
  const bets = state?.bets;
  const dares = state?.dares;

  return (
    <div className="flex flex-col gap-6">
      {error && <p className="text-sm text-rec">{error}</p>}

      {state?.game && <GameSwitch game={state.game} busy={busy} act={act} />}

      <div className="slab relative p-6">
        <h3 className="stencil tilt mb-4 text-4xl text-phosphor">Dare</h3>
        {loading ? (
          <WidgetLoader label="Loading dares" />
        ) : dares?.current ? (
          <DareCard dare={dares.current} busy={busy} act={act} />
        ) : (
          <p className="text-sm text-dim">
            No dare up. Viewers send one with <code className="text-field">!dare &lt;what&gt;</code>
            {dares ? ` (${dares.cost} points)` : ""}.
            {dares?.last_result && ` Last: “${dares.last_result.text}”, ${dares.last_result.outcome}.`}
          </p>
        )}
      </div>

      <div className="slab relative p-6">
        <h3 className="stencil tilt mb-4 text-4xl text-phosphor">Bet</h3>
        {loading ? (
          <WidgetLoader label="Loading bets" />
        ) : bets?.active ? (
          // Keyed by bet so a click armed on one bet can never fire on the next.
          <BetCard key={bets.active.id} bet={bets.active} busy={busy} act={act} />
        ) : (
          <>
            {bets?.last_result && (
              <p className="mb-4 text-sm text-dim">
                Last: “{bets.last_result.question}” → <span className="text-field">{bets.last_result.winner}</span>,{" "}
                {bets.last_result.refunded ? "everyone refunded" : `${bets.last_result.winners.length} winner(s) split ${bets.last_result.pot}`}.
              </p>
            )}
            <p className="mb-2 text-xs uppercase tracking-widest text-dim">Open a preset</p>
            <div className="mb-5 flex flex-wrap gap-2">
              {Object.entries(bets?.presets ?? {}).map(([name, preset]) => (
                <button
                  key={name}
                  type="button"
                  disabled={busy}
              aria-busy={busy}
                  title={preset.question}
                  className={BUTTON}
                  onClick={() => act("bets/open", { preset: name })}
                >
                  {name}
                </button>
              ))}
            </div>
            <p className="mb-2 text-xs uppercase tracking-widest text-dim">Or a custom one</p>
            <div className="flex flex-wrap gap-2">
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Top 3 this race?"
                aria-label="Bet question"
                className={`min-w-56 flex-1 ${INPUT}`}
              />
              <input
                value={options}
                onChange={(e) => setOptions(e.target.value)}
                aria-label="Options, comma separated"
                className={`w-44 ${INPUT}`}
              />
              <button
                type="button"
                disabled={busy || !question.trim() || customProblem !== null}
                className={HOT}
                onClick={async () => {
                  const ok = await act("bets/open", { question: question.trim(), options: optionList });
                  if (ok) setQuestion("");
                }}
              >
                Open
              </button>
            </div>
            {customProblem && <p className="mt-2 text-sm text-amber">{customProblem}</p>}
          </>
        )}
      </div>
    </div>
  );
}
