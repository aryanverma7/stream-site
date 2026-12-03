"use client";

import { useState } from "react";
import { minutesLeft, type DeleteRequest } from "@/lib/useDeletions";

/**
 * A delete in its undo hour, shown wherever its target is. The countdown
 * moves with the deletions poll (every 30 s), which is finer than a minute,
 * and counts the server's remaining time, never the Mac Mini's clock.
 */
export function PendingDelete({
  request,
  onUndo,
  me,
}: {
  request: DeleteRequest;
  onUndo: (id: number) => Promise<void>;
  /** Undo is offered only where the server allows it: the streamer, or whoever asked. */
  me: { username: string; role: "admin" | "editor" };
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mins = minutesLeft(request.ends_at_ms);
  return (
    <span role="status" className="inline-flex -rotate-1 flex-wrap items-center gap-2 border-2 border-rec bg-ink px-2 py-1 text-xs text-rec shadow-[3px_3px_0_var(--rec)]">
      <span className="label">
        {request.status === "running" || mins === 0 ? "Deleting now" : `Deleting in ${mins} min`}
      </span>
      {request.status === "pending" && (me.role === "admin" || request.requested_by === me.username) && (
        <button
          type="button"
          disabled={busy}
          aria-busy={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            await onUndo(request.id).catch((e: Error) => setError(e.message));
            setBusy(false);
          }}
          className="menu-pop label border-2 border-rec px-2 py-0.5 text-phosphor hover:bg-rec hover:text-ink disabled:opacity-40"
        >
          Undo
        </button>
      )}
      {error && <span>{error}</span>}
    </span>
  );
}
