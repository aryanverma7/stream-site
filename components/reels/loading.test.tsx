import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Frame, Loader, Waiting } from "./Parts";
import { ReelWaiting } from "./Placeholders";

describe("Frame", () => {
  const setup = () => {
    const { container } = render(
      <Frame>
        <video />
      </Frame>,
    );
    const video = container.querySelector("video")!;
    return { video, waits: () => !!container.querySelector(".rr-buffer") };
  };

  it("waits for the first frame, then only while it plays and has run dry", () => {
    const { video, waits } = setup();
    expect(waits()).toBe(true);
    fireEvent.loadedData(video);
    fireEvent.waiting(video); // paused: a jump along the timeline
    expect(waits()).toBe(false);
    Object.defineProperty(video, "paused", { value: false });
    fireEvent.waiting(video);
    fireEvent.timeUpdate(video); // still dry
    expect(waits()).toBe(true);
    fireEvent.playing(video);
    expect(waits()).toBe(false);
    fireEvent.waiting(video);
    Object.defineProperty(video, "currentTime", { value: 3 }); // it went on, whatever else the browser says
    fireEvent.timeUpdate(video);
    expect(waits()).toBe(false);
    fireEvent.waiting(video);
    fireEvent.pause(video);
    expect(waits()).toBe(false);
  });

  it("gives way to an error, comes back on a retry, and ends when the browser stops loading", () => {
    const { video, waits } = setup();
    fireEvent.error(video);
    expect(waits()).toBe(false);
    fireEvent.loadStart(video);
    expect(waits()).toBe(true);
    fireEvent.suspend(video);
    expect(waits()).toBe(false);
  });
});

describe("placeholders", () => {
  it("say it once and hide the rest", () => {
    render(
      <Waiting label="Loading the reels">
        <button type="button">Not real</button>
      </Waiting>,
    );
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent("Loading the reels");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("every layout of a reel draws without its row", () => {
    for (const view of ["rate", "review", "friends", "compare"] as const) {
      const { container, unmount } = render(<ReelWaiting n={1} view={view} />);
      expect(screen.getAllByRole("status")).toHaveLength(1);
      expect(container.querySelector(".rr-frame")).not.toBeNull();
      expect(container.querySelector("video")).toBeNull();
      unmount();
    }
  });
});

describe("Loader", () => {
  it("is a status while on, and silent while it leaves", () => {
    const { container, rerender } = render(<Loader label="Loading the reels" on />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading the reels");
    rerender(<Loader label="Loading the reels" on={false} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.querySelector("[data-leaving]")).not.toBeNull(); // its end is in e2e/reels.spec.ts: jsdom has no animations
  });
});
