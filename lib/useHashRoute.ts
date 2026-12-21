"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

/**
 * Where the editor app is. Lives in location.hash because the site is a
 * static export with one /editor page - so a deep link, a reload and the
 * browser's Back all work with no router at all.
 */
export type Route =
  | { view: "projects" | "home" | "fixes" | "storage" | "todo" | "quota" | "leave" }
  /** `refId`: that reference reel opened (a search hit). */
  | { view: "recommended"; refId?: number }
  | { view: "project"; projectId: number }
  | { view: "edit"; projectId: number; editId: number }
  /** `vsId`: side-by-side compare with that version on the right. */
  | { view: "iteration"; projectId: number; editId: number; iterationId: number; seekS?: number; vsId?: number };

const TOP = { "": "home", projects: "projects", home: "home", fixes: "fixes", storage: "storage", todo: "todo", quota: "quota", leave: "leave" } as const;
const RECOMMENDED = /^#\/recommended(?:\/(\d+))?$/;
const NESTED = /^#\/p\/(\d+)(?:\/t\/(\d+)(?:\/v\/(\d+)(?:\/vs\/(\d+))?(?:@(\d+(?:\.\d+)?))?)?)?$/;

/** No hash is Home; anything unrecognised is the projects list, never an error page. */
export function parseHash(hash: string): Route {
  const top = hash.match(/^#?\/?(\w*)$/);
  if (top && Object.hasOwn(TOP, top[1])) return { view: TOP[top[1] as keyof typeof TOP] };
  const rec = hash.match(RECOMMENDED);
  if (rec) {
    const refId = Number(rec[1]);
    return rec[1] !== undefined && Number.isSafeInteger(refId) && refId > 0 ? { view: "recommended", refId } : { view: "recommended" };
  }
  const m = hash.match(NESTED);
  if (!m) return { view: "projects" };
  const [projectId, editId, iterationId] = [m[1], m[2], m[3]].map(Number);
  // An id the backend could never have issued is a bad link, not a lookup.
  const bad = (id: number) => !(Number.isSafeInteger(id) && id > 0);
  if (bad(projectId) || (m[2] !== undefined && bad(editId)) || (m[3] !== undefined && bad(iterationId))) {
    return { view: "projects" };
  }
  const vsId = Number(m[4]);
  const vs = m[4] !== undefined && !bad(vsId) && vsId !== iterationId;
  const seekS = Number(m[5]);
  if (m[2] === undefined) return { view: "project", projectId };
  if (m[3] === undefined) return { view: "edit", projectId, editId };
  return { view: "iteration", projectId, editId, iterationId, ...(vs && { vsId }), ...(Number.isFinite(seekS) && seekS >= 0 && { seekS }) };
}

/** Milliseconds at most, no trailing zeros: 222.5, 12, never 12.300000000000001 or 1e-7. */
const seconds = (s: number) => String(Number(s.toFixed(3)));

export function routeHash(route: Route): string {
  switch (route.view) {
    case "home":
      return "#/";
    case "project":
      return `#/p/${route.projectId}`;
    case "edit":
      return `#/p/${route.projectId}/t/${route.editId}`;
    case "iteration":
      return `#/p/${route.projectId}/t/${route.editId}/v/${route.iterationId}${route.vsId ? `/vs/${route.vsId}` : ""}${route.seekS !== undefined ? `@${seconds(route.seekS)}` : ""}`;
    case "recommended":
      return route.refId ? `#/recommended/${route.refId}` : "#/recommended";
    default:
      return `#/${route.view}`;
  }
}

/** An edit's latest version, or `fallback` while it has none. */
export function latestHref(e: { id: number; project_id: number; latest_iteration_id?: number | null }, fallback: Route): string {
  return routeHash(e.latest_iteration_id ? { view: "iteration", projectId: e.project_id, editId: e.id, iterationId: e.latest_iteration_id } : fallback);
}

/** One level out; null at the top-level views, which have nothing above them. */
export function parentRoute(route: Route): Route | null {
  switch (route.view) {
    case "iteration":
      // Esc out of side-by-side lands on the left version, not the edit
      if (route.vsId) return { view: "iteration", projectId: route.projectId, editId: route.editId, iterationId: route.iterationId };
      return { view: "edit", projectId: route.projectId, editId: route.editId };
    case "edit":
      return { view: "project", projectId: route.projectId };
    case "project":
      return { view: "projects" };
    default:
      return null;
  }
}

// The editor pages visited in this page load, oldest first, kept in memory: never in
// history.state, which Next's router owns (an entry without its state makes it reload the page).
// A hash equal to the one before the newest is a Back; a replace swaps the newest; anything else
// is a push. A misread only ever shortens the list, so goBack falls back to the parent page
// rather than leaving the site.
let replacing = false;
const visited: string[] = [];
if (typeof window !== "undefined") {
  visited.push(window.location.hash);
  window.addEventListener("hashchange", () => {
    const hash = window.location.hash;
    if (replacing) visited[visited.length - 1] = hash;
    else if (visited.length > 1 && visited[visited.length - 2] === hash) visited.pop();
    else visited.push(hash);
    replacing = false;
  });
}

/** Change the route without a new history entry (Back skips it). */
export function replaceRoute(route: Route) {
  const hash = routeHash(route);
  if (hash === window.location.hash) return; // no hashchange would come to clear the flag
  replacing = true;
  window.location.replace(hash);
}

export function goBack(fallback: Route) {
  if (visited.length > 1) window.history.back();
  else window.location.hash = routeHash(fallback);
}

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/**
 * The current route, plus go() and up(). go() pushes a history entry, so
 * Back undoes it; `replace` is for corrections (a dead link moved to its
 * parent) that Back should not return to.
 */
export function useHashRoute(): {
  route: Route;
  go: (route: Route, replace?: boolean) => void;
  up: () => void;
} {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "");
  const route = useMemo(() => parseHash(hash), [hash]);

  const go = useCallback((next: Route, replace = false) => {
    if (replace) replaceRoute(next);
    else window.location.hash = routeHash(next);
  }, []);

  const up = useCallback(() => {
    const parent = parentRoute(parseHash(window.location.hash));
    if (parent) go(parent);
  }, [go]);

  return { route, go, up };
}
