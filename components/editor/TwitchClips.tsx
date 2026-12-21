"use client";

import { BusyButton } from "@/components/BusyButton";
import { WidgetLoader } from "@/components/WidgetLoader";
import { useState } from "react";
import { editorApi } from "@/lib/editorApi";
import { latestHref, routeHash } from "@/lib/useHashRoute";
import { KIND_LABEL, type Edit } from "@/lib/useProject";
import type { Project } from "@/lib/useProjects";
import type { useDeletions } from "@/lib/useDeletions";
import { useGames } from "@/lib/useQuota";
import { StatusLabel } from "./StatusLabel";
import { VersionLink } from "./VersionLink";
import { PendingDelete } from "./PendingDelete";
import { useAsk } from "./AskDialog";
import { VideoFileField } from "./UploadDrop";
import { startUpload } from "@/lib/useTransfers";

const btn = "menu-pop label border-2 border-phosphor bg-ink px-3 py-1.5 text-xs text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";
const field = "w-full min-w-0 border border-seam bg-ink px-3 py-2 text-sm text-phosphor";

type Source = Pick<Project, "source_url" | "source_title">;

function isHttp(url: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

/** The source VOD's title (or its link). Only an http(s) address becomes a link; anything else is plain text. */
export function SourceLink({ project }: { project: Source }) {
  const url = project.source_url ?? "";
  const text = project.source_title || url || "unknown";
  if (!isHttp(url)) return <span className="break-words">{text}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="break-words text-phosphor underline">
      {text}
    </a>
  );
}

/**
 * "From Twitch · source: ..." on a twitch project's pages, with its link changer. Nothing for other projects.
 *
 * Backend: PATCH /projects/{id} {source_url} (kind 'twitch' only) checks the link, looks the title up again,
 * and answers 400 with a sentence to show.
 */
export function SourceLine({ project, disabled, onChanged }: {
  project: Source & Pick<Project, "id" | "kind">;
  disabled: boolean;
  onChanged: () => unknown;
}) {
  const ask = useAsk();
  const [error, setError] = useState<string | null>(null);
  if (project.kind !== "twitch") return null;

  async function change() {
    const url = await ask.prompt({ title: "Change the source link", label: "Source VOD link", initial: project.source_url ?? "", confirmLabel: "Save" });
    if (!url || url === project.source_url) return;
    setError(null);
    try {
      await editorApi(`/projects/${project.id}`, { method: "PATCH", body: { source_url: url } });
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3 text-sm text-dim">
        <p className="min-w-0">
          From Twitch · source: <SourceLink project={project} />
        </p>
        <BusyButton disabled={disabled} onClick={change} className={btn}>
          Change link
        </BusyButton>
      </div>
      {error && (
        <p role="alert" className="text-rec">
          {error}
        </p>
      )}
      {ask.dialog}
    </div>
  );
}

/**
 * Backend: POST /twitch-clips {name, source_url, stream_date?, game?} (both roles) makes a kind 'twitch' project
 * with its one output and answers {project, edit}. It fills the date from the VOD when it can, and otherwise
 * answers 400 asking for it, so the date is not required here.
 */
function NewTwitchClip() {
  const games = useGames();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [game, setGame] = useState("");
  const [date, setDate] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const made = await editorApi<{ project: Project; edit: Edit }>("/twitch-clips", {
        method: "POST",
        body: { name: name.trim(), source_url: url.trim(), ...(date && { stream_date: date }), ...(game.trim() && { game: game.trim() }) },
      });
      // the clip goes up in the same step; the upload runs in the transfers store and survives the page change
      if (file) void startUpload({ editId: made.edit.id, projectId: made.project.id }, file);
      window.location.hash = routeHash({ view: "edit", projectId: made.project.id, editId: made.edit.id });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form
      aria-label="New clip from Twitch"
      className="slab slab-sm relative grid gap-3 p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void create();
      }}
    >
      <label className="space-y-1 text-xs text-dim">
        <span className="label">Clip name</span>
        <input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={field} />
      </label>
      <label className="space-y-1 text-xs text-dim">
        <span className="label">Source VOD link</span>
        <input required inputMode="url" placeholder="Twitch or YouTube VOD link" value={url} onChange={(e) => setUrl(e.target.value)} className={field} />
      </label>
      <label className="space-y-1 text-xs text-dim">
        <span className="label">Game</span>
        <input list="twitch-games" maxLength={40} placeholder="No game" value={game} onChange={(e) => setGame(e.target.value)} className={field} />
        <datalist id="twitch-games">
          {games.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
      </label>
      <div className="space-y-1 text-xs text-dim">
        <label className="block space-y-1">
          <span className="label">Stream date</span>
          <input type="date" aria-describedby="twitch-date-help" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
        </label>
        <p id="twitch-date-help">Optional: filled from the VOD when it can be.</p>
      </div>
      <div className="sm:col-span-2">
        <VideoFileField file={file} onFile={setFile} label="Clip file" hint="Optional: you can also upload it on the next page." />
      </div>
      {error && (
        <p role="alert" className="text-rec sm:col-span-2">
          {error}
        </p>
      )}
      <button type="submit" aria-busy={busy} disabled={busy || !name.trim() || !url.trim()} className={`${btn} justify-self-start`}>
        {file ? "Create and upload" : "Create"}
      </button>
    </form>
  );
}

/** The Projects page's "Clips from Twitch": each project with its source and its one output's status and game. */
export function TwitchClips({ loading = false, projects, edits, deletions, me }: {
  loading?: boolean;
  projects: Project[];
  /** Each project's one output, by project id. */
  edits: Record<number, Edit>;
  deletions: ReturnType<typeof useDeletions>;
  me: { username: string; role: "admin" | "editor" };
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="label text-sm text-dim">Clips from Twitch</h3>
        <button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)} className={`${btn} ml-auto`}>
          New clip from Twitch
        </button>
      </div>
      {adding && <NewTwitchClip />}
      {loading && <WidgetLoader label="Loading clips from Twitch" />}
      {!loading && projects.length === 0 && <p className="text-sm text-dim">No clips from Twitch yet.</p>}
      <ul className="grid gap-2">
        {projects.map((p) => {
          const edit = edits[p.id];
          const pending = deletions.find("project", p.id);
          return (
            <li key={p.id} className="slab slab-sm relative flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="osd text-lg text-dim">{p.stream_date}</span>
              <a href={edit ? latestHref(edit, { view: "project", projectId: p.id }) : routeHash({ view: "project", projectId: p.id })} className="font-bold hover:underline">
                {p.name}
              </a>
              {p.has_new && <span className="tag bg-field text-[11px] text-ink">New</span>}
              {edit?.kind && <span className="label text-xs text-dim">{KIND_LABEL[edit.kind]}</span>}
              {edit && <StatusLabel status={edit.status} />}
              {edit && <VersionLink edit={edit} />}
              {edit?.game && <span className="text-xs text-dim">{edit.game}</span>}
              {pending && <PendingDelete request={pending} onUndo={deletions.undo} me={me} />}
              <span className="min-w-0 text-xs text-dim sm:ml-auto">
                Source: <SourceLink project={p} />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
