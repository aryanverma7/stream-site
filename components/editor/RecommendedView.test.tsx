import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { RecommendedView, WATCH_FIRST } from "./RecommendedView";
import { editorBackend } from "@/lib/testUtils";
import { TYPE_LENGTH, type Ref } from "@/lib/useRefs";

const LIST = "/refs?q=&game=&tag=&status=live&folder=";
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

  it("locks Archive and Move for the editor until the reel is seen, and never offers Delete", async () => {
    editorBackend({ [LIST]: { refs: [ig, seen] } });
    render(<RecommendedView role="editor" />);
    const card = (await screen.findByText("Fast hook")).closest("li")!;
    expect(within(card).getByText(WATCH_FIRST)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Archive" })).toBeDisabled();
    expect(within(card).getByRole("button", { name: "Move to folder" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(within(card).getByText("Not watched yet")).toBeInTheDocument();
    const done = screen.getByText("Captions on beat").closest("li")!;
    expect(within(done).getByRole("button", { name: "Archive" })).toBeEnabled();
    expect(within(done).getByRole("button", { name: "Move to folder" })).toBeEnabled();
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

  it("requires the length for a YouTube link and sends it", async () => {
    const mock = editorBackend({ [LIST]: { refs: [] }, "POST /refs": { id: 9 } });
    render(<RecommendedView role="admin" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a reel" }));
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "https://youtube.com/shorts/dQw4w9WgXcQ" } });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Story arc" } });
    expect(screen.getByText("Required for YouTube: the reel's length, from the player.")).toBeInTheDocument();
    expect(screen.getByLabelText("Length in seconds")).toBeRequired();
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Length in seconds"), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(mock.mock.calls.some((c) => c[1]?.method === "POST")).toBe(true));
    const body = JSON.parse(String(mock.mock.calls.find((c) => c[1]?.method === "POST")![1]!.body));
    expect(body).toEqual({ url: "https://youtube.com/shorts/dQw4w9WgXcQ", title: "Story arc", game: "", tags: [], duration_s: 45 });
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

  it("shows folders with counts and filters by the one picked", async () => {
    const mock = editorBackend({
      [LIST]: { refs: [{ ...seen, folder: "Hooks" }] },
      "/refs/folders": { folders: [{ name: "Hooks", count: 1 }] },
      "/refs?q=&game=&tag=&status=live&folder=Hooks": { refs: [{ ...seen, folder: "Hooks" }] },
      "/refs?q=&game=&tag=&status=archived&folder=": { refs: [] },
    });
    render(<RecommendedView role="admin" />);
    const row = await screen.findByRole("group", { name: "Folders" });
    expect(within(row).getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(await within(row).findByRole("button", { name: "Hooks (1)" }));
    expect(within(row).getByRole("button", { name: "Hooks (1)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Captions on beat").closest("li")).toHaveTextContent("Folder: Hooks");
    fireEvent.click(within(row).getByRole("button", { name: "Archived" }));
    expect(await screen.findByText("Nothing archived.")).toBeInTheDocument();
    const urls = mock.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.endsWith("folder=Hooks"))).toBe(true);
  });

  it("moves a reel to a folder and out of it", async () => {
    const mock = editorBackend({
      [LIST]: { refs: [{ ...seen, folder: "Old" }] },
      "/refs/folders": { folders: [{ name: "Old", count: 1 }] },
      "POST /refs/4/folder": (b: { folder: string | null }) => ({ ...seen, folder: b.folder }),
    });
    render(<RecommendedView role="editor" />);
    const card = (await screen.findByText("Captions on beat")).closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: "Move to folder" }));
    expect(within(card).getByLabelText("Folder")).toHaveValue("Old");
    fireEvent.change(within(card).getByLabelText("Folder"), { target: { value: " Pacing " } });
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    await act(async () => {});
    fireEvent.click(within(card).getByRole("button", { name: "Move to folder" }));
    fireEvent.click(within(card).getByRole("button", { name: "Remove from folder" }));
    await act(async () => {});
    const sent = mock.mock.calls.filter((c) => String(c[0]).endsWith("/refs/4/folder")).map((c) => JSON.parse(String(c[1]!.body)));
    expect(sent).toEqual([{ folder: "Pacing" }, { folder: null }]);
  });

  it("filters by a clicked tag", async () => {
    const mock = editorBackend({ [LIST]: { refs: [ig] }, "/refs?q=&game=&tag=hook&status=live&folder=": { refs: [ig] } });
    render(<RecommendedView role="admin" />);
    fireEvent.click(await screen.findByRole("button", { name: "Show reels tagged hook" }));
    expect(await screen.findByRole("button", { name: "Stop filtering by tag hook" })).toBeInTheDocument();
    expect(mock.mock.calls.some((c) => String(c[0]).includes("tag=hook"))).toBe(true);
  });
});
