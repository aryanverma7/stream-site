/**
 * Fast download of a project's own file (a VOD or a tape) from Drive in
 * PARALLEL ranged requests of CHUNK_BYTES each. Two paths, chosen by feature
 * detection:
 *
 * - direct (showSaveFilePicker, Chrome/Edge): each range is written at its
 *   offset into the file the person picked; close() commits. No second copy.
 * - staged (Firefox, Safari): each range is a chunk file in OPFS
 *   (`dl-<projectId>-<fileId>`, present only at exact size, so a closed tab
 *   resumes); once all are there they are saved as one Blob of the chunk Files
 *   through an <a download> (saveFromStorage). The chunks stay (we cannot know
 *   when the browser finished writing the file): the person frees them with
 *   Clear, or saves again from them.
 *
 * The access token only ever travels in an Authorization header.
 */
import { useSyncExternalStore } from "react";
import { EditorApiError, editorApi } from "./editorApi";
import { dropToken, withToken } from "./googleToken";
import {
  CHUNK_BYTES,
  FINAL_LINK_STATUSES,
  FatalMediaError,
  MediaGone,
  NotEnoughStorage,
  RATE_LIMITED,
  chunkCount,
  chunkLength,
  chunkName,
  presentChunks,
  reasonsOf,
  type MediaLink,
} from "./opfsMedia";

export const PARALLEL = 6;
export const TRIES = 3;
/** A link with less than this left is replaced before use. */
export const REFRESH_LEFT_MS = 2 * 60 * 1000;
const PERSIST_WAIT_MS = 30_000;
const SPEED_WINDOW_MS = 5000;
/** Progress (bytes) reaches the UI at most this often; status changes always do. */
export const PROGRESS_EVERY_MS = 250;

export type Target = { projectId: number; fileId: string; name: string; size: number };
export type Path = "direct" | "staged";
export type Range = { index: number; start: number; end: number };

/** One range per chunk; `end` is inclusive and the last one may be shorter. */
export const planRanges = (size: number): Range[] =>
  Array.from({ length: chunkCount(size) }, (_, i) => ({ index: i, start: i * CHUNK_BYTES, end: i * CHUNK_BYTES + chunkLength(size, i) - 1 }));

export const choosePath = (w: object): Path => ("showSaveFilePicker" in w ? "direct" : "staged");

export const stagedDir = (projectId: number, fileId: string) => `dl-${projectId}-${fileId}`;

/** Runs `work` over `items`, at most `limit` at once; the first failure rejects (the caller aborts the rest). */
export async function pool<T>(items: T[], limit: number, work: (t: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

/**
 * The project's media link, cached until fewer than REFRESH_LEFT_MS remain.
 * `failed` is the token Drive refused: a new link is fetched only if it is
 * still the current one, so six parallel 401s make one backend call.
 */
export function linkSource(projectId: number, now: () => number = Date.now, fetchLink = () => editorApi<MediaLink>(`/projects/${projectId}/media-link`)) {
  let link: MediaLink | null = null;
  let expiresAt = 0;
  let pending: Promise<MediaLink> | null = null;
  return (failed?: string): Promise<MediaLink> => {
    const stale = !link || expiresAt - now() < REFRESH_LEFT_MS || (failed !== undefined && link.access_token === failed);
    if (!stale) return Promise.resolve(link!);
    pending ??= (async () => {
      try {
        const l = await withToken(await fetchLink());
        link = l;
        expiresAt = now() + l.expires_in * 1000;
        return l;
      } catch (e) {
        if (e instanceof EditorApiError && e.status === 404) throw new MediaGone(e.message);
        if (e instanceof EditorApiError && FINAL_LINK_STATUSES.includes(e.status)) throw new FatalMediaError(e.message);
        throw e;
      } finally {
        pending = null;
      }
    })();
    return pending;
  };
}

async function readBody(res: Response, onBytes: (n: number) => void): Promise<Blob> {
  if (!res.body) {
    const b = await res.blob();
    onBytes(b.size);
    return b;
  }
  const reader = res.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(parts);
    parts.push(value as Uint8Array<ArrayBuffer>);
    onBytes(value.byteLength);
  }
}

type FetchOpts = { getLink: (failed?: string) => Promise<MediaLink>; size: number; signal: AbortSignal; sleep: (ms: number) => Promise<void>; onBytes: (n: number) => void };

/** One range, TRIES attempts with backoff; a 401 gets one new link first. Bytes counted for a failed try are taken back. */
export async function fetchRange(r: Range, o: FetchOpts): Promise<Blob> {
  const want = r.end - r.start + 1;
  for (let n = 1; ; n++) {
    let got = 0;
    try {
      o.signal.throwIfAborted();
      let res: Response | null = null;
      for (let failed: string | undefined, refreshed = false; ; refreshed = true) {
        const l = await o.getLink(failed);
        res = await fetch(l.url, { headers: { Authorization: `Bearer ${l.access_token}`, Range: `bytes=${r.start}-${r.end}` }, signal: o.signal });
        if (res.status !== 401) break;
        await res.body?.cancel().catch(() => {});
        dropToken(l.access_token);
        if (refreshed) throw new FatalMediaError("Drive refused the download link");
        failed = l.access_token;
      }
      if (res.status === 403 && (await reasonsOf(res)).some((x) => RATE_LIMITED.includes(x))) throw new Error("Drive asked to slow down");
      if (res.status === 403 || res.status === 404) throw new MediaGone();
      const whole = r.start === 0 && want === o.size; // Drive may answer a whole-file range with a plain 200
      if (res.status === 200 && !whole) throw new FatalMediaError("Drive did not honour the range request");
      if (res.status !== 206 && res.status !== 200) {
        if (res.status >= 500 || res.status === 429) throw new Error(`Drive error ${res.status}`);
        throw new FatalMediaError(`Unexpected response ${res.status}`);
      }
      // The file on Drive must be the size we planned for, or the saved file would be cut short (or
      // padded) and still count as downloaded: Content-Range ".../TOTAL" on a 206, Content-Length on a 200.
      const total = res.status === 206 ? res.headers.get("Content-Range")?.split("/")[1] : res.headers.get("Content-Length");
      if (total != null && total !== "*" && Number(total) !== o.size) {
        await res.body?.cancel().catch(() => {});
        throw new FatalMediaError("The file on Drive is not the size this project expects; use Download from Drive");
      }
      const blob = await readBody(res, (b) => {
        got += b;
        o.onBytes(b);
      });
      if (blob.size !== want) throw new Error("Drive sent a short chunk");
      return blob;
    } catch (e) {
      o.onBytes(-got);
      if (o.signal.aborted || e instanceof FatalMediaError || n >= TRIES) throw e;
      await o.sleep(1000 * 2 ** n);
    }
  }
}

/** Where the chunks go. */
export type Sink = {
  path: Path;
  missing(): Promise<number[]>;
  /** Called with the bytes still to fetch before any request; throws when they will not fit. */
  prepare?(needBytes: number): Promise<void>;
  write(index: number, blob: Blob): Promise<void>;
  finish(): Promise<void>;
  cancel(): Promise<void>;
  /** Set once a write or close on the picked file failed: that writable is dead, a retry needs a new file. */
  broken?: boolean;
};

type PickerWindow = { showSaveFilePicker(o: { suggestedName: string }): Promise<FileSystemFileHandle> };
type Writable = { write(o: { type: "write"; position: number; data: Blob }): Promise<void>; close(): Promise<void>; abort(): Promise<void> };

export async function directSink(t: Target, w: PickerWindow): Promise<Sink> {
  const handle = await w.showSaveFilePicker({ suggestedName: t.name });
  const out = (await handle.createWritable()) as unknown as Writable;
  const have = new Set<number>();
  const sink: Sink = {
    path: "direct",
    missing: async () => planRanges(t.size).flatMap((r) => (have.has(r.index) ? [] : [r.index])),
    async write(i, data) {
      await guard(out.write({ type: "write", position: i * CHUNK_BYTES, data }));
      have.add(i);
    },
    finish: () => guard(out.close()),
    cancel: () => out.abort().catch(() => {}),
  };
  // a failed write or close leaves the stream errored: abort it and make the next try pick a new file
  const guard = (p: Promise<void>) =>
    p.catch(async (e) => {
      sink.broken = true;
      await out.abort().catch(() => {});
      throw e;
    });
  return sink;
}

type StorageLike = { estimate(): Promise<StorageEstimate>; persist?(): Promise<boolean>; persisted?(): Promise<boolean> };

export async function stagedSink(t: Target, root: FileSystemDirectoryHandle, storage: StorageLike, save: (t: Target, dir: FileSystemDirectoryHandle) => Promise<void>, sleep = realSleep): Promise<Sink> {
  const name = stagedDir(t.projectId, t.fileId);
  const dir = await root.getDirectoryHandle(name, { create: true });
  let persisted = true;
  return {
    path: "staged",
    missing: async () => (await presentChunks(dir, t.size)).flatMap((p, i) => (p ? [] : [i])),
    async prepare(need) {
      if (!need) return;
      // Firefox asks the person; without it the site's share of the disk is small
      persisted = (await storage.persisted?.()) || (await Promise.race([storage.persist?.() ?? Promise.resolve(false), sleep(PERSIST_WAIT_MS).then(() => false)]));
      const { quota = 0, usage = 0 } = await storage.estimate();
      if (quota - usage < need) throw notEnough(need, quota - usage, persisted);
    },
    async write(i, blob) {
      try {
        const w = await (await dir.getFileHandle(chunkName(i), { create: true })).createWritable();
        await w.write(blob);
        await w.close();
      } catch (e) {
        if (e instanceof DOMException && e.name === "QuotaExceededError") {
          const { quota = 0, usage = 0 } = await storage.estimate();
          throw notEnough(chunkLength(t.size, i), quota - usage, persisted);
        }
        throw e;
      }
    },
    finish: () => save(t, dir),
    cancel: () => root.removeEntry(name, { recursive: true }).catch(() => {}),
  };
}

function notEnough(need: number, free: number, persisted: boolean) {
  const e = new NotEnoughStorage(need, Math.max(0, free));
  if (!persisted) e.message += ". The browser did not allow this site to keep a large file: allow it when asked, or use Download from Drive.";
  return e;
}

/** Bytes of a half-finished staged download (0 when none). */
export async function stagedLeftover(t: Target, root?: FileSystemDirectoryHandle): Promise<number> {
  try {
    const r = root ?? (await navigator.storage.getDirectory());
    const dir = await r.getDirectoryHandle(stagedDir(t.projectId, t.fileId));
    return (await presentChunks(dir, t.size)).reduce((s, p, i) => s + (p ? chunkLength(t.size, i) : 0), 0);
  } catch {
    return 0;
  }
}

/** When a staged copy was last written (0 when there is none). */
export async function stagedWrittenAt(t: Target, root?: FileSystemDirectoryHandle): Promise<number> {
  try {
    const r = root ?? (await navigator.storage.getDirectory());
    return await lastWrite(await r.getDirectoryHandle(stagedDir(t.projectId, t.fileId)));
  } catch {
    return 0;
  }
}

export async function clearStaged(t: Target, root?: FileSystemDirectoryHandle): Promise<void> {
  try {
    const r = root ?? (await navigator.storage.getDirectory());
    await r.removeEntry(stagedDir(t.projectId, t.fileId), { recursive: true });
  } catch {
    // no storage, or nothing there: nothing to clear
  }
}

/**
 * Removes saved staged copies of files Home no longer lists (deleted from Drive, or long done), so a
 * whole VOD never sits in the browser's storage for good. `keep` are the projects Home shows; a
 * folder written to in the last SWEEP_AFTER_MS is left (the browser may still be saving from it).
 * Only a folder that was saved (holds SAVED_MARK) is swept: a half-done download, maybe paused in
 * another tab, is never touched. ponytail: an abandoned half-done copy stays until its Clear button.
 */
export const SWEEP_AFTER_MS = 30 * 60_000;

/** Written into a staged folder when it is handed to the browser to save. */
const SAVED_MARK = "saved";

/** Newest write in a staged folder (0 when it holds nothing readable). */
async function lastWrite(dir: FileSystemDirectoryHandle): Promise<number> {
  let newest = 0;
  for await (const [name, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries())
    if (h.kind === "file") newest = Math.max(newest, (await (await dir.getFileHandle(name)).getFile()).lastModified || 0);
  return newest;
}

export async function sweepStaged(keep: number[], root?: FileSystemDirectoryHandle, now = Date.now()): Promise<void> {
  try {
    const r = root ?? (await navigator.storage.getDirectory());
    const kept = new Set(keep);
    const busy = new Set([...active.values()].map((d) => d.target.projectId));
    for await (const [name] of (r as unknown as { entries(): AsyncIterable<[string, unknown]> }).entries()) {
      const m = /^dl-(\d+)-/.exec(name);
      if (!m || kept.has(Number(m[1])) || busy.has(Number(m[1]))) continue;
      const dir = await r.getDirectoryHandle(name);
      if (!(await dir.getFileHandle(SAVED_MARK).then(() => true, () => false))) continue;
      // a save the browser may still be reading from (or a resume in progress) is left alone
      if (now - (await lastWrite(dir)) < SWEEP_AFTER_MS) continue;
      await r.removeEntry(name, { recursive: true }).catch(() => {});
    }
  } catch {
    // no storage: nothing to sweep
  }
}

/**
 * Saves the finished chunks as one file: a Blob made of the chunk Files is only a list of
 * references to them on disk (nothing is copied into memory), and the browser's own download
 * manager writes it out. No service worker in between, so nothing can stop it half way
 * through a long save. Nothing tells us when the browser has finished writing it, so the
 * chunks stay until the person clears them (Clear on the download button).
 */
export async function saveFromStorage(t: Target, dir: FileSystemDirectoryHandle): Promise<void> {
  const files: File[] = [];
  for (let i = 0; i < chunkCount(t.size); i++) {
    const f = await dir.getFileHandle(chunkName(i)).then((h) => h.getFile()).catch(() => null);
    if (f?.size !== chunkLength(t.size, i))
      throw new FatalMediaError("The download is not complete in the browser's storage. Press Fast download again to finish it.");
    files.push(f);
  }
  const url = URL.createObjectURL(new Blob(files, { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = t.name;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  // a fresh write in the folder: Clear and the sweep go by the newest write, and the browser may
  // be saving from these chunks for a while (a Save again on an old copy too)
  await dir
    .getFileHandle(SAVED_MARK, { create: true })
    .then(async (h) => {
      const w = await h.createWritable();
      await w.write(new Blob([String(Date.now())]));
      await w.close();
    })
    .catch(() => {});
  // the download manager holds its own reference once started; revoking only frees the URL
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
}

const realSleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

export type Status = "running" | "paused" | "saving" | "done" | "error";
export type State = { status: Status; path: Path; done: number; total: number; bytesPerSec: number; error: string | null };

/** onDone runs once the file is saved: that is when it counts as downloaded (it unlocks the editor's delete). */
type Deps = { getLink?: (failed?: string) => Promise<MediaLink>; now?: () => number; sleep?: (ms: number) => Promise<void>; onDone?: () => void };

export class FastDownload {
  state: State;
  private ctl = new AbortController();
  private listeners = new Set<() => void>();
  private samples: [number, number][] = [];
  private getLink: (failed?: string) => Promise<MediaLink>;
  private now: () => number;
  private sleep: (ms: number) => Promise<void>;
  private onDone?: () => void;
  private deps: Deps;
  private lastNotify = -Infinity;

  constructor(readonly target: Target, private sink: Sink, deps: Deps = {}) {
    this.now = deps.now ?? Date.now;
    this.sleep = deps.sleep ?? realSleep;
    this.getLink = deps.getLink ?? linkSource(target.projectId, this.now);
    this.onDone = deps.onDone;
    this.deps = deps;
    this.state = { status: "running", path: sink.path, done: 0, total: target.size, bytesPerSec: 0, error: null };
  }

  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };

  private set(patch: Partial<State>, quiet = false) {
    this.state = { ...this.state, ...patch };
    if (quiet) return;
    this.lastNotify = this.now();
    this.listeners.forEach((f) => f());
  }

  private add(n: number) {
    const done = this.state.done + n;
    const t = this.now();
    this.samples.push([t, done]);
    while (this.samples.length > 2 && t - this.samples[0][0] > SPEED_WINDOW_MS) this.samples.shift();
    const [t0, d0] = this.samples[0];
    this.set({ done, bytesPerSec: t > t0 ? ((done - d0) * 1000) / (t - t0) : 0 }, t - this.lastNotify < PROGRESS_EVERY_MS);
  }

  /** Seconds left at the current speed; null before there is one. */
  get secondsLeft(): number | null {
    return this.state.bytesPerSec > 0 ? (this.state.total - this.state.done) / this.state.bytesPerSec : null;
  }

  async run(): Promise<void> {
    const ctl = (this.ctl = new AbortController());
    this.samples = [];
    this.set({ status: "running", error: null, bytesPerSec: 0 });
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    // a direct download cannot resume: closing the tab loses it
    if (this.sink.path === "direct") window.addEventListener("beforeunload", warn);
    try {
      const missing = await this.sink.missing();
      const need = missing.reduce((s, i) => s + chunkLength(this.target.size, i), 0);
      this.set({ done: this.target.size - need });
      await this.sink.prepare?.(need);
      ctl.signal.throwIfAborted(); // paused (or replaced) while preparing
      await pool(missing, PARALLEL, async (i) => {
        try {
          const r = planRanges(this.target.size)[i];
          const blob = await fetchRange(r, { getLink: this.getLink, size: this.target.size, signal: ctl.signal, sleep: this.sleep, onBytes: (n) => this.add(n) });
          ctl.signal.throwIfAborted();
          await this.sink.write(i, blob);
        } catch (e) {
          ctl.abort(); // the first failure stops the others
          throw e;
        }
      });
      ctl.signal.throwIfAborted(); // paused or replaced during the last write: the newer run saves
      this.set({ status: "saving" });
      await this.sink.finish();
      this.set({ status: "done", bytesPerSec: 0 });
      this.onDone?.();
    } catch (e) {
      // A paused run, or an older run ending after a newer one started, must not report over it.
      if (ctl !== this.ctl || this.state.status === "paused") return;
      this.set({ status: "error", bytesPerSec: 0, error: e instanceof Error ? e.message : "Download failed" });
    } finally {
      window.removeEventListener("beforeunload", warn);
    }
  }

  /** Retry after an error: a direct download whose file broke starts over with a new save picker (call it inside the click). */
  retry(): Promise<unknown> {
    if (!this.sink.broken) return this.run();
    forget(this.target);
    return startFastDownload(this.target, this.deps);
  }

  pause() {
    if (this.state.status !== "running") return;
    this.set({ status: "paused", bytesPerSec: 0 });
    this.ctl.abort();
  }

  async cancel() {
    this.set({ status: "paused" });
    this.ctl.abort();
    await this.sink.cancel();
    forget(this.target);
  }

  /** Closes the finished row. A staged download's chunks stay: the browser may still be reading them. */
  dismiss() {
    forget(this.target);
  }
}

/* One download per file, kept outside React so leaving the view does not stop it. */
const active = new Map<string, FastDownload>();
const storeListeners = new Set<() => void>();
const keyOf = (t: { projectId: number; fileId: string }) => `${t.projectId}-${t.fileId}`;
let version = 0;
const changed = () => {
  version++;
  storeListeners.forEach((f) => f());
};
function forget(t: Target) {
  active.delete(keyOf(t));
  changed();
}

/**
 * Starts (or resumes) the fast download. Call it inside the click: the save
 * picker needs the user gesture. Rejects with an AbortError when the person
 * closes the picker.
 */
export function startFastDownload(t: Target, deps: Deps = {}): Promise<FastDownload> {
  const key = keyOf(t);
  const existing = active.get(key);
  if (existing) return Promise.resolve(existing);
  // A second click while the picker or storage is still opening gets the same start, never a second download.
  const pending = starting.get(key);
  if (pending) return pending;
  const p = (async () => {
    const sink = choosePath(window) === "direct"
      ? await directSink(t, window as unknown as PickerWindow)
      : await stagedSink(t, await navigator.storage.getDirectory(), navigator.storage, saveFromStorage);
    const d = new FastDownload(t, sink, deps);
    d.subscribe(changed);
    active.set(key, d);
    changed();
    void d.run();
    return d;
  })();
  starting.set(key, p);
  void p.then(() => starting.delete(key), () => starting.delete(key));
  return p;
}
const starting = new Map<string, Promise<FastDownload>>();

const subscribeStore = (f: () => void) => {
  storeListeners.add(f);
  return () => void storeListeners.delete(f);
};

/** The file's download and its state, re-rendering on every change. */
export function useFastDownload(projectId: number, fileId: string): FastDownload | undefined {
  useSyncExternalStore(subscribeStore, () => version, () => 0);
  return active.get(keyOf({ projectId, fileId }));
}
