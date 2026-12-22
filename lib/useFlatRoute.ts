"use client";

import { useMemo, useSyncExternalStore } from "react";
import { SITE_NAMES } from "./flatImport";

/**
 * Where the flats page is, in location.hash (a static export has no router for it), so the browser's Back goes
 * flat -> results -> search. No hash, the bookmarklet's #import and anything unknown are the search.
 */
export type FlatRoute =
  | { view: "search" | "results" | "lists" }
  /** `site`: the sign-in row that "Get owner's number" asked for, or "save": saving a number needs a household first. */
  | { view: "household"; site?: string }
  | { view: "flat"; source: string; id: string };

export function parseFlatHash(hash: string): FlatRoute {
  if (hash === "#/results") return { view: "results" };
  if (hash === "#/lists") return { view: "lists" };
  const hh = /^#\/household(?:\/(\w+))?$/.exec(hash);
  if (hh) return hh[1] && (hh[1] === "save" || Object.hasOwn(SITE_NAMES, hh[1])) ? { view: "household", site: hh[1] } : { view: "household" };
  const flat = /^#\/flat\/([^/]+)\/(.+)$/.exec(hash);
  if (flat) {
    try {
      return { view: "flat", source: decodeURIComponent(flat[1]), id: decodeURIComponent(flat[2]) };
    } catch {
      /* a broken escape is a bad link */
    }
  }
  return { view: "search" };
}

export const flatHash = (l: { source: string; id: string }) => `#/flat/${encodeURIComponent(l.source)}/${encodeURIComponent(l.id)}`;

// The page's own scroll memory: the browser restores before React has drawn the view it goes back to.
const scrolls: Record<string, number> = {};
const listeners = new Set<() => void>();
let seen = "";

function moved() {
  if (window.location.hash === seen) return; // goFlat already told everyone
  scrolls[seen] = window.scrollY;
  seen = window.location.hash;
  listeners.forEach((f) => f());
}

function subscribe(f: () => void) {
  if (!listeners.size) {
    seen = window.location.hash;
    window.addEventListener("hashchange", moved);
  }
  listeners.add(f);
  return () => {
    listeners.delete(f);
    if (!listeners.size) window.removeEventListener("hashchange", moved);
  };
}

/** Go to a hash ("" = the search); `replace` leaves no history entry. */
export function goFlat(hash: string, replace = false) {
  const now = window.location.hash;
  if (hash === now || (!hash && parseFlatHash(now).view === "search")) return;
  scrolls[seen] = window.scrollY; // before the change: an empty hash scrolls to the top by itself
  if (replace) window.location.replace(hash || "#");
  else window.location.hash = hash;
  seen = window.location.hash;
  listeners.forEach((f) => f());
}

export const forgetScroll = (hash: string) => delete scrolls[hash];
export const restoreScroll = (hash: string) => window.scrollTo({ top: scrolls[hash] ?? 0, behavior: "instant" });

export function useFlatRoute(): { route: FlatRoute; hash: string } {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "");
  return { route: useMemo(() => parseFlatHash(hash), [hash]), hash };
}
