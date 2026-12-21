"use client";

import { useBusy } from "@/lib/useBusy";
import { PageLoader } from "@/components/PageLoader";
import { useState } from "react";
import { editorApi } from "@/lib/editorApi";
import { latestHref, routeHash } from "@/lib/useHashRoute";
import { VersionLink } from "./VersionLink";
import { KIND_LABEL, useProject, type EditStatus } from "@/lib/useProject";
import { useDeletions } from "@/lib/useDeletions";
import { STATUS_LABELS, StatusLabel } from "./StatusLabel";
import { PendingDelete } from "./PendingDelete";
import { SourceLine } from "./TwitchClips";
import { DeleteDialog } from "./DeleteDialog";
import { UploadDrop, VideoFileField } from "./UploadDrop";
import { startUpload } from "@/lib/useTransfers";

const btn = "menu-pop label border-2 border-phosphor bg-ink px-3 py-2 text-xs text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";
const field = "border border-seam bg-ink px-2 py-1.5 text-sm text-phosphor";
type Sort = "newest" | "comments" | "name";

/** One project's edits, filterable by status and sortable; New edit; the streamer's project delete. */
export function ProjectView({ projectId, role, username }: { projectId: number; role: "admin" | "editor"; username: string }) {
  const { project, edits, error, refresh } = useProject(projectId);
  // An Undo (or any delete appearing or finishing) changes the target too: refetch it.
  const deletions = useDeletions(() => refresh());
  const me = { username, role };
  const [filter, setFilter] = useState<EditStatus | "all">("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [newName, setNewName] = useState("");
  const [newFile, setNewFile] = useState<File | null>(null);
  const [autoName, setAutoName] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busy, once] = useBusy();

  // One h2 in the same place loading or loaded, so the focus the shell gives it survives the load.
  const heading = (
    <h2 tabIndex={-1} className="stencil tilt slam text-4xl">
      {project?.name ?? "Project"}
    </h2>
  );
  if (!project) {
    return (
      <section className="space-y-5">
        {heading}
        {error ? <p className="text-rec">{error}</p> : <PageLoader fill label="Loading the project" />}
      </section>
    );
  }

  const projectDelete = deletions.find("project", projectId);
  const shown = edits
    .filter((t) => filter === "all" || t.status === filter)
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "comments"
          ? (b.open_comments ?? 0) - (a.open_comments ?? 0) || b.id - a.id
          : b.created_at - a.created_at || b.id - a.id,
    );

  async function addEdit() {
    const name = newName.trim();
    if (!name) return;
    setActionError(null);
    try {
      const made = await editorApi<{ id: number }>(`/projects/${projectId}/edits`, { method: "POST", body: { name } });
      setNewName("");
      if (newFile) {
        // v1 goes up in the same step; the upload runs in the transfers store, so follow it on the output's page
        void startUpload({ editId: made.id, projectId }, newFile);
        setNewFile(null);
        window.location.hash = routeHash({ view: "edit", projectId, editId: made.id });
        return;
      }
      await refresh();
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  return (
    <section className="space-y-5">
      {heading}
      <SourceLine project={project} disabled={!!projectDelete} onChanged={refresh} />
      <div className="flex flex-wrap items-center gap-3">
        {projectDelete && <PendingDelete request={projectDelete} onUndo={deletions.undo} me={me} />}
        {role === "admin" && !projectDelete && (
          <button type="button" onClick={() => setDeleting(true)} className={`${btn} ml-auto border-rec! text-rec! hover:bg-rec! hover:text-ink!`}>
            Delete project
          </button>
        )}
      </div>
      {actionError && (
        <p role="alert" className="text-rec">
          {actionError}
        </p>
      )}

      {project.kind !== "tape" && project.kind !== "twitch" && (
        <form
          aria-label="New video or clip"
          className="slab slab-sm relative grid items-start gap-3 p-4 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            void once(addEdit);
          }}
        >
          <h3 className="label text-sm text-dim sm:col-span-3">New video or clip</h3>
          <label className="space-y-1 text-xs text-dim">
            <span className="label block">Name</span>
            <input aria-label="New video or clip name" placeholder="Named after the file if left empty" value={newName} onChange={(e) => setNewName(e.target.value)} className={`${field} w-full`} />
          </label>
          <VideoFileField
            file={newFile}
            onFile={(f) => {
              setNewFile(f);
              // name it after the file when no name was typed, or when the name came from the previous pick
              if (f && (!newName.trim() || newName === autoName)) {
                const n = f.name.replace(/\.[^.]+$/, "");
                setNewName(n);
                setAutoName(n);
              }
            }}
          />
          <button type="submit" aria-busy={busy} disabled={busy || !!projectDelete || !newName.trim()} className={`${btn} justify-self-start sm:mt-5`}>
            {newFile ? "Create and upload" : "Create"}
          </button>
        </form>
      )}
      {project.kind !== "vod" && edits.length === 1 && (
        // a tape or Twitch clip has one output: its next version goes up from here, no need to open it
        <UploadDrop
          editId={edits[0].id}
          projectId={projectId}
          disabled={!!projectDelete || !!deletions.find("edit_files", edits[0].id)}
          onUploaded={refresh}
        />
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <select aria-label="Filter by status" value={filter} onChange={(e) => setFilter(e.target.value as EditStatus | "all")} className={field}>
          <option value="all">All statuses</option>
          {(Object.keys(STATUS_LABELS) as EditStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={field}>
          <option value="newest">Newest</option>
          <option value="comments">Most open comments</option>
          <option value="name">Name</option>
        </select>
      </div>

      {shown.length === 0 ? (
        <p className="text-sm text-dim">{edits.length ? "Nothing with that status." : "No videos or clips yet."}</p>
      ) : (
        <ul className="grid gap-2">
          {shown.map((t) => {
            const filesDelete = deletions.find("edit_files", t.id);
            const href = latestHref(t, { view: "edit", projectId, editId: t.id });
            return (
              <li key={t.id} className="slab slab-sm relative flex flex-wrap items-center gap-3 px-4 py-3">
                <a href={href} className="font-bold hover:underline">
                  {t.name}
                </a>
                {t.kind && <span className="label text-xs text-dim">{KIND_LABEL[t.kind]}</span>}
                <StatusLabel status={t.status} />
                {t.has_new && <span className="tag bg-field text-[11px] text-ink">New</span>}
                {t.latest_iteration_id ? <VersionLink edit={t} /> : <span className="osd text-lg text-dim">no versions</span>}
                <a href={routeHash({ view: "edit", projectId, editId: t.id })} className="label text-[11px] text-dim hover:text-phosphor hover:underline">
                  All versions
                </a>
                <span className="text-xs text-dim">{t.open_comments ?? 0} open</span>
                {filesDelete && <PendingDelete request={filesDelete} onUndo={deletions.undo} me={me} />}
              </li>
            );
          })}
        </ul>
      )}

      {deleting && (
        <DeleteDialog
          kind="project"
          targetId={projectId}
          label={project.name}
          title={`Delete ${project.name}`}
          onClose={() => setDeleting(false)}
          onDone={() => {
            setDeleting(false);
            deletions.refresh();
          }}
        />
      )}
    </section>
  );
}
