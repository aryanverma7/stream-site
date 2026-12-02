import { useCallback, useEffect, useRef, useState } from "react";
import { editorApi } from "./editorApi";
import { withToken } from "./googleToken";
import { chunkLength, dirName, downloadToOpfs, opened, versionDirs, type MediaLink } from "./opfsMedia";

export type MediaFile = {
  state: "checking" | "downloading" | "complete" | "error";
  present: boolean[];
  doneBytes: number;
  total: number;
  error: string | null;
  /** Set while a failed step waits to be retried: what went wrong. */
  retrying: string | null;
  getLink(fresh?: boolean): Promise<MediaLink>;
};

type Iteration = { id: number; drive_file_id: string; size: number };

/**
 * Makes sure one version is fully in OPFS and reports progress. Unmounting
 * aborts the download and deletes nothing: keepOnlyProject and freeSpaceFor
 * own deletion.
 */
export function useMediaFile(iteration: Iteration | null, projectId: number, comparePartnerId: number | null): MediaFile {
  const [state, setState] = useState<MediaFile["state"]>("checking");
  const [present, setPresent] = useState<boolean[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const cache = useRef<{ link: MediaLink; at: number } | null>(null);
  const id = iteration?.id ?? null;
  const fileId = iteration?.drive_file_id ?? "";
  const size = iteration?.size ?? 0;

  const getLink = useCallback(
    async (fresh = false) => {
      const c = cache.current;
      if (!fresh && c && (Date.now() - c.at) / 1000 < c.link.expires_in - 60) return c.link;
      const link = await withToken(await editorApi<MediaLink>(`/iterations/${id}/media-link`));
      const at = Date.now(); // after withToken, which may have waited a long time for the sign-in
      link.expires_at = at + link.expires_in * 1000;
      cache.current = { link, at };
      return link;
    },
    [id],
  );

  useEffect(() => {
    if (id === null) return;
    const ctl = new AbortController();
    cache.current = null;
    (async () => {
      await Promise.resolve(); // reset state off the effect's synchronous path
      setState("checking");
      setPresent([]);
      setError(null);
      setRetrying(null);
      const name = dirName(projectId, id, fileId);
      opened.set(name, Date.now());
      const root = await navigator.storage.getDirectory();
      ctl.signal.throwIfAborted();
      for (const n of await versionDirs(root)) {
        ctl.signal.throwIfAborted();
        if (n.startsWith(`it-${projectId}-${id}-`) && n !== name) await root.removeEntry(n, { recursive: true }).catch(() => {});
      }
      ctl.signal.throwIfAborted();
      await downloadToOpfs({
        projectId,
        iterationId: id,
        fileId,
        size,
        getLink,
        signal: ctl.signal,
        root,
        protect: comparePartnerId === null ? [] : [`it-${projectId}-${comparePartnerId}-`],
        onRetry: (m) => !ctl.signal.aborted && setRetrying(m),
        onProgress: (p) => {
          if (ctl.signal.aborted) return;
          setRetrying(null);
          setPresent(p);
          setState(p.every(Boolean) ? "complete" : "downloading");
        },
      });
      if (!ctl.signal.aborted) {
        setRetrying(null);
        setState("complete");
      }
    })().catch((e) => {
      if (ctl.signal.aborted) return;
      setRetrying(null);
      setError(e instanceof Error ? e.message : "Download failed");
      setState("error");
    });
    return () => ctl.abort();
  }, [id, fileId, size, projectId, comparePartnerId, getLink]);

  const doneBytes = present.reduce((s, p, i) => s + (p ? chunkLength(size, i) : 0), 0);
  return { state, present, doneBytes, total: size, error, retrying, getLink };
}
