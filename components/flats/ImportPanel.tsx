"use client";

import { useEffect, useRef, useState } from "react";
import { bookmarklet, useFlatImport, type Mode } from "@/lib/flatImport";

/** Sending a 99acres/Housing page from the owner's own browser: a bookmarklet, or an uploaded saved page. */
export function ImportPanel() {
  const imp = useFlatImport();
  const link = useRef<HTMLAnchorElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [mode, setMode] = useState<Mode | "">("");

  // React refuses javascript: hrefs, so the bookmarklet's is set on the element directly.
  useEffect(() => {
    link.current?.setAttribute("href", bookmarklet(window.location.origin));
  }, []);

  return (
    <section className="p3r-panel p3r-in" style={{ ["--i" as string]: 1 }} aria-label="Import a page">
      <h2 className="p3r-h">Import</h2>
      <p className="p3r-note" style={{ marginTop: 0 }}>
        99acres and Housing.com block the hub, so their pages come from your own browser.
        <br />
        Open a results page there with your filters, then send it here. Listings are kept for 14 days.
      </p>
      <a ref={link} className="p3r-bookmarklet" onClick={(e) => e.preventDefault()} title="Drag me to your bookmarks bar">
        Send to Flat finder
      </a>
      <p className="p3r-note">Drag that button to your bookmarks bar, then click the bookmark on a results page.</p>

      {imp.waiting && !imp.askMode && !imp.busy && !imp.message && !imp.error && <p className="p3r-ok">Waiting for the page from the bookmark…</p>}
      {imp.askMode && (
        <div className="p3r-ok">
          <p style={{ margin: "0 0 0.5rem" }}>The address does not say. Is this page rent or buy?</p>
          <div className="p3r-chips">
            <button type="button" className="p3r-small" onClick={() => imp.chooseMode("rent")}>
              Rent
            </button>
            <button type="button" className="p3r-small" onClick={() => imp.chooseMode("buy")}>
              Buy
            </button>
          </div>
        </div>
      )}

      <form
        className="p3r-field"
        onSubmit={(e) => {
          e.preventDefault();
          if (file) void imp.uploadFile(file, url, mode || null);
        }}
      >
        <span className="p3r-label">Or upload a saved page</span>
        <p className="p3r-note" style={{ marginTop: 0, marginBottom: "0.5rem" }}>
          Save the page with Ctrl+S, upload the .html.
        </p>
        <input type="file" accept=".html,.htm,text/html" aria-label="Saved page" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <div className="p3r-row" style={{ marginTop: "0.5rem" }}>
          <input type="url" placeholder="Page address (optional)" aria-label="Page address" value={url} onChange={(e) => setUrl(e.target.value)} />
          <select aria-label="Rent or buy" value={mode} onChange={(e) => setMode(e.target.value as Mode | "")} style={{ flex: "0 0 8.5rem" }}>
            <option value="">From address</option>
            <option value="rent">Rent</option>
            <option value="buy">Buy</option>
          </select>
        </div>
        <button type="submit" className="p3r-small" style={{ marginTop: "0.75rem" }} disabled={!file || imp.busy}>
          {imp.busy ? "Importing…" : "Import"}
        </button>
      </form>

      {imp.message && (
        <p className="p3r-ok" role="status">
          {imp.message}
        </p>
      )}
      {imp.error && (
        <p className="p3r-error" role="alert">
          {imp.error}
        </p>
      )}
    </section>
  );
}
