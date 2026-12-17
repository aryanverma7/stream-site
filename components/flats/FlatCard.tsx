"use client";

import { useRef, useState, type ReactNode } from "react";
import { siteName } from "@/lib/flatImport";
import { formatPrice, isNew, lakhCrore, NEARBY, sortOffers, type Commute, type FlatQuery, type Listing } from "@/lib/useFlatSearch";

type Mode = FlatQuery["mode"];
export const words = (s: string) => s.replace(/_/g, " ");
export const FURNISHING_LABEL: Record<string, string> = { furnished: "Furnished", semi: "Semi-furnished", unfurnished: "Unfurnished" };
const VERDICT_LABEL: Record<string, string> = { society: "Society", likely: "Likely society", standalone: "Standalone" };

/** "₹36,000 – ₹42,000/mo" over the sites' offers, else the listing's own price. */
export function priceRange(l: Listing, mode: Mode): string {
  const lo = l.price_low ?? null;
  const hi = l.price_high ?? null;
  if (lo == null || hi == null || lo === hi) return formatPrice(lo ?? l.price, mode);
  return mode === "rent" ? `₹${lo.toLocaleString("en-IN")} – ₹${hi.toLocaleString("en-IN")}/mo` : `${lakhCrore(lo)} – ${lakhCrore(hi)}`;
}

const ICONS = {
  up: "M7 10v11M15 5.9 14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8a2 2 0 0 1-1.9 1.4H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9z",
  down: "M17 14V3M9 18.1 10 14H4.2a2 2 0 0 1-1.9-2.6l2.3-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.8a2 2 0 0 0-1.8 1.1L12 22a3.1 3.1 0 0 1-3-3.9z",
  phone:
    "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z",
  out: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  home: "M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6",
};

/** Small line icons (currentColor), sized by the text around them. */
export function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className="p3r-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

/** A calm stand-in where a listing has no usable photo. */
function NoPhoto() {
  return (
    <div className="p3r-nophoto" role="img" aria-label="No photo">
      <Icon name="home" />
      <span aria-hidden="true">No photo</span>
    </div>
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

/** Each person's commute (Google Routes, the one provider since 2026-12-08). */
export function CommuteTable({ c }: { c: Commute }) {
  return (
    <table className="p3r-commute">
      <caption>
        Commute, minutes · gap <b>{c.gap_min}</b>
      </caption>
      <thead>
        <tr>
          <th scope="col">Who</th>
          <th scope="col">In</th>
          <th scope="col">Out</th>
          <th scope="col">Avg</th>
        </tr>
      </thead>
      <tbody>
        {c.people.map((p) => (
          <tr key={p.label}>
            <th scope="row">{p.label}</th>
            <td>{p.login_min}</td>
            <td>{p.logout_min}</td>
            <td>{p.ttt_min}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Categories with a place within 500 m as one short line; expand for the nearest of each. */
export function Nearby({ l }: { l: Listing }) {
  const [open, setOpen] = useState(false);
  if (!l.nearby) return null;
  const hits = NEARBY.filter(([k]) => (l.nearby?.[k]?.count ?? 0) > 0);
  return (
    <div className="p3r-near">
      {hits.length === 0 ? (
        <span className="p3r-meta">Nothing listed within 500 m.</span>
      ) : (
        <button type="button" className="p3r-link" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="p3r-near-k">Within 500 m:</span> {hits.map(([k, label]) => `${label} ${l.nearby?.[k]?.count}`).join(" · ")}
        </button>
      )}
      {l.approx && <span className="p3r-approx">Approximate</span>}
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
                Open <Icon name="out" />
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
  const furnishing = l.furnishing ? (FURNISHING_LABEL[l.furnishing] ?? words(l.furnishing)) : null;
  return {
    facts: [l.bhk ? `${l.bhk} BHK` : null, area, floor, furnishing].filter(Boolean).join(" · "),
    place: [l.locality, l.distance_km != null && l.area ? `${l.distance_km.toFixed(1)} km from ${l.area}` : null, l.posted_by ? `by ${l.posted_by}` : null]
      .filter(Boolean)
      .join(" · "),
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
  // The detail view's offers row already has an Open link per site; a second one at the foot is noise.
  const openLink = l.url?.startsWith("https://") && !(detail && !links);
  if (l.stub)
    return (
      <div className="p3r-frame p3r-in" style={{ ["--i" as string]: i }}>
        <article className="p3r-card" aria-label={`${siteName(l.source)} listing ${l.id}`}>
          <div className="p3r-body">
            <div className="p3r-badges is-inline">
              <span className="p3r-badge">{siteName(l.source)}</span>
            </div>
            <p className="p3r-facts">Listing {l.id}</p>
            <p className="p3r-meta">Details no longer kept</p>
            <div className="p3r-foot">{extra}</div>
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
            <span className="p3r-tag">{priceRange(l, mode)}</span>
            {l.deposit ? <small>deposit {mode === "rent" ? `₹${l.deposit.toLocaleString("en-IN")}` : lakhCrore(l.deposit)}</small> : null}
          </p>
          {f.facts && <p className="p3r-facts">{f.facts}</p>}
          {f.place && <p className="p3r-meta">{f.place}</p>}
          <div className={`p3r-soc is-${verdict}`}>
            {l.society_name && <span className="p3r-society-name">{l.society_name}</span>}
            <button type="button" className="p3r-link" aria-expanded={open} onClick={() => setOpen(!open)}>
              {VERDICT_LABEL[verdict] ?? words(verdict)}, score {l.society_score} <span aria-hidden="true">{open ? "▴" : "▾"}</span>
            </button>
          </div>
          {open && (
            <ul className="p3r-reasons">
              {l.society_reasons.length ? l.society_reasons.map((r, k) => <li key={k}>{r}</li>) : <li>No evidence either way.</li>}
            </ul>
          )}
          {l.commute && <CommuteTable c={l.commute} />}
          <Nearby l={l} />
          {detail && <Offers l={l} mode={mode} />}
          {l.unverified.length > 0 && <p className="p3r-meta">Not stated: {l.unverified.map(words).join(", ")}</p>}
          <div className="p3r-foot">
            {extra}
            {((!detail && onOpen) || openLink) && (
              <div className="p3r-actions">
                {!detail && onOpen && (
                  <button type="button" className="p3r-small is-main" onClick={onOpen}>
                    Details{(l.offers?.length ?? 0) > 1 ? ` · ${l.offers?.length} sites` : ""}
                  </button>
                )}
                {openLink && (
                  <a className="p3r-open" href={l.url} target="_blank" rel="noopener noreferrer" aria-label="Open listing">
                    Open <Icon name="out" />
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}
