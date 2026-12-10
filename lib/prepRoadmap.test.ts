import { describe, expect, it } from "vitest";
import { ROADMAP, videoNote } from "./prepRoadmap";
import { allBlocks, allProblems } from "./prepPlan";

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
  it("says what each video is for", () => {
    const n = (channel: string, title: string, probs = true) => videoNote({ id: "x", channel, title }, probs);
    expect(n("NeetCode", "NeetCode 150 playlist: Arrays")).toMatch(/^Solution walkthroughs/);
    expect(n("NeetCode", "NeetCode 150 playlist (skim each topic's first video)", false)).not.toMatch(/Solution|problems below/);
    expect(n("take U forward (Striver)", "Strivers A2Z DSA Course: Graphs")).toMatch(/^Theory then problems/);
    expect(n("take U forward (Striver)", "Strivers A2Z DSA Course: Graphs", false)).toBe("Explainer: watch the theory.");
    expect(n("Hello Interview", "CAP theorem", false)).toBe("Explainer: watch, then summarise it from memory.");
    expect(n("Jordan Has No Life", "Design Uber", false)).toMatch(/^Design walkthrough/);
    expect(n("ByteByteGo", "Design a rate limiter", false)).toMatch(/^Design walkthrough/);
    expect(n("Concept && Coding", "Low Level Design: Parking lot", false)).toMatch(/^Walkthrough/);
    expect(n("Abdul Bari", "Dijkstra")).toMatch(/solve the problems below/);
    expect(n("Abdul Bari", "Dijkstra", false)).toBe("Explainer: watch the theory.");
    // a block with no problems never points at problems below
    for (const b of allBlocks(ROADMAP)) if (!b.problems.length) for (const v of b.videos) expect(videoNote(v, false)).not.toMatch(/problems below/);
  });
  it("never invents a video url", () => {
    for (const b of allBlocks(ROADMAP)) for (const v of b.videos) expect(v.url).toBeUndefined();
  });

  it("never lists the same video twice in one block", () => {
    for (const b of allBlocks(ROADMAP)) {
      const titles = b.videos.map((v) => `${v.channel} ${v.title}`);
      expect(new Set(titles).size, b.id).toBe(titles.length);
    }
  });

  it("lists a 2D array / matrix video in every block with a matrix problem", () => {
    const matrix = [36, 48, 54, 73, 74];
    for (const b of allBlocks(ROADMAP)) {
      if (!b.problems.some((p) => matrix.includes(p.num))) continue;
      expect(b.videos.some((v) => /2D|matrix/i.test(v.title)), b.id).toBe(true);
    }
    const arrays = allBlocks(ROADMAP).find((b) => b.id === "dsa-arrays-01")!;
    expect(arrays.videos.some((v) => v.channel.startsWith("take U forward") && /2D arrays and matrix/.test(v.title))).toBe(true);
  });
});
