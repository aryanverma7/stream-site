"use client";

import { BusyButton } from "@/components/BusyButton";
import { WidgetLoader } from "@/components/WidgetLoader";
import { useEffect, useRef, useState } from "react";
import { duration, editorApi } from "@/lib/editorApi";
import { routeHash } from "@/lib/useHashRoute";
import { useTransfers } from "@/lib/useTransfers";
import { useRunChecks } from "@/lib/useRunChecks";
import type { Checks, CheckState, Iteration } from "@/lib/useEdit";
import type { Edit, EditStatus } from "@/lib/useProject";
import { StatusSelect } from "./StatusLabel";
import { DownloadLink, OpenInDrive } from "./DriveLinks";
import { useAsk } from "./AskDialog";
import { TAP } from "./CommentItem";

const CHECKS = [
  ["resolution", "Resolution"],
  ["fps", "Frame rate"],
  ["bitrate", "Bitrate"],
] as const;
const STATES: CheckState[] = ["pass", "warn", "fail", "unknown"];
const TONE: Record<CheckState, string> = {
  pass: "border-signal text-signal",
  warn: "border-amber text-amber",
  fail: "border-rec text-rec",
  unknown: "border-seam text-dim",
};

/**
 * Pass/warn/fail/unknown per check, the measured value in the tooltip.
 * Anything missing or malformed reads "unknown" - never a pass.
 */
export function CheckBadges({ checks }: { checks: Checks | null }) {
  if (!checks || typeof checks !== "object") return <span className="text-xs text-dim">Checks pending</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {CHECKS.map(([key, label]) => {
        const c = checks[key];
        const state = c && STATES.includes(c.state as CheckState) ? (c.state as CheckState) : "unknown";
        const value = c?.value === undefined || c?.value === null ? "not measured" : String(c.value);
        return (
          <span key={key} title={`${label}: ${value}`} className={`label inline-block -skew-x-6 border-2 px-1.5 py-0.5 text-[10px] ${TONE[state]}`}>
            {label} {state}
          </span>
        );
      })}
      {checks.playable === false && (
        <span title="The uploader's browser could not show the picture" className="label border border-rec px-1.5 py-0.5 text-[10px] text-rec">
          Won&apos;t play in some browsers
        </span>
      )}
    </span>
  );
}

/** The measured length (spec: duration is shown, not checked); nothing when it was not measured. */
function Duration({ checks }: { checks: Checks | null }) {
  const s = checks && typeof checks === "object" ? checks.duration_s : null;
  return typeof s === "number" && Number.isFinite(s) && s > 0 ? <span className="osd text-lg text-dim">{duration(s)}</span> : null;
}

export function Thumbnail({ iteration }: { iteration: Iteration }) {
  return iteration.has_thumbnail ? (
    // eslint-disable-next-line @next/next/no-img-element -- static export, backend-served JPEG
    <img src={`/api/editor/iterations/${iteration.id}/thumbnail`} alt="" className="aspect-video w-full bg-ink object-cover" />
  ) : (
    <div className="noise aspect-video w-full opacity-15" aria-hidden />
  );
}

type SummaryComment = { resolved: boolean; kind: string; carried: boolean };
interface Summary {
  total: number;
  done: number;
  fix: number;
  question: number;
  checklist: number;
}

export function summarize(comments: SummaryComment[]): Summary {
  const open = comments.filter((c) => !c.resolved);
  return {
    total: comments.length,
    done: comments.length - open.length,
    fix: open.filter((c) => c.kind === "fix").length,
    question: open.filter((c) => c.kind === "question").length,
    checklist: comments.filter((c) => c.carried).length,
  };
}

/** A small card of the version's comments ("3 of 5 resolved", open Fix/Question); fetched once, when the card mounts. */
function CommentSummary({ iterationId }: { iterationId: number }) {
  const [s, setS] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    editorApi<{ comments: SummaryComment[] }>(`/iterations/${iterationId}`)
      .then(({ comments }) => live && setS(summarize(comments)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [iterationId]);
  if (!s) return failed ? null : <WidgetLoader label="Loading comments" className="text-sm" />;
  if (!s.total) return <p className="text-xs text-dim">No comments</p>;
  return (
    <div aria-label="Comment summary" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-2 border-phosphor bg-ink px-2 py-1 text-xs shadow-[3px_3px_0_var(--field-deep)]">
      <span className="font-bold text-phosphor">
        {s.done} of {s.total} resolved
      </span>
      {s.fix > 0 && <span className="text-rec">{s.fix} Fix open</span>}
      {s.question > 0 && <span className="text-amber">{s.question} Question{s.question > 1 ? "s" : ""} open</span>}
      {s.checklist > 0 && <span className="text-dim">{s.checklist} on the checklist</span>}
    </div>
  );
}

const btnBase = `menu-pop label border-2 border-phosphor bg-ink px-2 py-1 text-[11px] text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40 ${TAP}`;
// inline-flex so a link (Play, Download) gets the phone's 40 px too; not on ⋯, whose `hidden` it would undo
const btn = `${btnBase} max-sm:inline-flex max-sm:items-center max-sm:justify-center`;

/**
 * One version on an edit. The thumbnail, "vN" and Play open the player; the other
 * actions open on hover (and keyboard focus) or the ⋯ button, and always show on phones.
 */
export function IterationCard({
  iteration,
  edit,
  role,
  onStatus,
  locked,
  onChanged,
}: {
  iteration: Iteration;
  edit: Edit;
  role: "admin" | "editor";
  onStatus: (s: EditStatus) => void;
  /** A delete covering this version is in its undo hour. */
  locked: boolean;
  /** The version changed on the server (an upload was cancelled): refetch the edit. */
  onChanged?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ask = useAsk();
  const [cancelError, setCancelError] = useState<string | null>(null);
  const ready = iteration.status === "ready";
  // An upload this tab is sending has its own Cancel in the Transfers panel; the card's is for an orphan
  // (closed tab, other computer), which otherwise blocks the edit's deletes for 8 days.
  const sendingHere = useTransfers().some((t) => t.editId === edit.id && t.version === iteration.version && t.state !== "done" && t.state !== "failed");
  const cancelUpload = async () => {
    const yes = await ask.confirm({
      title: `Cancel the upload of v${iteration.version}?`,
      message: "Dropping the same file again later picks it up.",
      confirmLabel: "Cancel upload",
      cancelLabel: "Keep it",
      danger: true,
    });
    if (!yes) return;
    setCancelError(null);
    try {
      await editorApi(`/iterations/${iteration.id}/abandon`, { method: "POST" });
      onChanged?.();
    } catch (e) {
      setCancelError(e instanceof Error ? e.message : "Could not cancel the upload");
    }
  };
  // No checks on a ready version: its tab closed while checking, or reconcile completed it. Pick the file again.
  const checks = useRunChecks(iteration, onChanged);
  const picker = useRef<HTMLInputElement>(null);
  const canRunChecks = ready && !iteration.checks && !sendingHere;
  const play = routeHash({ view: "iteration", projectId: edit.project_id, editId: edit.id, iterationId: iteration.id });
  return (
    <article className="slab slab-sm group relative p-[3px]">
      {ready ? (
        // a second way to the same place as "vN": kept out of the tab order
        <a href={play} tabIndex={-1} aria-hidden className="block">
          <Thumbnail iteration={iteration} />
        </a>
      ) : (
        <Thumbnail iteration={iteration} />
      )}
      <div className="space-y-2 p-3">
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="osd text-2xl">
            {ready ? (
              <a href={play} className={`inline-block hover:underline ${TAP}`}>
                v{iteration.version}
              </a>
            ) : (
              `v${iteration.version}`
            )}
          </h4>
          <Duration checks={iteration.checks} />
          {!ready && <span className="label text-[11px] text-amber">{iteration.status}</span>}
          {ready && (
            <a href={play} className={btn}>
              Play
            </a>
          )}
          <button type="button" aria-expanded={open} aria-label={`v${iteration.version} menu`} onClick={() => setOpen(!open)} className={`${btnBase} hidden sm:inline-block`}>
            ⋯
          </button>
        </div>
        <CheckBadges checks={iteration.checks} />
        {canRunChecks && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={btn} aria-busy={checks.running} disabled={checks.running} onClick={() => picker.current?.click()}>
              {checks.running ? "Checking…" : "Run checks"}
            </button>
            <span className="text-[11px] text-dim">Pick {iteration.filename} again; it stays on this computer.</span>
            <input
              ref={picker}
              type="file"
              accept="video/*"
              hidden
              aria-label={`File for v${iteration.version}'s checks`}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = ""; // the same file can be picked again after a refusal
                if (f) void checks.run(f);
              }}
            />
          </div>
        )}
        {checks.error && (
          <p role="alert" className="text-xs text-rec">
            {checks.error}
          </p>
        )}
        {ready && <CommentSummary iterationId={iteration.id} />}
        {cancelError && (
          <p role="alert" className="text-xs text-rec">
            {cancelError}
          </p>
        )}
        <div className={`flex flex-wrap items-center gap-2 ${open ? "" : "sm:hidden"} sm:group-hover:flex sm:group-focus-within:flex`}>
          {ready && (
            <button
              type="button"
              className={btn}
              onClick={() => {
                try {
                  sessionStorage.setItem("editor.openComposer", String(iteration.id)); // only that version opens it
                } catch {
                  /* the player just opens without the composer */
                }
                window.location.hash = play;
              }}
            >
              Add comment
            </button>
          )}
          {ready && (
            <button
              type="button"
              className={btn}
              onClick={() => {
                try {
                  sessionStorage.setItem("editor.openChecklist", String(iteration.id)); // only that version opens it
                } catch {
                  /* the player just opens on its Open tab */
                }
                window.location.hash = play;
              }}
            >
              Edit checklist
            </button>
          )}
          <StatusSelect name={edit.name} status={edit.status} role={role} onChange={onStatus} />
          {iteration.status === "uploading" && !sendingHere && (
            <BusyButton className={btn} onClick={cancelUpload}>
              Cancel this upload
            </BusyButton>
          )}
          {ready && iteration.drive_file_id && (
            <DownloadLink fileId={iteration.drive_file_id} disabled={locked} className={btn}>
              Download
            </DownloadLink>
          )}
        </div>
      </div>
      {/* Seen by anyone who opens this output, on any computer: an upload that is not being sent is stuck. */}
      {iteration.status === "uploading" && !sendingHere && (
        <p role="alert" className="border-l-4 border-amber bg-bezel-2 px-3 py-2 text-sm text-amber">
          This upload hasn&apos;t finished. Unless it is still going on another computer, drop {iteration.filename} again in the box above to continue it, or cancel it.
        </p>
      )}
      {iteration.status === "abandoned" && (
        <p role="alert" className="border-l-4 border-rec bg-bezel-2 px-3 py-2 text-sm text-rec">
          This upload was cancelled before it finished. Upload the video again.
        </p>
      )}
      {ask.dialog}
    </article>
  );
}

/**
 * The version route until Plan 5B's player: details, Download and Open in
 * Drive, both built from the file id (no media-link, so no token in the page).
 */
export function IterationDetails({ iterationId }: { iterationId: number }) {
  const [it, setIt] = useState<Iteration | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    editorApi<{ iteration: Iteration }>(`/iterations/${iterationId}`)
      .then(({ iteration }) => live && setIt(iteration))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [iterationId]);

  return (
    <section className="space-y-4">
      <h2 tabIndex={-1} className="stencil tilt slam text-4xl">
        {it ? `Version ${it.version}` : "Version"}
      </h2>
      {error && <p className="text-rec">{error}</p>}
      {it && (
        <div className="slab relative grid gap-4 p-4 sm:grid-cols-[minmax(0,24rem)_1fr]">
          <Thumbnail iteration={it} />
          <div className="space-y-3 text-sm">
            <p className="font-mono break-all">{it.filename}</p>
            <p className="text-dim">
              {it.uploaded_at ? `Uploaded ${new Date(it.uploaded_at * 1000).toLocaleString()}` : `Upload ${it.status}`}
            </p>
            <Duration checks={it.checks} />
            <CheckBadges checks={it.checks} />
            {it.status === "ready" && it.drive_file_id && (
              <div className="flex flex-wrap items-center gap-3">
                <DownloadLink fileId={it.drive_file_id} className={btn}>
                  Download
                </DownloadLink>
                <OpenInDrive fileId={it.drive_file_id} />
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
