import { describe, expect, it, vi, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { canCancel, today, useLeaves, type Leave, type LeaveData } from "./useLeaves";
import { editorBackend } from "./testUtils";

const balance = { sick: { used: 0, allowed: 2, month: "2026-12" }, exam: { used: 0, allowed: 4, quarter: "2026-Q4" } };
const leave = (over: Partial<Leave> = {}): Leave => ({
  id: 1,
  kind: "sick",
  day: "2026-12-11",
  note: null,
  created_by: "ed",
  created_at: 0,
  cancelled_at: null,
  ...over,
});

describe("useLeaves", () => {
  afterEach(() => vi.restoreAllMocks());

  it("takes and cancels leave from each reply's whole view", async () => {
    let view: LeaveData = { leaves: [], balance };
    const fetchMock = editorBackend({
      "/leaves": () => view,
      "POST /leaves": () => (view = { leaves: [leave()], balance: { ...balance, sick: { ...balance.sick, used: 1 } } }),
      "POST /leaves/1/cancel": () => (view = { leaves: [leave({ cancelled_at: 5 })], balance }),
    });
    const { result } = renderHook(() => useLeaves());
    await waitFor(() => expect(result.current.data).not.toBeNull());

    expect(await act(() => result.current.take("sick", "2026-12-11", "", "flu"))).toBe(true);
    expect(result.current.data!.balance.sick.used).toBe(1);
    expect(await act(() => result.current.cancel(1))).toBe(true);
    expect(result.current.data!.leaves[0].cancelled_at).toBe(5);
    const sent = fetchMock.mock.calls.filter(([, i]) => i?.method === "POST").map(([u, i]) => `${u} ${i!.body ?? ""}`);
    expect(sent).toEqual([
      '/api/editor/leaves {"kind":"sick","from":"2026-12-11","to":"2026-12-11","note":"flu"}',
      "/api/editor/leaves/1/cancel ",
    ]);
  });

  it("keeps the server's refusal text", async () => {
    editorBackend({ "/leaves": { leaves: [], balance }, "POST /leaves": { status: 400, body: { error: "No sick leave left in December." } } });
    const { result } = renderHook(() => useLeaves());
    await waitFor(() => expect(result.current.data).not.toBeNull());
    expect(await act(() => result.current.take("sick", "2026-12-11", "", ""))).toBe(false);
    expect(result.current.error).toBe("No sick leave left in December.");
  });
});

describe("canCancel", () => {
  it("lets the editor cancel only their own days not yet past; the streamer any live one", () => {
    expect(canCancel(leave(), "editor", "ed", "2026-12-11")).toBe(true);
    expect(canCancel(leave({ day: "2026-12-10" }), "editor", "ed", "2026-12-11")).toBe(false);
    expect(canCancel(leave({ created_by: "boss" }), "editor", "ed", "2026-12-11")).toBe(false);
    expect(canCancel(leave({ day: "2026-12-01", created_by: "boss" }), "admin", "boss", "2026-12-11")).toBe(true);
    expect(canCancel(leave({ cancelled_at: 1 }), "admin", "boss", "2026-12-11")).toBe(false);
  });

  it("today is local YYYY-MM-DD", () => {
    expect(today(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});
