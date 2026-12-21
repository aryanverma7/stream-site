import { describe, expect, it, vi, afterEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";
import { ProjectView } from "./ProjectView";
import { editorBackend } from "@/lib/testUtils";
import { startUpload } from "@/lib/useTransfers";

vi.mock("@/lib/useTransfers", async (orig) => ({ ...(await orig<typeof import("@/lib/useTransfers")>()), startUpload: vi.fn(async () => {}) }));

const t = (id: number, name: string, status: string, open_comments: number, created_at: number) => ({
  id, project_id: 12, name, kind: "edit", status, open_comments, created_at, latest_version: 1, has_new: false, source_project_ids: [],
});
const PROJECT = {
  project: { id: 12, name: "Ranked grind", kind: "vod" },
  edits: [t(1, "Bravo", "cutting", 0, 10), t(2, "Alpha", "in_review", 5, 20), t(3, "Charlie", "in_review", 2, 30)],
};
const names = (container: HTMLElement) => [...container.querySelectorAll("li a:first-of-type")].map((a) => a.textContent);

describe("ProjectView", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sorts newest first by default, by open comments or name on request, and filters by status", async () => {
    editorBackend({ "/projects/12": PROJECT, "/deletions": { pending: [] } });
    const { findByText, getByLabelText, container } = render(<ProjectView projectId={12} role="editor" username="cutter" />);
    await findByText("Alpha");
    expect(names(container)).toEqual(["Charlie", "Alpha", "Bravo"]);

    fireEvent.change(getByLabelText("Sort"), { target: { value: "comments" } });
    expect(names(container)).toEqual(["Alpha", "Charlie", "Bravo"]);
    fireEvent.change(getByLabelText("Sort"), { target: { value: "name" } });
    expect(names(container)).toEqual(["Alpha", "Bravo", "Charlie"]);
    fireEvent.change(getByLabelText("Filter by status"), { target: { value: "cutting" } });
    expect(names(container)).toEqual(["Bravo"]);
  });

  it("creates an edit by name, and hides Delete project from the editor", async () => {
    const fetchMock = editorBackend({ "/projects/12": PROJECT, "/deletions": { pending: [] }, "POST /projects/12/edits": { id: 9 } });
    const { findByLabelText, getByRole, queryByRole } = render(<ProjectView projectId={12} role="editor" username="cutter" />);
    fireEvent.change(await findByLabelText("New video or clip name"), { target: { value: "Ace clutch" } });
    fireEvent.click(getByRole("button", { name: "Create" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => i?.method === "POST")).toBe(true));
    const post = fetchMock.mock.calls.find(([, i]) => i?.method === "POST")!;
    expect(JSON.parse(String(post[1]!.body))).toEqual({ name: "Ace clutch" });
    expect(queryByRole("button", { name: "Delete project" })).toBeNull();
  });

  it("takes the video in the same step: names the output after the file, creates it and starts v1's upload", async () => {
    editorBackend({ "/projects/12": PROJECT, "/deletions": { pending: [] }, "POST /projects/12/edits": { id: 9 } });
    const { findByLabelText, getByRole } = render(<ProjectView projectId={12} role="editor" username="cutter" />);
    const file = new File(["x"], "Ace clutch.mp4", { type: "video/mp4" });
    fireEvent.change(await findByLabelText("Video file"), { target: { files: [file] } });
    // a second pick renames it while the name is still the first file's
    fireEvent.change(await findByLabelText("Video file"), { target: { files: [new File(["x"], "Wrong one.mp4")] } });
    expect((await findByLabelText("New video or clip name") as HTMLInputElement).value).toBe("Wrong one");
    fireEvent.change(await findByLabelText("Video file"), { target: { files: [file] } });
    expect((await findByLabelText("New video or clip name") as HTMLInputElement).value).toBe("Ace clutch");
    fireEvent.click(getByRole("button", { name: "Create and upload" }));
    await waitFor(() => expect(startUpload).toHaveBeenCalledWith({ editId: 9, projectId: 12 }, file));
    expect(window.location.hash).toBe("#/p/12/t/9");
    window.location.hash = "";
  });

  it("disables New edit while the project's delete is pending, and shows it with Undo", async () => {
    editorBackend({
      "/projects/12": PROJECT,
      "/deletions": { pending: [{ id: 4, kind: "project", target_id: 12, label: "Ranked grind", requested_by: "aryan", delete_at: 1, remaining_seconds: 1800, status: "pending" }] },
    });
    const { findByText, getByLabelText, getByRole, queryByRole } = render(<ProjectView projectId={12} role="admin" username="aryan" />);
    await findByText("Deleting in 30 min");
    fireEvent.change(getByLabelText("New video or clip name"), { target: { value: "x" } });
    expect((getByRole("button", { name: "Create" }) as HTMLButtonElement).disabled).toBe(true);
    expect(getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(queryByRole("button", { name: "Delete project" })).toBeNull();
  });

  it("a tape with one output takes its next version on the project page", async () => {
    editorBackend({ "/projects/12": { project: { id: 12, name: "Clip", kind: "tape" }, edits: [t(5, "Clip", "cutting", 0, 10)] }, "/deletions": { pending: [] } });
    const { findByLabelText } = render(<ProjectView projectId={12} role="editor" username="cutter" />);
    const file = new File(["x"], "v2.mp4", { type: "video/mp4" });
    fireEvent.change(await findByLabelText(/Drop a new version here/), { target: { files: [file] } });
    expect(startUpload).toHaveBeenCalledWith({ editId: 5, projectId: 12 }, file, expect.any(Function));
  });

  it("shows no project-level upload for a VOD project", async () => {
    editorBackend({ "/projects/12": { ...PROJECT, edits: [PROJECT.edits[0]] }, "/deletions": { pending: [] } });
    const { findByText, queryByText } = render(<ProjectView projectId={12} role="editor" username="cutter" />);
    await findByText("Bravo");
    expect(queryByText(/Drop a new version here/)).toBeNull();
  });
});
