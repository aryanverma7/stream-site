import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commentsFor, useReelOwner, withComment, type Unsent } from "./useReelOwner";
import type { OwnerComment, Reel, ReelsHub } from "./useReels";

const c = (id: number, version: number, start_s: number | null, done_in: number | null = null): OwnerComment => ({ id, version, start_s, text: `c${id}`, reply: null, done_in });
const reel = {
  key: "a_1",
  versions: [
    { version: 3, owner_comments: [c(9, 3, 1)] },
    { version: 2, owner_comments: [c(5, 2, 4), c(6, 2, 5, 3)] },
    { version: 1, owner_comments: [c(1, 1, 8, 2), c(2, 1, null)] },
  ],
} as unknown as Reel;
const ids = (list: OwnerComment[]) => list.map((x) => x.id);

describe("owner comments", () => {
  it("shows the newest version what is still open and what was fixed in it, and an older one only its own", () => {
    expect(ids(commentsFor(reel, 3))).toEqual([9, 5, 6, 2]);
    expect(ids(commentsFor(reel, 1))).toEqual([1, 2]);
  });
  it("adds by time, replaces and removes", () => {
    const more = withComment(reel, 7, c(7, 2, null));
    expect(ids(more.versions[1].owner_comments!)).toEqual([7, 5, 6]);
    expect(ids(withComment(more, 5, c(5, 2, 9)).versions[1].owner_comments!)).toEqual([7, 6, 5]);
    expect(ids(withComment(more, 5, null).versions[1].owner_comments!)).toEqual([7, 6]);
  });
});

describe("useReelOwner", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });
  const hub = { me: { state: "admin", username: "aryan" }, ended: false, patchReel: vi.fn(), loadReel: vi.fn(), refresh: vi.fn() } as unknown as ReelsHub;
  const u: Unsent = { kind: "comment", key: "a_1", version: 3, client_id: "x-1", text: "Cut this", start_s: 2, queued: false };

  it("keeps a comment through no answer and a reload, and retries with the same client_id", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError("offline"));
    vi.stubGlobal("fetch", fetchMock);
    const first = renderHook(() => useReelOwner(hub, true));
    act(() => first.result.current.send(u));
    await waitFor(() => expect(first.result.current.unsent["comment.x-1"]).toMatchObject({ queued: true, tried: true }));
    first.unmount();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ...c(12, 3, 2), text: u.text }), { status: 201 }));
    const again = renderHook(() => useReelOwner(hub, true));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(again.result.current.unsent).toEqual({}));
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).client_id)).toEqual(["x-1", "x-1"]);
    expect(localStorage).toHaveLength(0);
    expect(hub.loadReel).toHaveBeenCalledWith("a_1"); // the reel on screen may have been read just before it was saved
  });
  it("keeps the words when the backend refuses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "Too late in the video." }), { status: 400 })));
    const { result } = renderHook(() => useReelOwner(hub, true));
    act(() => result.current.send(u));
    await waitFor(() => expect(result.current.unsent["comment.x-1"]).toMatchObject({ queued: false, error: "Too late in the video.", text: "Cut this" }));
  });
  it("keeps what storage had no room for when another reel is opened", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const { result, rerender } = renderHook((props) => useReelOwner(props.hub, true), { initialProps: { hub } });
    await act(async () => {
      result.current.keep(u);
      result.current.send({ ...u, client_id: "x-2" });
    });
    await act(async () => rerender({ hub: { ...hub, refresh: vi.fn() } })); // what opening a reel does
    expect(Object.keys(result.current.unsent)).toEqual(["comment.x-1", "comment.x-2"]);
    // the same when the owner's part was away for a moment, and the browser asks before the page is left
    await act(async () => rerender({ hub: { ...hub, me: null } }));
    await act(async () => rerender({ hub }));
    expect(Object.keys(result.current.unsent)).toEqual(["comment.x-1", "comment.x-2"]);
    expect(result.current.unstored).toBe(true);
    const leave = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(leave()).toBe(true);
    act(() => {
      result.current.drop(u);
      result.current.drop({ ...u, client_id: "x-2" });
    });
    expect(result.current.unstored).toBe(false);
    expect(leave()).toBe(false);
  });
  it("follows what another tab writes, sends or drops, but keeps words that only this one has", () => {
    const { result } = renderHook(() => useReelOwner(hub, true));
    const key = "reels.owner.aryan.comment.x-1";
    const other = (newValue: string | null) => act(() => void window.dispatchEvent(new StorageEvent("storage", { key, newValue })));
    other(JSON.stringify(u));
    expect(result.current.unsent["comment.x-1"]).toEqual(u);
    other(null);
    expect(result.current.unsent).toEqual({});
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    act(() => result.current.keep({ ...u, text: "Only here" }));
    other(null);
    expect(result.current.unsent["comment.x-1"]).toMatchObject({ text: "Only here" });
  });
  it("keeps the words when the same comment was already saved with others", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(c(12, 3, 2)), { status: 200 })));
    const { result } = renderHook(() => useReelOwner(hub, true));
    act(() => result.current.send(u));
    await waitFor(() => expect(Object.values(result.current.unsent)).toMatchObject([{ queued: false, text: "Cut this", error: expect.stringContaining("other words") }]));
    expect(result.current.unsent["comment.x-1"]).toBeUndefined();
  });
  it("does not bring a deleted comment back when its edit is answered late", async () => {
    let answer: (r: Response) => void = () => {};
    const edited = new Promise<Response>((done) => (answer = done));
    vi.stubGlobal("fetch", vi.fn((_: string, init: RequestInit) => (init.method === "PATCH" ? edited : Promise.resolve(new Response('{"deleted":true}')))));
    const patchReel = vi.fn();
    const { result } = renderHook(() => useReelOwner({ ...hub, patchReel }, true));
    act(() => result.current.send({ kind: "edit", key: "a_1", version: 3, id: 9, text: "New words", start_s: 1, queued: true }));
    await act(() => result.current.remove("a_1", 9));
    expect(result.current.unsent).toEqual({});
    expect(patchReel).toHaveBeenCalledTimes(1);
    await act(async () => answer(new Response(JSON.stringify(c(9, 3, 1)))));
    expect(patchReel).toHaveBeenCalledTimes(1);
  });
});
