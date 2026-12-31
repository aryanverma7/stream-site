import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { PLAIN, gamesIn, sortsIn, type About, type Sort, type View } from "@/lib/reelFinder";
import { Glyph } from "./Parts";

export type Choice = { id: string; word: string; n: number };
/** The list's own filter as it stands: a choice that is not there or has nothing left in it is All. */
export const shownOf = (choices: Choice[], show: string) => (choices.some((c) => c.id === show && c.n > 0) ? show : "all");

function Knob({ word, value, onPick, only, children }: { word: string; value: string; onPick: (v: string) => void; only?: "narrow"; children: ReactNode }) {
  return (
    <label className="rr-knob" data-only={only}>
      <span className="rr-k">{word}</span>
      <select value={value} onChange={(e) => onPick(e.target.value)}>
        {children}
      </select>
    </label>
  );
}

type P = {
  view: View;
  set: (v: View) => void;
  /** Every row of the list, whatever is filtered: the games, the orders and the total come from it. */
  all: About[];
  found: number;
  /** What the list's own order is called. Without it the order is fixed and cannot be picked. */
  first?: string;
  /** The list's own filter, "all" first. The one in `view.show` is chosen, also when nothing is left in it (see shownOf). */
  show?: Choice[];
};

/** Search, game, order and the list's own filter as one panel, the same over every list of reels. Says so when nothing matches. */
export function Finder({ view, set, all, found, first, show = [] }: P) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false); // on a phone only: elsewhere there is room for everything
  const change = (v: Partial<View>) => set({ ...view, ...v });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if ((e.target as Element).closest?.("input:not([type=range], [type=radio]), textarea, select, dialog, [contenteditable]")) return;
      if (!box.current || box.current.closest("[hidden], [inert]")) return;
      e.preventDefault(); // else the "/" lands in the box, or opens Firefox's own search
      box.current.focus();
      box.current.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const games = gamesIn(all);
  const game = games.find((g) => g.id === view.game);
  const orders = first ? sortsIn(all).filter((o) => o.word !== first) : [];
  const order = orders.find((o) => o.id === view.sort);
  const shown = show.find((c) => c.id === view.show) ?? show[0];
  const many = show.length > 4; // too many buttons for a narrow screen: there they are a picker
  const narrowed = [view.q.trim() && `“${view.q.trim()}”`, game?.name, shown && shown.id !== "all" && shown.word].filter(Boolean);
  const knobs = Number(games.length > 0) + Number(!!first) + Number(many);
  // One reel needs no finding, unless what was picked before hides it: then this is the only way back to it.
  if (!all.length || (all.length === 1 && !narrowed.length)) return null;
  return (
    <>
      <div ref={root} role="search" aria-label="Find a reel" className="rr-finder" tabIndex={-1}>
        <div className="rr-find">
          <Glyph name="find" />
          <input
            ref={box}
            type="search"
            aria-label="Search by name, title or game"
            aria-keyshortcuts="/"
            placeholder="Search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            value={view.q}
            onChange={(e) => change({ q: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || !view.q) return;
              e.preventDefault();
              change({ q: "" });
            }}
          />
          <p role="status">{narrowed.length > 0 && `${found} of ${all.length}`}</p>
          {view.q ? (
            <button
              type="button"
              aria-label="Clear the search"
              onClick={() => {
                change({ q: "" });
                box.current?.focus();
              }}
            >
              <Glyph name="cross" />
            </button>
          ) : (
            <kbd aria-hidden>/</kbd>
          )}
        </div>
        {knobs > 1 && (
          <button type="button" className="rr-fold" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            <Glyph name="knobs" />
            <span>
              <span className="sr-only">Filter and sort: </span>
              {[many && shown?.id !== "all" && shown?.word, games.length > 0 && (game?.name ?? "All games"), first && (order?.word ?? first)].filter(Boolean).join(" / ")}
            </span>
            <span aria-hidden className="rr-sign">
              {open ? "−" : "+"}
            </span>
          </button>
        )}
        {knobs > 0 && (
          <div id={id} className="rr-knobs" data-shut={(knobs > 1 && !open) || undefined}>
            {many && (
              <Knob word="Show" value={shown!.id} onPick={(v) => change({ show: v })} only="narrow">
                {show.map((c) => (
                  <option key={c.id} value={c.id} disabled={!c.n}>
                    {c.word} ({c.n})
                  </option>
                ))}
              </Knob>
            )}
            {games.length > 0 && (
              <Knob word="Game" value={game?.id ?? ""} onPick={(v) => change({ game: v })}>
                <option value="">All games</option>
                {games.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.n})
                  </option>
                ))}
              </Knob>
            )}
            {first && (
              <Knob word="Sort by" value={order?.id ?? ""} onPick={(v) => change({ sort: v as Sort | "" })}>
                <option value="">{first}</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.word}
                  </option>
                ))}
              </Knob>
            )}
          </div>
        )}
        {show.length > 0 && (
          <div role="group" aria-label="Show" className="rr-filter" data-many={many || undefined}>
            {show.map((c) => (
              <button key={c.id} type="button" data-state={c.id} aria-pressed={shown!.id === c.id} disabled={!c.n && shown!.id !== c.id} onClick={() => change({ show: c.id })}>
                {c.word} <b>{c.n}</b>
              </button>
            ))}
          </div>
        )}
      </div>
      {found === 0 && (
        <div className="rr-nothing">
          <span aria-hidden className="rr-stripes" />
          <p className="rr-title">No reel matches</p>
          <p className="rr-text">{narrowed.join(" + ")}</p>
          <button
            type="button"
            className="rr-ghost"
            onClick={() => {
              set({ ...PLAIN, sort: view.sort });
              root.current?.focus(); // this button is gone now; not the box, which would open a phone's keyboard
            }}
          >
            Show all {all.length}
          </button>
        </div>
      )}
    </>
  );
}
