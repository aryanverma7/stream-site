import { describe, expect, it, vi, afterEach } from "vitest";
import { render } from "@testing-library/react";
import { FixListView } from "./FixListView";
import { editorBackend } from "@/lib/testUtils";

const item = (id: number, edit_id: number, comment = {}) => ({
  comment: { id, kind: "fix", body: `body ${id}`, start_s: 222.5, carried: false, origin_version: 3, created_at: id, ...comment },
  edit_id, edit_name: `Edit ${edit_id}`, project_id: 1, iteration_id: 30 + edit_id, version: 3,
});

describe("FixListView", () => {
  afterEach(() => vi.restoreAllMocks());

  it("groups by edit in order, links to the version with the start appended, and shows carried origins", async () => {
    editorBackend({
      "/fix-list": {
        items: [item(1, 2), item(2, 4, { start_s: null, kind: "question" }), item(3, 2, { carried: true, origin_version: 1, start_s: 3725, fixed_at: 9 })],
      },
      "/projects": { projects: [{ id: 1, name: "Stream 12" }] },
    });
    const { findAllByRole, getAllByRole, getByText } = render(<FixListView />);
    const headings = await findAllByRole("heading", { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual(["Stream 12 · Edit 21 open · 1 fixed", "Stream 12 · Edit 41 open"]);

    const links = getAllByRole("link").filter((a) => a.getAttribute("href")!.includes("/v/"));
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["v3 · 03:42 · Fix: body 1", "#/p/1/t/2/v/32@222.5"],
      ["v3 · 1:02:05 · Fix: body 3", "#/p/1/t/2/v/32@3725"],
      ["v3 · Question: body 2", "#/p/1/t/4/v/34"],
    ]);
    expect(getByText("from v1 at 1:02:05")).toBeTruthy();
  });
});
