import { describe, expect, it } from "vitest";
import { EMPTY, friendsHash, gameName, leftToRate, missing, nextReel, parseHash, reelHash, type ReelRow } from "./useReels";

const row = (key: string, status: ReelRow["status"], open = true) => ({ key, status, open }) as ReelRow;

describe("useReels helpers", () => {
  it("names the game, and nothing when there is none", () => {
    expect(["valorant", "gta_6", "deadlock", "counter_strike_2", "", undefined].map((g) => gameName(g))).toEqual(["Valorant", "GTA 6", "Deadlock", "counter strike 2", "", ""]);
  });
  it("reads the address, and sends anything odd to the next reel", () => {
    expect(parseHash("#/r/2026-12-20-vod_3")).toEqual({ view: "reel", key: "2026-12-20-vod_3" });
    expect(parseHash("#/r/a_1/v2")).toEqual({ view: "reel", key: "a_1", version: 2 });
    expect(parseHash(reelHash("a_1", 2, 3))).toEqual({ view: "reel", key: "a_1", version: 2, vs: 3 });
    expect(parseHash(friendsHash("a_1", 2))).toEqual({ view: "reel", key: "a_1", version: 2, friends: true });
    expect(parseHash(friendsHash("friends"))).toEqual({ view: "reel", key: "friends", friends: true });
    expect(parseHash("#/home")).toEqual({ view: "home", tab: "todo" });
    expect(parseHash("#/home/reels")).toEqual({ view: "home", tab: "reels" });
    expect(parseHash("#/list")).toEqual({ view: "list" });
    expect(parseHash("#/r/../../x")).toEqual({ view: "next" });
  });
  it("asks for what is missing in the order of the form", () => {
    expect(missing(EMPTY)).toBe("score");
    expect(missing({ ...EMPTY, score: 7, reason: "  " })).toBe("reason");
    expect(missing({ ...EMPTY, score: 7, reason: "ok" })).toBe("share");
    expect(missing({ ...EMPTY, score: 7, reason: "ok", would_share: false })).toBeNull();
  });
  it("skips closed and rated reels, and the one on screen", () => {
    const rows = [row("a", "to_do", false), row("b", "done"), row("c", "new_version"), row("d", "to_do")];
    expect(nextReel(rows)?.key).toBe("c");
    expect(nextReel(rows, "c")?.key).toBe("d");
    expect(leftToRate(rows)).toBe(2);
  });
});
