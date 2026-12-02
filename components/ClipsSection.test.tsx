import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { ClipsSection } from "./ClipsSection";
import { asFetchMock } from "@/lib/testUtils";

describe("ClipsSection", () => {
  beforeEach(() => {
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    HTMLMediaElement.prototype.pause = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows a loading state initially", () => {
    global.fetch = asFetchMock(vi.fn(() => new Promise(() => {})));
    const { getByText } = render(<ClipsSection />);
    expect(getByText(/loading clips/i)).toBeTruthy();
  });

  it("shows an empty state when no clips are uploaded, not an error", async () => {
    global.fetch = asFetchMock(
      vi.fn().mockResolvedValue({ json: () => Promise.resolve({ clips: [] }) }),
    );
    const { getByText } = render(<ClipsSection />);

    await waitFor(() => expect(getByText(/no clips uploaded yet/i)).toBeTruthy());
  });

  it("renders a card per clip", async () => {
    global.fetch = asFetchMock(
      vi.fn().mockResolvedValue({
        json: () =>
          Promise.resolve({
            clips: [
              { filename: "ace_on_bind.mp4", url: "/clips/ace_on_bind.mp4", title: "ace on bind" },
              { filename: "1v5_clutch.mp4", url: "/clips/1v5_clutch.mp4", title: "1v5 clutch" },
            ],
          }),
      }),
    );

    const { getByText } = render(<ClipsSection />);

    await waitFor(() => expect(getByText("ace on bind")).toBeTruthy());
    expect(getByText("1v5 clutch")).toBeTruthy();
  });

  it("opens the modal on card click, and closes it again via the Close button", async () => {
    global.fetch = asFetchMock(
      vi.fn().mockResolvedValue({
        json: () =>
          Promise.resolve({
            clips: [{ filename: "ace_on_bind.mp4", url: "/clips/ace_on_bind.mp4", title: "ace on bind" }],
          }),
      }),
    );

    const { getByText, container } = render(<ClipsSection />);
    await waitFor(() => expect(getByText("ace on bind")).toBeTruthy());

    const card = container.querySelector("button")!;
    fireEvent.click(card);

    // The modal renders a second video element (the fuller-view one) -
    // confirms the modal genuinely opened, not just internal state changing.
    await waitFor(() => expect(container.querySelectorAll("video").length).toBe(2));

    fireEvent.click(getByText("Close"));
    await waitFor(() => expect(container.querySelectorAll("video").length).toBe(1));
  });

  const short = (id: string, title: string, views: number) => ({
    id, title, thumbnail: `https://i.ytimg.com/vi/${id}/hq.jpg`, views, likes: 1, published_at: "", url: "https://evil.example/",
  });
  const CLIPS = { clips: [{ filename: "ace.mp4", url: "/clips/ace.mp4", title: "ace on bind" }] };
  const backend = (shorts: () => Promise<unknown>) => {
    const mock = vi.fn((url: string) =>
      url === "/api/public/shorts" ? shorts() : Promise.resolve({ json: () => Promise.resolve(CLIPS) }),
    );
    global.fetch = asFetchMock(mock);
    return mock;
  };

  it("shows the Shorts as links to YouTube with compact views, and never asks for the uploaded clips", async () => {
    const mock = backend(() =>
      Promise.resolve({ json: () => Promise.resolve({ shorts: [short("aaaaaaaaaa1", "Ace", 1_234_567), short("not-an-id", "Bad", 5)] }) }),
    );
    const { getByText, queryByText, container } = render(<ClipsSection />);

    await waitFor(() => expect(getByText("Ace")).toBeTruthy());
    expect(getByText("1.2M views")).toBeTruthy();
    expect(queryByText("Bad")).toBeNull();
    const link = container.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("https://www.youtube.com/shorts/aaaaaaaaaa1");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(mock).not.toHaveBeenCalledWith("/api/public/clips");
  });

  it.each([
    ["is empty", () => Promise.resolve({ json: () => Promise.resolve({ shorts: [] }) })],
    ["fails", () => Promise.reject(new Error("network error"))],
  ])("falls back to the uploaded clips when the Shorts request %s", async (_, shorts) => {
    backend(shorts);
    const { getByText } = render(<ClipsSection />);
    await waitFor(() => expect(getByText("ace on bind")).toBeTruthy());
  });
});
