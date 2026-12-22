import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { bookmarklet, importPage, listenForImport, modeFromUrl, uploadHint, useFlatImport } from "./flatImport";
import { asFetchMock } from "@/lib/testUtils";

const PAGE = { type: "flat-import", id: "click1", url: "https://www.99acres.com/property-for-rent-in-baner-pune", html: "<html>x</html>" };

function send(origin: string, data: unknown) {
  const source = { postMessage: vi.fn() };
  window.dispatchEvent(new MessageEvent("message", { origin, data, source: source as unknown as Window }));
  return source;
}

describe("listenForImport", () => {
  let stop = () => {};
  afterEach(() => stop());

  it("accepts the page from a property site and answers flat-import-ok", () => {
    const onPage = vi.fn();
    stop = listenForImport(window, onPage);
    const source = send("https://www.99acres.com", PAGE);
    expect(onPage).toHaveBeenCalledWith({ url: PAGE.url, html: PAGE.html, origin: "https://www.99acres.com" });
    expect(source.postMessage).toHaveBeenCalledWith("flat-import-ok", "https://www.99acres.com");
  });

  it("ignores a message from any other origin, and does not answer it", () => {
    const onPage = vi.fn();
    stop = listenForImport(window, onPage);
    for (const origin of [
      "https://evil.example",
      "http://www.99acres.com",
      "https://99acres.com.evil.example",
      "null",
      "https://www.magicbricks.com",
      "https://www.nobroker.in",
      "https://www.squareyards.com",
    ]) {
      expect(send(origin, PAGE).postMessage).not.toHaveBeenCalled();
    }
    expect(onPage).not.toHaveBeenCalled();
  });

  it("ignores a wrong shape and hands a resent page over once", () => {
    const onPage = vi.fn();
    stop = listenForImport(window, onPage);
    send("https://housing.com", { ...PAGE, html: 5 });
    send("https://housing.com", "flat-import");
    send("https://housing.com", { ...PAGE, id: undefined });
    expect(onPage).not.toHaveBeenCalled();
    send("https://housing.com", PAGE);
    send("https://housing.com", PAGE);
    expect(onPage).toHaveBeenCalledTimes(1);
  });
});

describe("modeFromUrl", () => {
  it("reads rent or buy from the address, null when it cannot tell", () => {
    expect(modeFromUrl("https://www.99acres.com/property-for-rent-in-baner-pune")).toBe("rent");
    expect(modeFromUrl("https://housing.com/in/buy/pune/baner")).toBe("buy");
    expect(modeFromUrl("https://www.99acres.com/flats-for-sale-in-baner")).toBe("buy");
    expect(modeFromUrl("https://housing.com/in/pune/baner")).toBeNull();
  });
});

describe("bookmarklet", () => {
  it("opens this site's /flats#import and posts only to this origin", () => {
    const src = decodeURIComponent(bookmarklet("https://hub.example").slice("javascript:".length));
    expect(src).toContain('"https://hub.example"');
    expect(src).toContain('"/flats#import"');
    expect(src).toContain("w.postMessage(m,o)");
    expect(src).toMatch(/id:Math\.random\(\)/); // a fresh id per click
    expect(() => new Function(src)).not.toThrow(); // it parses
  });
});

describe("useFlatImport", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.location.hash = "";
  });

  it("with #import, shows what arrived and posts nothing until Import; asks rent or buy when the address is silent", async () => {
    window.location.hash = "#import";
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ source: "housing", count: 7, mode: "buy" }) });
    global.fetch = asFetchMock(fetchMock);
    const { result } = renderHook(() => useFlatImport());
    act(() => void send("https://evil.example", { ...PAGE, url: "https://housing.com/in/pune" }));
    expect(result.current.pending).toBeNull();
    act(() => void send("https://housing.com", { ...PAGE, url: "https://housing.com/in/pune" }));
    expect(result.current.pending).toMatchObject({ origin: "https://housing.com", url: "https://housing.com/in/pune" });
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => void result.current.confirm());
    await waitFor(() => expect(result.current.askMode?.url).toBe("https://housing.com/in/pune"));
    expect(result.current.pending).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => void result.current.chooseMode("buy"));
    await waitFor(() => expect(result.current.message).toBe("Imported 7 listings from Housing.com"));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).mode).toBe("buy");
  });

  it("starts listening when a reused window only changes its hash to #import", () => {
    window.location.hash = "#/results";
    const { result } = renderHook(() => useFlatImport());
    act(() => void send("https://www.99acres.com", PAGE));
    expect(result.current.pending).toBeNull();
    window.location.hash = "#import";
    act(() => void window.dispatchEvent(new HashChangeEvent("hashchange")));
    act(() => void send("https://www.99acres.com", PAGE));
    expect(result.current.pending?.url).toBe(PAGE.url);
  });

  it("Discard drops the page without posting", () => {
    window.location.hash = "#import";
    const fetchMock = vi.fn();
    global.fetch = asFetchMock(fetchMock);
    const { result } = renderHook(() => useFlatImport());
    act(() => void send("https://www.99acres.com", PAGE));
    expect(result.current.pending?.url).toBe(PAGE.url);
    act(() => result.current.discard());
    expect(result.current.pending).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("offers the same page again when a later click resends it, after Discard and after a failed import", async () => {
    window.location.hash = "#import";
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 400, json: () => Promise.resolve({ error: "No listings found" }) });
    global.fetch = asFetchMock(fetchMock);
    const { result } = renderHook(() => useFlatImport());
    act(() => void send("https://www.99acres.com", PAGE));
    act(() => result.current.discard());
    act(() => void send("https://www.99acres.com", { ...PAGE, id: "click2" }));
    expect(result.current.pending?.url).toBe(PAGE.url);
    act(() => void result.current.confirm());
    await waitFor(() => expect(result.current.error).toBe("No listings found"));
    act(() => void send("https://www.99acres.com", { ...PAGE, id: "click3" }));
    expect(result.current.pending?.url).toBe(PAGE.url);
  });

  it("upload: From address needs the address; with Rent or Buy the address may be empty", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ source: "acres99", count: 3, mode: "rent" }) });
    global.fetch = asFetchMock(fetchMock);
    const file = { text: () => Promise.resolve("<html>saved</html>") } as File;
    const { result } = renderHook(() => useFlatImport());

    await act(() => result.current.uploadFile(file, "  ", null));
    expect(result.current.error).toMatch(/page address/);
    expect(fetchMock).not.toHaveBeenCalled();

    await act(() => result.current.uploadFile(file, "", "rent"));
    expect(result.current.message).toBe("Imported 3 listings from 99acres");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ url: "", html: "<html>saved</html>", mode: "rent" });
  });
});

describe("useFlatImport file read", () => {
  it("says so when the file cannot be read, and posts nothing", async () => {
    const fetchMock = vi.fn();
    global.fetch = asFetchMock(fetchMock);
    const file = { text: () => Promise.reject(new DOMException("gone", "NotReadableError")) } as File;
    const { result } = renderHook(() => useFlatImport());
    await act(() => result.current.uploadFile(file, "", "rent"));
    expect(result.current.error).toMatch(/Couldn't read that file/);
    expect(result.current.busy).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("uploadHint", () => {
  it("disables the upload until there is a file, and an address when the mode is From address", () => {
    expect(uploadHint(false, "https://x", "rent")).toMatch(/saved page/);
    expect(uploadHint(true, "", null)).toMatch(/page address/);
    expect(uploadHint(true, "https://www.99acres.com/x", null)).toBeNull();
    expect(uploadHint(true, "", "buy")).toBeNull();
  });
});

describe("importPage", () => {
  afterEach(() => vi.restoreAllMocks());

  it("posts url, html and mode, and surfaces the backend's refusal", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ source: "acres99", count: 12, mode: "rent" }) })
      .mockResolvedValueOnce({ ok: false, status: 400, json: () => Promise.resolve({ error: "say rent or buy" }) });
    global.fetch = asFetchMock(fetchMock);
    await expect(importPage("u", "h", "rent")).resolves.toEqual({ source: "acres99", count: 12, mode: "rent" });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ url: "u", html: "h", mode: "rent" });
    await expect(importPage("u", "h", null)).rejects.toThrow("say rent or buy");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ url: "u", html: "h" });
  });
});
