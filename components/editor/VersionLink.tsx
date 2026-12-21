import type { Edit } from "@/lib/useProject";
import { latestHref } from "@/lib/useHashRoute";

/** "vN" of an edit's latest version, opening it in the player. Nothing while it has none. */
export function VersionLink({ edit }: { edit: Pick<Edit, "id" | "project_id" | "latest_version" | "latest_iteration_id"> }) {
  if (!edit.latest_version || !edit.latest_iteration_id) return null;
  return (
    <a href={latestHref(edit, { view: "project", projectId: edit.project_id })} className="osd text-lg text-dim hover:text-phosphor hover:underline">
      v{edit.latest_version}
    </a>
  );
}
