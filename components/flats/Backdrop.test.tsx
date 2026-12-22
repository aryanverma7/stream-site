import { readFileSync } from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Backdrop, canvasScale, nextScale } from "./Backdrop";

describe("Backdrop", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("draws only the water canvas, over a CSS gradient that stays when there is no WebGL", () => {
    const { container } = render(<Backdrop moon />);
    const sky = container.querySelector(".p3r-sky")!;
    expect([...sky.children].map((c) => c.tagName)).toEqual(["CANVAS"]);
    expect(sky.querySelector("canvas")!.dataset.motion).toBeUndefined(); // jsdom has no WebGL: nothing started
    expect(readFileSync(path.join(__dirname, "flats.css"), "utf8")).toMatch(/\.p3r-sky \{[^}]*linear-gradient/);
  });

  it("starts at scale 1 and never needs more than 2.4 megapixels", () => {
    expect(canvasScale(1000, 800, 1)).toBe(1);
    const s = canvasScale(2560, 1300, 1);
    expect(2560 * s * 1300 * s).toBeCloseTo(2.4e6, 0);
  });

  it("drops a quarter when frames average over 40 ms, down to 0.4", () => {
    expect(nextScale(1, 33)).toBe(1);
    expect(nextScale(1, 45)).toBe(0.75);
    expect(nextScale(0.45, 45)).toBe(0.4);
    expect(nextScale(0.4, 45)).toBe(0.4);
  });

  it("loops with the moon on, and draws one still frame without it or under reduced motion", () => {
    const moons: number[] = [];
    const gl = new Proxy({} as Record<string, unknown>, {
      get: (_, k) => {
        if (k === "getUniformLocation") return (_p: unknown, n: string) => n;
        if (k === "getProgramParameter") return () => true;
        if (k === "uniform1f") return (n: string, v: number) => void (n === "uMoon" && moons.push(v));
        return () => ({});
      },
    });
    vi.stubGlobal("WebGLRenderingContext", class {});
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(gl as unknown as RenderingContext as never);
    const reduce = (matches: boolean) => vi.stubGlobal("matchMedia", () => ({ matches }));
    const raf = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);

    reduce(false);
    const { container, rerender, unmount } = render(<Backdrop moon />);
    const motion = () => container.querySelector("canvas")!.dataset.motion;
    expect([motion(), moons.at(-1), raf.mock.calls.length]).toEqual(["loop", 1, 1]);
    rerender(<Backdrop moon={false} />);
    expect([motion(), moons.at(-1), raf.mock.calls.length]).toEqual(["still", 0, 1]);
    unmount();

    reduce(true);
    const still = render(<Backdrop moon />);
    expect(still.container.querySelector("canvas")!.dataset.motion).toBe("still");
    expect(moons.at(-1)).toBe(1);
    expect(raf.mock.calls.length).toBe(1);
  });
});
