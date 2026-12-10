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
    const n = (channel: string, title: string) => videoNote({ id: "x", channel, title }).split(":")[0];
    expect(n("NeetCode", "NeetCode 150 playlist: Arrays")).toBe("Solution walkthroughs");
    expect(n("take U forward (Striver)", "Strivers A2Z DSA Course: Graphs")).toBe("Theory then problems");
    expect(n("Hello Interview", "Caching")).toBe("Design walkthrough");
    expect(n("Jordan Has No Life", "Design Uber")).toBe("Design walkthrough");
    expect(n("ByteByteGo", "Design a rate limiter")).toBe("Design walkthrough");
    expect(n("Concept && Coding", "Low Level Design: Parking lot")).toBe("Walkthrough");
    expect(n("Abdul Bari", "Dijkstra")).toBe("Explainer");
  });
  it("never invents a video url", () => {
    for (const b of allBlocks(ROADMAP)) for (const v of b.videos) expect(v.url).toBeUndefined();
  });
});
