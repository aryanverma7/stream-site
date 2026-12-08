import { describe, expect, it, vi, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { SCRAPER_POLL_INTERVAL_MS, useScraperHealth } from "./useScraperHealth";
import { asFetchMock } from "./testUtils";

const health = { sources: [{ name: "nobroker", wait_seconds: null }], alerts: [], unacked: 0 };
const ok = (data: unknown) => ({ ok: true, status: 200, json: () => Promise.resolve(data) });

function setTabVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
}

describe("useScraperHealth", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    setTabVisibility("visible");
  });

  it("loads on mount", async () => {
    global.fetch = asFetchMock(vi.fn().mockResolvedValue(ok(health)));
    const { result } = renderHook(() => useScraperHealth());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.health).toMatchObject(health);
    expect(global.fetch).toHaveBeenCalledWith("/api/flats/admin/health", expect.anything());
  });

  it("a 404 means the backend is too old", async () => {
    global.fetch = asFetchMock(vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    const { result } = renderHook(() => useScraperHealth());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.tooOld).toBe(true);
    expect(result.current.error).toBe(false);
  });

  it("polls every 15 s without loading, keeps data on failure, skips while hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi.fn().mockResolvedValueOnce(ok(health)).mockResolvedValue({ ok: false, status: 500 });
    global.fetch = asFetchMock(fetchMock);
    const { result } = renderHook(() => useScraperHealth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      vi.advanceTimersByTime(SCRAPER_POLL_INTERVAL_MS);
    });
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(result.current.loading).toBe(false);
    expect(result.current.health).toMatchObject(health);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    setTabVisibility("hidden");
    await act(async () => {
      vi.advanceTimersByTime(SCRAPER_POLL_INTERVAL_MS);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("act() posts the action and reloads", async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok(health));
    global.fetch = asFetchMock(fetchMock);
    const { result } = renderHook(() => useScraperHealth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.act("alerts/ack", "POST", { all: true });
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/flats/admin/alerts/ack",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ all: true }) }),
    );
    expect(fetchMock).toHaveBeenLastCalledWith("/api/flats/admin/health", expect.anything());
    expect(result.current.actionError).toBeNull();
  });

  it("a failed action keeps its error through the reload, and keeps the data", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation((url: string) =>
        Promise.resolve(url.includes("clear-wait") ? { ok: false, status: 500 } : ok(health)),
      );
    global.fetch = asFetchMock(fetchMock);
    const { result } = renderHook(() => useScraperHealth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    let answer: boolean | undefined;
    await act(async () => {
      answer = await result.current.act("sources/nobroker/clear-wait");
    });
    expect(answer).toBe(false);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/flats/admin/health", expect.anything());
    expect(result.current.actionError).toMatch(/status 500/);
    expect(result.current.error).toBe(false);
    expect(result.current.health).toMatchObject(health);

    fetchMock.mockImplementation(() => Promise.reject(new Error("down")));
    await act(async () => {
      await result.current.act("alerts", "DELETE");
    });
    expect(result.current.actionError).toMatch(/no answer/);
    expect(result.current.health).toMatchObject(health);

    fetchMock.mockImplementation(() => Promise.resolve(ok(health)));
    await act(async () => {
      await result.current.act("alerts/ack", "POST", { all: true });
    });
    expect(result.current.actionError).toBeNull();
  });

  it("stops polling once the backend is too old", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 404 });
    global.fetch = asFetchMock(fetchMock);
    const { result } = renderHook(() => useScraperHealth());
    await waitFor(() => expect(result.current.tooOld).toBe(true));
    await act(async () => {
      vi.advanceTimersByTime(SCRAPER_POLL_INTERVAL_MS * 3);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("an older load answering late never overwrites a newer one", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let releaseFirst: (v: unknown) => void = () => {};
    const newer = { ...health, unacked: 9 };
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(new Promise((r) => (releaseFirst = r)))
      .mockResolvedValueOnce(ok(newer));
    global.fetch = asFetchMock(fetchMock);
    const { result } = renderHook(() => useScraperHealth());

    await act(async () => {
      vi.advanceTimersByTime(SCRAPER_POLL_INTERVAL_MS);
    });
    await waitFor(() => expect(result.current.health?.unacked).toBe(9));
    expect(result.current.loading).toBe(false);
    await act(async () => {
      releaseFirst(ok({ ...health, unacked: 1 }));
    });
    expect(result.current.health?.unacked).toBe(9);
  });
});
