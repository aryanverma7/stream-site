"use client";

import { useEffect, useState } from "react";
import { SWEEP_AFTER_MS, clearStaged, choosePath, stagedLeftover, stagedWrittenAt, startFastDownload, useFastDownload, type Target } from "@/lib/fastDownload";
import { DownloadLink } from "./DriveLinks";

const mb = (n: number) => (n / 1024 ** 2).toFixed(0);
const gbOrMb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB` : `${mb(n)} MB`);
function left(s: number | null) {
  if (s === null) return "";
  const t = Math.ceil(s);
  return t >= 3600 ? `${Math.floor(t / 3600)} h ${Math.floor((t % 3600) / 60)} min left` : t >= 60 ? `${Math.ceil(t / 60)} min left` : `${t} s left`;
}

const small = "text-xs text-dim hover:text-phosphor underline disabled:opacity-40";

/** Clears, after a confirm while the browser may still be saving from the copy (written recently). */
async function clearCopy(t: Target, now = Date.now()): Promise<boolean> {
  if (now - (await stagedWrittenAt(t)) < SWEEP_AFTER_MS && !window.confirm("Your browser may still be saving this file. Clear the browser copy anyway?")) return false;
  await clearStaged(t);
  return true;
}

/**
 * "Fast download" (parallel ranges from Drive, lib/fastDownload.ts) as the
 * main button, with Google's own download as a small fallback. `onClick`
 * records the download (it unlocks the editor's delete): on the Drive link's
 * click, and for a fast download only once the file is saved.
 */
export function FastDownloadButton({ target, disabled, onClick, className, label }: { target: Target; disabled: boolean; onClick: () => void; className: string; label: string }) {
  const d = useFastDownload(target.projectId, target.fileId);
  const [leftover, setLeftover] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const { projectId, fileId, name, size } = target;
  useEffect(() => {
    if (d || choosePath(window) !== "staged") return;
    let live = true;
    stagedLeftover({ projectId, fileId, name, size }).then((n) => live && setLeftover(n));
    return () => void (live = false);
  }, [d, projectId, fileId, name, size]);

  const start = () => {
    setError(null);
    // counted as downloaded only once saved (onClick records it), so Home keeps the row and its progress meanwhile
    startFastDownload(target, { onDone: onClick }).catch((e) => {
      if (!(e instanceof DOMException && e.name === "AbortError")) setError(e instanceof Error ? e.message : "Could not start the download");
    });
  };

  return (
    <>
      <button type="button" disabled={disabled || !!d} onClick={start} className={className}>
        {leftover === size ? "Save again" : leftover ? `Resume ${label.toLowerCase()}` : label}
      </button>
      {leftover > 0 && !d && (
        <button type="button" onClick={() => void clearCopy(target).then((gone) => gone && setLeftover(0))} className={small}>
          Clear ({gbOrMb(leftover)})
        </button>
      )}
      <DownloadLink fileId={target.fileId} disabled={disabled} onClick={onClick} className={small}>
        Download from Drive
      </DownloadLink>
      {error && (
        <span role="alert" className="basis-full text-xs text-rec">
          {error}
        </span>
      )}
    </>
  );
}

/**
 * The browser's own copy of a finished staged (Firefox/Safari) download, once its row is gone: a
 * Clear button, so a whole VOD does not sit in the browser's storage after it was saved.
 */
export function StagedCopy({ target }: { target: Target }) {
  const { projectId, fileId, name, size } = target;
  const d = useFastDownload(projectId, fileId);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (d || choosePath(window) !== "staged") return;
    let live = true;
    stagedLeftover({ projectId, fileId, name, size }).then((n) => live && setLeft(n));
    return () => void (live = false);
  }, [d, projectId, fileId, name, size]);
  if (d || !left) return null;
  return (
    <button type="button" onClick={() => void clearCopy(target).then((gone) => gone && setLeft(0))} className={small}>
      Clear browser copy ({gbOrMb(left)})
    </button>
  );
}

/** The running download's progress, on its own line under the project. */
export function FastDownloadProgress({ projectId, fileId }: { projectId: number; fileId: string }) {
  const d = useFastDownload(projectId, fileId);
  if (!d) return null;
  const { status, done, total, bytesPerSec, error, path } = d.state;
  const pct = total ? Math.floor((done / total) * 100) : 100;
  const btn = "text-xs text-phosphor underline";
  return (
    <div role="status" aria-label="Fast download" className="basis-full space-y-1">
      <div role="progressbar" aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={done} className="h-2 w-full bg-white/20">
        <div className="h-full bg-[#e60012]" style={{ width: `${total ? Math.min(100, (done / total) * 100) : 0}%` }} />
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-dim">
        <span className="osd">
          {gbOrMb(done)} / {gbOrMb(total)} ({pct}%)
        </span>
        {status === "running" && bytesPerSec > 0 && <span>{(bytesPerSec / 1024 ** 2).toFixed(1)} MB/s · {left(d.secondsLeft)}</span>}
        {status === "paused" && <span>Paused</span>}
        {status === "saving" && <span>{path === "direct" ? "Finishing the file…" : "Saving…"}</span>}
        {status === "done" && <span>{path === "direct" ? "Saved." : "Handed to your browser: check Downloads."}</span>}
        {status === "running" && path === "direct" && <span>Keep this tab open until it finishes.</span>}
        {status === "error" && (
          <span role="alert" className="text-rec">
            {error}
          </span>
        )}
        <span className="ml-auto flex gap-3">
          {status === "running" && (
            <button type="button" onClick={() => d.pause()} className={btn}>
              Pause
            </button>
          )}
          {(status === "paused" || status === "error") && (
            <button type="button" onClick={() => void (status === "paused" ? d.run() : d.retry()).catch(() => {})} className={btn}>
              {status === "paused" ? "Resume" : "Retry"}
            </button>
          )}
          {status !== "done" && status !== "saving" && (
            <button type="button" onClick={() => void d.cancel()} className={btn}>
              Cancel
            </button>
          )}
          {status === "done" && (
            <button type="button" onClick={() => d.dismiss()} className={btn}>
              Close
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
