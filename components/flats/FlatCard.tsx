"use client";

import { useRef, useState, type ReactNode } from "react";
import { siteName } from "@/lib/flatImport";
import { formatPrice, isNew, lakhCrore, NEARBY, sortOffers, type Commute, type FlatQuery, type Listing } from "@/lib/useFlatSearch";

type Mode = FlatQuery["mode"];
export const words = (s: string) => s.replace(/_/g, " ");
export const FURNISHING_LABEL: Record<string, string> = { furnished: "Furnished", semi: "Semi-furnished", unfurnished: "Unfurnished" };
const VERDICT_LABEL: Record<string, string> = { society: "Society", likely: "Likely society", standalone: "Standalone" };

/** formatPrice without its "/mo": the page says "Rent" or "per month" beside it. */
const amount = (rupees: number | null, mode: Mode) => formatPrice(rupees, mode).replace("/mo", "");

/** "₹40,000 – 42,000" over the sites' offers, else the listing's own price. */
export function priceRange(l: Listing, mode: Mode): string {
  const lo = l.price_low ?? null;
  const hi = l.price_high ?? null;
  if (lo == null || hi == null || lo === hi) return amount(lo ?? l.price, mode);
  return mode === "rent" ? `₹${lo.toLocaleString("en-IN")} – ${hi.toLocaleString("en-IN")}` : `${lakhCrore(lo)} – ${lakhCrore(hi)}`;
}

/** The big price line's class: the ₹ glyph has blank space on its left, which .is-rupee pulls back. */
const priceClass = (text: string) => `p3r-price${text.startsWith("₹") ? " is-rupee" : ""}`;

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
    <svg className="p3r-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
export function Gallery({ l, detail = false }: { l: Listing; detail?: boolean }) {
  const [broken, setBroken] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const all = l.images?.length ? l.images : l.image ? [l.image] : [];
  const shown = all.filter((u) => u.startsWith("https://") && !broken.includes(u));
  if (!shown.length) return <NoPhoto />;
  const step = (dir: number) => strip.current?.scrollBy({ left: dir * strip.current.clientWidth });
  return (
    <>
      <div
        ref={strip}
        className="p3r-strip"
        role="region"
        aria-label={`Photos (${shown.length})`}
        tabIndex={0}
        onScroll={detail ? (e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth)) : undefined}
      >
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
          <span className="p3r-count">{detail ? `${Math.min(at + 1, shown.length)} of ${shown.length}` : `${shown.length} photos`}</span>
        </>
      )}
    </>
  );
}

/** Each person's commute (Google Routes, the one provider since 2026-12-08). */
export function CommuteTable({ c }: { c: Commute }) {
  return (
    <>
      <table className="p3r-commute" aria-label="Commute, minutes">
        <thead>
          <tr>
            <th scope="col">Minutes</th>
            <th scope="col">In</th>
            <th scope="col">Out</th>
            <th scope="col">Average</th>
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
      <p className="p3r-note">Gap between them: {c.gap_min} min</p>
    </>
  );
}

/** The 500 m categories that have a place, in the page's order, with the nearest of each. */
function nearHits(l: Listing) {
  return NEARBY.flatMap(([k, label]) => {
    const c = l.nearby?.[k];
    return c && c.count > 0 ? [{ label, count: c.count, name: c.nearest?.name ?? null, m: c.nearest?.m ?? null }] : [];
  });
}

const NONE_NEAR = "Nothing listed within 500 m";

/** "Metro 320 m · Grocery 140 m · 7 more nearby" */
function nearLine(l: Listing): string {
  if (!l.nearby) return "Nearby places not checked";
  const hits = nearHits(l);
  if (!hits.length) return l.approx ? `${NONE_NEAR} · approximate` : NONE_NEAR;
  const first = hits.slice(0, 2).map((n) => (n.m == null ? n.label : `${n.label} ${n.m} m`));
  return [...first, hits.length > 2 && `${hits.length - 2} more nearby`, l.approx && "approximate"].filter(Boolean).join(" · ");
}

/** The society verdict beside the name; a nameless standalone building already says so. */
function Verdict({ l }: { l: Listing }) {
  const v = l.society_verdict || "standalone";
  if (v === "standalone" && !l.society_name) return null;
  return <span className={`p3r-ver${v === "likely" || v === "standalone" ? ` is-${v}` : ""}`}>{VERDICT_LABEL[v] ?? words(v)}</span>;
}

/** Price per site, cheapest first and marked, like a flight-search offers list. */
export function Offers({ l, mode }: { l: Listing; mode: Mode }) {
  const offers = sortOffers(l.offers ?? []);
  if (!offers.length) return null;
  return (
    <section className="p3r-panel">
      <h3 className="p3r-h">Price per site</h3>
      <ol className="p3r-offers" aria-label="Price per site">
        {offers.map((o, k) => (
          <li key={`${o.source}-${k}`}>
            <b>{siteName(o.source)}</b>
            <span className={o.price == null ? "p3r-meta" : undefined}>
              {amount(o.price, mode)}
              {k === 0 && o.price != null && offers.length > 1 && <span className="p3r-ver">Cheapest</span>}
            </span>
            <span className="p3r-meta">{o.posted_by}</span>
            {o.url?.startsWith("https://") && (
              <a href={o.url} target="_blank" rel="noopener noreferrer" aria-label={`Open on ${siteName(o.source)}`}>
                Open
              </a>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The name a flat goes by: its society, else what kind of building it is. */
export function flatName(l: Listing): string {
  if (l.society_name) return l.society_name;
  return (l.society_verdict || "standalone") === "standalone" ? "Standalone building" : l.title || "Society not named";
}

/** "HSR Layout · 1.2 km away · by owner"; the distance names its area when that is not the flat's own locality. */
export function flatPlace(l: Listing): string {
  const far = l.distance_km != null && l.area ? `${l.distance_km.toFixed(1)} km ${l.area === l.locality ? "away" : `from ${l.area}`}` : null;
  return [l.locality, far, l.posted_by ? `by ${l.posted_by}` : null].filter(Boolean).join(" · ");
}

function facts(l: Listing, detail: boolean): string {
  const area = l.carpet_sqft
    ? `${l.carpet_sqft.toLocaleString("en-IN")} sq ft${detail ? " carpet" : ""}`
    : l.builtup_sqft
      ? `${l.builtup_sqft.toLocaleString("en-IN")} sq ft built-up`
      : null;
  const floor = l.floor != null ? `Floor ${l.floor === 0 ? "G" : l.floor}${l.total_floors ? ` of ${l.total_floors}` : ""}` : null;
  const furnishing = l.furnishing ? (FURNISHING_LABEL[l.furnishing] ?? words(l.furnishing)) : null;
  return [l.bhk ? `${l.bhk} BHK` : null, area, floor, furnishing].filter(Boolean).join(" · ");
}

const deposit = (l: Listing, mode: Mode) => (l.deposit ? `deposit ${mode === "rent" ? `₹${l.deposit.toLocaleString("en-IN")}` : lakhCrore(l.deposit)}` : null);

function Badges({ l, inline = false }: { l: Listing; inline?: boolean }) {
  // An older hub sends no offers: then the also_on badges are the links to the other sites.
  const links = !l.offers?.length;
  return (
    <div className={`p3r-badges${inline ? " is-inline" : ""}`}>
      {isNew(l.first_seen) && <span className="p3r-badge is-new">New</span>}
      {l.hidden && <span className="p3r-badge">Hidden</span>}
      {l.source && <span className="p3r-badge">{siteName(l.source)}</span>}
      {(l.also_on ?? []).map((o, k) =>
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
  );
}

function OpenLink({ l }: { l: Listing }) {
  if (!l.url?.startsWith("https://")) return null;
  return (
    <a className="p3r-small" href={l.url} target="_blank" rel="noopener noreferrer" aria-label="Open listing">
      Open <Icon name="out" />
    </a>
  );
}

function NotStated({ l }: { l: Listing }) {
  return l.unverified.length > 0 ? <p className="p3r-meta">Not stated: {l.unverified.map(words).join(", ")}</p> : null;
}

/** The household's part of a card (CardHousehold), given the card's own buttons to put in its row. */
export type Extra = (buttons: ReactNode) => ReactNode;
const plainFoot: Extra = (buttons) => <div className="p3r-foot">{buttons}</div>;

/**
 * One listing in the results or a list: only what decides a click. The rest is in FlatDetail. Its photo and name open it
 * too, for a mouse or a finger only: the Details button is the one control a keyboard or a screen reader meets.
 */
export function FlatCard({ l, mode, i, onOpen, extra = plainFoot }: { l: Listing; mode: Mode; i: number; onOpen?: () => void; extra?: Extra }) {
  const rise = { ["--i" as string]: i };
  if (l.stub)
    return (
      <article className="p3r-card p3r-in" style={rise} aria-label={`${siteName(l.source)} listing ${l.id}`}>
        <div className="p3r-body">
          <Badges l={l} inline />
          <p className="p3r-facts">Listing {l.id}</p>
          <p className="p3r-meta">Details no longer kept</p>
          {extra(null)}
        </div>
      </article>
    );
  const f = facts(l, false);
  const place = flatPlace(l);
  const dep = deposit(l, mode);
  return (
    <article className="p3r-card p3r-in" style={rise} aria-label={l.society_name || l.title || "Listing"}>
      <div className={`p3r-photo${onOpen ? " is-open" : ""}`} onClick={onOpen && ((e) => !(e.target as Element).closest("a, button") && onOpen())}>
        <Gallery l={l} />
        <Badges l={l} />
      </div>
      <div className="p3r-body">
        <p className={priceClass(priceRange(l, mode))}>
          <span>{priceRange(l, mode)}</span>
          {dep && <small>{dep}</small>}
        </p>
        <p className="p3r-society-name">
          <span className={onOpen && "is-open"} onClick={onOpen}>
            {flatName(l)}
          </span>{" "}
          <Verdict l={l} />
        </p>
        {f && <p className="p3r-facts">{f}</p>}
        {place && <p className="p3r-meta">{place}</p>}
        {l.commute && (
          <div className="p3r-trips" role="group" aria-label="Average commute">
            {l.commute.people.map((p) => (
              <div key={p.label}>
                <b>{p.ttt_min} min</b> {p.label}
              </div>
            ))}
          </div>
        )}
        <p className="p3r-meta p3r-near">{nearLine(l)}</p>
        <NotStated l={l} />
        {extra(
          <>
            {onOpen && (
              <button type="button" className="p3r-small is-main" onClick={onOpen}>
                Details
              </button>
            )}
            <OpenLink l={l} />
          </>,
        )}
      </div>
    </article>
  );
}

const WHY: Record<string, string> = { society: "Why we call it a society", likely: "Why it is likely a society", standalone: "Why we call it standalone" };

/** One listing in full. In this order on a phone: photos, price and contact, each site's price, the nearest places. */
export function FlatDetail({ l, mode, extra = plainFoot }: { l: Listing; mode: Mode; extra?: Extra }) {
  const f = facts(l, true);
  const hits = nearHits(l);
  const verdict = l.society_verdict || "standalone";
  return (
    <article className="p3r-detail" aria-label={l.society_name || l.title || "Listing"}>
      <div className="p3r-photo">
        <Gallery l={l} detail />
        <Badges l={l} />
      </div>
      <div className="p3r-panel p3r-side">
        <p className={priceClass(priceRange(l, mode))}>{priceRange(l, mode)}</p>
        <p className="p3r-meta">{[mode === "rent" ? "per month" : "total price", deposit(l, mode)].filter(Boolean).join(", ")}</p>
        {f && <p className="p3r-facts">{f}</p>}
        <NotStated l={l} />
        {/* Each offer has its own Open link; without offers the listing's own link sits here. */}
        {extra(l.offers?.length ? null : <OpenLink l={l} />)}
        {l.commute && (
          <>
            <h3 className="p3r-h">Commute</h3>
            <CommuteTable c={l.commute} />
          </>
        )}
        <h3 className="p3r-h">{WHY[verdict] ?? words(verdict)}</h3>
        <ul className="p3r-reasons">
          {l.society_reasons.length ? l.society_reasons.map((r, k) => <li key={k}>{r}</li>) : <li>No evidence either way.</li>}
        </ul>
        <p className="p3r-note">Society score {l.society_score}</p>
      </div>
      <Offers l={l} mode={mode} />
      <section className="p3r-panel">
        <h3 className="p3r-h">Within 500 m</h3>
        {hits.length === 0 ? (
          <p className="p3r-meta">{l.nearby ? NONE_NEAR : nearLine(l)}.</p>
        ) : (
          <ul className="p3r-nearlist" aria-label="Within 500 m">
            {hits.map((n) => (
              <li key={n.label}>
                {n.name ?? "Unnamed"}
                <span>
                  {n.label}
                  {n.m == null ? "" : `, ${n.m} m`}
                  {n.count > 1 ? `, ${n.count} in all` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        {l.approx && l.nearby &&<p className="p3r-note">Approximate: the site gives no exact address.</p>}
      </section>
    </article>
  );
}
