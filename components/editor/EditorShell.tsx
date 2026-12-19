"use client";

import { PageLoader } from "@/components/PageLoader";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { parseHash, routeHash, useHashRoute, type Route } from "@/lib/useHashRoute";
import { useEditorMe, type EditorMe } from "@/lib/useEditorMe";
import { useCrumbNames } from "@/lib/useCrumbNames";
import { Breadcrumb } from "./Breadcrumb";
import { SecOsd } from "./SecOsd";
import { ProjectsView } from "./ProjectsView";
import { ProjectView } from "./ProjectView";
import { EditView } from "./EditView";
import { CompareView } from "./CompareView";
import { ReviewPlayer } from "./ReviewPlayer";
import { isTyping } from "@/lib/isTyping";
import { keepOnlyProject } from "@/lib/opfsMedia";
import { Bell } from "./Bell";
import { GoogleSignIn } from "./GoogleSignIn";
import { SearchBox } from "./SearchBox";
import { TranscriberSwitch } from "./TranscriberSwitch";
import { HomeView } from "./HomeView";
import { FixListView } from "./FixListView";
import { TodoView } from "./TodoView";
import { StorageView } from "./StorageView";
import { QuotaView } from "./QuotaView";
import { LeaveView } from "./LeaveView";
import { RecommendedView } from "./RecommendedView";
import { Ransom } from "../Hero";
import "./sec-theme.css";

const DELETED = "That was deleted or never existed";

const depth = (r: Route) => ({ project: 1, edit: 2, iteration: 3 })[r.view as string] ?? 0;

/** What each route shows. */
function RouteView({ route, me }: { route: Route; me: EditorMe }) {
  switch (route.view) {
    case "projects":
      return <ProjectsView role={me.role} username={me.username} />;
    case "project":
      return <ProjectView projectId={route.projectId} role={me.role} username={me.username} />;
    case "edit":
      return <EditView projectId={route.projectId} editId={route.editId} role={me.role} username={me.username} />;
    case "iteration":
      if (route.vsId) return <CompareView projectId={route.projectId} editId={route.editId} leftId={route.iterationId} rightId={route.vsId} />;
      return <ReviewPlayer projectId={route.projectId} editId={route.editId} iterationId={route.iterationId} seekS={route.seekS} role={me.role} username={me.username} />;
    case "home":
      return <HomeView role={me.role} username={me.username} />;
    case "fixes":
      return <FixListView />;
    case "todo":
      return <TodoView />;
    case "quota":
      return <QuotaView role={me.role} />;
    case "leave":
      return <LeaveView role={me.role} username={me.username} />;
    case "recommended":
      return <RecommendedView role={me.role} refId={route.refId} />;
    case "storage":
      return me.role === "admin" ? (
        <StorageView username={me.username} />
      ) : (
        <h2 tabIndex={-1} className="text-rec">
          Only the streamer can do this.
        </h2>
      );
  }
}

/**
 * The editor app's frame: top bar, breadcrumb, and the view for the
 * current hash. One page for both roles; `me.role` only decides what is
 * shown, and the server refuses streamer-only actions regardless.
 *
 * The bell sits in the top bar once we know who is signed in; `transfers`
 * is rendered after the view and positions itself.
 *
 * Every view leads with a heading carrying tabIndex={-1}: focus moves to
 * it on each navigation, so a keyboard or screen-reader user lands on the
 * new view instead of on the link they just left.
 */
export function EditorShell({ transfers }: { transfers?: ReactNode }) {
  const { route, go, up } = useHashRoute();
  const { me, error } = useEditorMe();
  // The notice belongs to the parent it moved you to: shown once you
  // arrive there, gone as soon as you leave, so a later visit to that
  // parent does not repeat it.
  const [notice, setNotice] = useState<{ hash: string; text: string; arrived: boolean } | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  const onMissing = useCallback(
    (parent: Route) => {
      setNotice({ hash: routeHash(parent), text: DELETED, arrived: false });
      go(parent, true);
    },
    [go],
  );
  const names = useCrumbNames(route, onMissing);

  // Derived during render, not in an effect: which way the last move went
  // picks the animation the keyed wrapper below replays.
  const d = depth(route);
  const [zoom, setZoom] = useState({ depth: d, dir: "zoom-in" });
  if (zoom.depth !== d) setZoom({ depth: d, dir: d > zoom.depth ? "zoom-in" : "zoom-out" });

  const hash = routeHash(route);
  const viewKey = hash.split("@")[0];
  if (notice && !notice.arrived && notice.hash === hash) setNotice({ ...notice, arrived: true });
  if (notice?.arrived && notice.hash !== hash) setNotice(null);

  // Browser copies of other projects' versions are only ever deleted here.
  // The hash is read again here: while the page hydrates, `route` is the
  // server snapshot (the projects list), and trusting it would delete every
  // download on each load of a deep link.
  const projectId = "projectId" in route ? route.projectId : null;
  useEffect(() => {
    const now = parseHash(window.location.hash);
    keepOnlyProject("projectId" in now ? now.projectId : null).catch(() => {});
  }, [projectId]);

  // The Security Feed theme on <html> too, for dialogs portalled into <body> and the page background.
  useEffect(() => {
    document.documentElement.classList.add("sec");
    return () => document.documentElement.classList.remove("sec");
  }, []);

  const viewRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    viewRef.current?.querySelector<HTMLElement>("h2")?.focus();
    setMoreOpen(false);
    // Phones scroll the tabs sideways: bring the active one into view (sideways only, never the page).
    const nav = navRef.current;
    const tab = nav?.querySelector<HTMLElement>('[aria-current="true"]');
    if (nav && tab) {
      const n = nav.getBoundingClientRect();
      const t = tab.getBoundingClientRect();
      if (t.left < n.left || t.right > n.right - 40) nav.scrollLeft += t.left - n.left - 12;
    }
  }, [viewKey, me]);

  // An empty hash is a first visit: the editor's work starts on Home.
  useEffect(() => {
    if (me?.role === "editor" && (window.location.hash === "" || window.location.hash === "#")) {
      go({ view: "home" }, true);
    }
  }, [me, go]);

  // Esc zooms out. A dialog handles its own Esc and stops propagation, so
  // closing it never also leaves the edit behind it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !isTyping(e)) up();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [up]);

  const sections: { label: string; to: Route }[] = [
    { label: "Projects", to: { view: "projects" } },
    { label: "Home", to: { view: "home" } },
    { label: "Fix list", to: { view: "fixes" } },
    { label: "To-do", to: { view: "todo" } },
    { label: "Quota", to: { view: "quota" } },
    { label: "Leave", to: { view: "leave" } },
    { label: "Recommended", to: { view: "recommended" } },
    ...(me?.role === "admin" ? [{ label: "Storage", to: { view: "storage" } as Route }] : []),
  ];
  const inProjects = ["projects", "project", "edit", "iteration"].includes(route.view);
  return (
    <div className="sec sec-wall flex min-h-screen flex-col bg-ink text-phosphor">
      <header className="wallpaper sec-edge relative z-30 flex flex-wrap items-center gap-x-4 gap-y-2 border-b-4 border-ink py-3">
        <div className="order-1 flex shrink-0 items-center gap-3">
          <h1 className="text-3xl">
            <Ransom text="DualBladeX" />
          </h1>
          <span className="tag sec-cam hidden bg-ink text-sm text-phosphor sm:inline-block">Editor</span>
        </div>
        {me && (
          <div className="order-4 w-full min-w-0 sm:order-2 sm:ml-auto sm:w-auto">
            <SearchBox />
          </div>
        )}
        {me && (
          <div className="order-2 ml-auto flex items-center gap-2 sm:order-3 sm:ml-0">
            <Bell role={me.role} />
            {/* Phones: the rarer tools fold behind this, so the header stays two rows. */}
            <button
              type="button"
              aria-expanded={moreOpen}
              aria-controls="editor-tools"
              aria-label="More"
              onClick={() => setMoreOpen((o) => !o)}
              className="menu-pop label border-2 border-ink px-3 py-1.5 text-xs text-ink hover:bg-ink hover:text-phosphor sm:hidden"
            >
              ⋯
            </button>
          </div>
        )}
        <div
          id="editor-tools"
          className={`${moreOpen || !me ? "flex" : "hidden"} order-5 w-full flex-wrap items-center gap-2 sm:order-4 sm:flex sm:w-auto sm:gap-4`}
        >
          {me && <TranscriberSwitch />}
          {me?.role === "admin" && (
            // A document navigation: the backend gates /admin, and the two pages share no state.
            <a
              href="/admin"
              className="menu-pop label whitespace-nowrap border-2 border-ink px-3 py-1.5 text-xs text-ink hover:bg-ink hover:text-phosphor"
            >
              Admin
            </a>
          )}
          <form method="post" action="/auth/logout">
            <button
              type="submit"
              className="menu-pop label whitespace-nowrap border-2 border-ink px-3 py-1.5 text-xs text-ink hover:bg-ink hover:text-phosphor"
            >
              Log out
            </button>
          </form>
        </div>
      </header>

      {me && (
        <nav ref={navRef} aria-label="Editor sections" className="sec-edge sec-tabs flex gap-2 overflow-x-auto border-b-2 border-phosphor bg-ink py-3">
          {sections.map((s) => {
            const active = s.to.view === "projects" ? inProjects : s.to.view === route.view;
            return (
              <a
                key={s.label}
                href={routeHash(s.to)}
                aria-current={active ? "true" : undefined}
                className={`menu-pop label shrink-0 px-3 py-2 text-sm ${
                  active ? "menu-on" : "text-phosphor hover:bg-field hover:text-ink"
                }`}
              >
                {s.label}
              </a>
            );
          })}
          {me.brand_kit_url && (
            <a
              href={me.brand_kit_url}
              target="_blank"
              rel="noopener noreferrer"
              className="menu-pop label ml-auto shrink-0 px-3 py-2 text-sm text-dim hover:text-phosphor"
            >
              Brand kit ↗
            </a>
          )}
        </nav>
      )}

      {me && <GoogleSignIn me={me} />}

      <main className="sec-edge min-w-0 flex-1 overflow-hidden py-5">
        <div className="mx-auto max-w-6xl space-y-4">
          {/* Always mounted, so the notice is announced when its text appears. */}
          <p role="status" className={notice?.arrived ? "toast-in border-2 border-amber bg-ink px-3 py-2 text-amber shadow-[4px_4px_0_var(--amber)]" : "sr-only"}>
            {notice?.arrived ? notice.text : ""}
          </p>
          {error && <p className="text-rec">{error}</p>}
          {!me && !error && <PageLoader label="Loading the editor" />}
          {me && (
            <>
              {inProjects && <Breadcrumb route={route} names={names} />}
              <div key={viewKey} ref={viewRef} className={`${zoom.dir} wipe`}>
                <RouteView route={route} me={me} />
              </div>
            </>
          )}
        </div>
      </main>
      {/* the room's floor: a strip of damp carpet under a baseboard, decoration only */}
      <div aria-hidden="true" className="sec-floor" />
      <SecOsd />
      {transfers}
    </div>
  );
}
