/**
 * Importing a 99acres/Housing page from the owner's own browser (the hub may not fetch those sites).
 *
 * The bookmarklet opens `<this site>/flats#import` and postMessages the page it was clicked on until the
 * flats page answers "flat-import-ok". The page trusts a message only from the property sites' own origins:
 * anything else could post arbitrary HTML into the importer.
 */
import { useCallback, useEffect, useState } from "react";

/** Only the two sites the hub may not fetch; the scraped ones never need importing. */
export const IMPORT_ORIGINS = ["https://www.99acres.com", "https://housing.com"] as const;

const ORIGIN_NAMES: Record<string, string> = { "https://www.99acres.com": "99acres", "https://housing.com": "Housing.com" };
export const originName = (origin: string) => ORIGIN_NAMES[origin] ?? origin;

/** Why an uploaded page cannot be sent yet, or null when it can. "From address" (mode null) needs the address. */
export function uploadHint(hasFile: boolean, url: string, mode: Mode | null): string | null {
  if (!hasFile) return "Choose a saved page.";
  if (!mode && !url.trim()) return "Give the page address, or pick Rent or Buy.";
  return null;
}

export const SITE_NAMES: Record<string, string> = {
  magicbricks: "MagicBricks",
  nobroker: "NoBroker",
  squareyards: "SquareYards",
  acres99: "99acres",
  housing: "Housing.com",
};

export const siteName = (source: string) => (Object.hasOwn(SITE_NAMES, source) ? SITE_NAMES[source] : source);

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
    `const m={type:"flat-import",id:Math.random().toString(36).slice(2)+Date.now().toString(36),url:location.href,html:document.documentElement.outerHTML};let n=0;` +
    `const t=setInterval(()=>{if(++n>60)return clearInterval(t);try{w.postMessage(m,o)}catch(e){}},500);` +
    `addEventListener("message",e=>{if(e.origin===o&&e.data==="flat-import-ok")clearInterval(t)})})()`;
  return "javascript:" + encodeURIComponent(src);
}

/**
 * Listens for the bookmarklet's message. Accepts it only from IMPORT_ORIGINS and only in the expected
 * shape; answers "flat-import-ok" so the bookmarklet stops resending, and hands each click (its `id`) over once,
 * so the same page sent again by a later click is offered again.
 * Returns the unsubscribe function.
 */
export function listenForImport(win: Window, onPage: (page: ImportedPage) => void): () => void {
  let last = "";
  const handler = (e: MessageEvent) => {
    if (!(IMPORT_ORIGINS as readonly string[]).includes(e.origin)) return;
    const d = e.data as { type?: unknown; id?: unknown; url?: unknown; html?: unknown } | null;
    if (!d || d.type !== "flat-import" || typeof d.id !== "string" || typeof d.url !== "string" || typeof d.html !== "string") return;
    (e.source as Window | null)?.postMessage("flat-import-ok", e.origin);
    if (d.id === last) return; // one click resends until our answer arrives
    last = d.id;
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
  /** A page the bookmarklet sent, waiting for the owner's Import or Discard. Nothing is posted before that. */
  pending: ImportedPage | null;
  /** A page waiting for the owner to say rent or buy. */
  askMode: { url: string; html: string } | null;
  busy: boolean;
  message: string | null;
  error: string | null;
}

const idle: ImportState = { pending: null, askMode: null, busy: false, message: null, error: null };

/**
 * The import panel's flow: when the page was opened with #import, listen for the bookmarklet and show what
 * arrived until the owner says Import or Discard; for either path (message or uploaded file) take the mode
 * from the address, ask when it says nothing, then POST.
 */
export function useFlatImport(win: Window | undefined = typeof window === "undefined" ? undefined : window) {
  const [state, setState] = useState<ImportState>(idle);

  const send = useCallback(async (url: string, html: string, mode: Mode | null) => {
    const m = mode ?? modeFromUrl(url);
    if (!m) {
      setState({ ...idle, askMode: { url, html } });
      return;
    }
    setState({ ...idle, busy: true });
    try {
      const r = await importPage(url, html, m);
      setState({ ...idle, message: `Imported ${r.count} listing${r.count === 1 ? "" : "s"} from ${siteName(r.source)}` });
    } catch (err) {
      setState({ ...idle, error: err instanceof Error ? err.message : "Import failed" });
    }
  }, []);

  useEffect(() => {
    if (!win) return;
    // The bookmarklet reuses its window: after a reload on another view its next click only changes the hash.
    let stop: (() => void) | undefined;
    const check = () => {
      if (!stop && win.location.hash === "#import") stop = listenForImport(win, (p) => setState({ ...idle, pending: p }));
    };
    check();
    win.addEventListener("hashchange", check);
    return () => {
      win.removeEventListener("hashchange", check);
      stop?.();
    };
  }, [win]);

  const confirm = useCallback(() => state.pending && void send(state.pending.url, state.pending.html, null), [state.pending, send]);
  const discard = useCallback(() => setState(idle), []);
  const chooseMode = useCallback(
    (mode: Mode) => state.askMode && void send(state.askMode.url, state.askMode.html, mode),
    [state.askMode, send],
  );
  const uploadFile = useCallback(
    async (file: File, url: string, mode: Mode | null) => {
      const hint = uploadHint(true, url, mode);
      if (hint) return setState({ ...idle, error: hint });
      let html: string;
      try {
        html = await file.text();
      } catch {
        return setState({ ...idle, error: "Couldn't read that file. Save the page again and upload it." });
      }
      return send(url.trim(), html, mode);
    },
    [send],
  );

  return { ...state, confirm, discard, chooseMode, uploadFile, waiting: win?.location.hash === "#import" };
}
