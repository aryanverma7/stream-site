"use client";

import { WidgetLoader } from "@/components/WidgetLoader";
import { useEffect, useState } from "react";
import { recordDownload } from "@/lib/editorApi";
import { routeHash } from "@/lib/useHashRoute";
import { useHome, type HomeData } from "@/lib/useHome";
import { useDeletions } from "@/lib/useDeletions";
import { StatusLabel } from "./StatusLabel";
import { DeleteDialog } from "./DeleteDialog";
import { PendingDelete } from "./PendingDelete";
import { DownloadLink, OpenInDrive } from "./DriveLinks";
import { FastDownloadButton, FastDownloadProgress, StagedCopy } from "./FastDownload";
import { sweepStaged } from "@/lib/fastDownload";
import { QuotaCard } from "./QuotaView";
import { NoticeBoard } from "./NoticeBoard";
import { LeaveCard } from "./LeaveView";

const btn = "menu-pop label border-2 border-phosphor bg-ink px-3 py-1.5 text-xs text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";
const card = "slab slab-sm relative flex flex-wrap items-center gap-3 px-4 py-3";

type HomeProject = HomeData["vods_ready"][number];

function ProjectLink({ p }: { p: HomeProject }) {
  return (
    <>
      <span className="osd text-lg text-dim">{p.stream_date}</span>
      <a href={routeHash({ view: "project", projectId: p.id })} className="font-bold hover:underline">
        {p.name}
      </a>
    </>
  );
}

/** What is waiting on someone: VODs to download, downloaded VODs to delete, edits with open comments. */
export function HomeView({ role, username }: { role: "admin" | "editor"; username: string }) {
  const { home, error, refresh } = useHome();
  // The streamer can schedule a VOD delete before anyone downloads it; it shows here too.
  const deletions = useDeletions(() => refresh());
  const me = { username, role };
  const [deleting, setDeleting] = useState<HomeProject | null>(null);
  // The server leaves limbo projects out already; an older backend may not.
  const live = (projectId: number) => !deletions.find("project", projectId);
  const vodsReady = home?.vods_ready.filter((p) => p.kind !== "twitch" && live(p.id)) ?? [];
  const toConfirm = home?.deletes_to_confirm.filter((p) => p.kind !== "twitch" && live(p.id)) ?? [];
  const openEdits = home?.open_edits.filter((o) => live(o.edit.project_id)) ?? [];
  // A browser copy of a VOD Home no longer lists (deleted from Drive) is removed, never left for good.
  const listed = home && [...home.vods_ready, ...home.deletes_to_confirm].map((p) => p.id).join(",");
  useEffect(() => {
    if (listed != null) void sweepStaged(listed ? listed.split(",").map(Number) : []);
  }, [listed]);

  return (
    <section className="space-y-6">
      <h2 tabIndex={-1} className="stencil tilt slam text-4xl">
        Home
      </h2>
      {error && (
        <p role="alert" className="text-rec">
          {error}
        </p>
      )}
      {home && <NoticeBoard notices={home.notices ?? []} role={role} onChanged={() => void refresh()} />}
      {!home && !error && <WidgetLoader label="Loading home" />}
      <QuotaCard />
      <LeaveCard />
      {home && (
        <>
          <div className="space-y-2">
            <h3 className="label text-sm text-dim">Ready to download</h3>
            {vodsReady.length === 0 && <p className="text-sm text-dim">Nothing new.</p>}
            <ul className="grid gap-2">
              {vodsReady.map((p) => {
                const pending = deletions.find("vod", p.id);
                return (
                  <li key={p.id} className={card}>
                    <ProjectLink p={p} />
                    {pending && <PendingDelete request={pending} onUndo={deletions.undo} me={me} />}
                    {p.vod_file_id && (
                      <span className="ml-auto flex w-full flex-wrap items-center justify-end gap-x-3 gap-y-2 sm:w-auto">
                        <OpenInDrive fileId={p.vod_file_id} />
                        {/* Not awaited: the link opens on this same click. */}
                        {p.vod_size == null ? (
                          <DownloadLink fileId={p.vod_file_id} disabled={!!pending} onClick={() => void recordDownload(p.id).then(refresh)} className={btn}>
                            Download VOD
                          </DownloadLink>
                        ) : (
                          <FastDownloadButton
                            target={{ projectId: p.id, fileId: p.vod_file_id, name: p.vod_filename, size: p.vod_size }}
                            disabled={!!pending}
                            onClick={() => void recordDownload(p.id).then(refresh)}
                            className={btn}
                            label="Fast download"
                          />
                        )}
                      </span>
                    )}
                    {p.vod_file_id && <FastDownloadProgress projectId={p.id} fileId={p.vod_file_id} />}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="space-y-2">
            <h3 className="label text-sm text-dim">Downloaded - delete from Drive?</h3>
            {toConfirm.length === 0 && <p className="text-sm text-dim">Nothing to confirm.</p>}
            <ul className="grid gap-2">
              {toConfirm.map((p) => (
                <li key={p.id} className={card}>
                  <ProjectLink p={p} />
                  <button type="button" onClick={() => setDeleting(p)} className={`${btn} ml-auto border-rec! text-rec! hover:bg-rec! hover:text-ink!`}>
                    Confirm delete
                  </button>
                  {/* a fast download that just finished moved it here: keep its row; Firefox's copy can be cleared */}
                  {p.vod_file_id && <FastDownloadProgress projectId={p.id} fileId={p.vod_file_id} />}
                  {p.vod_file_id && p.vod_size != null && (
                    <StagedCopy target={{ projectId: p.id, fileId: p.vod_file_id, name: p.vod_filename, size: p.vod_size }} />
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <h3 className="label text-sm text-dim">Open comments</h3>
            {openEdits.length === 0 && <p className="text-sm text-dim">No open comments.</p>}
            <ul className="grid gap-2">
              {openEdits.map((o) => (
                <li key={o.edit.id} className={card}>
                  <span className="text-sm text-dim">{o.project_name}</span>
                  <a href={routeHash({ view: "edit", projectId: o.edit.project_id, editId: o.edit.id })} className="font-bold hover:underline">
                    {o.edit.name}
                  </a>
                  <StatusLabel status={o.edit.status} />
                  <span className="ml-auto text-xs text-dim">
                    v{o.latest_version} · {o.open_comments === 1 ? "1 open comment" : `${o.open_comments} open comments`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      {deleting && (
        <DeleteDialog
          kind="vod"
          targetId={deleting.id}
          label={deleting.vod_filename}
          title={`Delete ${deleting.name}'s VOD`}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            deletions.refresh();
            refresh();
          }}
        />
      )}
    </section>
  );
}
