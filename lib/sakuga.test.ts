import { afterEach, describe, expect, it, vi } from "vitest";
import { Spring, install } from "./sakuga";

function motion(reduce: boolean) {
  vi.stubGlobal("matchMedia", () => ({ matches: reduce, addEventListener() {}, removeEventListener() {} }));
  // jsdom has no animation frames
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 16));
}

describe("Spring", () => {
  it("overshoots its target, then settles on it", () => {
    const s = new Spring(1, 520, 15);
    s.to = 0.8;
    let low = 1;
    for (let i = 0; i < 60; i++) low = Math.min(low, s.step(1 / 60));
    expect(low).toBeLessThan(0.8);
    expect(s.x).toBeCloseTo(0.8, 3);
  });
});

describe("install", () => {
  let off: (() => void) | undefined;
  afterEach(() => {
    off?.();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.classList.remove("sec", "p3r-on");
    document.body.innerHTML = "";
  });

  it("squashes a pressed button on a spring and lets go of it once still", async () => {
    motion(false);
    off = install();
    document.body.innerHTML = "<button>Go</button>";
    const b = document.querySelector("button")!;
    // jsdom drops the `scale` property, so watch the writes instead
    const set = vi.spyOn(b.style, "setProperty");
    const unset = vi.spyOn(b.style, "removeProperty");
    b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    const [prop, value] = set.mock.calls.at(-1)!;
    expect(prop).toBe("scale");
    const [sx, sy] = String(value).split(" ").map(Number);
    expect(sy).toBeLessThan(1); // squashed flat
    expect(sx).toBeGreaterThan(1); // and wide
    dispatchEvent(new PointerEvent("pointerup"));
    await vi.waitFor(() => expect(unset).toHaveBeenCalledWith("scale"), { timeout: 3000 });
  });

  it("reads the theme colours on each press, so a page re-themed after install gets its own", () => {
    motion(false);
    off = install();
    document.body.innerHTML = "<button>Go</button>";
    const read = vi.spyOn(window, "getComputedStyle");
    document.querySelector("button")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(read).toHaveBeenCalledWith(document.documentElement);
    dispatchEvent(new PointerEvent("pointerup"));
  });

  it("barely presses in under the editor's Backrooms theme, no cartoon squash", async () => {
    motion(false);
    off = install();
    document.documentElement.classList.add("sec");
    document.body.innerHTML = "<button>Go</button>";
    const b = document.querySelector("button")!;
    const set = vi.spyOn(b.style, "setProperty");
    b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    const [sx, sy] = String(set.mock.calls.at(-1)![1]).split(" ").map(Number);
    expect(sy).toBeGreaterThan(0.95);
    expect(sx).toBeLessThan(1.01);
    dispatchEvent(new PointerEvent("pointerup"));
  });

  it("gives a soft press and draws water rings, a slash and shards for a pointer only, not comic effects or glows, on the flat finder (.p3r-on)", async () => {
    motion(false);
    // jsdom has no 2D canvas: record what gets drawn instead
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (o, k) => (k in o ? o[k as string] : () => void calls.push(String(k))),
      set: (o, k, v) => ((o[k as string] = v), true),
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    off = install();
    document.documentElement.classList.add("p3r-on");
    document.body.innerHTML = '<button class="p3r-go">Search</button>';
    const b = document.querySelector("button")!;
    const set = vi.spyOn(b.style, "setProperty");
    b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    const [sx, sy] = String(set.mock.calls.at(-1)![1]).split(" ").map(Number);
    expect(sy).toBeGreaterThan(0.9);
    expect(sx).toBeLessThan(1.05);
    dispatchEvent(new PointerEvent("pointerup"));
    b.click(); // detail 0: what Enter in a field sends to the submit button
    await new Promise((r) => setTimeout(r, 60));
    expect(calls).not.toContain("fill");
    b.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    await vi.waitFor(() => expect(calls).toContain("fill"), { timeout: 1000 }); // the slash and shards
    expect(calls.filter((c) => c === "ellipse").length).toBeGreaterThanOrEqual(2); // the two rings
    expect(calls).not.toContain("fillText"); // no comic lettering
    expect(Object.keys(ctx)).not.toContain("shadowBlur"); // flat: no glow
    await new Promise((r) => setTimeout(r, 650)); // 450 ms of effect, then nothing more is drawn
    calls.length = 0;
    await new Promise((r) => setTimeout(r, 60));
    expect(calls).not.toContain("ellipse");
  });

  it("never squashes the scrub slider, so the seek point stays under the cursor", async () => {
    motion(false);
    off = install();
    document.body.innerHTML = '<div role="slider" tabindex="0"></div>';
    const s = document.querySelector<HTMLElement>('[role="slider"]')!;
    const set = vi.spyOn(s.style, "setProperty");
    s.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    expect(set).not.toHaveBeenCalledWith("scale", expect.anything());
    dispatchEvent(new PointerEvent("pointerup"));
  });

  it("stops listening when a touch scrub is cancelled into a pan", () => {
    motion(false);
    off = install();
    document.body.innerHTML = '<div role="slider" tabindex="0"></div>';
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    document.querySelector('[role="slider"]')!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    dispatchEvent(new PointerEvent("pointercancel"));
    for (const t of ["pointermove", "pointerup", "pointercancel"]) {
      const added = add.mock.calls.find(([type]) => type === t)![1];
      expect(remove).toHaveBeenCalledWith(t, added);
    }
  });

  it("lets go of a held button when reduced motion turns on mid-hold", async () => {
    const mq = { matches: false, onchange: () => {}, addEventListener(_: string, f: () => void) { mq.onchange = f; }, removeEventListener() {} };
    vi.stubGlobal("matchMedia", () => mq);
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => setTimeout(() => f(performance.now()), 16));
    off = install();
    document.body.innerHTML = "<button>Go</button>";
    const b = document.querySelector("button")!;
    const set = vi.spyOn(b.style, "setProperty");
    const unset = vi.spyOn(b.style, "removeProperty");
    b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    expect(set).toHaveBeenCalledWith("scale", expect.any(String));
    mq.matches = true;
    mq.onchange();
    dispatchEvent(new PointerEvent("pointerup"));
    expect(unset).toHaveBeenCalledWith("scale");
    set.mockClear();
    await new Promise((r) => setTimeout(r, 60));
    expect(set).not.toHaveBeenCalled(); // the frame loop no longer steps it
  });

  it("does nothing under reduced motion: no squash, no effects canvas", async () => {
    motion(true);
    off = install();
    document.body.innerHTML = '<button class="wallpaper">Save</button>';
    const b = document.querySelector("button")!;
    const set = vi.spyOn(b.style, "setProperty");
    b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    b.click();
    await new Promise((r) => setTimeout(r, 60));
    expect(set).not.toHaveBeenCalled();
    expect(document.querySelector("canvas.sakuga-fx")).toBeNull();
  });
});
