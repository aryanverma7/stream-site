"use client";

import { WidgetLoader } from "@/components/WidgetLoader";
import { clock } from "@/lib/editorApi";
import { routeHash } from "@/lib/useHashRoute";
import { useFixList, type FixItem } from "@/lib/useFixList";

const KIND = { fix: "Fix", keep: "Keep", question: "Question" } as const;

/** The version's route, with the comment's start appended for the player to seek to. */
export function fixHref(i: FixItem): string {
  const start = i.comment.start_s;
  return routeHash({
    view: "iteration",
    projectId: i.project_id,
    editId: i.edit_id,
    iterationId: i.iteration_id,
    ...(start !== null && { seekS: start }),
  });
}

/** Every open comment on every edit's latest version, by edit. */
export function FixListView() {
  const { groups, projects, loaded, error } = useFixList();
  return (
    <section className="space-y-6">
      <h2 tabIndex={-1} className="stencil tilt slam text-4xl">
        Fix list
      </h2>
      {error && (
        <p role="alert" className="text-rec">
          {error}
        </p>
      )}
      {!loaded && !error && <WidgetLoader label="Loading the fix list" />}
      {loaded && !error && groups.length === 0 && <p className="text-sm text-dim">Nothing open.</p>}
      {groups.map((g) => {
        const fixed = g.filter((i) => i.comment.fixed_at != null).length;
        const project = projects.get(g[0].project_id);
        return (
        <div key={g[0].edit_id} className="space-y-2">
          <h3 className="label text-sm text-dim">
            <a href={routeHash({ view: "edit", projectId: g[0].project_id, editId: g[0].edit_id })} className="hover:text-phosphor">
              {project ? `${project} · ${g[0].edit_name}` : g[0].edit_name}
            </a>
            <span className="ml-2 normal-case">
              {g.length - fixed} open{fixed > 0 && ` · ${fixed} fixed`}
            </span>
          </h3>
          <ul className="grid gap-2">
            {g.map((i) => {
              const c = i.comment;
              const at = c.start_s === null ? null : clock(c.start_s);
              return (
                <li key={c.id} className="slab slab-sm relative px-4 py-3">
                  <a href={fixHref(i)} className="block hover:underline">
                    {[`v${i.version}`, at, `${KIND[c.kind]}: ${c.body}`].filter(Boolean).join(" · ")}
                  </a>
                  {c.fixed_at != null && <span className="label mr-2 text-[10px] text-signal">Fixed</span>}
                  {c.carried && (
                    <span className="text-xs text-dim">
                      from v{c.origin_version}
                      {at && ` at ${at}`}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        );
      })}
    </section>
  );
}
