import { describe, expect, it } from "vitest";
import { PLAIN, arrange, gamesIn, sortsIn, type About, type View } from "./reelFinder";

const rows: About[] = [
  { name: "Clutch on Ascent", also: ["He never saw it coming"], game: "valorant", at: 10, length: 30, average: 6, mine: 7 },
  { name: "Café robbery", game: "GTA 5", at: 40, length: 12, average: null },
  { name: "Reel 10", game: "R.E.P.O.", at: 30, average: 9, mine: 3 },
  { name: "reel 2", game: "Valorant", at: 20, average: undefined },
  { name: "आखिरी गोली", at: null, game: "" },
];
const names = (view: Partial<View>, of = rows) => arrange(of, (a) => a, { ...PLAIN, ...view }).map((a) => a.name);

describe("arrange", () => {
  it.each([
    ["  ASCENT clutch ", ["Clutch on Ascent"]],
    ["never saw", ["Clutch on Ascent"]],
    ["cafe", ["Café robbery"]],
    ["CAFÉ gta", ["Café robbery"]],
    ["gta5", ["Café robbery"]],
    ["gta_5", ["Café robbery"]],
    ["repo", ["Reel 10"]],
    ["r.e.p.o.", ["Reel 10"]],
    ["valorant", ["Clutch on Ascent", "reel 2"]],
    ["गोली", ["आखिरी गोली"]],
    ["गाली", []], // another vowel sign is another word
    ["clutch cafe", []],
    [" - ", rows.map((a) => a.name)],
  ])("finds %j", (q, found) => expect(names({ q })).toEqual(found));

  it("picks one game, whatever its capitals, together with the search, and all again once that game is gone", () => {
    expect(names({ game: "valorant" })).toEqual(["Clutch on Ascent", "reel 2"]);
    expect(names({ game: "valorant", q: "reel" })).toEqual(["reel 2"]);
    expect(names({ game: "deadlock" })).toHaveLength(5);
  });
  it("sorts, with what is not known last and newest first among equals", () => {
    expect(names({})).toEqual(rows.map((a) => a.name));
    expect(names({ sort: "newest" })).toEqual(["Café robbery", "Reel 10", "reel 2", "Clutch on Ascent", "आखिरी गोली"]);
    expect(names({ sort: "oldest" })).toEqual(["Clutch on Ascent", "reel 2", "Reel 10", "Café robbery", "आखिरी गोली"]);
    expect(names({ sort: "average" })).toEqual(["Reel 10", "Clutch on Ascent", "Café robbery", "reel 2", "आखिरी गोली"]);
    expect(names({ sort: "mine" }).slice(0, 3)).toEqual(["Clutch on Ascent", "Reel 10", "Café robbery"]);
    expect(names({ sort: "length" }).slice(0, 3)).toEqual(["Café robbery", "Clutch on Ascent", "Reel 10"]);
    expect(names({ sort: "game" })).toEqual(["Café robbery", "Reel 10", "reel 2", "Clutch on Ascent", "आखिरी गोली"]);
    expect(names({ sort: "name" }).slice(0, 4)).toEqual(["Café robbery", "Clutch on Ascent", "reel 2", "Reel 10"]);
  });
});

it("offers only the games and orders there are", () => {
  expect(gamesIn(rows)).toEqual([
    { id: "gta 5", name: "GTA 5", n: 1 },
    { id: "r.e.p.o.", name: "R.E.P.O.", n: 1 },
    { id: "valorant", name: "Valorant", n: 2 },
  ]);
  expect(sortsIn([{ name: "a", at: undefined, average: null }]).map((s) => s.id)).toEqual(["name"]);
  expect(sortsIn(rows)).toHaveLength(7);
});
