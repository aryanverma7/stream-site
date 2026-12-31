import { createContext, useContext, useState, type Dispatch, type SetStateAction } from "react";
import { gameName } from "./useReels";

/** What a list knows about one of its rows. A value nobody knows is left out or null: it is sorted last, and never shown as 0. */
export type About = {
  name: string;
  /** Other words it can be found by, such as its posting title. */
  also?: (string | null | undefined)[];
  game?: string | null;
  at?: number | null;
  length?: number | null;
  average?: number | null;
  mine?: number | null;
};
export type Sort = "newest" | "oldest" | "game" | "length" | "name" | "average" | "mine";
/** `game` is an id of gamesIn(), "" for all; `sort` "" is the list's own order; `show` is the list's own filter. */
export type View = { q: string; game: string; sort: Sort | ""; show: string };
export const PLAIN: View = { q: "", game: "", sort: "", show: "all" };

const gameId = (a: About) => gameName(a.game ?? "").toLowerCase();
const byWords = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });
type Order = { word: string; of: (a: About) => string | number | null | undefined; up?: true };
const ORDERS: Record<Sort, Order> = {
  newest: { word: "Newest", of: (a) => a.at },
  oldest: { word: "Oldest", of: (a) => a.at, up: true },
  game: { word: "Game", of: (a) => gameId(a) || null, up: true },
  length: { word: "Shortest", of: (a) => a.length, up: true },
  name: { word: "Name", of: (a) => a.name, up: true },
  average: { word: "Best average", of: (a) => a.average },
  mine: { word: "My best score", of: (a) => a.mine },
};

/** The games in a list by name, each with its count. The same game in other capitals is one game. */
export function gamesIn(rows: About[]) {
  const games = new Map<string, { id: string; name: string; n: number }>();
  for (const a of rows) {
    const id = gameId(a);
    if (id) games.set(id, { id, name: games.get(id)?.name ?? gameName(a.game!), n: (games.get(id)?.n ?? 0) + 1 });
  }
  return [...games.values()].sort((a, b) => byWords(a.name, b.name));
}
/** The orders that mean something here: those at least one row has a value for. */
export const sortsIn = (rows: About[]) => (Object.keys(ORDERS) as Sort[]).filter((s) => rows.some((a) => ORDERS[s].of(a) != null)).map((id) => ({ id, word: ORDERS[id].word }));

// Only the accents of Latin letters go: the vowel signs of Hindi are marks too, and without them it is another word.
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const bare = (s: string) => s.replace(/[^\p{L}\p{M}\p{N}\s]/gu, "");
function finds(a: About, q: string) {
  const words = plain(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const game = gameName(a.game ?? "");
  const text = plain([a.name, ...(a.also ?? []), game, game.replace(/\s/g, "")].filter(Boolean).join(" \n "));
  const both = `${text}\n${bare(text)}`; // "repo" finds R.E.P.O., and so does "r.e.p.o."
  return words.every((w) => both.includes(w) || both.includes(bare(w)));
}

/** The rows that match, in the order asked for. Ties, and rows without a value, go newest first and else stay as they were given. */
export function arrange<T>(rows: T[], about: (row: T) => About, view: View): T[] {
  const all = rows.map((row) => ({ row, a: about(row) }));
  const game = all.some(({ a }) => gameId(a) === view.game) ? view.game : ""; // its last reel is gone: all of them again
  const found = all.filter(({ a }) => (!game || gameId(a) === game) && finds(a, view.q));
  if (view.sort) {
    const { of, up } = ORDERS[view.sort];
    const compare = (x: About, y: About) => {
      const [p, q] = [of(x), of(y)];
      if (p == null || q == null) return Number(p == null) - Number(q == null);
      return (typeof p === "string" ? byWords(p, q as string) : p - (q as number)) * (up ? 1 : -1);
    };
    found.sort((x, y) => compare(x.a, y.a) || (y.a.at ?? 0) - (x.a.at ?? 0));
  }
  return found.map(({ row }) => row);
}

type Views = Record<string, View>;
/** Holds the view of every list while the page is open, so it is still set on the way back from a reel or another tab. */
export const Kept = createContext<[Views, Dispatch<SetStateAction<Views>>] | null>(null);
export function useView(list: string): [View, (v: View) => void] {
  const own = useState<Views>({});
  const [views, set] = useContext(Kept) ?? own;
  return [views[list] ?? PLAIN, (v) => set((all) => ({ ...all, [list]: v }))];
}
