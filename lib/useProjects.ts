"use client";

import { useCallback, useEffect, useState } from "react";
import { editorApi } from "./editorApi";
import type { Edit } from "./useProject";

/** A row of GET /projects (editor_store.list_projects, minus the upload URL). */
export interface Project {
  id: number;
  name: string;
  stream_date: string;
  stream_title: string;
  vod_filename: string;
  vod_size: number | null;
  vod_file_id: string | null;
  vod_status: "uploading" | "ready" | "deleting" | "deleted";
  download_clicked_at: number | null;
  /** 'twitch': a clip made from a stream's own VOD page. It has no VOD file on Drive, and one output. */
  kind: "vod" | "tape" | "twitch";
  /** Kind 'twitch' only: the Twitch or YouTube VOD it was cut from. The title is null when the backend could not look it up. */
  source_url?: string | null;
  source_title?: string | null;
  duration_s: number | null;
  reel_edit_id: number | null;
  edit_count: number;
  has_new: boolean;
  created_at: number;
}

export interface ProjectsData {
  /** Newest first, as the backend sends them. */
  vods: Project[];
  /** Oldest first (spec): tapes are cut in the order they happened. */
  tapes: Project[];
  /** Every tape's reel by edit id, so a tape card can show its status and where it went. */
  reels: Record<number, Edit>;
  /** Newest first. */
  twitch: Project[];
  /** Each twitch project's one output, by project id. */
  twitchEdits: Record<number, Edit>;
}

const EMPTY: ProjectsData = { vods: [], tapes: [], reels: {}, twitch: [], twitchEdits: {} };

/**
 * The projects list. A tape's reel can live in another tape's project
 * (combined reels stay with the first tape), so the reels come from each
 * tape's own project read - the host's read carries the reel.
 *
 * A twitch project's output comes from its own project read too.
 *
 * ponytail: one GET per tape and twitch project; a `reel` field on GET /projects if the list ever gets long.
 */
export function useProjects(): ProjectsData & { loaded: boolean; error: string | null; refresh: () => Promise<void> } {
  const [data, setData] = useState<ProjectsData>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const { projects } = await editorApi<{ projects: Project[] }>("/projects");
      const tapes = projects
        .filter((p) => p.kind === "tape")
        .sort((a, b) => a.created_at - b.created_at || a.id - b.id);
      // A tape deleted between the two reads just has no reel shown; it must not empty the list.
      const twitch = projects.filter((p) => p.kind === "twitch");
      const readAll = (list: Project[]) => Promise.allSettled(list.map((c) => editorApi<{ edits: Edit[] }>(`/projects/${c.id}`)));
      const [reads, twitchReads] = await Promise.all([readAll(tapes), readAll(twitch)]);
      const reels: Record<number, Edit> = {};
      for (const r of reads) if (r.status === "fulfilled") for (const t of r.value.edits) reels[t.id] = t;
      const twitchEdits: Record<number, Edit> = {};
      twitchReads.forEach((r, i) => {
        if (r.status === "fulfilled" && r.value.edits[0]) twitchEdits[twitch[i].id] = r.value.edits[0];
      });
      const vods = projects.filter((p) => p.kind !== "tape" && p.kind !== "twitch");
      setData({ vods, tapes, reels, twitch, twitchEdits });
      setLoaded(true);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; state is set after the await
    refresh();
  }, [refresh]);

  return { ...data, loaded, error, refresh };
}
