import { describe, expect, it, vi, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { useGoogleUsage } from "./useGoogleUsage";
import { asFetchMock } from "./testUtils";

const usage = {
  routes: { today: 10, month: 100, cap_day: 300 },
  places: { today: 5, month: 50, cap_day: 100 },
  note: "Our own count.",
};
const ok = (data: unknown) => ({ ok: true, status: 200, json: () => Promise.resolve(data) });

describe("useGoogleUsage", () => {
  afterEach(() => vi.restoreAllMocks());

  it("loads on mount and again when the refresh key changes", async () => {
    const fn = vi.fn().mockResolvedValue(ok(usage));
    global.fetch = asFetchMock(fn);
    const { result, rerender } = renderHook(({ k }) => useGoogleUsage(k), { initialProps: { k: 1 } });
    await waitFor(() => expect(result.current.usage).toEqual(usage));
    expect(fn).toHaveBeenCalledWith("/api/flats/admin/google", expect.anything());
    rerender({ k: 2 });
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
  });

  it.each([404, 403])("a %i means not available", async (status) => {
    global.fetch = asFetchMock(vi.fn().mockResolvedValue({ ok: false, status }));
    const { result } = renderHook(() => useGoogleUsage());
    await waitFor(() => expect(result.current.unavailable).toBe(true));
    expect(result.current.usage).toBeNull();
  });

  it("save PUTs both caps and keeps the returned numbers", async () => {
    const saved = { ...usage, routes: { ...usage.routes, cap_day: 50 } };
    const fn = vi.fn((_url: string, init?: RequestInit) => Promise.resolve(ok(init?.method === "PUT" ? saved : usage)));
    global.fetch = asFetchMock(fn);
    const { result } = renderHook(() => useGoogleUsage());
    await waitFor(() => expect(result.current.usage).toEqual(usage));
    let done = false;
    await act(async () => {
      done = await result.current.save({ routes_per_day: 50, places_per_day: 100 });
    });
    expect(done).toBe(true);
    expect(fn).toHaveBeenCalledWith(
      "/api/flats/admin/google",
      expect.objectContaining({ method: "PUT", body: '{"routes_per_day":50,"places_per_day":100}' }),
    );
    expect(result.current.usage).toEqual(saved);
  });

  it("a 400 keeps the backend's error text", async () => {
    const fn = vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === "PUT"
          ? { ok: false, status: 400, json: () => Promise.resolve({ error: "routes_per_day must be 0..100000" }) }
          : ok(usage),
      ),
    );
    global.fetch = asFetchMock(fn);
    const { result } = renderHook(() => useGoogleUsage());
    await waitFor(() => expect(result.current.usage).toEqual(usage));
    await act(async () => {
      await result.current.save({ routes_per_day: 1, places_per_day: 1 });
    });
    expect(result.current.saveError).toBe("routes_per_day must be 0..100000");
    expect(result.current.usage).toEqual(usage);
  });
  it("a non-string error falls back to the status text", async () => {
    const fn = vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === "PUT" ? { ok: false, status: 400, json: () => Promise.resolve({ error: ["x"] }) } : ok(usage),
      ),
    );
    global.fetch = asFetchMock(fn);
    const { result } = renderHook(() => useGoogleUsage());
    await waitFor(() => expect(result.current.usage).toEqual(usage));
    await act(async () => {
      await result.current.save({ routes_per_day: 1, places_per_day: 1 });
    });
    expect(result.current.saveError).toBe("That did not work (status 400).");
  });

  it("a poll during the save cannot drop or overwrite the saved answer", async () => {
    const saved = { ...usage, enabled: false };
    let answerPut!: (v: unknown) => void;
    let answerPoll!: (v: unknown) => void;
    let gets = 0;
    const fn = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") return new Promise((r) => (answerPut = r));
      return ++gets === 1 ? Promise.resolve(ok(usage)) : new Promise((r) => (answerPoll = r));
    });
    global.fetch = asFetchMock(fn);
    const { result, rerender } = renderHook(({ k }) => useGoogleUsage(k), { initialProps: { k: 1 } });
    await waitFor(() => expect(result.current.usage).toEqual(usage));
    let saving!: Promise<boolean>;
    act(() => {
      saving = result.current.save({ routes_per_day: 300, places_per_day: 100, enabled: false });
    });
    rerender({ k: 2 }); // the scraper-health poll starts a load while the PUT is in flight
    await waitFor(() => expect(gets).toBe(2));
    await act(async () => {
      answerPut(ok(saved));
      await saving;
    });
    expect(result.current.usage).toEqual(saved);
    await act(async () => {
      answerPoll(ok(usage)); // older than the save: must not undo it
    });
    expect(result.current.usage).toEqual(saved);
  });
});
