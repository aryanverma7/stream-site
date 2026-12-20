import { describe, expect, it } from "vitest";
import { mergeIntervals, parseTags, playedStep, watchText, youtubeId, type Ref } from "./useRefs";
import { parseHash, routeHash } from "./useHashRoute";

const base: Ref = {
  id: 1, kind: "youtube", title: "Hook", game: null, tags: [], url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  source_url: null, drive_file_id: null, duration_s: 30, added_by: "aryan", created_at: 0, status: "live",
  watched_at: null, watched_pct: 0, last_played_at: null,
};

describe("useRefs helpers", () => {
  it("counts only forward steps of a normal tick, never a seek", () => {
    expect(playedStep(null, 3)).toBeNull();
    expect(playedStep(3, 4)).toEqual([3, 4]);
    expect(playedStep(3, 20)).toBeNull(); // seek forward
    expect(playedStep(10, 2)).toBeNull(); // seek back
    expect(playedStep(4, 4)).toBeNull();
  });

  it("joins touching intervals", () => {
    expect(mergeIntervals([[4, 5], [0, 1], [1, 2], [2.005, 3]])).toEqual([[0, 3], [4, 5]]);
  });

  it("parses tags and the YouTube id", () => {
    expect(parseTags("Hook, captions , hook,,")).toEqual(["hook", "captions"]);
    expect(youtubeId(base.url!)).toBe("dQw4w9WgXcQ");
  });

  it("says what the editor did, per kind and role", () => {
    expect(watchText(base, "admin")).toBe("Editor: Not watched yet");
    expect(watchText({ ...base, last_played_at: 5, watched_pct: 0.456 }, "editor")).toBe("45% watched");
    expect(watchText({ ...base, watched_at: 9 }, "editor")).toBe("Seen");
    const ig = { ...base, kind: "instagram" as const, url: "https://www.instagram.com/reel/abcde/" };
    expect(watchText({ ...ig, play_pressed: false, visible_s: 0 }, "admin")).toBe("Editor: Not watched yet");
    expect(watchText({ ...ig, play_pressed: false, visible_s: 12 }, "admin")).toBe("Editor: Opened, never played");
    expect(watchText({ ...ig, play_pressed: true, visible_s: 12, watched_pct: 0.4 }, "admin")).toBe("Editor: 40% watched");
  });

  it("routes #/recommended with an optional reel", () => {
    expect(parseHash("#/recommended")).toEqual({ view: "recommended" });
    expect(parseHash("#/recommended/7")).toEqual({ view: "recommended", refId: 7 });
    expect(parseHash("#/recommended/0")).toEqual({ view: "recommended" });
    expect(routeHash({ view: "recommended", refId: 7 })).toBe("#/recommended/7");
  });
});
