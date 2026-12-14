import { describe, expect, it } from "vitest";
import { ROADMAP, videoNote } from "./prepRoadmap";
import { allBlocks, allProblems, blockFraction } from "./prepPlan";
import VIDEOS from "./prepVideos.json";
import HOURS from "./prepHours.json";
import COMPANIES from "./prepCompanies.json";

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

  it("takes every block's hours from prepHours.json, 518.5 in all", () => {
    const hours = Object.fromEntries(allBlocks(ROADMAP).map((b) => [b.id, b.hours]));
    expect(hours).toEqual(HOURS);
    expect(Object.values(hours).reduce((a, b) => a + b, 0)).toBe(518.5);
  });

  it("takes every company tag from prepCompanies.json, none by hand", () => {
    const tags = COMPANIES.problems as Record<string, string[]>;
    for (const p of allProblems(ROADMAP)) expect(p.companies, p.id).toEqual(tags[p.num] ?? []);
    const eight = ["Google", "Amazon", "Microsoft", "Uber", "Atlassian", "Flipkart", "Walmart", "Adobe"];
    for (const [n, cs] of Object.entries(tags)) {
      for (const c of cs) expect(eight).toContain(c);
      expect(new Set(cs).size, `lc-${n} repeats a company`).toBe(cs.length);
    }
    expect(COMPANIES.source).toMatch(/^https:\/\/github\.com\//);
  });

  it("lists every problem once", () => {
    const ids = allProblems(ROADMAP).map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("ends with a Google phase of Google-tagged Medium/Hard problems, ~75 h, then contests and mocks", () => {
    const g = ROADMAP.at(-1)!;
    expect(g.id).toBe("p5");
    const blocks = g.weeks.flatMap((w) => w.blocks);
    const problems = blocks.flatMap((b) => b.problems);
    for (const p of problems) {
      expect(p.companies, p.id).toContain("Google");
      expect(p.difficulty, p.id).not.toBe("E");
    }
    const earlier = new Set(ROADMAP.slice(0, -1).flatMap((p) => p.weeks.flatMap((w) => w.blocks.flatMap((b) => b.problems.map((x) => x.num)))));
    for (const p of problems) expect(earlier.has(p.num), p.id).toBe(false);
    expect(blocks.filter((b) => b.problems.length).reduce((a, b) => a + b.hours, 0)).toBe(75);
    for (const w of g.weeks.slice(-4)) {
      const extra = w.blocks.filter((b) => !b.problems.length);
      expect(extra.filter((b) => b.topic === "Contests").length, w.id).toBe(1);
      expect(extra.filter((b) => b.topic === "Mocks").length, w.id).toBe(2);
    }
  });

  it("no block with videos has a note, the heap block included", () => {
    const blocks = allBlocks(ROADMAP);
    expect(blocks.find((b) => b.id === "dsa-heap-01")!.videos.length).toBeGreaterThan(0);
    for (const b of blocks) if (b.videos.length > 0) expect(b.note).toBeUndefined();
  });

  it("places the new and moved blocks", () => {
    const order = allBlocks(ROADMAP).map((b) => b.id);
    const at = (id: string) => order.indexOf(id);
    const blk = (id: string) => allBlocks(ROADMAP).find((b) => b.id === id)!;
    expect(at("dsa-matrix-01")).toBe(at("dsa-arrays-01") + 1);
    expect(blk("dsa-matrix-01").problems.map((p) => p.num)).toEqual([48, 54, 73]);
    expect(blk("dsa-bits-01").problems.map((p) => p.num)).not.toEqual(expect.arrayContaining([48]));
    expect(blk("dsa-arrays-01").problems.map((p) => p.num)).toContain(560);
    expect(at("dsa-sort-01")).toBe(at("dsa-bigo-01") + 1);
    expect(at("sd-db-01")).toBe(at("sd-data-01") - 1);
    expect(at("sd-api-01")).toBe(at("sd-framework-01") + 1);
    expect(blk("dsa-sort-01").problems.map((p) => p.num)).toEqual([75, 912]);
    expect(blk("dsa-recursion-01").videos.length).toBe(3);
    expect(blk("dsa-arrays-01").problems.map((p) => p.num)).toContain(380);
    expect(blk("dsa-trees-02").problems.map((p) => p.num)).toContain(236);
    expect(blk("dsa-graphs-02").problems.map((p) => p.num)).toContain(1584);
    expect(ROADMAP[2].weeks[0].blocks[0].id).toBe("apply-01");
    expect(at("beh-resume-01")).toBe(at("sd-basics-01") + 1);
    const weekOf = (id: string) => ROADMAP.flatMap((p) => p.weeks).find((w) => w.blocks.some((b) => b.id === id))!;
    expect(weekOf("dsa-recursion-01").blocks[0].id).toBe("dsa-recursion-01");
    expect(blk("mock-03").title).toBe("Mock interview 3: DSA + machine coding (Pramp, interviewing.io or a friend)");
    const phaseOf = (id: string) => ROADMAP.find((p) => p.weeks.some((w) => w.blocks.some((b) => b.id === id)))!;
    expect(weekOf("beh-resume-01").id).toBe("w01");
    expect(ROADMAP[1].weeks.at(-1)!.blocks.at(-1)!.title).toBe("Mock interview 1: DSA (Pramp, interviewing.io or a friend)");
    expect(ROADMAP[2].weeks.at(-1)!.blocks.at(-1)!.id).toBe("mock-02");
    for (const id of ["mock-03", "mock-04", "mock-05"]) expect(phaseOf(id).id).toBe("p4");
    expect(weekOf("sd-framework-01").blocks[1].id).toBe("sd-framework-01");
    expect(weekOf("lld-concurrency-01").blocks[0].id).toBe("lld-concurrency-01");
    expect(weekOf("lld-machine-02").blocks.slice(-2).map((b) => b.id)).toEqual(["lld-machine-01", "lld-machine-02"]);
  });

  it("links the four Premium problems to NeetCode's free copy, the rest to nothing extra", () => {
    const urls = Object.fromEntries(allProblems(ROADMAP).filter((p) => p.url).map((p) => [p.num, p.url]));
    expect(urls).toEqual({
      252: "https://neetcode.io/problems/meeting-schedule/question",
      253: "https://neetcode.io/problems/meeting-schedule-ii/question",
      261: "https://neetcode.io/problems/valid-tree/question",
      323: "https://neetcode.io/problems/count-connected-components/question",
    });
  });
  it("every video is a verified youtube watch link, never a search", () => {
    for (const b of allBlocks(ROADMAP)) for (const v of b.videos) expect(v.url, v.id).toMatch(WATCH);
    expect(JSON.stringify(ROADMAP)).not.toMatch(/search_query|results\?/);
  });
  it("uses every verified block video", () => {
    const ids = new Set(allBlocks(ROADMAP).map((b) => b.id));
    for (const id of Object.keys(VIDEOS.blocks)) expect(ids.has(id), id).toBe(true);
  });
  it("every problem before the Google phase has its solution video, every video is a verified one", () => {
    for (const p of allProblems(ROADMAP.slice(0, -1))) {
      expect(p.video?.url, p.id).toMatch(WATCH);
      expect(p.video!.channel, p.id).toBeTruthy();
    }
    for (const p of allProblems(ROADMAP)) if (p.video) expect(p.video.url).toBe((VIDEOS.problems as Record<string, { url: string }>)[p.num].url);
  });
  it("blocks with nothing verified have no videos", () => {
    const ids = allBlocks(ROADMAP).filter((b) => !b.videos.length).map((b) => b.id);
    expect(ids).toEqual(expect.arrayContaining(["dsa-hard-01", "dsa-contest-01", "dsa-patterns-01", "dsa-revise-01"]));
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
