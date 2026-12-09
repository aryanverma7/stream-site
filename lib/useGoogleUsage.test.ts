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
      done = await result.current.save(50, 100);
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
      await result.current.save(1, 1);
    });
    expect(result.current.saveError).toBe("routes_per_day must be 0..100000");
    expect(result.current.usage).toEqual(usage);
  });
});
