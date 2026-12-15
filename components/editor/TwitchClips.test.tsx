import { describe, expect, it, vi, afterEach } from "vitest";
import { render, fireEvent, waitFor, within } from "@testing-library/react";
import { ProjectsView } from "./ProjectsView";
import { ProjectView } from "./ProjectView";
import { EditView } from "./EditView";
import { HomeView } from "./HomeView";
import { SourceLink } from "./TwitchClips";
import { editorBackend } from "@/lib/testUtils";
import { startUpload } from "@/lib/useTransfers";

vi.mock("@/lib/useTransfers", async (orig) => ({ ...(await orig<typeof import("@/lib/useTransfers")>()), startUpload: vi.fn(async () => {}) }));

const VOD_URL = "https://www.twitch.tv/videos/123";
const clip = {
  id: 7, name: "Ace from chat", stream_date: "2026-12-01", kind: "twitch", vod_status: "ready", vod_file_id: null, vod_filename: "", vod_size: null,
  download_clicked_at: null, edit_count: 1, has_new: false, created_at: 60, reel_edit_id: null, duration_s: null, source_url: VOD_URL, source_title: "Monday ranked",
};
const vod = { ...clip, id: 12, name: "Ranked grind", kind: "vod", vod_file_id: "FILE", vod_filename: "r.mp4", vod_size: 5, source_url: null, source_title: null };
const output = {
  id: 70, project_id: 7, name: "Ace from chat", kind: "clip", status: "in_review", notes: "", game: "Valorant", files_deleted_at: null,
  source_project_ids: [], created_at: 1, latest_version: 1, open_comments: 0,
};

function base(extra: Record<string, unknown> = {}) {
  return editorBackend({
    "/projects": { projects: [clip, vod] },
    "/projects/7": { project: clip, edits: [output] },
    "/edits/70": { edit: output, iterations: [] },
    "/games": { games: ["Valorant"] },
    "/deletions": { pending: [] },
    ...extra,
  });
}
const noVodActions = (root: HTMLElement) => {
  expect(within(root).queryByText(/download|open in drive|delete (vod|tape)/i)).toBeNull();
};

describe("clips from Twitch", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.location.hash = "";
  });

  it("lists only twitch projects in its section, with source, status and game and no VOD actions", async () => {
    base();
    const { findByText, getByRole } = render(<ProjectsView role="editor" username="cutter" />);
    const row = (await findByText("Ace from chat")).closest("li") as HTMLElement;
    const section = getByRole("heading", { name: "Clips from Twitch" }).parentElement!.parentElement!;
    expect([...section.querySelectorAll("li")]).toEqual([row]);
    expect(getByRole("heading", { name: "VODs" }).parentElement!.textContent).not.toContain("Ace from chat");
    expect(row.textContent).toMatch(/in review/i);
    expect(row.textContent).toContain("Valorant");
    expect(within(row).getByRole("link", { name: "Monday ranked" }).getAttribute("href")).toBe(VOD_URL);
    noVodActions(row);
  });

  it.each(["admin", "editor"] as const)("posts the form as %s and opens the new output", async (role) => {
    const fetchMock = base({ "POST /twitch-clips": { project: { ...clip, id: 8 }, edit: { ...output, id: 80, project_id: 8 } } });
    const { findByRole, getByLabelText, getByRole } = render(<ProjectsView role={role} username="x" />);
    fireEvent.click(await findByRole("button", { name: "New clip from Twitch" }));
    fireEvent.change(getByLabelText("Clip name"), { target: { value: " Ace " } });
    fireEvent.change(getByLabelText("Source VOD link"), { target: { value: ` ${VOD_URL} ` } });
    fireEvent.change(getByLabelText("Game"), { target: { value: "Valorant" } });
    fireEvent.change(getByLabelText("Stream date"), { target: { value: "2026-12-01" } });
    fireEvent.click(getByRole("button", { name: "Create" }));
    await waitFor(() => expect(window.location.hash).toBe("#/p/8/t/80"));
    const post = fetchMock.mock.calls.find(([, i]) => i?.method === "POST")!;
    expect(post[0]).toBe("/api/editor/twitch-clips");
    expect(JSON.parse(String(post[1]!.body))).toEqual({ name: "Ace", source_url: VOD_URL, stream_date: "2026-12-01", game: "Valorant" });
  });

  it("leaves out empty optional fields and shows the backend's 400 text", async () => {
    const error = "Paste the Twitch or YouTube VOD link the clip came from";
    const fetchMock = base({ "POST /twitch-clips": { status: 400, body: { error } } });
    const { findByRole, getByLabelText, getByRole } = render(<ProjectsView role="editor" username="cutter" />);
    fireEvent.click(await findByRole("button", { name: "New clip from Twitch" }));
    expect(getByRole("button", { name: "Create" })).toBeDisabled();
    fireEvent.change(getByLabelText("Clip name"), { target: { value: "Ace" } });
    fireEvent.change(getByLabelText("Source VOD link"), { target: { value: "nope" } });
    fireEvent.click(getByRole("button", { name: "Create" }));
    expect((await findByRole("alert")).textContent).toBe(error);
    const post = fetchMock.mock.calls.find(([, i]) => i?.method === "POST")!;
    expect(JSON.parse(String(post[1]!.body))).toEqual({ name: "Ace", source_url: "nope" });
    expect(getByRole("button", { name: "Create" })).toBeEnabled();
  });

  it("uploads the clip file in the same step as the details", async () => {
    base({ "POST /twitch-clips": { project: { ...clip, id: 8 }, edit: { ...output, id: 80, project_id: 8 } } });
    const { findByRole, getByLabelText, getByRole } = render(<ProjectsView role="editor" username="cutter" />);
    fireEvent.click(await findByRole("button", { name: "New clip from Twitch" }));
    fireEvent.change(getByLabelText("Clip name"), { target: { value: "Ace" } });
    fireEvent.change(getByLabelText("Source VOD link"), { target: { value: "https://www.twitch.tv/videos/1" } });
    const file = new File(["x"], "ace.mp4", { type: "video/mp4" });
    fireEvent.change(getByLabelText("Clip file"), { target: { files: [file] } });
    fireEvent.click(getByRole("button", { name: "Create and upload" }));
    await waitFor(() => expect(startUpload).toHaveBeenCalledWith({ editId: 80, projectId: 8 }, file));
    expect(window.location.hash).toBe("#/p/8/t/80");
  });

  it("shows the source on the project page, changes it, and offers no VOD actions or second output", async () => {
    const fetchMock = base({ "PATCH /projects/7": { status: 400, body: { error: "Bad link" } } });
    const { findByRole, getByLabelText, getByRole, queryByLabelText, container } = render(<ProjectView projectId={7} role="editor" username="cutter" />);
    const link = await findByRole("link", { name: "Monday ranked" });
    expect([link.getAttribute("target"), link.getAttribute("rel")]).toEqual(["_blank", "noopener noreferrer"]);
    expect(container.textContent).toContain("From Twitch · source: Monday ranked");
    expect(queryByLabelText("New video or clip name")).toBeNull();
    noVodActions(container);

    fireEvent.click(getByRole("button", { name: "Change link" }));
    fireEvent.change(getByLabelText("Source VOD link"), { target: { value: "https://youtu.be/abcdefghijk" } });
    fireEvent.click(getByRole("button", { name: "Save" }));
    expect((await findByRole("alert")).textContent).toBe("Bad link");
    const patch = fetchMock.mock.calls.find(([, i]) => i?.method === "PATCH")!;
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ source_url: "https://youtu.be/abcdefghijk" });
  });

  it("shows the source on the output page", async () => {
    base();
    const { findByRole, container } = render(<EditView projectId={7} editId={70} role="editor" username="cutter" />);
    expect((await findByRole("link", { name: "Monday ranked" })).getAttribute("href")).toBe(VOD_URL);
    noVodActions(container);
  });

  it("never lists a twitch project on Home, even if the backend sends one", async () => {
    base({ "/home": { vods_ready: [clip, vod], deletes_to_confirm: [clip], open_edits: [] } });
    const { findByText, queryByText } = render(<HomeView role="editor" username="cutter" />);
    await findByText("Ranked grind");
    expect(queryByText("Ace from chat")).toBeNull();
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "ftp://a/b", "//evil.example", ""])("renders %j as text, not a link", (source_url) => {
    const { container } = render(<SourceLink project={{ source_url, source_title: "Title" }} />);
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toBe("Title");
  });

  it.each(["http://a.example/", VOD_URL])("links %s, by address when there is no title", (source_url) => {
    const { getByRole } = render(<SourceLink project={{ source_url, source_title: null }} />);
    expect(getByRole("link", { name: source_url }).getAttribute("href")).toBe(source_url);
  });
});
