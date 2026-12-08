"use client";

import { useRef, useState, type ReactNode } from "react";
import { siteName } from "@/lib/flatImport";
import { formatPrice, isNew, lakhCrore, NEARBY, PROVIDERS, sortOffers, type Commute, type FlatQuery, type Listing } from "@/lib/useFlatSearch";

type Mode = FlatQuery["mode"];
export const words = (s: string) => s.replace(/_/g, " ");
export const FURNISHING_LABEL: Record<string, string> = { furnished: "Furnished", semi: "Semi-furnished", unfurnished: "Unfurnished" };

/** "₹36,000 – ₹42,000/mo" over the sites' offers, else the listing's own price. */
export function priceRange(l: Listing, mode: Mode): string {
  const lo = l.price_low ?? null;
  const hi = l.price_high ?? null;
  if (lo == null || hi == null || lo === hi) return formatPrice(lo ?? l.price, mode);
  return mode === "rent" ? `₹${lo.toLocaleString("en-IN")} – ₹${hi.toLocaleString("en-IN")}/mo` : `${lakhCrore(lo)} – ${lakhCrore(hi)}`;
}

/** The P3R-style badge: a moon whose phase is the society verdict (full = society, half = likely, new = standalone). */
function Moon({ verdict }: { verdict: string }) {
  const lit = verdict === "society" ? "M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18z" : verdict === "likely" ? "M12 3a9 9 0 0 1 0 18z" : "";
  return (
    <svg className="p3r-moonbadge" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" />
      {lit && <path d={lit} fill="currentColor" />}
    </svg>
  );
}

function Stat({ label, value, max, shown }: { label: string; value: number; max: number; shown: string }) {
  const pct = Math.max(0, Math.min(1, value / max)) * 100;
  return (
    <div className="p3r-stat">
      <span>{label}</span>
      <span className="p3r-bar" aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </span>
      <b>{shown}</b>
    </div>
  );
}

function NoPhoto() {
  return (
    <svg viewBox="0 0 160 100" aria-label="No photo" role="img" fill="none" stroke="currentColor">
      <circle cx="122" cy="26" r="12" fill="currentColor" opacity="0.25" stroke="none" />
      <path d="M20 80V44h22v36M50 80V30h26v50M84 80V52h20v28" strokeWidth="1.2" opacity="0.7" />
      <path d="M0 86c20-6 40 6 60 0s40-6 60 0 30 4 40 0" strokeWidth="1" opacity="0.5" />
    </svg>
  );
}

/** Swipeable photos: native scroll-snap (touch swipes it), arrows for a mouse, broken pictures dropped. */
export function Gallery({ l }: { l: Listing }) {
  const [broken, setBroken] = useState<string[]>([]);
  const strip = useRef<HTMLDivElement>(null);
  const all = l.images?.length ? l.images : l.image ? [l.image] : [];
  const shown = all.filter((u) => u.startsWith("https://") && !broken.includes(u));
  if (!shown.length) return <NoPhoto />;
  const step = (dir: number) => strip.current?.scrollBy({ left: dir * strip.current.clientWidth });
  return (
    <>
      <div ref={strip} className="p3r-strip" role="region" aria-label={`Photos (${shown.length})`} tabIndex={0}>
        {shown.map((u) => (
          // eslint-disable-next-line @next/next/no-img-element -- remote listing photos on a static export
          <img key={u} src={u} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken((b) => [...b, u])} />
        ))}
      </div>
      {shown.length > 1 && (
        <>
          <button type="button" className="p3r-arrow is-prev" aria-label="Previous photo" onClick={() => step(-1)}>
            ‹
          </button>
          <button type="button" className="p3r-arrow is-next" aria-label="Next photo" onClick={() => step(1)}>
            ›
          </button>
          <span className="p3r-count">{shown.length} photos</span>
        </>
      )}
    </>
  );
}

/** Each person's commute per provider, side by side; "-" where a provider gave nothing. */
export function CommuteTable({ c }: { c: Commute }) {
  const m = (v: number | undefined) => (v == null ? "-" : String(v));
  return (
    <table className="p3r-commute">
      <caption>
        Commute, minutes · gap <b>{c.gap_min}</b>
      </caption>
      <thead>
        <tr>
          <th scope="col">Who</th>
          <th scope="col">By</th>
          <th scope="col">In</th>
          <th scope="col">Out</th>
          <th scope="col">Avg</th>
        </tr>
      </thead>
      <tbody>
        {c.people.flatMap((p) =>
          PROVIDERS.map(([key, name], k) => {
            const t = p.by_provider?.[key] ?? null;
            return (
              <tr key={`${p.label}-${key}`} className={k === 0 ? "is-first" : undefined}>
                {k === 0 && (
                  <th scope="row" rowSpan={PROVIDERS.length}>
                    {p.label}
                  </th>
                )}
                <td>{name}</td>
                <td>{m(t?.login_min)}</td>
                <td>{m(t?.logout_min)}</td>
                <td>{m(t?.ttt_min)}</td>
              </tr>
            );
          }),
        )}
      </tbody>
    </table>
  );
}

/** Categories with a place within 500 m; expand for the nearest of each. */
export function Nearby({ l }: { l: Listing }) {
  const [open, setOpen] = useState(false);
  if (!l.nearby) return null;
  const hits = NEARBY.filter(([k]) => (l.nearby?.[k]?.count ?? 0) > 0);
  return (
    <div className="p3r-near">
      <span className="p3r-label">
        Within 500 m {l.approx && <span className="p3r-approx">Approximate</span>}
      </span>
      {hits.length === 0 ? (
        <p className="p3r-meta">Nothing listed nearby.</p>
      ) : (
        <button type="button" className="p3r-icons" aria-expanded={open} onClick={() => setOpen(!open)}>
          {hits.map(([k, label, icon]) => (
            <span key={k} title={label}>
              <span aria-hidden="true">{icon}</span>
              <span className="sr-only">{label}</span> {l.nearby?.[k]?.count}
            </span>
          ))}
        </button>
      )}
      {open && (
        <ul className="p3r-reasons">
          {hits.map(([k, label]) => {
            const n = l.nearby?.[k]?.nearest;
            return (
              <li key={k}>
                {label}: {n ? `${n.name ?? "unnamed"}, ${n.m} m` : "nearest not known"}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Price per site, cheapest first and marked, like a flight-search offers list. */
export function Offers({ l, mode }: { l: Listing; mode: Mode }) {
  const offers = sortOffers(l.offers ?? []);
  if (!offers.length) return null;
  return (
    <ol className="p3r-offers" aria-label="Price per site">
      {offers.map((o, k) => {
        const best = k === 0 && o.price != null && offers.length > 1;
        return (
          <li key={`${o.source}-${k}`} className={best ? "is-best" : undefined}>
            <span className="p3r-offer-site">{siteName(o.source)}</span>
            <span className="p3r-offer-price">{formatPrice(o.price, mode)}</span>
            <span className="p3r-meta">{o.posted_by ? `by ${o.posted_by}` : ""}</span>
            {best && <span className="p3r-badge is-new">Cheapest</span>}
            {o.url?.startsWith("https://") && (
              <a href={o.url} target="_blank" rel="noopener noreferrer" aria-label={`Open on ${siteName(o.source)}`}>
                Open ›
              </a>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function facts(l: Listing) {
  const area = l.carpet_sqft ? `${l.carpet_sqft.toLocaleString("en-IN")} sq ft carpet` : l.builtup_sqft ? `${l.builtup_sqft.toLocaleString("en-IN")} sq ft built-up` : null;
  const floor = l.floor != null ? (l.total_floors ? `floor ${l.floor === 0 ? "G" : l.floor} of ${l.total_floors}` : `floor ${l.floor === 0 ? "G" : l.floor}`) : null;
  return {
    facts: [l.bhk ? `${l.bhk} BHK` : null, area, floor].filter(Boolean).join(" · "),
    place: [l.locality, l.distance_km != null && l.area ? `${l.distance_km.toFixed(1)} km from ${l.area}` : null].filter(Boolean).join(" · "),
    extra: [l.furnishing ? FURNISHING_LABEL[l.furnishing] ?? words(l.furnishing) : null, l.posted_by ? `by ${l.posted_by}` : null].filter(Boolean).join(" · "),
  };
}

/**
 * One listing. `detail` is the full-screen view: the offers list, the society evidence open and the nearest places;
 * the card in the results grid has a Details button instead.
 */
export function FlatCard({ l, mode, i, detail = false, onOpen, extra }: { l: Listing; mode: Mode; i: number; detail?: boolean; onOpen?: () => void; extra?: ReactNode }) {
  const [open, setOpen] = useState(detail);
  const verdict = l.society_verdict || "standalone";
  const f = facts(l);
  // An older hub sends no offers: then the also_on badges are the links to the other sites.
  const links = !l.offers?.length;
  if (l.stub)
    return (
      <div className="p3r-frame p3r-in" style={{ ["--i" as string]: i }}>
        <article className="p3r-card" aria-label={`${siteName(l.source)} listing ${l.id}`}>
          <div className="p3r-body">
            <div className="p3r-badges">
              <span className="p3r-badge">{siteName(l.source)}</span>
            </div>
            <p className="p3r-facts">Listing {l.id}</p>
            <p className="p3r-meta">Details no longer kept</p>
            {extra}
          </div>
        </article>
      </div>
    );
  return (
    <div className={`p3r-frame p3r-in${detail ? " is-detail" : ""}`} style={{ ["--i" as string]: i }}>
      <article className="p3r-card" aria-label={l.society_name || l.title || "Listing"}>
        <div className="p3r-photo">
          <Gallery l={l} />
          <div className="p3r-badges">
            {isNew(l.first_seen) && <span className="p3r-badge is-new">New</span>}
            {l.source && <span className="p3r-badge">{siteName(l.source)}</span>}
            {l.also_on.map((o, k) =>
              !o.source ? null : links && o.url?.startsWith("https://") ? (
                <a key={k} className="p3r-badge" href={o.url} target="_blank" rel="noopener noreferrer" aria-label={`Also on ${siteName(o.source)}`}>
                  {siteName(o.source)}
                </a>
              ) : (
                <span key={k} className="p3r-badge">
                  {siteName(o.source)}
                </span>
              ),
            )}
          </div>
        </div>
        <div className="p3r-body">
          <p className="p3r-price">
            {priceRange(l, mode)}
            {l.deposit ? <small>deposit {mode === "rent" ? `₹${l.deposit.toLocaleString("en-IN")}` : lakhCrore(l.deposit)}</small> : null}
          </p>
          {f.facts && <p className="p3r-facts">{f.facts}</p>}
          {l.society_name && <p className="p3r-facts p3r-society-name">{l.society_name}</p>}
          {f.place && (
            <p className="p3r-meta">
              {f.place} {l.approx && <span className="p3r-approx">Approximate</span>}
            </p>
          )}
          {f.extra && <p className="p3r-meta">{f.extra}</p>}
          <div className="p3r-stats">
            <Stat label="Society" value={l.society_score} max={8} shown={String(l.society_score)} />
            {l.nearby_score != null && <Stat label="Nearby" value={l.nearby_score} max={NEARBY.length} shown={`${l.nearby_score}/${NEARBY.length}`} />}
          </div>
          <button type="button" className={`p3r-verdict is-${verdict}`} aria-expanded={open} onClick={() => setOpen(!open)}>
            <Moon verdict={verdict} />
            {verdict} · {l.society_score} {open ? "▴" : "▾"}
          </button>
          {open && (
            <ul className="p3r-reasons">
              {l.society_reasons.length ? l.society_reasons.map((r, k) => <li key={k}>{r}</li>) : <li>No evidence either way.</li>}
            </ul>
          )}
          {l.commute && <CommuteTable c={l.commute} />}
          <Nearby l={l} />
          {detail && <Offers l={l} mode={mode} />}
          {l.unverified.length > 0 && <p className="p3r-meta">Not stated: {l.unverified.map(words).join(", ")}</p>}
          {extra}
          <div className="p3r-actions">
            {!detail && onOpen && (
              <button type="button" className="p3r-small" onClick={onOpen}>
                Details{(l.offers?.length ?? 0) > 1 ? ` · ${l.offers?.length} sites` : ""}
              </button>
            )}
            {l.url?.startsWith("https://") && (
              <a className="p3r-open" href={l.url} target="_blank" rel="noopener noreferrer">
                Open listing ›
              </a>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}
