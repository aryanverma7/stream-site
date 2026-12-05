/**
 * Importing a 99acres/Housing page from the owner's own browser (the hub may not fetch those sites).
 *
 * The bookmarklet opens `<this site>/flats#import` and postMessages the page it was clicked on until the
 * flats page answers "flat-import-ok". The page trusts a message only from the property sites' own origins:
 * anything else could post arbitrary HTML into the importer.
 */
import { useCallback, useEffect, useState } from "react";

export const IMPORT_ORIGINS = [
  "https://www.99acres.com",
  "https://housing.com",
  "https://www.magicbricks.com",
  "https://www.nobroker.in",
  "https://www.squareyards.com",
] as const;

export const SITE_NAMES: Record<string, string> = {
  magicbricks: "MagicBricks",
  nobroker: "NoBroker",
  squareyards: "SquareYards",
  acres99: "99acres",
  housing: "Housing.com",
};

export const siteName = (source: string) => SITE_NAMES[source] ?? source;

export type Mode = "rent" | "buy";

export interface ImportedPage {
  url: string;
  html: string;
  origin: string;
}

/** "rent" or "buy" when the address says so (and says only one), else null: the page then asks. */
export function modeFromUrl(url: string): Mode | null {
  const u = url.toLowerCase();
  const rent = /rent|lease/.test(u);
  const buy = /sale|buy|resale/.test(u);
  return rent === buy ? null : rent ? "rent" : "buy";
}

/** The bookmarklet's `javascript:` source, aimed at this site's origin. */
export function bookmarklet(origin: string): string {
  const o = JSON.stringify(origin);
  const src =
    `(()=>{const o=${o},w=window.open(o+"/flats#import","flatimport");` +
    `if(!w){alert("Allow pop-ups for this site, then click the bookmark again.");return}` +
    `const m={type:"flat-import",url:location.href,html:document.documentElement.outerHTML};let n=0;` +
    `const t=setInterval(()=>{if(++n>60)return clearInterval(t);try{w.postMessage(m,o)}catch(e){}},500);` +
    `addEventListener("message",e=>{if(e.origin===o&&e.data==="flat-import-ok")clearInterval(t)})})()`;
  return "javascript:" + encodeURIComponent(src);
}

/**
 * Listens for the bookmarklet's message. Accepts it only from IMPORT_ORIGINS and only in the expected
 * shape; answers "flat-import-ok" so the bookmarklet stops resending, and hands each distinct page over once.
 * Returns the unsubscribe function.
 */
export function listenForImport(win: Window, onPage: (page: ImportedPage) => void): () => void {
  let last = "";
  const handler = (e: MessageEvent) => {
    if (!(IMPORT_ORIGINS as readonly string[]).includes(e.origin)) return;
    const d = e.data as { type?: unknown; url?: unknown; html?: unknown } | null;
    if (!d || d.type !== "flat-import" || typeof d.url !== "string" || typeof d.html !== "string") return;
    (e.source as Window | null)?.postMessage("flat-import-ok", e.origin);
    const key = d.url + "\n" + d.html.length;
    if (key === last) return; // the bookmarklet resends until our answer arrives
    last = key;
    onPage({ url: d.url, html: d.html, origin: e.origin });
  };
  win.addEventListener("message", handler);
  return () => win.removeEventListener("message", handler);
}

export interface ImportResult {
  source: string;
  count: number;
  mode: Mode;
}

/** POST /api/flats/import. Throws with the backend's own message ("say rent or buy", "No listings found..."). */
export async function importPage(url: string, html: string, mode: Mode | null): Promise<ImportResult> {
  const res = await fetch("/api/flats/import", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(mode ? { url, html, mode } : { url, html }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Import failed (${res.status})`);
  return body as ImportResult;
}

export interface ImportState {
  /** A page waiting for the owner to say rent or buy. */
  askMode: { url: string; html: string } | null;
  busy: boolean;
  message: string | null;
  error: string | null;
}

/**
 * The import panel's flow: when the page was opened with #import, listen for the bookmarklet; for either
 * path (message or uploaded file) take the mode from the address, ask when it says nothing, then POST.
 */
export function useFlatImport(win: Window | undefined = typeof window === "undefined" ? undefined : window) {
  const [state, setState] = useState<ImportState>({ askMode: null, busy: false, message: null, error: null });

  const send = useCallback(async (url: string, html: string, mode: Mode | null) => {
    const m = mode ?? modeFromUrl(url);
    if (!m) {
      setState({ askMode: { url, html }, busy: false, message: null, error: null });
      return;
    }
    setState({ askMode: null, busy: true, message: null, error: null });
    try {
      const r = await importPage(url, html, m);
      setState({ askMode: null, busy: false, error: null, message: `Imported ${r.count} listing${r.count === 1 ? "" : "s"} from ${siteName(r.source)}` });
    } catch (err) {
      setState({ askMode: null, busy: false, message: null, error: err instanceof Error ? err.message : "Import failed" });
    }
  }, []);

  useEffect(() => {
    if (!win || win.location.hash !== "#import") return;
    return listenForImport(win, (p) => void send(p.url, p.html, null));
  }, [win, send]);

  const chooseMode = useCallback(
    (mode: Mode) => state.askMode && void send(state.askMode.url, state.askMode.html, mode),
    [state.askMode, send],
  );
  const uploadFile = useCallback(
    async (file: File, url: string, mode: Mode | null) => send(url.trim(), await file.text(), mode),
    [send],
  );

  return { ...state, chooseMode, uploadFile, waiting: win?.location.hash === "#import" };
}
