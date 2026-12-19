import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { RecommendedView, WATCH_FIRST } from "./RecommendedView";
import { editorBackend } from "@/lib/testUtils";
import { TYPE_LENGTH, type Ref } from "@/lib/useRefs";

const LIST = "/refs?q=&game=&tag=&status=live";
const ig: Ref = {
  id: 3, kind: "instagram", title: "Fast hook", game: "Valorant", tags: ["hook"], url: "https://www.instagram.com/reel/DgQdVP6TsT1/",
  source_url: null, drive_file_id: null, duration_s: 10, added_by: "aryan", created_at: 0, status: "live",
  watched_at: null, watched_pct: 0, last_played_at: null, play_pressed: false, visible_s: 0,
};
const seen: Ref = { ...ig, id: 4, title: "Captions on beat", tags: [], watched_at: 99, watched_pct: 1 };

class IO {
  constructor(private cb: (e: { intersectionRatio: number }[]) => void) {}
  observe() {
    this.cb([{ intersectionRatio: 1 }]);
  }
  disconnect() {}
}

describe("RecommendedView", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.location.hash = "";
  });

  it("locks Archive and Delete for the editor until the reel is seen", async () => {
    editorBackend({ [LIST]: { refs: [ig, seen] } });
    render(<RecommendedView role="editor" />);
    const card = (await screen.findByText("Fast hook")).closest("li")!;
    expect(within(card).getByText(WATCH_FIRST)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Archive" })).toBeDisabled();
    expect(within(card).getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(within(card).getByText("Not watched yet")).toBeInTheDocument();
    const done = screen.getByText("Captions on beat").closest("li")!;
    expect(within(done).getByRole("button", { name: "Archive" })).toBeEnabled();
    expect(within(done).getByText("Seen")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a reel" })).toBeNull();
    expect(screen.getByText(/1 not watched yet/)).toBeInTheDocument();
  });

  it("asks the streamer for the length when the hub could not read it", async () => {
    const mock = editorBackend({ [LIST]: { refs: [] }, "POST /refs": { status: 400, body: { error: TYPE_LENGTH } } });
    render(<RecommendedView role="admin" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a reel" }));
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "https://www.instagram.com/reel/DhBTm0jh8Ew/" } });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Zoom cuts" } });
    fireEvent.change(screen.getByLabelText("Tags"), { target: { value: "Zoom, cuts" } });
    expect(screen.getByText("Optional: the hub reads it from Instagram.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(TYPE_LENGTH);
    expect(screen.getByLabelText("Length in seconds")).toBeRequired();
    const body = JSON.parse(String(mock.mock.calls.find((c) => c[1]?.method === "POST")![1]!.body));
    expect(body).toEqual({ url: "https://www.instagram.com/reel/DhBTm0jh8Ew/", title: "Zoom cuts", game: "", tags: ["zoom", "cuts"] });
  });

  it("reports an Instagram view: a click into the embed and the seconds it was on screen", async () => {
    vi.stubGlobal("IntersectionObserver", IO);
    const mock = editorBackend({ [LIST]: { refs: [ig] }, "POST /refs/3/view": { ...ig, play_pressed: true, visible_s: 3, watched_pct: 0.3 } });
    const { unmount } = render(<RecommendedView role="editor" refId={3} />);
    const frame = (await screen.findByTitle("Fast hook on Instagram")) as HTMLIFrameElement;
    expect(frame.src).toBe("https://www.instagram.com/reel/DgQdVP6TsT1/embed/");
    frame.focus();
    vi.spyOn(document, "activeElement", "get").mockReturnValue(frame);
    act(() => void window.dispatchEvent(new Event("blur")));
    await act(() => new Promise((r) => setTimeout(r, 2200))); // real seconds: the player counts once a second
    unmount();
    const call = mock.mock.calls.find((c) => String(c[0]).endsWith("/refs/3/view"))!;
    const sent = JSON.parse(String(call[1]!.body));
    expect(sent.play_pressed).toBe(true);
    expect(sent.visible_s).toBeGreaterThanOrEqual(1);
    vi.unstubAllGlobals();
  });

  it("filters by a clicked tag", async () => {
    const mock = editorBackend({ [LIST]: { refs: [ig] }, "/refs?q=&game=&tag=hook&status=live": { refs: [ig] } });
    render(<RecommendedView role="admin" />);
    fireEvent.click(await screen.findByRole("button", { name: "Show reels tagged hook" }));
    expect(await screen.findByRole("button", { name: "Stop filtering by tag hook" })).toBeInTheDocument();
    expect(mock.mock.calls.some((c) => String(c[0]).includes("tag=hook"))).toBe(true);
  });
});
