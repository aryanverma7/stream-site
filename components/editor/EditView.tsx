"use client";

import { BusyButton } from "@/components/BusyButton";
import { PageLoader } from "@/components/PageLoader";
import { useCallback, useEffect, useRef, useState } from "react";
import { editorApi } from "@/lib/editorApi";
import { useEdit } from "@/lib/useEdit";
import { routeHash } from "@/lib/useHashRoute";
import { useGames } from "@/lib/useQuota";
import { useDeletions } from "@/lib/useDeletions";
import { KIND_LABEL, useProject, type EditStatus } from "@/lib/useProject";
import { StatusSelect } from "./StatusLabel";
import { IterationCard } from "./IterationCard";
import { PendingDelete } from "./PendingDelete";
import { SourceLine } from "./TwitchClips";
import { DeleteDialog } from "./DeleteDialog";
import { useAsk } from "./AskDialog";
import { UploadDrop } from "./UploadDrop";
import { DownloadLink, OpenInDrive } from "./DriveLinks";

const btn = "menu-pop label border-2 border-phosphor bg-ink px-3 py-2 text-xs text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";
const field = "w-full border border-seam bg-ink px-3 py-2 text-sm text-phosphor";
const SAVE_AFTER_MS = 1_000;

export type Delay = (fn: () => void, ms: number) => () => void;
const timeout: Delay = (fn, ms) => {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
};

/**
 * Saves a field's draft a second after typing stops, and on unmount (leaving
 * the edit mid-edit), each draft at most once. The returned flush is for blur.
 */
function useAutosave(draft: string | null, save: (v: string) => void, delay: Delay) {
  const latest = useRef({ draft, save });
  useEffect(() => {
    latest.current = { draft, save };
  });
  const sent = useRef<string | null>(null);
  const flush = useCallback(() => {
    const { draft: d, save: s } = latest.current;
    if (d === null || d === sent.current) return;
    sent.current = d;
    s(d);
  }, []);
  useEffect(() => {
    if (draft !== null) return delay(flush, SAVE_AFTER_MS);
    sent.current = null; // editing ended: the next edit starts afresh
  }, [draft, delay, flush]);
  useEffect(() => flush, [flush]);
  return flush;
}

/** An edit: its name, notes and status, its versions newest first, and the Final download. */
export function EditView({
  projectId,
  editId,
  role,
  username,
  delay = timeout,
}: {
  projectId: number;
  editId: number;
  role: "admin" | "editor";
  username: string;
  delay?: Delay;
}) {
  const { edit, iterations, error, refresh, update } = useEdit(editId);
  // Only for a twitch project's source line; a failed read just leaves that line out.
  const { project, refresh: refreshProject } = useProject(projectId);
  // An Undo (or any delete appearing or finishing) changes the target too: refetch it.
  const deletions = useDeletions(() => refresh());
  const me = { username, role };
  const [actionError, setActionError] = useState<string | null>(null);
  const ask = useAsk();
  // null = not being edited, so the field shows the server's value.
  const [name, setName] = useState<string | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [game, setGame] = useState<string | null>(null);
  const games = useGames();
  const [deleting, setDeleting] = useState(false);

  const isAdmin = role === "admin";
  const newestFirst = [...iterations].reverse();
  const latest = newestFirst.find((i) => i.status === "ready");
  const isFinal = edit?.status === "final";
  const filesDelete = deletions.find("edit_files", editId);
  const projectDelete = deletions.find("project", projectId);
  const locked = !!(filesDelete || projectDelete);

  async function run(action: () => Promise<unknown>) {
    setActionError(null);
    try {
      await action();
    } catch (e) {
      setActionError((e as Error).message);
    }
  }
  const setStatus = (status: EditStatus) => run(() => update({ status }));
  function saveGame() {
    if (game === null || !edit) return;
    const next = game.trim() || null;
    setGame(null);
    if (next !== (edit.game ?? null)) void run(() => update({ game: next }));
  }
  const saveName = useAutosave(
    name,
    (v) => {
      const next = v.trim();
      if (edit && next && next !== edit.name) void run(() => update({ name: next }));
    },
    delay,
  );
  const saveNotes = useAutosave(
    notes,
    (v) => {
      if (edit && v !== edit.notes) void run(() => update({ notes: v }));
    },
    delay,
  );

  // One h2 in the same place loading or loaded, so the focus the shell gives it survives the load.
  const heading = (
    <h2 tabIndex={-1} className="stencil tilt slam text-4xl">
      {edit?.name ?? "…"}
    </h2>
  );
  if (!edit) {
    return (
      <section className="space-y-5">
        {heading}
        {error ? <p className="text-rec">{error}</p> : <PageLoader fill label="Loading the video" />}
      </section>
    );
  }

  return (
    <section className="space-y-5">
      {heading}
      {project && <SourceLine project={project} disabled={locked} onChanged={refreshProject} />}
      <div className="flex flex-wrap items-center gap-3">
        {edit.kind && <span className="label text-xs text-dim">{KIND_LABEL[edit.kind]}</span>}
        {filesDelete && <PendingDelete request={filesDelete} onUndo={deletions.undo} me={me} />}
        {projectDelete && <PendingDelete request={projectDelete} onUndo={deletions.undo} me={me} />}
      </div>
      {actionError && (
        <p role="alert" className="text-rec">
          {actionError}
        </p>
      )}

      <div className="slab relative grid gap-3 p-4 sm:grid-cols-[1fr_auto]">
        <label className="space-y-1 text-xs text-dim">
          <span className="label">Name</span>
          <input
            value={name ?? edit.name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              saveName();
              setName(null);
            }}
            className={field}
          />
        </label>
        <div className="space-y-1 text-xs text-dim">
          <span className="label block">Status</span>
          <StatusSelect name={edit.name} status={edit.status} role={role} onChange={setStatus} />
        </div>
        <label className="space-y-1 text-xs text-dim sm:col-span-2">
          <span className="label">Game</span>
          <input
            list="edit-games"
            maxLength={40}
            placeholder="No game"
            value={game ?? edit.game ?? ""}
            onChange={(e) => setGame(e.target.value)}
            onBlur={saveGame}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className={field}
          />
          <datalist id="edit-games">
            {games.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </label>
        {isAdmin && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={!edit.quota_exempt}
              onChange={(e) => run(() => update({ quota_exempt: !e.target.checked }))}
            />
            Counts toward the weekly quota
          </label>
        )}
        <label className="space-y-1 text-xs text-dim sm:col-span-2">
          <span className="label">Notes</span>
          <textarea
            rows={3}
            value={notes ?? edit.notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => {
              saveNotes();
              setNotes(null);
            }}
            className={field}
          />
        </label>
      </div>

      {isFinal && latest?.drive_file_id && !edit.files_deleted_at && (
        <div className="slab slab-ok relative flex flex-wrap items-center gap-3 p-4">
          <a href={routeHash({ view: "iteration", projectId, editId, iterationId: latest.id })} className="label text-sm text-signal hover:underline">
            Final: v{latest.version}
          </a>
          <DownloadLink fileId={latest.drive_file_id} disabled={locked} className={btn}>
            Download Final
          </DownloadLink>
          <OpenInDrive fileId={latest.drive_file_id} />
          {isAdmin && !locked && (
            <button type="button" onClick={() => setDeleting(true)} className={`${btn} ml-auto border-rec! text-rec! hover:bg-rec! hover:text-ink!`}>
              Delete files
            </button>
          )}
        </div>
      )}

      {isAdmin && latest && (
        <BusyButton
          onClick={async () => {
            const yes = await ask.confirm({
              title: `Start over on v${latest.version}?`,
              message: "Every open comment on it is marked resolved.",
              confirmLabel: "Start over",
              danger: true,
            });
            if (!yes) return;
            await run(() => editorApi(`/iterations/${latest.id}/start-over`, { method: "POST" }).then(refresh));
          }}
          className={btn}
        >
          Start over on v{latest.version}
        </BusyButton>
      )}

      <UploadDrop editId={editId} projectId={projectId} disabled={locked} onUploaded={refresh} />

      {newestFirst.length === 0 ? (
        <p className="text-sm text-dim">No versions yet.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {newestFirst.map((it) => (
            <IterationCard key={it.id} iteration={it} edit={edit} role={role} onStatus={setStatus} locked={locked} onChanged={refresh} />
          ))}
        </div>
      )}

      {deleting && (
        <DeleteDialog
          kind="edit_files"
          targetId={editId}
          label={edit.name}
          title={`Delete ${edit.name}'s files`}
          onClose={() => setDeleting(false)}
          onDone={() => {
            setDeleting(false);
            deletions.refresh();
            refresh();
          }}
        />
      )}
      {ask.dialog}
    </section>
  );
}
