"use client";

import { BusyButton } from "@/components/BusyButton";
import { WidgetLoader } from "@/components/WidgetLoader";
import { useState } from "react";
import { duration, editorApi, recordDownload } from "@/lib/editorApi";
import { latestHref, routeHash } from "@/lib/useHashRoute";
import { useProjects, type Project } from "@/lib/useProjects";
import { useDeletions, type DeleteRequest } from "@/lib/useDeletions";
import { StatusLabel } from "./StatusLabel";
import { VersionLink } from "./VersionLink";
import { PendingDelete } from "./PendingDelete";
import { DeleteDialog } from "./DeleteDialog";
import { useAsk } from "./AskDialog";
import { DownloadLink, OpenInDrive } from "./DriveLinks";
import { TwitchClips } from "./TwitchClips";
import { FastDownloadButton, FastDownloadProgress } from "./FastDownload";

const btn = "menu-pop label border-2 border-phosphor bg-ink px-3 py-1.5 text-xs text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";
const card = "slab slab-sm relative flex flex-wrap items-center gap-3 px-4 py-3";

/**
 * Download, Open in Drive and Delete for a project's own file: a VOD, or a
 * tape's source (spec: tapes are downloaded and deleted one by one, with the
 * normal two-step). The editor may delete only after his own Download click
 * (server-enforced); a live delete disables Download and hides Delete.
 */
function FileActions({ p, pending, role, onDownload, onDelete }: {
  p: Project;
  pending: DeleteRequest | undefined;
  role: "admin" | "editor";
  onDownload: () => void;
  onDelete: () => void;
}) {
  if (p.vod_status !== "ready" || !p.vod_file_id) return null;
  const tape = p.kind === "tape";
  return (
    <>
      {p.vod_size == null ? (
        <DownloadLink fileId={p.vod_file_id} disabled={!!pending} onClick={onDownload} className={btn}>
          {tape ? "Download tape" : "Download VOD"}
        </DownloadLink>
      ) : (
        <FastDownloadButton
          target={{ projectId: p.id, fileId: p.vod_file_id, name: p.vod_filename, size: p.vod_size }}
          disabled={!!pending}
          onClick={onDownload}
          className={btn}
          label="Fast download"
        />
      )}
      <OpenInDrive fileId={p.vod_file_id} />
      {!pending && (role === "admin" || p.download_clicked_at !== null) && (
        <button type="button" onClick={onDelete} className={`${btn} border-rec! text-rec! hover:bg-rec! hover:text-ink!`}>
          {tape ? "Delete tape file" : "Delete VOD"}
        </button>
      )}
    </>
  );
}

/** Every project: VODs newest first, tapes oldest first with Combine / Uncombine, then clips from Twitch. */
export function ProjectsView({ role, username }: { role: "admin" | "editor"; username: string }) {
  const { vods, tapes, reels, twitch, twitchEdits, loaded, error, refresh } = useProjects();
  const loading = !loaded && !error;
  // An Undo (or any delete appearing or finishing) changes the target too: refetch it.
  const deletions = useDeletions(() => refresh());
  const ask = useAsk();
  const me = { username, role };
  const [actionError, setActionError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [deleting, setDeleting] = useState<Project | null>(null);
  // A tape with any live delete (its file, or the whole project) cannot be combined; the server refuses it.
  const liveDelete = (id: number) => deletions.find("vod", id) ?? deletions.find("project", id);
  const chosen = selected.filter((id) => !liveDelete(id));

  async function run(action: () => Promise<unknown>) {
    setActionError(null);
    try {
      await action();
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  // Not awaited: the link opens on this same click. The refresh shows the editor's Delete once recorded.
  const download = (p: Project) => void recordDownload(p.id).then(refresh);

  const rename = async (p: Project) => {
    const name = await ask.prompt({ title: `Rename ${p.name}`, label: "New name", initial: p.name, confirmLabel: "Rename" });
    if (name && name !== p.name) await run(() => editorApi(`/projects/${p.id}`, { method: "PATCH", body: { name } }).then(refresh));
  };

  const combine = async () => {
    const name = await ask.prompt({ title: "Combine into one reel", label: "Name for the combined reel", confirmLabel: "Combine" });
    if (!name) return;
    await run(async () => {
      await editorApi("/tapes/combine", { method: "POST", body: { project_ids: chosen, name } });
      setSelected([]);
      await refresh();
    });
  };

  return (
    <section className="space-y-6">
      <h2 tabIndex={-1} className="stencil tilt slam text-4xl">
        Projects
      </h2>
      {(error || actionError) && (
        <p role="alert" className="text-rec">
          {actionError ?? error}
        </p>
      )}

      <div className="space-y-2">
        <h3 className="label text-sm text-dim">VODs</h3>
        {loading && <WidgetLoader label="Loading VODs" />}
        {!loading && vods.length === 0 && <p className="text-sm text-dim">No VODs yet.</p>}
        <ul className="grid gap-2">
          {vods.map((p) => {
            const pending = deletions.find("vod", p.id) ?? deletions.find("project", p.id);
            return (
              <li key={p.id} className={card}>
                <span className="osd text-lg text-dim">{p.stream_date}</span>
                <a href={routeHash({ view: "project", projectId: p.id })} className="font-bold hover:underline">
                  {p.name}
                </a>
                {p.has_new && <span className="tag bg-field text-[11px] text-ink">New</span>}
                <span className="label text-[11px] text-dim">VOD {p.vod_status}</span>
                <span className="text-xs text-dim">{p.edit_count === 1 ? "1 video or clip" : `${p.edit_count} videos & clips`}</span>
                {pending && <PendingDelete request={pending} onUndo={deletions.undo} me={me} />}
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  {role === "admin" && (
                    <BusyButton onClick={() => rename(p)} className={btn}>
                      Rename
                    </BusyButton>
                  )}
                  <FileActions p={p} pending={pending} role={role} onDownload={() => download(p)} onDelete={() => setDeleting(p)} />
                </span>
                {p.vod_file_id && <FastDownloadProgress projectId={p.id} fileId={p.vod_file_id} />}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <h3 className="label text-sm text-dim">Tapes</h3>
          <BusyButton disabled={chosen.length < 2} onClick={combine} className={`${btn} ml-auto`}>
            Combine{chosen.length >= 2 ? ` ${chosen.length}` : ""}
          </BusyButton>
        </div>
        {loading && <WidgetLoader label="Loading tapes" />}
        {!loading && tapes.length === 0 && <p className="text-sm text-dim">No tapes yet.</p>}
        <ul className="grid gap-2">
          {tapes.map((c) => {
            const reel = c.reel_edit_id === null ? undefined : reels[c.reel_edit_id];
            const combined = !!reel && reel.source_project_ids.length >= 2;
            const pending = liveDelete(c.id);
            // The server refuses both while any tape involved is being deleted.
            const reelLocked = !!reel && reel.source_project_ids.some((id) => deletions.find("project", id));
            return (
              <li key={c.id} className={card}>
                <input
                  type="checkbox"
                  aria-label={`Select ${c.name}`}
                  disabled={!!pending}
                  checked={selected.includes(c.id) && !pending}
                  onChange={(e) => setSelected((s) => (e.target.checked ? [...s, c.id] : s.filter((id) => id !== c.id)))}
                />
                {pending && <span className="label text-[11px] text-dim">Being deleted</span>}
                <a href={reel ? latestHref(reel, { view: "project", projectId: c.id }) : routeHash({ view: "project", projectId: c.id })} className="font-bold hover:underline">
                  {c.name}
                </a>
                <span className="osd text-lg text-dim">{c.duration_s === null ? "" : duration(c.duration_s)}</span>
                {c.has_new && <span className="tag bg-field text-[11px] text-ink">New</span>}
                {reel && <StatusLabel status={reel.status} />}
                {reel?.latest_version && <VersionLink edit={reel} />}
                {pending && <PendingDelete request={pending} onUndo={deletions.undo} me={me} />}
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  {combined && (
                    <span className="flex items-center gap-2 text-xs text-dim">
                      used in
                      <a href={routeHash({ view: "edit", projectId: reel.project_id, editId: reel.id })} className="text-phosphor hover:underline">
                        {reel.name}
                      </a>
                      {/* The reel lives in its first tape's project: one Uncombine, on that card. */}
                      {reel.project_id === c.id && !reelLocked && (
                        <BusyButton onClick={() => run(() => editorApi(`/edits/${reel.id}/uncombine`, { method: "POST" }).then(refresh))} className={btn}>
                          Uncombine
                        </BusyButton>
                      )}
                    </span>
                  )}
                  <FileActions p={c} pending={pending} role={role} onDownload={() => download(c)} onDelete={() => setDeleting(c)} />
                </span>
                {c.vod_file_id && <FastDownloadProgress projectId={c.id} fileId={c.vod_file_id} />}
              </li>
            );
          })}
        </ul>
      </div>

      <TwitchClips loading={loading} projects={twitch} edits={twitchEdits} deletions={deletions} me={me} />

      {deleting && (
        <DeleteDialog
          kind="vod"
          targetId={deleting.id}
          label={deleting.vod_filename}
          title={deleting.kind === "tape" ? `Delete ${deleting.name}'s tape file` : `Delete ${deleting.name}'s VOD`}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            deletions.refresh();
            refresh();
          }}
        />
      )}
      {ask.dialog}
    </section>
  );
}
