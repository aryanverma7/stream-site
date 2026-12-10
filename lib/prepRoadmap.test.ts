import { describe, expect, it } from "vitest";
import { ROADMAP, videoNote } from "./prepRoadmap";
import { allBlocks, allProblems, blockFraction } from "./prepPlan";
import VIDEOS from "./prepVideos.json";

const WATCH = /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/;

describe("ROADMAP", () => {
  it("has unique ids across phases, weeks, blocks, videos and problems", () => {
    const ids = [
      ...ROADMAP.flatMap((p) => [p.id, ...p.weeks.flatMap((w) => [w.id, ...w.blocks.flatMap((b) => [b.id, ...b.videos.map((v) => v.id)])])]),
      ...allProblems(ROADMAP).map((p) => p.id),
    ];
    // a problem may appear in two blocks; its id is then shared on purpose, so compare against the distinct set of problems
    const distinct = new Set(ids);
    expect(distinct.size).toBe(ids.length - (allProblems(ROADMAP).length - new Set(allProblems(ROADMAP).map((p) => p.id)).size));
  });
  it("every block has a positive time estimate and every problem a slug", () => {
    for (const b of allBlocks(ROADMAP)) expect(b.hours).toBeGreaterThan(0);
    for (const p of allProblems(ROADMAP)) expect(p.slug).toMatch(/^[a-z0-9-]+$/);
  });

  it("sets block hours from video length and problem time", () => {
    const hours = Object.fromEntries(allBlocks(ROADMAP).map((b) => [b.id, b.hours]));
    expect(hours["dsa-arrays-01"]).toBe(16);
    expect(hours["dsa-dp1-01"]).toBe(17);
    expect(hours["dsa-contest-01"]).toBe(4);
    expect(hours["sd-kv-01"]).toBe(3.5);
    expect(Object.values(hours).reduce((a, b) => a + b, 0)).toBe(383.5);
  });

  it("gives the video-less heap block a note and no block with videos a note", () => {
    const blocks = allBlocks(ROADMAP);
    const heap = blocks.find((b) => b.id === "dsa-heap-01")!;
    expect(heap.videos).toEqual([]);
    expect(heap.note).toMatch(/^No verified video for this topic yet/);
    expect(heap.note).not.toMatch(/https?:/);
    for (const b of blocks) if (b.videos.length > 0) expect(b.note).toBeUndefined();
  });
  it("every video is a verified youtube watch link, never a search", () => {
    for (const b of allBlocks(ROADMAP)) for (const v of b.videos) expect(v.url, v.id).toMatch(WATCH);
    expect(JSON.stringify(ROADMAP)).not.toMatch(/search_query|results\?/);
  });
  it("uses every verified block video", () => {
    const ids = new Set(allBlocks(ROADMAP).map((b) => b.id));
    for (const id of Object.keys(VIDEOS.blocks)) expect(ids.has(id), id).toBe(true);
  });
  it("every problem has its solution video", () => {
    for (const p of allProblems(ROADMAP)) {
      expect(p.video?.url, p.id).toMatch(WATCH);
      expect(p.video!.channel).toBe("NeetCode");
    }
  });
  it("blocks with nothing verified have no videos", () => {
    const ids = allBlocks(ROADMAP).filter((b) => !b.videos.length).map((b) => b.id);
    expect(ids).toEqual(expect.arrayContaining(["dsa-heap-01", "dsa-hard-01", "dsa-contest-01", "dsa-patterns-01", "dsa-revise-01"]));
    expect(allBlocks(ROADMAP).find((b) => b.id === "dsa-bigo-01")!.videos[0]).toEqual({
      id: "dsa-bigo-01-yt-FPu9Uld7W-E",
      channel: "take U forward",
      title: "Time and Space Complexity - Strivers A2Z DSA Course",
      url: "https://www.youtube.com/watch?v=FPu9Uld7W-E",
    });
  });
  it("video ids carry the YouTube id, so old positional ticks match nothing", () => {
    const b = allBlocks(ROADMAP).find((x) => x.id === "dsa-bigo-01")!;
    for (const v of allBlocks(ROADMAP).flatMap((x) => x.videos)) expect(v.id).toMatch(/-yt-[\w-]{11}$/);
    // A Watched tick saved under the old id counts for nothing.
    expect(blockFraction(b, { "dsa-bigo-01-v1": { done: 1 }, "dsa-bigo-01-v2": { done: 1 } })).toBe(0);
    expect(blockFraction(b, { [b.videos[0].id]: { done: 1 } })).toBeGreaterThan(0);
  });
  it("says what each video is for", () => {
    const blk = (id: string) => allBlocks(ROADMAP).find((b) => b.id === id)!;
    const note = (id: string) => videoNote(blk(id).videos[0], blk(id));
    expect(videoNote(allProblems(ROADMAP)[0].video!)).toBe("Solution video: only after 30 min stuck.");
    expect(note("dsa-arrays-01")).toBe("Theory video.");
    expect(note("dsa-bigo-01")).toBe("Theory video.");
    expect(note("sd-cap-01")).toBe("Explainer video.");
    expect(note("sd-uber-01")).toBe("Design walkthrough video.");
    expect(note("lld-parking-01")).toBe("Walkthrough video: code it yourself after.");
    for (const b of allBlocks(ROADMAP)) for (const v of b.videos) expect(videoNote(v, b)).not.toMatch(/problems below|watch the topic/);
  });
  it("never lists the same video twice in one block", () => {
    for (const b of allBlocks(ROADMAP)) {
      const urls = b.videos.map((v) => v.url);
      expect(new Set(urls).size, b.id).toBe(urls.length);
    }
  });
});
