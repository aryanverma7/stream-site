"use client";

import { useState, type ReactNode } from "react";
import "./flats.css";
import { siteName } from "@/lib/flatImport";
import { arrange, formatPrice, isNew, lakhCrore, useFlatSearch, type FlatQuery, type FlatResult, type Listing, type SortKey } from "@/lib/useFlatSearch";
import { ImportPanel } from "./ImportPanel";

const FONTS = "https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,700;1,700;1,800&family=Barlow:wght@400;500;600&display=swap";

const words = (s: string) => s.replace(/_/g, " ");
const FURNISHING_LABEL: Record<string, string> = { furnished: "Furnished", semi: "Semi-furnished", unfurnished: "Unfurnished" };
const SOCIETY = [
  { id: "strict", label: "Society only", line: "Only flats the evidence clearly puts in a society (score 4+)." },
  { id: "likely", label: "Likely too", line: "Also flats that are probably in a society (score 2-3)." },
  { id: "any", label: "Any", line: "Every building, standalone ones included." },
] as const;
const TENANTS: [string, string][] = [["", "Any"], ["family", "Family"], ["bachelor_male", "Bachelors (men)"], ["bachelor_female", "Bachelors (women)"]];
const POSTED: [string | null, string][] = [[null, "Both"], ["owner", "Owner"], ["agent", "Agent"]];
const SORTS: [SortKey, string][] = [["society", "Society score"], ["price", "Price, low first"], ["area", "Area, large first"], ["newest", "Newest"]];

/** The flat finder: search form, results and the import panel, in its own Persona 3 Reload-style look. */
export function FlatsPage() {
  const s = useFlatSearch();
  return (
    <div className="p3r">
      {/* React hoists this into <head>; only this page loads these faces. */}
      <link rel="stylesheet" href={FONTS} precedence="default" />
      <div className="p3r-sky" aria-hidden="true">
        <div className="p3r-moon" />
        <Rings />
        <div className="p3r-caustic" />
      </div>
      <main className="p3r-main">
        <div className="p3r-top">
          <a href="/admin" className="p3r-back">‹ Control room</a>
        </div>
        <h1 className="p3r-title">
          Flat <span>finder</span>
        </h1>
        <p className="p3r-sub">Societies, not standalone buildings. MagicBricks, NoBroker and SquareYards, plus pages you import.</p>
        <div className="p3r-grid">
          <div className="p3r-side">
            <SearchPanel {...s} />
            <ImportPanel />
          </div>
          <Results job={s.job} mode={s.query.mode} />
        </div>
      </main>
    </div>
  );
}

function Rings() {
  return (
    <svg className="p3r-rings" viewBox="0 0 200 200" fill="none" stroke="currentColor">
      <circle cx="100" cy="100" r="98" strokeWidth="0.4" />
      <circle cx="100" cy="100" r="88" strokeWidth="0.25" />
      <circle cx="100" cy="100" r="62" strokeWidth="0.3" strokeDasharray="1 3" />
      {Array.from({ length: 60 }, (_, i) => (
        <line key={i} x1="100" y1={i % 5 ? 4 : 2} x2="100" y2="10" strokeWidth={i % 5 ? 0.25 : 0.6} transform={`rotate(${i * 6} 100 100)`} />
      ))}
      <line x1="100" y1="100" x2="100" y2="30" strokeWidth="0.5" transform="rotate(38 100 100)" />
      <line x1="100" y1="100" x2="100" y2="48" strokeWidth="0.9" transform="rotate(-62 100 100)" />
    </svg>
  );
}

function Field({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="p3r-field" role="group" aria-label={label}>
      <span className="p3r-label">{label}</span>
      {children}
      {note && <p className="p3r-note">{note}</p>}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="p3r-chip" aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const num = (v: string) => (v === "" ? null : Math.max(0, Math.round(Number(v))) || null);

function MinMax({ min, max, onMin, onMax, unit }: { min: number | null; max: number | null; onMin: (v: number | null) => void; onMax: (v: number | null) => void; unit: string }) {
  return (
    <div className="p3r-row">
      <input type="number" min={0} inputMode="numeric" placeholder={`Min ${unit}`} aria-label={`Minimum ${unit}`} value={min ?? ""} onChange={(e) => onMin(num(e.target.value))} />
      <input type="number" min={0} inputMode="numeric" placeholder={`Max ${unit}`} aria-label={`Maximum ${unit}`} value={max ?? ""} onChange={(e) => onMax(num(e.target.value))} />
    </div>
  );
}

function SearchPanel({ options, query: q, setQuery, error, sessionExpired, running, reconnecting, search, job }: ReturnType<typeof useFlatSearch>) {
  const [area, setArea] = useState("");
  const buy = q.mode === "buy";
  const addArea = () => {
    const a = area.trim();
    if (a && !q.areas.includes(a) && q.areas.length < 10) setQuery({ areas: [...q.areas, a] });
    setArea("");
  };
  const priceNote = buy && (q.price_min || q.price_max) ? `${q.price_min ? lakhCrore(q.price_min) : "any"} to ${q.price_max ? lakhCrore(q.price_max) : "any"}` : undefined;

  return (
    <form
      className="p3r-panel p3r-in"
      onSubmit={(e) => {
        e.preventDefault();
        void search();
      }}
    >
      <h2 className="p3r-h">Search</h2>
      <div className="p3r-menu" role="group" aria-label="Rent or buy">
        {(["rent", "buy"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={q.mode === m} onClick={() => setQuery({ mode: m, ...(m === "buy" ? { tenant: null } : {}) })}>
            {m}
          </button>
        ))}
      </div>

      <Field label="City">
        <input type="text" value={q.city} placeholder="Pune" aria-label="City" onChange={(e) => setQuery({ city: e.target.value })} />
      </Field>

      <Field label="Areas" note={q.areas.length >= 10 ? "Ten areas at most." : "Add each locality; press Enter after each."}>
        <div className="p3r-row">
          <input
            type="text"
            value={area}
            placeholder="Baner"
            aria-label="Add an area"
            onChange={(e) => setArea(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addArea();
              }
            }}
          />
          <button type="button" className="p3r-small" style={{ flex: "none" }} onClick={addArea}>
            Add
          </button>
        </div>
        {q.areas.length > 0 && (
          <div className="p3r-chips" style={{ marginTop: "0.5rem" }}>
            {q.areas.map((a) => (
              <span key={a} className="p3r-chip is-on">
                {a}
                <button type="button" aria-label={`Remove ${a}`} onClick={() => setQuery({ areas: q.areas.filter((x) => x !== a) })}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </Field>

      <Field label="BHK">
        <div className="p3r-chips">
          {[1, 2, 3, 4, 5].map((b) => (
            <Chip key={b} on={q.bhk.includes(b)} onClick={() => setQuery({ bhk: toggle(q.bhk, b) })}>
              {b === 5 ? "5+" : b}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label={buy ? "Total price (₹)" : "Monthly rent (₹)"} note={priceNote}>
        <MinMax unit="₹" min={q.price_min} max={q.price_max} onMin={(v) => setQuery({ price_min: v })} onMax={(v) => setQuery({ price_max: v })} />
      </Field>

      <Field label="Carpet area (sq ft)">
        <MinMax unit="sq ft" min={q.carpet_min} max={q.carpet_max} onMin={(v) => setQuery({ carpet_min: v })} onMax={(v) => setQuery({ carpet_max: v })} />
      </Field>

      <Field label="Furnishing">
        <div className="p3r-chips">
          {(options?.furnishing ?? Object.keys(FURNISHING_LABEL)).map((f) => (
            <Chip key={f} on={q.furnishing.includes(f)} onClick={() => setQuery({ furnishing: toggle(q.furnishing, f) })}>
              {FURNISHING_LABEL[f] ?? words(f)}
            </Chip>
          ))}
        </div>
      </Field>

      {options && options.amenities.length > 0 && (
        <Field label="Must-haves">
          <div className="p3r-chips">
            {options.amenities.map((a) => (
              <Chip key={a} on={q.must_have.includes(a)} onClick={() => setQuery({ must_have: toggle(q.must_have, a) })}>
                {words(a)}
              </Chip>
            ))}
          </div>
        </Field>
      )}

      <Field label="Society">
        <div className="p3r-society">
          {SOCIETY.map((o) => (
            <label key={o.id}>
              <input type="radio" name="society" checked={q.society === o.id} onChange={() => setQuery({ society: o.id })} />
              <strong>{o.label}</strong>
              <span>{o.line}</span>
            </label>
          ))}
        </div>
      </Field>

      {!buy && (
        <Field label="Tenant">
          <select aria-label="Tenant" value={q.tenant ?? ""} onChange={(e) => setQuery({ tenant: e.target.value || null })}>
            {TENANTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      )}

      <Field label="Posted by">
        <div className="p3r-chips">
          {POSTED.map(([v, l]) => (
            <Chip key={l} on={q.posted_by === v} onClick={() => setQuery({ posted_by: v })}>
              {l}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label={`Within ${q.radius_km} km of an area`}>
        <input type="range" min={0.5} max={15} step={0.5} aria-label="Radius in km" value={q.radius_km} onChange={(e) => setQuery({ radius_km: Number(e.target.value) })} />
      </Field>

      <Field label="Sites">
        {(options?.scraped ?? ["magicbricks", "nobroker", "squareyards"]).map((src) => (
          <label key={src} className="p3r-check">
            <input type="checkbox" checked={q.sources.includes(src)} onChange={() => setQuery({ sources: toggle(q.sources, src) })} />
            {siteName(src)}
          </label>
        ))}
        <label className="p3r-check">
          <input type="checkbox" checked={q.include_imported} onChange={(e) => setQuery({ include_imported: e.target.checked })} />
          Include imported pages (last 14 days)
        </label>
      </Field>

      <button type="submit" className="p3r-go" disabled={running}>
        {running ? "Searching…" : "Search"}
      </button>
      {error && (
        <p className="p3r-error" role="alert">
          {error}
          {sessionExpired && (
            <>
              {" "}
              <a href="/auth/login?next=/flats">Log in</a>
            </>
          )}
        </p>
      )}
      {job?.status === "running" && reconnecting && (
        <p className="p3r-note" role="status">
          Lost touch with the hub, reconnecting…
        </p>
      )}
      {job?.status === "running" && (
        <ul className="p3r-progress" aria-live="polite">
          {(job.progress.length ? job.progress.slice(-5) : ["Starting…"]).map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
    </form>
  );
}

function Results({ job, mode }: { job: ReturnType<typeof useFlatSearch>["job"]; mode: FlatQuery["mode"] }) {
  const [sort, setSort] = useState<SortKey>("society");
  const [text, setText] = useState("");
  if (!job) {
    return (
      <section className="p3r-panel p3r-in" aria-label="Results">
        <h2 className="p3r-h">Results</h2>
        <p className="p3r-note">A search takes a minute or more: the hub waits between pages so the sites do not block it.</p>
      </section>
    );
  }
  if (job.status === "failed" || !job.result) {
    return (
      <section className="p3r-panel p3r-in" aria-label="Results">
        <h2 className="p3r-h">Results</h2>
        {job.status === "failed" ? <p className="p3r-error">The search failed{job.error ? `: ${job.error}` : "."}</p> : <p className="p3r-note">Searching…</p>}
      </section>
    );
  }
  const r: FlatResult = job.result;
  const shown = arrange(r.listings, sort, text);
  const perSite = Object.entries(r.counts.by_source).map(([k, v]) => `${siteName(k)} ${v}`).join(", ");
  return (
    <section aria-label="Results">
      <div className="p3r-panel p3r-in">
        <p className="p3r-counts">
          <b>{r.counts.found}</b> scraped · <b>{r.counts.in_areas}</b> in your areas · <b>{r.counts.shown}</b> shown
        </p>
        {perSite && <p className="p3r-note">{perSite}</p>}
        {Object.entries(r.errors).map(([k, v]) => (
          <p key={k} className="p3r-warn">
            {k.replace(/^(\w+)/, (m) => siteName(m))}: {v}
          </p>
        ))}
        <div className="p3r-tools">
          <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            {SORTS.map(([v, l]) => (
              <option key={v} value={v}>
                Sort: {l}
              </option>
            ))}
          </select>
          <input type="text" placeholder="Filter: society, locality…" aria-label="Filter results" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="p3r-note" style={{ marginTop: "1rem" }}>
          Nothing matched. Try a wider radius or a looser society filter.
        </p>
      ) : (
        <div className="p3r-cards" style={{ marginTop: "1rem" }}>
          {shown.map((l, i) => (
            <FlatCard key={`${l.source}:${l.id}`} l={l} mode={mode} i={i} />
          ))}
        </div>
      )}
    </section>
  );
}

function Photo({ src }: { src: string | null }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken) {
    // eslint-disable-next-line @next/next/no-img-element -- remote listing photos on a static export
    return <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setBroken(true)} />;
  }
  return (
    <svg viewBox="0 0 160 100" aria-label="No photo" role="img" fill="none" stroke="currentColor">
      <circle cx="122" cy="26" r="12" fill="currentColor" opacity="0.25" stroke="none" />
      <path d="M20 80V44h22v36M50 80V30h26v50M84 80V52h20v28" strokeWidth="1.2" opacity="0.7" />
      <path d="M0 86c20-6 40 6 60 0s40-6 60 0 30 4 40 0" strokeWidth="1" opacity="0.5" />
    </svg>
  );
}

function FlatCard({ l, mode, i }: { l: Listing; mode: FlatQuery["mode"]; i: number }) {
  const [open, setOpen] = useState(false);
  const area = l.carpet_sqft ? `${l.carpet_sqft.toLocaleString("en-IN")} sq ft carpet` : l.builtup_sqft ? `${l.builtup_sqft.toLocaleString("en-IN")} sq ft built-up` : null;
  const floor = l.floor != null ? (l.total_floors ? `floor ${l.floor === 0 ? "G" : l.floor} of ${l.total_floors}` : `floor ${l.floor === 0 ? "G" : l.floor}`) : null;
  const place = [l.locality, l.distance_km != null && l.area ? `${l.distance_km.toFixed(1)} km from ${l.area}` : null].filter(Boolean).join(" · ");
  const verdict = l.society_verdict || "standalone";
  const facts = [l.bhk ? `${l.bhk} BHK` : null, area, floor].filter(Boolean).join(" · ");
  const extra = [l.furnishing ? FURNISHING_LABEL[l.furnishing] ?? words(l.furnishing) : null, l.posted_by ? `by ${l.posted_by}` : null].filter(Boolean).join(" · ");
  return (
    <article className="p3r-panel p3r-card p3r-in" style={{ ["--i" as string]: i }}>
      <div className="p3r-photo">
        <Photo src={l.image} />
        <div className="p3r-badges">
          {isNew(l.first_seen) && <span className="p3r-badge is-new">New</span>}
          <span className="p3r-badge">{siteName(l.source)}</span>
          {l.also_on.map((o, k) =>
            o.url?.startsWith("https://") ? (
              <a key={k} className="p3r-badge" href={o.url} target="_blank" rel="noopener noreferrer">
                {siteName(o.source ?? "")}
              </a>
            ) : (
              <span key={k} className="p3r-badge">
                {siteName(o.source ?? "")}
              </span>
            ),
          )}
        </div>
      </div>
      <div className="p3r-body">
        <p className="p3r-price">
          {formatPrice(l.price, mode)}
          {l.deposit ? <small>deposit {mode === "rent" ? `₹${l.deposit.toLocaleString("en-IN")}` : lakhCrore(l.deposit)}</small> : null}
        </p>
        {facts && <p className="p3r-facts">{facts}</p>}
        {l.society_name && <p className="p3r-facts">{l.society_name}</p>}
        {place && <p className="p3r-meta">{place}</p>}
        {extra && <p className="p3r-meta">{extra}</p>}
        <button type="button" className={`p3r-verdict is-${verdict}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          {verdict} · {l.society_score} {open ? "▴" : "▾"}
        </button>
        {open && (
          <ul className="p3r-reasons">
            {l.society_reasons.length ? l.society_reasons.map((r, k) => <li key={k}>{r}</li>) : <li>No evidence either way.</li>}
          </ul>
        )}
        {l.unverified.length > 0 && <p className="p3r-meta">Not stated: {l.unverified.map(words).join(", ")}</p>}
        {l.url && (
          <a className="p3r-open" href={l.url} target="_blank" rel="noopener noreferrer">
            Open listing ›
          </a>
        )}
      </div>
    </article>
  );
}
