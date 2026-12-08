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
  });
});
