"use client";

import { useEffect, useState } from "react";
import { editorApi } from "./editorApi";

/** An open comment, as editor_comments.comments_for_iteration returns it. */
export interface FixComment {
  id: number;
  kind: "fix" | "keep" | "question";
  body: string;
  start_s: number | null;
  /** True when it was made on an earlier version and carried onto this one. */
  carried: boolean;
  origin_version: number;
  created_at: number;
  /** Set once the editor marked it Fixed (absent from an older backend). */
  fixed_at?: number | null;
}

export interface FixItem {
  comment: FixComment;
  edit_id: number;
  edit_name: string;
  project_id: number;
  iteration_id: number;
  version: number;
}

/** Every open comment on every edit's latest version, grouped by edit in the server's (oldest first) order. */
/** `projects` maps a project id to its name, for the group headings (the fix list itself carries only ids). */
export function useFixList(): { groups: FixItem[][]; projects: Map<number, string>; loaded: boolean; error: string | null } {
  const [groups, setGroups] = useState<FixItem[][]>([]);
  const [projects, setProjects] = useState<Map<number, string>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // the names are a nicety: a failed /projects leaves the headings on the edit name alone
    const names = editorApi<{ projects: { id: number; name: string }[] }>("/projects")
      .then(({ projects }) => new Map(projects.map((p) => [p.id, p.name])))
      .catch(() => new Map<number, string>());
    Promise.all([editorApi<{ items: FixItem[] }>("/fix-list"), names])
      .then(([{ items }, byId]) => {
        const byEdit = new Map<number, FixItem[]>();
        for (const i of items) byEdit.set(i.edit_id, [...(byEdit.get(i.edit_id) ?? []), i]);
        setGroups([...byEdit.values()]);
        setProjects(byId);
        setLoaded(true);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  return { groups, projects, loaded, error };
}
