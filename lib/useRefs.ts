"use client";

import { useCallback, useEffect, useState } from "react";
import { editorApi } from "./editorApi";
import { resumableUpload } from "./resumableUpload";

/**
 * Recommended reels (stream-backend editor/references.py, /api/editor/refs).
 * kind 'youtube' and 'file' report the intervals actually played; 'instagram'
 * plays in Instagram's own embed, which reports nothing, so it reports whether
 * the editor clicked into it and the seconds it was open and on screen.
 * The backend counts only the editor's reports; 90% makes `watched_at`.
 */
export type Ref = {
  id: number;
  kind: "file" | "youtube" | "instagram";
  title: string;
  game: string | null;
  tags: string[];
  url: string | null;
  source_url: string | null;
  drive_file_id: string | null;
  duration_s: number | null;
  added_by: string;
  created_at: number;
  status: "live" | "archived" | "deleting";
  folder?: string | null;
  watched_at: number | null;
  watched_pct: number;
  last_played_at: number | null;
  play_pressed?: boolean;
  visible_s?: number;
};

/** `folder` "" is every folder; the backend matches a folder name case-insensitively. */
export type RefFilter = { q: string; game: string; tag: string; status: "live" | "archived"; folder: string };
export type RefFolder = { name: string; count: number };
export const FOLDER_MAX = 40;

/** The backend refuses an Instagram link with no length when it cannot read one itself. */
export const TYPE_LENGTH = "Could not read this reel's length: type it in seconds";
export const REF_MAX_BYTES = 500 * 1024 * 1024;

/** "pacing, hook , Pacing" -> ["pacing", "hook"] (the backend lowercases and dedupes too). */
export const parseTags = (s: string) => [...new Set(s.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))];

/** The 11-character id in a stored youtube.com/watch?v= link. */
export const youtubeId = (url: string) => new URL(url).searchParams.get("v") ?? "";

/**
 * One step of playback tracking: the stretch from the last sample to this
 * one counts as played only when it moved forward by a normal tick's worth.
 * A seek (a jump either way, or a big gap after the tab slept) adds nothing.
 */
export function playedStep(prev: number | null, cur: number, maxStep = 2.5): [number, number] | null {
  if (prev === null || !(cur > prev) || cur - prev > maxStep) return null;
  return [prev, cur];
}

/** Adjacent or overlapping intervals joined, so a report stays short. */
export function mergeIntervals(list: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of [...list].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 0.01) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** What the card says about watching, for whoever is looking. */
export function watchText(r: Ref, role: "admin" | "editor") {
  const who = role === "admin" ? "Editor: " : "";
  if (r.watched_at) return `${who}Seen`;
  if (r.kind === "instagram" && !r.drive_file_id) {
    if (!r.play_pressed && !r.visible_s) return `${who}Not watched yet`;
    if (!r.play_pressed) return `${who}Opened, never played`;
  } else if (!r.last_played_at) return `${who}Not watched yet`;
  return `${who}${Math.floor(r.watched_pct * 100)}% watched`;
}

export function useRefs(filter: RefFilter) {
  const [refs, setRefs] = useState<Ref[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const [folders, setFolders] = useState<RefFolder[]>([]);
  const { q, game, tag, status, folder } = filter;

  useEffect(() => {
    let live = true;
    const qs = new URLSearchParams({ q, game, tag, status, folder });
    editorApi<{ refs: Ref[] }>(`/refs?${qs}`)
      .then((d) => live && (setRefs(d.refs), setError(null)))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [q, game, tag, status, folder, nonce]);

  // counts change on a move, archive or delete, all of which reload; an older backend has no route, so no folders
  useEffect(() => {
    let live = true;
    editorApi<{ folders: RefFolder[] }>("/refs/folders")
      .then((d) => live && setFolders(d.folders))
      .catch(() => live && setFolders([]));
    return () => {
      live = false;
    };
  }, [nonce]);

  /** A changed ref replaces its row in place, so a report never reorders or refetches the list. */
  const put = useCallback((r: Ref) => setRefs((list) => list?.map((x) => (x.id === r.id ? r : x)) ?? list), []);
  return { refs, folders, error, reload, put };
}

export const refApi = {
  addLink: (b: { url: string; title: string; game: string; tags: string[]; duration_s?: number }) =>
    editorApi<Ref>("/refs", { method: "POST", body: b }),
  async upload(file: File, b: { title: string; game: string; tags: string[]; duration_s?: number }, onProgress: (sent: number, total: number) => void) {
    const { id, upload_url } = await editorApi<{ id: number; upload_url: string }>("/refs/uploads", {
      method: "POST",
      body: { ...b, size: file.size, mime: file.type },
    });
    const done = await resumableUpload(file, upload_url, { onProgress });
    return editorApi<Ref>(`/refs/${id}/complete`, { method: "POST", body: { file_id: done.id } });
  },
  progress: (id: number, played: [number, number][], duration_s?: number) =>
    editorApi<Ref>(`/refs/${id}/progress`, { method: "POST", body: { played, ...(duration_s && { duration_s }) } }),
  view: (id: number, play_pressed: boolean, visible_s: number) =>
    editorApi<Ref>(`/refs/${id}/view`, { method: "POST", body: { play_pressed, visible_s } }),
  archive: (id: number, on: boolean) => editorApi<Ref>(`/refs/${id}/${on ? "archive" : "unarchive"}`, { method: "POST" }),
  /** `null` takes it out of its folder. */
  setFolder: (id: number, folder: string | null) =>
    editorApi<Ref>(`/refs/${id}/folder`, { method: "POST", body: { folder } }),
  remove: (id: number) => editorApi(`/refs/${id}`, { method: "DELETE" }),
  mediaLink: (id: number) => editorApi<{ url: string; auth?: "backend" | "own_google"; access_token?: string }>(`/refs/${id}/media-link`),
};
