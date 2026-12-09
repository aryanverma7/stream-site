import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePrep } from "./usePrep";
import { asFetchMock } from "./testUtils";

const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("usePrep", () => {
  it("is view only when the server says canEdit is false: no change is applied, cached or sent", async () => {
    const puts: string[] = [];
    vi.stubGlobal("fetch", asFetchMock(vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "PUT") puts.push("put");
      return json(200, { rev: 2, data: {}, canEdit: false });
    })));
    const { result } = renderHook(() => usePrep());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.canEdit).toBe(false);
    act(() => result.current.dispatch({ t: "item", id: "lc-1", patch: { attempts: 1 } }));
    expect(result.current.data.items["lc-1"]).toBeUndefined();
    expect(puts).toEqual([]);
    expect(JSON.parse(localStorage.getItem("prep.cache")!)).toMatchObject({ pending: [], canEdit: false });
  });

  it("loads the server data and saves a change with the revision it saw", async () => {
    const calls: { method: string; body?: { rev: number } }[] = [];
    vi.stubGlobal("fetch", asFetchMock(vi.fn(async (_u: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return init?.method === "PUT" ? json(200, { rev: 6 }) : json(200, { rev: 5, data: {} });
    })));
    const { result } = renderHook(() => usePrep());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.dispatch({ t: "item", id: "lc-1", patch: { attempts: 1 } }));
    expect(result.current.data.items["lc-1"].attempts).toBe(1); // optimistic
    await waitFor(() => expect(result.current.save).toBe("idle"));
    expect(calls.at(-1)).toMatchObject({ method: "PUT", body: { rev: 5 } });
    expect(JSON.parse(localStorage.getItem("prep.cache")!).rev).toBe(6);
  });

  it("on a 409 takes the other device's data, re-applies the change and saves again", async () => {
    const puts: { rev: number; data: { items: Record<string, { attempts?: number; note?: string }> } }[] = [];
    vi.stubGlobal("fetch", asFetchMock(vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method !== "PUT") return json(200, { rev: 1, data: {} });
      const b = JSON.parse(String(init.body));
      puts.push(b);
      return b.rev === 1 ? json(409, { rev: 2, data: { items: { other: { note: "from laptop" } } } }) : json(200, { rev: 3 });
    })));
    const { result } = renderHook(() => usePrep());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.dispatch({ t: "item", id: "mine", patch: { attempts: 2 } }));
    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts[1].rev).toBe(2);
    expect(puts[1].data.items).toMatchObject({ other: { note: "from laptop" }, mine: { attempts: 2 } });
    await waitFor(() => expect(result.current.save).toBe("idle"));
  });

  it("shows an error when saving fails and keeps the local change", async () => {
    vi.stubGlobal("fetch", asFetchMock(vi.fn(async (_u: string, init?: RequestInit) => (init?.method === "PUT" ? json(500, {}) : json(200, { rev: 0, data: {} })))));
    const { result } = renderHook(() => usePrep());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.dispatch({ t: "item", id: "a", patch: { attempts: 1 } }));
    await waitFor(() => expect(result.current.save).toBe("error"));
    expect(result.current.data.items.a.attempts).toBe(1);
  });

  it("opens from the offline copy when the server is down", async () => {
    localStorage.setItem("prep.cache", JSON.stringify({ rev: 4, data: { items: { z: { attempts: 9 } } } }));
    vi.stubGlobal("fetch", asFetchMock(vi.fn(async () => { throw new Error("offline"); })));
    const { result } = renderHook(() => usePrep());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data.items.z.attempts).toBe(9);
    expect(result.current.save).toBe("error");
  });
});

describe("usePrep unsaved edits", () => {
  it("keeps an edit that failed to save and saves it after a reload", async () => {
    let fail = true;
    const puts: { data: { items: Record<string, { attempts?: number }> } }[] = [];
    vi.stubGlobal("fetch", asFetchMock(vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method !== "PUT") return json(200, { rev: 0, data: {} });
      if (fail) return json(500, {});
      puts.push(JSON.parse(String(init.body)));
      return json(200, { rev: 1 });
    })));
    const first = renderHook(() => usePrep());
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    act(() => first.result.current.dispatch({ t: "item", id: "a", patch: { attempts: 3 } }));
    await waitFor(() => expect(first.result.current.save).toBe("error"));
    first.unmount();
    fail = false;
    const second = renderHook(() => usePrep());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].data.items.a.attempts).toBe(3);
    await waitFor(() => expect(second.result.current.save).toBe("idle"));
    expect(second.result.current.data.items.a.attempts).toBe(3);
  });

  it("drops cached edits it cannot apply", async () => {
    localStorage.setItem("prep.cache", JSON.stringify({ rev: 1, data: {}, pending: [{ t: "item" }, { t: "item", id: "a", patch: 5 }, { t: "nope" }, null, { t: "replace", data: {} }, { t: "settings", patch: { start: "x" } }, { t: "log", entry: { bad: 1 } }, { t: "item", id: "ok", patch: { attempts: 2 } }] }));
    vi.stubGlobal("fetch", asFetchMock(vi.fn(async () => { throw new Error("offline"); })));
    const { result } = renderHook(() => usePrep());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data.items.ok.attempts).toBe(2);
    expect(result.current.data.settings.start).toBe("2026-12-10");
  });
});
