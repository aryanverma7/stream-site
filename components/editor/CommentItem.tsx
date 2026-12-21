"use client";

import { BusyButton } from "@/components/BusyButton";
import { useState } from "react";
import { formatTime } from "@/lib/timecode";
import { routeHash } from "@/lib/useHashRoute";
import type { Comment, CommentsApi } from "@/lib/useComments";
import type { Entry } from "@/lib/unsentQueue";
import { ENTER_HINT, enterSends } from "@/lib/enterSends";
import { useAttachmentUploads } from "@/lib/useAttachmentUploads";
import { AttachmentPicker, AttachmentThumbs, attachHandlers } from "./Attachments";

// every touch target is at least 40 px on a phone
export const TAP = "max-sm:min-h-10 max-sm:min-w-10";
const btn = `menu-pop label border-2 border-phosphor bg-ink px-2 py-0.5 text-[10px] text-phosphor hover:bg-phosphor hover:text-ink ${TAP}`;
const KIND: Record<string, string> = { fix: "Fix", keep: "Keep", question: "Question" };
const TONE: Record<string, string> = { fix: "text-rec", keep: "text-signal", question: "text-amber" };

// a carried comment's time is its origin version's: shown, but seeking there on this version is only approximate
export const spanOf = (c: Comment) => (c.start_s === null ? "General" : c.end_s !== null ? `${formatTime(c.start_s)}–${formatTime(c.end_s)}` : formatTime(c.start_s));

export function CommentItem({
  c,
  cm,
  username,
  active,
  projectId,
  editId,
  pendingReplies,
  onSeek,
}: {
  c: Comment;
  cm: CommentsApi;
  username: string;
  active: boolean;
  projectId: number;
  editId: number;
  pendingReplies: Entry[];
  onSeek?(s: number): void;
}) {
  const [reply, setReply] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  // a reply's images go to this comment's edit: its origin version is on it
  const uploads = useAttachmentUploads(c.origin_iteration_id);
  async function saveEdit() {
    if (editing !== null && (await cm.edit(c.id, { body: editing }))) setEditing(null);
  }
  function sendReply() {
    if (!reply.trim() || uploads.blocking) return;
    void cm.reply(c.id, reply.trim(), uploads.ids);
    setReply("");
    uploads.clear();
  }
  const timed = c.start_s !== null && !c.carried;
  const canResolve = cm.role === "admin";
  const fixed = c.fixed_at != null && !c.resolved;
  const head = (
    <>
      <span className={`label ${TONE[c.kind] ?? ""}`}>{KIND[c.kind] ?? c.kind}</span> <span className="font-mono">{spanOf(c)}</span>
    </>
  );

  return (
    <li data-comment={c.id} aria-current={active ? "true" : undefined} className={`bubble space-y-1.5 p-2.5 text-sm ${active ? "bubble-on" : ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        {canResolve ? (
          <label className={`inline-flex items-center justify-center ${TAP}`}>
            <input type="checkbox" aria-label={`Resolve comment by ${c.author}`} checked={c.resolved} onChange={(e) => void cm.setResolved(c.id, e.target.checked)} />
          </label>
        ) : (
          <span className="label text-[10px] text-dim">{c.resolved ? "Resolved" : "Open"}</span>
        )}
        {timed ? (
          <button type="button" data-player-keys aria-label={`Go to ${formatTime(c.start_s as number)}`} className={`text-left disabled:cursor-default ${TAP}`} disabled={!onSeek} onClick={() => onSeek?.(c.start_s as number)}>
            {head}
          </button>
        ) : (
          head
        )}
        {/* name, guest tag and badges wrap as one piece, so New never lands alone on a line */}
        <span className="inline-flex items-center gap-2 whitespace-nowrap">
          {c.author?.startsWith("guest:") ? (
            <>
              <span className="text-dim">{c.author.slice(6)}</span> <span className="label border border-amber px-1 text-[10px] text-amber">guest</span>
            </>
          ) : (
            <span className="text-dim">{c.author}</span>
          )}
          {cm.isNew(c) && <span className="label text-amber">New</span>}
          {c.updated_at > c.created_at && <span className="label text-dim">Edited</span>}
          {fixed && canResolve && <span className="label border border-signal px-1 text-[10px] text-signal">Fixed by editor</span>}
        </span>
        {/* the editor marks it Fixed; the streamer then resolves it (checkbox) or reopens it */}
        {!c.resolved &&
          (canResolve ? (
            fixed && (
              <BusyButton className={btn} onClick={() => cm.setFixed(c.id, false)}>
                Reopen
              </BusyButton>
            )
          ) : (
            <BusyButton className={`${btn} ${fixed ? "bg-signal! text-ink!" : ""}`} aria-pressed={fixed} onClick={() => cm.setFixed(c.id, !fixed)}>
              Fixed
            </BusyButton>
          ))}
      </div>
      {c.carried && (
        <div className="flex flex-wrap items-center gap-2">
        <a
          className={`inline-flex items-center text-[11px] text-field underline ${TAP}`}
          href={routeHash({ view: "iteration", projectId, editId, iterationId: c.origin_iteration_id, ...(c.start_s !== null && { seekS: Number(c.start_s.toFixed(1)) }) })}
        >
          {c.start_s === null ? `from v${c.origin_version}, general` : `from v${c.origin_version} at ${formatTime(c.start_s)}`}
        </a>
        {c.start_s !== null && onSeek && (
          <button type="button" data-player-keys className={btn} onClick={() => onSeek(c.start_s as number)}>
            Seek here (approx)
          </button>
        )}
        </div>
      )}
      {editing === null ? (
        <>
          <p className="whitespace-pre-wrap break-words">{c.body}</p>
          <AttachmentThumbs attachments={c.attachments} />
        </>
      ) : (
        <div className="space-y-1">
          <textarea aria-label="Edit comment" className="h-16 w-full border-2 border-seam bg-ink p-1 focus:border-phosphor focus:outline-none" value={editing} onChange={(e) => setEditing(e.target.value)} onKeyDown={enterSends(() => void saveEdit(), setEditing)} />
          <BusyButton
            className={btn}
            onClick={saveEdit}
          >
            Save
          </BusyButton>{" "}
          <button type="button" className={btn} onClick={() => setEditing(null)}>
            Cancel
          </button>
        </div>
      )}
      {c.author === username && editing === null && (
        <button type="button" className={btn} onClick={() => setEditing(c.body)}>
          Edit
        </button>
      )}
      {(c.replies.length > 0 || pendingReplies.length > 0) && (
        <ul className="space-y-1 border-l-2 border-field-deep pl-2">
          {c.replies.map((r) => (
            <li key={r.id}>
              <span className="text-dim">{r.author}</span> {cm.isNew(r) && <span className="label text-amber">New</span>}
              <p className="whitespace-pre-wrap break-words">{r.body}</p>
              <AttachmentThumbs attachments={r.attachments} />
            </li>
          ))}
          {pendingReplies.map((e) => (
            <li key={e.client_id} className="opacity-70">
              <span className="label text-amber">Not sent yet</span> <span className="text-dim">{new Date(e.created_at).toLocaleTimeString()}</span>
              <p className="whitespace-pre-wrap break-words">{String(e.payload.body)}</p>
            </li>
          ))}
        </ul>
      )}
      <form
        className="space-y-1"
        {...attachHandlers(uploads)}
        onSubmit={(ev) => {
          ev.preventDefault();
          sendReply();
        }}
      >
        <div className="flex flex-wrap items-start gap-1">
          <textarea rows={1} aria-label={`Reply to ${c.author}`} placeholder="Reply" title={ENTER_HINT} className="min-w-32 flex-1 resize-y max-sm:min-h-10 border-2 border-seam bg-ink px-1 focus:border-phosphor focus:outline-none" value={reply} onChange={(e) => setReply(e.target.value)} onKeyDown={enterSends(sendReply, setReply)} />
          <AttachmentPicker uploads={uploads} compact label={`reply to ${c.author}`} />
          <button type="submit" className={btn} disabled={uploads.blocking}>
            Reply
          </button>
        </div>
      </form>
    </li>
  );
}
