import { describe, expect, it, vi, afterEach } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { CheckBadges, IterationCard, IterationDetails } from "./IterationCard";
import type { Checks, Iteration } from "@/lib/useEdit";
import type { Edit } from "@/lib/useProject";
import { editorBackend } from "@/lib/testUtils";

vi.mock("@/lib/mediaChecks", async (orig) => ({
  ...(await orig<typeof import("@/lib/mediaChecks")>()),
  measureMedia: vi.fn(async () => ({ width: 1920, height: 1080, duration_s: 10, fps: 60, bitrate_mbps: 55 })),
  thumbnail: vi.fn(async () => "QUJD"),
}));

const it2 = (over: Partial<Iteration> = {}): Iteration => ({
  id: 2, edit_id: 5, version: 2, filename: "cut2.mp4", size: 1, status: "ready", drive_file_id: "FILE_2",
  uploaded_at: 100, created_at: 100, checks: { duration_s: 3725.4 } as Checks, has_thumbnail: false, ...over,
});
const edit = { id: 5, project_id: 12, name: "Jett dash", kind: "edit", status: "in_review" } as unknown as Edit;

describe("CheckBadges", () => {
  afterEach(() => vi.restoreAllMocks());

  it("says 'Checks pending' when nothing was measured yet", () => {
    expect(render(<CheckBadges checks={null} />).container.textContent).toBe("Checks pending");
  });

  it("shows each state with the value in the tooltip, and anything odd as unknown", () => {
    const checks = { resolution: { state: "pass", value: "1920x1080" }, fps: { state: "bogus", value: 59.94 } } as unknown as Checks;
    const { getByText } = render(<CheckBadges checks={checks} />);
    expect(getByText("Resolution pass").getAttribute("title")).toBe("Resolution: 1920x1080");
    expect(getByText("Frame rate unknown").getAttribute("title")).toBe("Frame rate: 59.94");
    expect(getByText("Bitrate unknown").getAttribute("title")).toBe("Bitrate: not measured");
  });
});

describe("IterationCard", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the duration and downloads from a new-tab link to Google", () => {
    editorBackend({ "/iterations/2": { comments: [] } });
    const { getByText, getByRole } = render(<IterationCard iteration={it2()} edit={edit} role="editor" onStatus={() => {}} locked={false} />);
    expect(getByText("1:02:05")).toBeTruthy();
    const link = getByRole("link", { name: "Download" });
    expect(link.getAttribute("href")).toBe("https://drive.usercontent.google.com/download?id=FILE_2&export=download");
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it("shows m:ss under an hour, and a disabled Download while a delete is live", () => {
    editorBackend({ "/iterations/2": { comments: [] } });
    const { getByText, getByRole } = render(<IterationCard iteration={it2({ checks: { duration_s: 222 } as Checks })} edit={edit} role="editor" onStatus={() => {}} locked />);
    expect(getByText("3:42")).toBeTruthy();
    expect((getByRole("button", { name: "Download" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("opens the player from the thumbnail, the version number and Play, with Play outside the hover menu", () => {
    editorBackend({ "/iterations/2": { comments: [] } });
    const { container, getByRole } = render(<IterationCard iteration={it2()} edit={edit} role="editor" onStatus={() => {}} locked={false} />);
    const play = "#/p/12/t/5/v/2";
    expect(getByRole("link", { name: "v2" }).getAttribute("href")).toBe(play);
    const link = getByRole("link", { name: "Play" });
    expect(link.getAttribute("href")).toBe(play);
    expect(link.closest(".sm\\:hidden")).toBeNull();
    const thumb = container.querySelector("a[aria-hidden]")!;
    expect(thumb.getAttribute("href")).toBe(play);
    expect(thumb.getAttribute("tabindex")).toBe("-1");
  });

  it("does not link a version that is not ready", () => {
    const { queryByRole, container } = render(<IterationCard iteration={it2({ status: "uploading" })} edit={edit} role="editor" onStatus={() => {}} locked={false} />);
    expect(queryByRole("link", { name: "v2" })).toBeNull();
    expect(queryByRole("link", { name: "Play" })).toBeNull();
    expect(container.querySelector("a[aria-hidden]")).toBeNull();
  });
});

describe("IterationCard Cancel this upload", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("an orphaned upload can be cancelled by either role after a confirm, then the edit refreshes", async () => {
    const fetchMock = editorBackend({ "POST /iterations/2/abandon": { id: 2, status: "abandoned" } });
    const onChanged = vi.fn();
    const { getByRole, findByRole, queryByRole } = render(<IterationCard iteration={it2({ status: "uploading" })} edit={edit} role="editor" onStatus={() => {}} locked={false} onChanged={onChanged} />);
    const abandons = () => fetchMock.mock.calls.filter(([u, i]) => u === "/api/editor/iterations/2/abandon" && i?.method === "POST");
    fireEvent.click(getByRole("button", { name: "Cancel this upload" }));
    fireEvent.click(await findByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(queryByRole("alertdialog")).toBeNull());
    expect(abandons()).toHaveLength(0);
    fireEvent.click(getByRole("button", { name: "Cancel this upload" }));
    expect(getByRole("alertdialog", { name: "Cancel the upload of v2?" })).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Cancel upload" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(abandons()).toHaveLength(1);
  });

  it("tells anyone who opens it that an upload stopped, and what to do", () => {
    const stuck = render(<IterationCard iteration={it2({ status: "uploading" })} edit={edit} role="editor" onStatus={() => {}} locked={false} />);
    expect(stuck.getByRole("alert").textContent).toMatch(/hasn.t finished\. Unless it is still going on another computer, drop .* again/);
    stuck.unmount();
    const gone = render(<IterationCard iteration={it2({ status: "abandoned" })} edit={edit} role="editor" onStatus={() => {}} locked={false} />);
    expect(gone.getByRole("alert").textContent).toMatch(/Upload the video again/);
  });

  it("is not offered on a ready version, nor for an upload this tab is sending", async () => {
    editorBackend({ "/iterations/2": { comments: [] } });
    const ready = render(<IterationCard iteration={it2()} edit={edit} role="admin" onStatus={() => {}} locked={false} />);
    expect(ready.queryByRole("button", { name: "Cancel this upload" })).toBeNull();
    ready.unmount();
    localStorage.setItem("editor.uploads", JSON.stringify([{ editId: 5, projectId: 12, name: "x.mp4", size: 1, lastModified: 1, iterationId: 2, version: 2, uploadUrl: "u", sent: 0 }]));
    vi.resetModules(); // the transfers store reads storage once
    const { IterationCard: Card } = await import("./IterationCard");
    const mine = render(<Card iteration={it2({ status: "uploading" })} edit={edit} role="admin" onStatus={() => {}} locked={false} />);
    expect(mine.queryByRole("button", { name: "Cancel this upload" })).toBeNull();
  });
});

describe("IterationCard Add comment", () => {
  it("sets the one-shot flag and goes to the version", () => {
    editorBackend({ "/iterations/2": { comments: [] } });
    sessionStorage.clear();
    const { getByRole } = render(<IterationCard iteration={it2()} edit={edit} role="editor" onStatus={() => {}} locked={false} />);
    fireEvent.click(getByRole("button", { name: "Add comment" }));
    expect(sessionStorage.getItem("editor.openComposer")).toBe("2");
    expect(window.location.hash).toBe("#/p/12/t/5/v/2");
  });
});

describe("IterationCard Edit checklist and summary", () => {
  it("Edit checklist sets its own one-shot flag and goes to the version", () => {
    editorBackend({ "/iterations/2": { comments: [] } });
    sessionStorage.clear();
    const { getByRole } = render(<IterationCard iteration={it2()} edit={edit} role="editor" onStatus={() => {}} locked={false} />);
    fireEvent.click(getByRole("button", { name: "Edit checklist" }));
    expect(sessionStorage.getItem("editor.openChecklist")).toBe("2");
    expect(window.location.hash).toBe("#/p/12/t/5/v/2");
  });

  it("shows a summary card with open Fix and Question counts", async () => {
    editorBackend({
      "/iterations/2": {
        comments: [
          { resolved: true, kind: "fix", carried: false },
          { resolved: false, kind: "fix", carried: true },
          { resolved: false, kind: "question", carried: false },
          { resolved: false, kind: "keep", carried: false },
        ],
      },
    });
    const { findByLabelText } = render(<IterationCard iteration={it2()} edit={edit} role="editor" onStatus={() => {}} locked={false} />);
    const card = await findByLabelText("Comment summary");
    expect(card).toHaveTextContent("1 of 4 resolved");
    expect(card).toHaveTextContent("1 Fix open");
    expect(card).toHaveTextContent("1 Question open");
    expect(card).toHaveTextContent("1 on the checklist");
  });

  it("flags a version the uploader's browser could not play", () => {
    const { getByText } = render(<CheckBadges checks={{ playable: false } as Checks} />);
    expect(getByText("Won't play in some browsers")).toBeInTheDocument();
  });
});

describe("IterationDetails", () => {
  it("builds Download and Open in Drive from the file id, never asking for a media link, and shows the duration", async () => {
    const fetchMock = editorBackend({ "/iterations/2": { iteration: it2(), comments: [] } });
    const { findByRole, getByRole, getByText } = render(<IterationDetails iterationId={2} />);
    expect((await findByRole("link", { name: "Download" })).getAttribute("href")).toBe("https://drive.usercontent.google.com/download?id=FILE_2&export=download");
    expect(getByRole("link", { name: /Open in Drive/ }).getAttribute("href")).toBe("https://drive.google.com/file/d/FILE_2/view");
    expect(getByText("1:02:05")).toBeTruthy();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("media-link"))).toBe(false);
  });
});

describe("IterationCard Run checks", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("a ready version with no checks offers Run checks: the same file is measured and PUT, then the edit refreshes", async () => {
    const fetchMock = editorBackend({ "/iterations/2": { comments: [] }, "PUT /iterations/2/media": { id: 2 } });
    const onChanged = vi.fn();
    const { getByRole, getByLabelText, findByRole } = render(
      <IterationCard iteration={it2({ checks: null, size: 5 })} edit={edit} role="editor" onStatus={() => {}} locked={false} onChanged={onChanged} />,
    );
    const input = getByLabelText("File for v2's checks") as HTMLInputElement;
    const click = vi.spyOn(input, "click");
    fireEvent.click(getByRole("button", { name: "Run checks" }));
    expect(click).toHaveBeenCalled();

    fireEvent.change(input, { target: { files: [new File(["123"], "cut2.mp4")] } });
    expect((await findByRole("alert")).textContent).toBe("That is not v2's file: pick cut2.mp4 (0.0 MB)");

    fireEvent.change(input, { target: { files: [new File(["12345"], "cut2.mp4")] } });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const put = fetchMock.mock.calls.find(([u, i]) => u === "/api/editor/iterations/2/media" && i?.method === "PUT")!;
    expect(JSON.parse(String(put[1]!.body))).toMatchObject({ thumbnail_b64: "QUJD", checks: { fps: { state: "pass", value: 60 } } });
  });

  it("is not offered when checks exist, nor on a version still uploading", () => {
    editorBackend({ "/iterations/2": { comments: [] } });
    const has = render(<IterationCard iteration={it2()} edit={edit} role="admin" onStatus={() => {}} locked={false} />);
    expect(has.queryByRole("button", { name: "Run checks" })).toBeNull();
    has.unmount();
    const uploading = render(<IterationCard iteration={it2({ checks: null, status: "uploading" })} edit={edit} role="admin" onStatus={() => {}} locked={false} />);
    expect(uploading.queryByRole("button", { name: "Run checks" })).toBeNull();
  });
});
