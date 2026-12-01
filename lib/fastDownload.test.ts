import { describe, expect, it, vi } from "vitest";
import { CHUNK_BYTES, FatalMediaError, MediaGone, NotEnoughStorage, chunkName, type MediaLink } from "./opfsMedia";
import * as range from "../public/editor/media-range.js";
import { FastDownload, PARALLEL, PROGRESS_EVERY_MS, REFRESH_LEFT_MS, choosePath, fetchRange, linkSource, planRanges, saveFromStorage, SWEEP_AFTER_MS, stagedDir, sweepStaged, stagedSink, startFastDownload, type Sink } from "./fastDownload";
import { asFetchMock, fakeDir } from "./testUtils";

const link = (token: string, expires_in = 3600): MediaLink => ({ url: "https://www.googleapis.com/drive/v3/files/F?alt=media", access_token: token, expires_in });
type Res = { status: number; size?: number; json?: unknown; total?: number };
const res = (r: Res) => ({
  status: r.status,
  headers: new Headers(r.total == null ? {} : r.status === 206 ? { "Content-Range": `bytes 0-0/${r.total}` } : { "Content-Length": String(r.total) }),
  blob: async () => ({ size: r.size ?? 0 }),
  json: async () => r.json ?? {},
});

/** Drive answering each Range with that many bytes unless `script` says otherwise; tracks requests in flight. */
function fakeDrive(script: Res[] = [], hold?: Promise<void>) {
  const calls: { range: string; auth: string }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  global.fetch = asFetchMock(
    vi.fn(async (_u: string, init: { headers: Record<string, string> }) => {
      calls.push({ range: init.headers.Range, auth: init.headers.Authorization });
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      await (hold ?? Promise.resolve());
      inFlight--;
      const s = script.shift();
      if (s) return res(s);
      const [a, b] = init.headers.Range.replace("bytes=", "").split("-").map(Number);
      return res({ status: 206, size: b - a + 1 });
    }),
  );
  return { calls, max: () => maxInFlight };
}

const opts = (over = {}) => ({ getLink: async () => link("t"), size: 3 * CHUNK_BYTES, signal: new AbortController().signal, sleep: async () => {}, onBytes: () => {}, ...over });
const target = (size: number) => ({ projectId: 7, fileId: "F", name: "vod.mkv", size });

/** A sink recording writes in memory (like the direct path). */
function memorySink(size: number) {
  const written = new Map<number, number>();
  const sink: Sink = {
    path: "direct",
    missing: async () => planRanges(size).flatMap((r) => (written.has(r.index) ? [] : [r.index])),
    write: async (i, b) => void written.set(i, b.size),
    finish: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}),
  };
  return { sink, written };
}

describe("planRanges", () => {
  it("cuts 32 MiB ranges with a shorter last one", () => {
    expect(planRanges(2 * CHUNK_BYTES + 5)).toEqual([
      { index: 0, start: 0, end: CHUNK_BYTES - 1 },
      { index: 1, start: CHUNK_BYTES, end: 2 * CHUNK_BYTES - 1 },
      { index: 2, start: 2 * CHUNK_BYTES, end: 2 * CHUNK_BYTES + 4 },
    ]);
  });
  it("a 1-byte file is one range of one byte", () => expect(planRanges(1)).toEqual([{ index: 0, start: 0, end: 0 }]));
  it("an exact multiple has no empty tail", () => expect(planRanges(2 * CHUNK_BYTES).map((r) => r.end)).toEqual([CHUNK_BYTES - 1, 2 * CHUNK_BYTES - 1]));
});

it("pins the chunk constants", () => {
  expect([CHUNK_BYTES, range.CHUNK_BYTES, PARALLEL]).toEqual([32 * 1024 * 1024, 32 * 1024 * 1024, 6]);
});

it("picks the path by feature detection", () => {
  expect(choosePath({ showSaveFilePicker() {} })).toBe("direct");
  expect(choosePath({})).toBe("staged");
});


describe("linkSource", () => {
  it("asks for the project's link, reuses it, and replaces it when under two minutes remain", async () => {
    let t = 0;
    const fetchLink = vi.fn(async () => link("t" + fetchLink.mock.calls.length, 600));
    const get = linkSource(7, () => t, fetchLink);
    expect((await get()).access_token).toBe("t1");
    t = (600 * 1000 - REFRESH_LEFT_MS) - 1;
    expect((await get()).access_token).toBe("t1");
    t += 2;
    expect((await get()).access_token).toBe("t2");
  });
  it("refreshes once for many 401s on the same token", async () => {
    const fetchLink = vi.fn(async () => link("t" + fetchLink.mock.calls.length));
    const get = linkSource(7, () => 0, fetchLink);
    await get();
    const [a, b] = await Promise.all([get("t1"), get("t1")]);
    expect([a.access_token, b.access_token, fetchLink.mock.calls.length]).toEqual(["t2", "t2", 2]);
    expect((await get("t1")).access_token).toBe("t2"); // a late 401 on the old token
  });
  it("asks GET /projects/{id}/media-link and maps a 404 to MediaGone", async () => {
    const mock = vi.fn(async () => ({ ok: false, status: 404, json: async () => ({ error: "This file is no longer on Drive" }) }));
    global.fetch = asFetchMock(mock);
    await expect(linkSource(7)()).rejects.toBeInstanceOf(MediaGone);
    expect((mock.mock.calls[0] as unknown[])[0]).toBe("/api/editor/projects/7/media-link");
  });
});

describe("fetchRange", () => {
  const r = { index: 1, start: CHUNK_BYTES, end: 2 * CHUNK_BYTES - 1 };
  it("gets a new link on a 401 and retries with it", async () => {
    const d = fakeDrive([{ status: 401 }]);
    const getLink = vi.fn(async (failed?: string) => link(failed ? "t2" : "t1"));
    expect((await fetchRange(r, opts({ getLink }))).size).toBe(CHUNK_BYTES);
    expect(d.calls.map((c) => c.auth)).toEqual(["Bearer t1", "Bearer t2"]);
    expect(getLink).toHaveBeenLastCalledWith("t1");
  });
  it("a second 401 in a row is fatal", async () => {
    fakeDrive([{ status: 401 }, { status: 401 }]);
    await expect(fetchRange(r, opts())).rejects.toBeInstanceOf(FatalMediaError);
  });
  it("retries with backoff, then a 404 is MediaGone", async () => {
    fakeDrive([{ status: 500 }, { status: 503 }, { status: 404 }]);
    const sleep = vi.fn(async () => {});
    await expect(fetchRange(r, opts({ sleep }))).rejects.toBeInstanceOf(MediaGone);
    expect(sleep.mock.calls).toEqual([[2000], [4000]]);
  });
  it("gives up after three tries", async () => {
    const d = fakeDrive([{ status: 500 }, { status: 500 }, { status: 500 }, { status: 206 }]);
    await expect(fetchRange(r, opts())).rejects.toThrow("Drive error 500");
    expect(d.calls).toHaveLength(3);
  });
  it("a 403 without a rate-limit reason is MediaGone; a rate limit is retried", async () => {
    fakeDrive([{ status: 403 }]);
    await expect(fetchRange(r, opts())).rejects.toBeInstanceOf(MediaGone);
    fakeDrive([{ status: 403, json: { error: { errors: [{ reason: "rateLimitExceeded" }] } } }]);
    expect((await fetchRange(r, opts())).size).toBe(CHUNK_BYTES);
  });
  it("a file on Drive of another size than planned is fatal (never a cut-short save)", async () => {
    fakeDrive([{ status: 206, size: CHUNK_BYTES, total: 2 * CHUNK_BYTES }]);
    await expect(fetchRange(r, opts())).rejects.toThrow("not the size");
    fakeDrive([{ status: 206, size: CHUNK_BYTES, total: 3 * CHUNK_BYTES }]);
    expect((await fetchRange(r, opts())).size).toBe(CHUNK_BYTES);
    fakeDrive([{ status: 200, size: 10, total: 11 }]);
    await expect(fetchRange({ index: 0, start: 0, end: 9 }, opts({ size: 10 }))).rejects.toBeInstanceOf(FatalMediaError);
  });
  it("takes back the bytes of a short chunk", async () => {
    fakeDrive([{ status: 206, size: 5 }]);
    const counted: number[] = [];
    await fetchRange(r, opts({ onBytes: (n: number) => counted.push(n) }));
    expect(counted).toEqual([5, -5, CHUNK_BYTES]);
  });
});

describe("FastDownload", () => {
  it("runs at most six ranges at once and finishes", async () => {
    let go!: () => void;
    const d = fakeDrive([], new Promise<void>((r) => (go = r)));
    const size = 10 * CHUNK_BYTES + 1;
    const { sink, written } = memorySink(size);
    const dl = new FastDownload(target(size), sink, { getLink: async () => link("t") });
    const run = dl.run();
    await vi.waitFor(() => expect(d.calls.length).toBe(PARALLEL));
    go();
    await run;
    expect(d.max()).toBe(PARALLEL);
    expect(written.size).toBe(11);
    expect(sink.finish).toHaveBeenCalled();
    expect(dl.state).toMatchObject({ status: "done", done: size, total: size });
  });
  it("pause aborts what is in flight; run again fetches only what is missing", async () => {
    const size = 2 * CHUNK_BYTES;
    const { sink, written } = memorySink(size);
    written.set(0, CHUNK_BYTES);
    global.fetch = asFetchMock(
      vi.fn((_u: string, init: { signal: AbortSignal }) => new Promise((_r, rej) => init.signal.addEventListener("abort", () => rej(init.signal.reason)))),
    );
    const dl = new FastDownload(target(size), sink, { getLink: async () => link("t") });
    const first = dl.run();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    dl.pause();
    await first;
    expect(dl.state).toMatchObject({ status: "paused", done: CHUNK_BYTES });
    const d = fakeDrive();
    await dl.run();
    expect(d.calls.map((c) => c.range)).toEqual([`bytes=${CHUNK_BYTES}-${2 * CHUNK_BYTES - 1}`]);
    expect(dl.state.status).toBe("done");
  });
  it("a pause during prepare, then Resume: the old run never reports over the new one or writes", async () => {
    const size = CHUNK_BYTES;
    const { sink, written } = memorySink(size);
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    let first = true;
    sink.prepare = vi.fn(async () => { if (first) { first = false; await slow; } });
    const d = fakeDrive();
    const dl = new FastDownload(target(size), sink, { getLink: async () => link("t") });
    const old = dl.run();
    await vi.waitFor(() => expect(sink.prepare).toHaveBeenCalled());
    dl.pause();
    const fresh = dl.run();
    await fresh;
    release();
    await old;
    expect(dl.state).toMatchObject({ status: "done", error: null });
    expect(d.calls).toHaveLength(1); // only the new run fetched
    expect(written.size).toBe(1);
  });
  it("Close only hides the row: a staged download's chunks stay (the browser may still be saving from them)", () => {
    const { sink } = memorySink(10);
    new FastDownload(target(10), { ...sink, path: "staged" }, { getLink: async () => link("t") }).dismiss();
    new FastDownload(target(10), sink, { getLink: async () => link("t") }).dismiss();
    expect(sink.cancel).not.toHaveBeenCalled();
  });
  it("progress reaches listeners at most every PROGRESS_EVERY_MS; status changes always do", async () => {
    const size = 11 * CHUNK_BYTES;
    const count = async (now: () => number) => {
      fakeDrive();
      const dl = new FastDownload(target(size), memorySink(size).sink, { getLink: async () => link("t"), now });
      const f = vi.fn();
      dl.subscribe(f);
      await dl.run();
      expect(dl.state).toMatchObject({ status: "done", done: size });
      return f.mock.calls.length;
    };
    // a frozen clock: 11 chunks of bytes, none shown; running, starting count, saving and done are
    expect(await count(() => 1000)).toBe(4);
    let t = 0;
    expect(await count(() => (t += PROGRESS_EVERY_MS))).toBe(4 + 11);
  });
  it("counts as downloaded (onDone) only once saved, never on a failure", async () => {
    fakeDrive();
    const ok = memorySink(10);
    const onDone = vi.fn();
    const good = new FastDownload(target(10), ok.sink, { getLink: async () => link("t"), onDone });
    const run = good.run();
    expect(onDone).not.toHaveBeenCalled();
    await run;
    expect(onDone).toHaveBeenCalledTimes(1);
    fakeDrive([{ status: 404 }]);
    const failed = vi.fn();
    await new FastDownload(target(10), memorySink(10).sink, { getLink: async () => link("t"), onDone: failed }).run();
    expect(failed).not.toHaveBeenCalled();
  });
  it("a pause during the last write never saves; the resumed run saves once", async () => {
    fakeDrive();
    const { sink, written } = memorySink(10);
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    let first = true;
    sink.write = async (i, b) => {
      if (first) { first = false; await slow; }
      written.set(i, b.size);
    };
    const onDone = vi.fn();
    const dl = new FastDownload(target(10), sink, { getLink: async () => link("t"), onDone });
    const old = dl.run();
    await vi.waitFor(() => expect(first).toBe(false));
    dl.pause();
    release();
    await old;
    expect(sink.finish).not.toHaveBeenCalled();
    await dl.run();
    expect(sink.finish).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
  it("a fatal range stops the whole download with its message", async () => {
    fakeDrive([{ status: 404 }]);
    const { sink } = memorySink(CHUNK_BYTES);
    const dl = new FastDownload(target(CHUNK_BYTES), sink, { getLink: async () => link("t") });
    await dl.run();
    expect(dl.state).toMatchObject({ status: "error", error: "This file is no longer on Drive" });
    expect(sink.finish).not.toHaveBeenCalled();
  });
});

describe("saveFromStorage", () => {
  it("refuses an unfinished folder without starting a download", async () => {
    const dir = await fakeDir().getDirectoryHandle("x", { create: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await expect(saveFromStorage(target(10), dir)).rejects.toThrow("not complete");
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
  });
  it("hands the browser one file made of every chunk, under the Drive name", async () => {
    const dir = { getFileHandle: async (n: string) => ({ getFile: async () => new File(["0123456789"], n) }) } as unknown as FileSystemDirectoryHandle;
    let saved: { href: string; download: string } | null = null;
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved = { href: this.href, download: this.download };
    });
    const made: Blob[] = [];
    const create = vi.spyOn(URL, "createObjectURL").mockImplementation((b) => (made.push(b as Blob), "blob:x"));
    await saveFromStorage(target(10), dir);
    expect(saved).toEqual({ href: "blob:x", download: "vod.mkv" });
    expect(await made[0].text()).toBe("0123456789");
    click.mockRestore();
    create.mockRestore();
  });
  it("marks the folder as just written, so Clear and the sweep leave it while the browser saves (Save again too)", async () => {
    const dir = (await fakeDir().getDirectoryHandle("x", { create: true })) as ReturnType<typeof fakeDir>;
    dir.files.set(chunkName(0), 10);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const create = vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:x");
    await saveFromStorage(target(10), dir);
    expect(dir.files.has("saved")).toBe(true);
    click.mockRestore();
    create.mockRestore();
  });
});

describe("stagedSink", () => {
  const storage = (free: number, persist = true) => ({ estimate: async () => ({ quota: free, usage: 0 }), persisted: async () => false, persist: vi.fn(async () => persist) });

  it("resumes: only chunks not already at full size are fetched", async () => {
    const size = 2 * CHUNK_BYTES + 10;
    const root = fakeDir();
    const dir = (await root.getDirectoryHandle(stagedDir(7, "F"), { create: true })) as ReturnType<typeof fakeDir>;
    dir.files.set(chunkName(0), CHUNK_BYTES);
    dir.files.set(chunkName(2), 3); // cut off: missing
    const save = vi.fn(async () => {});
    const st = storage(1e12);
    const sink = await stagedSink(target(size), root, st, save);
    const d = fakeDrive();
    const dl = new FastDownload(target(size), sink, { getLink: async () => link("t") });
    await dl.run();
    expect(d.calls.map((c) => c.range)).toEqual([`bytes=${CHUNK_BYTES}-${2 * CHUNK_BYTES - 1}`, `bytes=${2 * CHUNK_BYTES}-${size - 1}`]);
    expect([...dir.files]).toEqual([[chunkName(0), CHUNK_BYTES], [chunkName(2), 10], [chunkName(1), CHUNK_BYTES]]);
    expect(st.persist).toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith(target(size), expect.anything());
    expect(dl.state.status).toBe("done");
  });

  it("refuses up front when the file will not fit, explaining a refused persist", async () => {
    const sink = await stagedSink(target(CHUNK_BYTES), fakeDir(), storage(100, false), async () => {});
    const err = await sink.prepare!(CHUNK_BYTES).catch((e) => e);
    expect(err).toBeInstanceOf(NotEnoughStorage);
    expect(err.message).toContain("did not allow this site to keep a large file");
  });

  it("cancel deletes the staged folder", async () => {
    const root = fakeDir();
    const sink = await stagedSink(target(1), root, storage(1e12), async () => {});
    expect(root.dirs.has(stagedDir(7, "F"))).toBe(true);
    await sink.cancel();
    expect(root.dirs.has(stagedDir(7, "F"))).toBe(false);
  });
});

describe("startFastDownload", () => {
  it("a double click while the save picker is open starts one download, not two", async () => {
    let close!: () => void;
    const picker = vi.fn(() => new Promise((_r, rej) => (close = () => rej(new DOMException("closed", "AbortError")))));
    (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = picker;
    try {
      const t = { projectId: 1, fileId: "F", name: "v.mp4", size: 10 };
      const a = startFastDownload(t);
      const b = startFastDownload(t);
      expect(b).toBe(a);
      close();
      await expect(a).rejects.toThrow("closed");
      expect(picker).toHaveBeenCalledTimes(1);
    } finally {
      delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    }
  });
});

describe("direct path", () => {
  it("a failed write aborts the picked file, and Retry starts over with a new save picker", async () => {
    fakeDrive();
    const aborts: number[] = [];
    let picks = 0;
    const picker = vi.fn(async () => {
      const n = ++picks;
      return {
        createWritable: async () => ({
          write: async () => { if (n === 1) throw new DOMException("disk full", "QuotaExceededError"); },
          close: async () => {},
          abort: async () => void aborts.push(n),
        }),
      };
    });
    (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = picker;
    try {
      const t = { projectId: 2, fileId: "D", name: "v.mp4", size: 10 };
      const first = await startFastDownload(t, { getLink: async () => link("t") });
      await vi.waitFor(() => expect(first.state.status).toBe("error"));
      expect(aborts).toEqual([1]);
      const second = (await first.retry()) as FastDownload;
      expect(second).not.toBe(first);
      expect(picker).toHaveBeenCalledTimes(2);
      await vi.waitFor(() => expect(second.state.status).toBe("done"));
      second.dismiss();
    } finally {
      delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    }
  });
});


describe("sweepStaged", () => {
  const saved = async (root: ReturnType<typeof fakeDir>, n: string) =>
    ((await root.getDirectoryHandle(n, { create: true })) as ReturnType<typeof fakeDir>).files.set("saved", 1);
  it("removes saved staged copies of projects not kept, and nothing else", async () => {
    const root = fakeDir();
    for (const n of ["dl-1-A", "dl-2-B", "it-2-5-X"]) await saved(root, n);
    await sweepStaged([1], root, SWEEP_AFTER_MS + 1);
    expect([...root.dirs.keys()].sort()).toEqual(["dl-1-A", "it-2-5-X"]);
  });
  it("never touches a half-done download (it may be paused in another tab)", async () => {
    const root = fakeDir();
    ((await root.getDirectoryHandle("dl-2-B", { create: true })) as ReturnType<typeof fakeDir>).files.set("c00000", 5);
    await sweepStaged([], root, SWEEP_AFTER_MS + 1);
    expect([...root.dirs.keys()]).toEqual(["dl-2-B"]);
  });
  it("leaves a copy written in the last half hour (the browser may still be saving from it)", async () => {
    const root = fakeDir();
    const dir = await root.getDirectoryHandle("dl-2-B", { create: true });
    await saved(root, "dl-2-B");
    const w = await (await dir.getFileHandle("c00000", { create: true })).createWritable();
    await w.write(new Blob(["x"]));
    await w.close();
    const t = 5_000_000;
    (dir as unknown as { stamp: number }).stamp = t; // fakeDir files report this as lastModified
    await sweepStaged([], root, t + SWEEP_AFTER_MS - 1);
    expect([...root.dirs.keys()]).toEqual(["dl-2-B"]);
    await sweepStaged([], root, t + SWEEP_AFTER_MS + 1);
    expect([...root.dirs.keys()]).toEqual([]);
  });
});
