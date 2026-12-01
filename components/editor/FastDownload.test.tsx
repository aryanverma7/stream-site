import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";

const lib = vi.hoisted(() => ({ left: 0, writtenAt: 0, clearStaged: vi.fn(async () => {}) }));
vi.mock("@/lib/fastDownload", async (orig) => ({
  ...(await orig<typeof import("@/lib/fastDownload")>()),
  choosePath: () => "staged",
  stagedLeftover: async () => lib.left,
  stagedWrittenAt: async () => lib.writtenAt,
  clearStaged: lib.clearStaged,
}));
import { StagedCopy } from "./FastDownload";

const target = { projectId: 3, fileId: "F", name: "v.mp4", size: 2048 };

describe("StagedCopy", () => {
  it("offers to clear a finished browser copy, and clears it", async () => {
    lib.left = 2048;
    const { findByRole, queryByRole } = render(<StagedCopy target={target} />);
    fireEvent.click(await findByRole("button", { name: /Clear browser copy/ }));
    await waitFor(() => expect(lib.clearStaged).toHaveBeenCalledWith(target));
    await waitFor(() => expect(queryByRole("button")).toBeNull());
  });
  it("asks first when the copy was written in the last 30 minutes (the browser may still be saving)", async () => {
    lib.left = 2048;
    lib.writtenAt = Date.now() - 60_000;
    lib.clearStaged.mockClear();
    const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const { findByRole, queryByRole } = render(<StagedCopy target={target} />);
    fireEvent.click(await findByRole("button", { name: /Clear browser copy/ }));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(lib.clearStaged).not.toHaveBeenCalled();
    fireEvent.click(await findByRole("button", { name: /Clear browser copy/ }));
    await waitFor(() => expect(lib.clearStaged).toHaveBeenCalledWith(target));
    await waitFor(() => expect(queryByRole("button")).toBeNull());
    ask.mockRestore();
    lib.writtenAt = 0;
  });
  it("shows nothing when the browser holds no copy", async () => {
    lib.left = 0;
    const { container } = render(<StagedCopy target={target} />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.innerHTML).toBe("");
  });
});
