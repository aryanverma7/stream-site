"use client";

import { WidgetLoader } from "@/components/WidgetLoader";
import { useEffect, useState } from "react";
import { unseenItems, useBell, type BellItem } from "@/lib/useBell";
import { routeHash } from "@/lib/useHashRoute";
import { VodReadyPopup } from "./VodReadyPopup";

/** The deepest place an event points at, or null for one about nothing on screen. */
export function itemHref(i: BellItem): string | null {
  if (i.kind === "ref_added") return routeHash({ view: "recommended" });
  if (i.project_id === null) return null;
  if (i.edit_id === null) return routeHash({ view: "project", projectId: i.project_id });
  if (i.iteration_id === null) return routeHash({ view: "edit", projectId: i.project_id, editId: i.edit_id });
  // a comment opens at its time (a general comment has none)
  const at = i.comment_id ? i.start_s : null;
  return routeHash({ view: "iteration", projectId: i.project_id, editId: i.edit_id, iterationId: i.iteration_id, ...(at != null && { seekS: at }) });
}

/**
 * The top bar's bell: the other person's events. Clicking an item marks
 * that one seen; "Mark all seen" marks every one up to the newest. The
 * editor also gets the new-VOD popup, fed from the same feed so there is
 * one poll.
 */
export function Bell({ role }: { role: "admin" | "editor" }) {
  const bell = useBell();
  const [open, setOpen] = useState(false);

  // Esc closes the panel and goes no further, like a dialog: it must not also zoom out.
  // On document, not window: a dialog above the panel (the popup, a delete)
  // catches Esc on window first and stops it, so one Esc closes only the topmost.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open]);

  const toggle = () => setOpen(!open);
  const fresh = new Set(unseenItems(bell.items, bell.unseen).map((i) => i.id));
  // The feed is the newest 50 (no after=, by plan): with more unseen than that,
  // Mark all seen still marks every one of them, the older ones unshown.
  const markAll = () => {
    if (bell.items.length > 0) bell.markSeen(bell.items[0].id).catch(() => {});
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="bell-panel"
        aria-label={`Notifications (${bell.unseen} unseen)`}
        onClick={toggle}
        className="menu-pop label relative inline-flex items-center border-2 border-ink px-3 py-1.5 text-xs text-ink hover:bg-ink hover:text-phosphor"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {bell.unseen > 0 && (
          <span aria-hidden="true" className="burst burst-white relative ml-1.5 inline-block min-w-5 bg-ink px-1 text-center text-[11px] text-phosphor">
            {bell.unseen}
          </span>
        )}
      </button>
      {open && (
        <div id="bell-panel" className="dialog-in slab-flat absolute right-0 z-40 mt-3 max-h-[70vh] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto text-phosphor">
          {!bell.loaded ? (
            <div className="p-4">
              <WidgetLoader label="Loading notifications" className="text-base" />
            </div>
          ) : bell.items.length === 0 ? (
            <p className="p-4 text-sm text-dim">Nothing yet.</p>
          ) : (
            <>
              {bell.unseen > 0 && (
                <div className="flex justify-end border-b border-seam px-4 py-2">
                  <button type="button" onClick={markAll} className="label min-h-10 text-xs text-phosphor underline">
                    Mark all seen
                  </button>
                </div>
              )}
              <ul className="divide-y divide-seam">
                {bell.items.map((i) => {
                  const href = itemHref(i);
                  const isNew = fresh.has(i.id);
                  const body = (
                    <>
                      <span className={`block text-sm ${isNew ? "font-bold" : ""}`}>
                        {isNew && <span className="label mr-2 text-[10px] text-amber">New</span>}
                        {i.summary}
                      </span>
                      <span className="block text-xs text-dim">{new Date(i.at * 1000).toLocaleString()}</span>
                    </>
                  );
                  const click = () => {
                    if (isNew) bell.markItemSeen(i.id).catch(() => {});
                    setOpen(false);
                  };
                  return (
                    <li key={i.id}>
                      {href ? (
                        <a href={href} onClick={click} className="block px-4 py-2 transition-colors hover:bg-phosphor hover:text-ink [&:hover_.text-dim]:text-ink">
                          {body}
                        </a>
                      ) : (
                        <div className="px-4 py-2">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
      {role === "editor" && <VodReadyPopup bell={bell} />}
    </div>
  );
}
