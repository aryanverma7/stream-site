import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";

const lib = vi.hoisted(() => ({ left: 0, clearStaged: vi.fn(async () => {}) }));
vi.mock("@/lib/fastDownload", async (orig) => ({
  ...(await orig<typeof import("@/lib/fastDownload")>()),
  choosePath: () => "staged",
  stagedLeftover: async () => lib.left,
  clearStaged: lib.clearStaged,
}));
import { StagedCopy } from "./FastDownload";

const target = { projectId: 3, fileId: "F", name: "v.mp4", size: 2048 };

describe("StagedCopy", () => {
  it("offers to clear a finished browser copy, and clears it", async () => {
    lib.left = 2048;
    const { findByRole, queryByRole } = render(<StagedCopy target={target} />);
    fireEvent.click(await findByRole("button", { name: /Clear browser copy/ }));
    expect(lib.clearStaged).toHaveBeenCalledWith(target);
    await waitFor(() => expect(queryByRole("button")).toBeNull());
  });
  it("shows nothing when the browser holds no copy", async () => {
    lib.left = 0;
    const { container } = render(<StagedCopy target={target} />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.innerHTML).toBe("");
  });
});
