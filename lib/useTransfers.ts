"use client";

import { useSyncExternalStore } from "react";
import { editorApi, EditorApiError } from "./editorApi";
import { resumableUpload, SessionExpired, sleep } from "./resumableUpload";
import { grade, measureMedia, thumbnail, type Measure } from "./mediaChecks";
import { routeHash } from "./useHashRoute";

/**
 * Every version upload this tab knows about. Uploads live here, not in the
 * edit view, so leaving the edit does not stop one; and each unfinished
 * one is remembered in localStorage, so a closed browser can pick it up
 * again from Google's offset when the same file is dropped on that edit.
 *
 * The stored session URL can only put bytes into that one Drive file; it
 * is kept for exactly that and deleted on completion (a cancelled entry is
 * kept, hidden, until the same file revives it), never shown or logged.
 */
const KEY = "editor.uploads";

/*
 * Tabs share the stored entries but not live state. A running upload holds
 * the exclusive Web Lock `upload-<iterationId>` for as long as it runs, so
 * another tab shows that entry as "elsewhere" (no Cancel, which would abandon
 * the version under the sending tab) and will not start sending it too.
 * Without navigator.locks there is no claim (one tab's view, as before).
 */
type UploadLocks = {
  request(name: string, o: { ifAvailable: true }, cb: (lock: unknown) => Promise<void>): Promise<void>;
  query(): Promise<{ held?: { name?: string }[] }>;
};
const uploadLocks = () => (typeof navigator === "undefined" ? undefined : (navigator as unknown as { locks?: UploadLocks }).locks);
export const uploadLock = (iterationId: number) => `upload-${iterationId}`;

/** Takes the upload's lock until the returned release is called; null when another tab holds it. */
function claimUpload(iterationId: number): Promise<(() => void) | null> {
  const locks = uploadLocks();
  if (!locks) return Promise.resolve(() => {});
  return new Promise((resolve) => {
    let release = () => {};
    const done = new Promise<void>((r) => (release = r));
    locks
      .request(uploadLock(iterationId), { ifAvailable: true }, async (lock) => {
        if (!lock) return resolve(null);
        resolve(release);
        await done;
      })
      .catch(() => resolve(() => {})); // a broken Locks API must not stop uploads
  });
}

/** Iteration ids of stored entries whose lock another tab holds (from the last refreshLocks). */
let elsewhere = new Set<number>();

interface Stored {
  editId: number;
  projectId: number;
  name: string;
  size: number;
  lastModified: number;
  iterationId: number;
  version: number;
  uploadUrl: string;
  sent: number;
  /** Cancelled: hidden, kept only so dropping the same file revives this version (via /session) instead of making a new one. */
  abandoned?: boolean;
}

export type TransferState = "uploading" | "offline" | "retrying" | "waiting" | "measuring" | "checking" | "paused" | "elsewhere" | "done" | "failed";
export interface Transfer {
  key: string;
  editId: number;
  projectId: number;
  name: string;
  size: number;
  version: number | null;
  sent: number;
  /** Bytes per second over the last chunk; null until two chunks have gone. */
  speed: number | null;
  state: TransferState;
  message: string | null;
  /** "after this upload ≈ 20.0 GB left (20%)", from the pre-upload space check; null when unknown or unlimited. */
  spaceNote?: string | null;
}

/** A toast (Drive space, a finished upload); the page shows it for a few seconds. */
export interface SpaceNotice {
  id: number;
  text: string;
  warn: boolean;
  /** "Open" link, e.g. to the version just uploaded. */
  href?: string;
}

const keyOf = (editId: number, f: { name: string; size: number; lastModified: number }) => `${editId}:${f.name}:${f.size}:${f.lastModified}`;

function load(): Stored[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    // Entries saved before tapes became edits carry tapeId.
    return Array.isArray(list) ? list.map((s: Stored & { tapeId?: number }) => ({ ...s, editId: s.editId ?? s.tapeId })) : [];
  } catch {
    return [];
  }
}

function save(list: Stored[]) {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the upload still runs, it just cannot be resumed after a close.
  }
}

/** Changes (or with null, forgets) the stored entry for `key`. */
function patchStored(key: string, patch: Partial<Stored> | null) {
  save(load().flatMap((s) => (keyOf(s.editId, s) !== key ? [s] : patch ? [{ ...s, ...patch }] : [])));
}

const notices: SpaceNotice[] = [];
let noticeSnapshot: SpaceNotice[] = [];
let noticeId = 0;
const noticeListeners = new Set<() => void>();

function setNotices(next: SpaceNotice[]) {
  notices.splice(0, notices.length, ...next);
  noticeSnapshot = [...notices];
  noticeListeners.forEach((l) => l());
}

export function useSpaceNotices(): SpaceNotice[] {
  return useSyncExternalStore(
    (l) => {
      noticeListeners.add(l);
      return () => noticeListeners.delete(l);
    },
    () => noticeSnapshot,
    () => [],
  );
}

export function dismissNotice(id: number) {
  setNotices(notices.filter((n) => n.id !== id));
}

const live = new Map<string, Transfer>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();
let snapshot: Transfer[] | null = null;
const EMPTY: Transfer[] = [];

function emit() {
  snapshot = null;
  listeners.forEach((l) => l());
}

function update(key: string, patch: Partial<Transfer>) {
  const t = live.get(key);
  if (t) live.set(key, { ...t, ...patch });
  emit();
}

function getSnapshot(): Transfer[] {
  snapshot ??= [
    ...live.values(),
    ...load()
      .filter((s) => !s.abandoned && !live.has(keyOf(s.editId, s)))
      .map((s): Transfer => ({
        key: keyOf(s.editId, s),
        editId: s.editId,
        projectId: s.projectId,
        name: s.name,
        size: s.size,
        version: s.version,
        sent: s.sent,
        speed: null,
        state: elsewhere.has(s.iterationId) ? "elsewhere" : "paused",
        message: null,
      })),
  ];
  return snapshot;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useTransfers(): Transfer[] {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);
}

const NO_LONGER_WAITING = "This version is no longer waiting for an upload — drop the file again to upload it as a new version.";

const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

const pctOf = (part: number, whole: number) => Math.round((part / whole) * 100);

/** Free space before a new upload; null when the check itself failed (the server's 507 still guards). */
async function driveSpace(): Promise<{ limit: number | null; free: number | null } | null> {
  try {
    return await editorApi<{ limit: number | null; free: number | null }>("/drive/space");
  } catch {
    return null;
  }
}

function describe(e: unknown): string {
  if (e instanceof EditorApiError && e.status === 507 && "needed" in e.data && "free" in e.data) {
    return `Drive is too full: needs ${gb(Number(e.data.needed))}, ${gb(Number(e.data.free))} free`;
  }
  if (e instanceof TypeError) return "Couldn't reach the Mac Mini - try again";
  return e instanceof Error ? e.message : "Upload failed";
}

/** Mac Mini down or Drive hiccuping: keep asking (a 4xx is the server's answer and is thrown). */
async function whenReachable<T>(key: string, signal: AbortSignal, call: () => Promise<T>, meanwhile: TransferState = "waiting"): Promise<T> {
  for (let n = 0; ; n++) {
    try {
      return await call();
    } catch (e) {
      if (e instanceof EditorApiError && e.status < 500) throw e;
      update(key, { state: meanwhile });
      await sleep(Math.min(5 * 2 ** n, 300) * 1000, signal);
    }
  }
}

/**
 * Uploads `file` as a new version of the edit - or, when this exact file
 * (name, size, last modified) is already stored as unfinished there,
 * continues that version instead of creating another. Never throws: every
 * failure becomes the transfer's state and message.
 */
export async function startUpload(
  target: { editId: number; projectId: number },
  file: File,
  onDone?: () => void,
): Promise<void> {
  const { editId, projectId } = target;
  const key = keyOf(editId, file);
  if (controllers.has(key)) return;
  const ctl = new AbortController();
  controllers.set(key, ctl);
  const signal = ctl.signal;
  const mime = file.type || "application/octet-stream";
  let entry = load().find((s) => keyOf(s.editId, s) === key);
  const newSession = (iterationId: number) =>
    whenReachable(key, signal, () => editorApi<{ upload_url: string }>(`/iterations/${iterationId}/session`, { method: "POST", body: { mime } }), "retrying");
  live.set(key, {
    key, editId, projectId, name: file.name, size: file.size,
    version: entry?.version ?? null, sent: entry?.sent ?? 0, speed: null, state: "uploading", message: null,
  });
  emit();

  const lock: { release: (() => void) | null } = { release: null };
  /** False (and the row gone) when another tab is sending this version. */
  const claim = async (iterationId: number) => {
    lock.release?.();
    lock.release = await claimUpload(iterationId);
    if (lock.release) return true;
    elsewhere = new Set(elsewhere).add(iterationId);
    live.delete(key);
    emit();
    return false;
  };

  let last: { t: number; sent: number } | null = null;
  let measured: Measure | null | undefined;
  const send = (url: string) =>
    resumableUpload(file, url, {
      signal,
      onProgress: (sent) => {
        const now = Date.now();
        const speed = last && now > last.t && sent > last.sent ? ((sent - last.sent) * 1000) / (now - last.t) : (live.get(key)?.speed ?? null);
        last = { t: now, sent };
        patchStored(key, { sent });
        update(key, { sent, speed, state: "uploading" });
      },
      onPause: (reason) => update(key, { state: reason ?? "uploading", speed: null }),
    });

  try {
    if (entry && !(await claim(entry.iterationId))) return;
    if (signal.aborted) return;
    if (entry?.abandoned) {
      // a cancelled version: the server puts it back to uploading with a fresh session
      const revived = entry.iterationId;
      try {
        const { upload_url } = await newSession(revived);
        // Cancelled while /session put it back to uploading: abandon it again, as the create path does.
        if (signal.aborted) return abandon(revived);
        entry = { ...entry, uploadUrl: upload_url, sent: 0, abandoned: false };
        patchStored(key, { uploadUrl: upload_url, sent: 0, abandoned: false });
        update(key, { sent: 0, state: "uploading" });
      } catch (err) {
        if (signal.aborted) return abandon(revived); // the request may have landed before the cancel
        // 409: finished meanwhile; 404: deleted. Either way upload as a new version.
        if (!(err instanceof EditorApiError && (err.status === 409 || err.status === 404))) throw err;
        patchStored(key, null);
        entry = undefined;
        update(key, { version: null, sent: 0, state: "uploading" });
      }
    }
    if (!entry) {
      // The file's shape decides (or must keep) video, clip or reel: the backend checks it before Drive is asked.
      update(key, { state: "measuring" });
      measured = await measureMedia(file).catch(() => null);
      if (signal.aborted) return;
      if (!measured?.width || !measured.height || !measured.duration_s) {
        update(key, { state: "failed", message: "This browser can't read the file's size and length, so it can't tell a video from a clip or reel. Try Chrome, or export as MP4." });
        return;
      }
      const space = await driveSpace();
      if (signal.aborted) return;
      if (space) {
        const { limit, free } = space;
        if (free === null || limit === null || limit <= 0) {
          setNotices([...notices, { id: ++noticeId, text: "Drive has unlimited space", warn: false }]);
        } else if (file.size > free) {
          update(key, { state: "failed", message: `Not enough space on Drive: this file needs ${gb(file.size)}, only ${gb(free)} free.` });
          return;
        } else {
          const after = free - file.size;
          const note = `after this upload ≈ ${gb(after)} left (${pctOf(after, limit)}%)`;
          setNotices([...notices, { id: ++noticeId, text: `Drive had ${gb(free)} free · ${note}`, warn: after < limit * 0.1 || after < 10e9 }]);
          update(key, { spaceNote: note });
        }
      }
      const r = await editorApi<{ iteration_id: number; version: number; upload_url: string }>(`/edits/${editId}/iterations`, {
        method: "POST",
        body: { filename: file.name, size: file.size, mime, width: measured.width, height: measured.height, duration_s: measured.duration_s },
      });
      // Cancelled while the version was being created: never write its session URL back.
      if (signal.aborted) return abandon(r.iteration_id);
      await claim(r.iteration_id); // brand new: no other tab can hold it
      entry = {
        editId, projectId, name: file.name, size: file.size, lastModified: file.lastModified,
        iterationId: r.iteration_id, version: r.version, uploadUrl: r.upload_url, sent: 0,
      };
      save([...load(), entry]);
      update(key, { version: r.version });
    }
    const id = entry.iterationId;
    let uploaded: { id: string };
    try {
      uploaded = await send(entry.uploadUrl);
    } catch (e) {
      if (!(e instanceof SessionExpired)) throw e;
      update(key, { sent: 0, message: "Google's upload session had expired, so this version is being sent again from the start" });
      let upload_url: string;
      try {
        ({ upload_url } = await newSession(id));
      } catch (err) {
        if (err instanceof EditorApiError && err.status === 409) {
          patchStored(key, null);
          throw new Error(NO_LONGER_WAITING);
        }
        throw err;
      }
      if (signal.aborted) return;
      patchStored(key, { uploadUrl: upload_url, sent: 0 });
      last = null;
      uploaded = await send(upload_url);
    }
    await whenReachable(key, signal, () => editorApi(`/iterations/${id}/complete`, { method: "POST", body: { file_id: uploaded.id } }));
    patchStored(key, null);
    update(key, { state: "checking", speed: null, message: null });

    // Best effort: an unreadable file still gets its version, with "unknown" checks and no thumbnail.
    measured ??= await measureMedia(file).catch(() => null);
    const thumb = await thumbnail(file).catch(() => null);
    const checks = grade(measured ?? { width: null, height: null, duration_s: null, fps: null, bitrate_mbps: null });
    await editorApi(`/iterations/${id}/media`, { method: "PUT", body: { checks, thumbnail_b64: thumb } }).catch(() => {});
    update(key, { state: "done" });
    const version = live.get(key)?.version;
    setNotices([...notices, {
      id: ++noticeId, text: version ? `v${version} uploaded` : "Upload finished", warn: false,
      href: routeHash({ view: "iteration", projectId, editId, iterationId: id }),
    }]);
    onDone?.();
  } catch (e) {
    if (!signal.aborted) update(key, { state: "failed", speed: null, message: describe(e) });
  } finally {
    lock.release?.();
    if (controllers.get(key) === ctl) controllers.delete(key);
  }
}

/**
 * Best effort, never awaited: a cancelled version left `uploading` blocks its
 * edit's and project's deletes until reconcile abandons it after 8 days. A
 * raw fetch, not editorApi, so an expired session cannot navigate to login
 * mid-cancel; on any failure that 8-day backstop still applies.
 */
function abandon(iterationId: number) {
  fetch(`/api/editor/iterations/${iterationId}/abandon`, { method: "POST", credentials: "same-origin" }).catch(() => {});
}

/**
 * Stops sending and abandons the version. Its stored entry stays, marked
 * abandoned and hidden, so dropping the same file again revives that version
 * through /session rather than creating the next one. Refused while
 * "waiting": the bytes are already on Google, so abandoning would orphan
 * the finished file; a version nobody wants is deleted like any other.
 */
export function cancelTransfer(key: string) {
  if (live.get(key)?.state === "waiting") return;
  const entry = load().find((s) => keyOf(s.editId, s) === key);
  if (!live.has(key) && entry && elsewhere.has(entry.iterationId)) return; // another tab's to cancel
  if (entry) abandon(entry.iterationId);
  controllers.get(key)?.abort();
  controllers.delete(key);
  live.delete(key);
  if (entry) patchStored(key, { abandoned: true });
  emit();
}

/** Clears a finished or failed row; an unfinished stored upload behind it shows again as paused. */
export function dismissTransfer(key: string) {
  live.delete(key);
  emit();
}

/**
 * Drops stored entries whose version is no longer waiting for bytes - the
 * server's reconcile job finished it, or it was deleted - so the panel
 * stops asking for a file nobody needs to send.
 */
/** Re-reads which stored uploads another tab is sending (and the stored list itself, which other tabs change). */
export async function refreshLocks() {
  const locks = uploadLocks();
  let held = new Set<string>();
  if (locks) {
    try {
      held = new Set(((await locks.query()).held ?? []).map((l) => l.name ?? ""));
    } catch {
      /* treat as nothing held */
    }
  }
  elsewhere = new Set(load().filter((s) => !live.has(keyOf(s.editId, s)) && held.has(uploadLock(s.iterationId))).map((s) => s.iterationId));
  emit();
}

export async function refreshStored() {
  for (const s of load()) {
    const key = keyOf(s.editId, s);
    if (live.has(key)) continue;
    try {
      const { iteration } = await editorApi<{ iteration: { status: string } }>(`/iterations/${s.iterationId}`);
      if (iteration.status !== "uploading" && iteration.status !== "abandoned") patchStored(key, null);
    } catch (e) {
      if (e instanceof EditorApiError && e.status === 404) patchStored(key, null);
    }
  }
  await refreshLocks();
}
