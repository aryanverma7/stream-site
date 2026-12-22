"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { siteName } from "@/lib/flatImport";
import type { Listing } from "@/lib/useFlatSearch";
import { WidgetLoader } from "@/components/WidgetLoader";
import { Icon } from "./FlatCard";
import { SIGN_IN_SITES, waitText, type Contact, type FlatMarks, type Household, type NewContact, type SiteConn, type Verdict } from "@/lib/useHousehold";

const VERDICTS: [Verdict, string][] = [
  ["owner", "Owner"],
  ["broker", "Broker"],
  ["unsure", "Not sure"],
];

/** A revealed number with the crowd's verdict, and "Who answered?" for the person who called it. */
export function ContactBox({ c, marks, onHide }: { c: Contact; marks: FlatMarks; onHide?: () => void }) {
  return (
    <div className="p3r-contact" role="group" aria-label={`Contact${c.name ? `: ${c.name}` : ""}`}>
      {/* Hide sits beside the number, so it never wraps onto a line of its own. */}
      <div className="p3r-contact-top">
        <p className="p3r-contact-line">
          {c.name && <b>{c.name}</b>}
          <a href={`tel:${c.phone}`}>{c.phone}</a>
          {c.virtual && <span className="p3r-badge">Relay number</span>}
          {c.added && <span className="p3r-badge">Added by hand</span>}
          {c.said_role && <span className="p3r-badge">{c.added ? "Saved as" : "Site says"} {c.said_role}</span>}
          {c.likely_broker && <span className="p3r-badge is-warn">Likely broker</span>}
          {c.mismatch && <span className="p3r-badge is-warn">Votes say broker</span>}
        </p>
        {onHide && (
          <button type="button" className="p3r-small" onClick={onHide}>
            Hide
          </button>
        )}
      </div>
      <p className="p3r-meta">
        {c.added ? "Saved" : "Revealed"} by {c.revealed_by} · Owner {c.votes.owner} · Broker {c.votes.broker} · Not sure {c.votes.unsure}
      </p>
      <span className="p3r-label">Who answered?</span>
      <div className="p3r-seg" role="group" aria-label="Who answered?">
        {VERDICTS.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={c.my_vote === v} onClick={() => marks.vote(c, v)}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A number the person read on the site, typed in on the card itself. Escape or Cancel closes it. */
function SaveNumber({ id, l, marks, onClose }: { id: string; l: Listing; marks: FlatMarks; onClose: (saved: boolean) => void }) {
  const [n, setN] = useState<NewContact>({ phone: "", name: "", role: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const phone = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const site = siteName(l.source);
  useEffect(() => phone.current?.focus(), []);
  return (
    <form
      id={id}
      className="p3r-contact"
      aria-label="Save owner's number"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose(false);
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving) return;
        setSaving(true);
        setError(null);
        const why = await marks.addContact(l, n);
        if (why === null) return onClose(true);
        setSaving(false);
        setError(why);
        phone.current?.focus();
      }}
    >
      <p>Open the flat on {site}, view the number there, then save it here.</p>
      {l.url?.startsWith("https://") && (
        <a className="p3r-small" href={l.url} target="_blank" rel="noopener noreferrer">
          Open on {site} <Icon name="out" />
        </a>
      )}
      <input ref={phone} type="tel" autoComplete="off" placeholder="Phone number" aria-label="Phone number" aria-required aria-invalid={!!error} aria-describedby={error ? errorId : undefined} value={n.phone} onChange={(e) => setN({ ...n, phone: e.target.value })} />
      {error && (
        <p id={errorId} className="p3r-error" role="alert">
          {error}
        </p>
      )}
      <input type="text" autoComplete="off" maxLength={80} placeholder="Name (optional)" aria-label="Name (optional)" value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} />
      <select aria-label="Role (optional)" value={n.role} onChange={(e) => setN({ ...n, role: e.target.value as NewContact["role"] })}>
        <option value="">Role (optional)</option>
        <option value="owner">Owner</option>
        <option value="agent">Agent</option>
        <option value="builder">Builder</option>
      </select>
      <div className="p3r-row">
        <button type="submit" className="p3r-small is-main" disabled={!n.phone.trim()}>
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" className="p3r-small" onClick={() => onClose(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * The household's part of a card or of the detail view: who viewed it, the contact, one row of buttons (`children` are
 * the card's own Details and Open), and the bar of marks along the bottom.
 */
export function CardHousehold({
  l,
  marks,
  canReveal,
  clearDislike = false,
  onSignIn,
  canSave = false,
  onNoHousehold,
  detail = false,
  children,
}: {
  l: Listing;
  marks: FlatMarks;
  canReveal: boolean;
  clearDislike?: boolean;
  /** Where the site can be signed in to but is not: takes the person there. */
  onSignIn?: () => void;
  /** Whether a number can be saved by hand (still only where the hub sends `contact_mode`). */
  canSave?: boolean;
  /** Saving needs a household and there is none: takes the person there. */
  onNoHousehold?: () => void;
  detail?: boolean;
  children?: ReactNode;
}) {
  const h = l.household!;
  const busy = marks.busy.includes(`${l.source}:${l.id}`);
  const manual = l.contact_mode === "manual";
  const [saving, setSaving] = useState(false);
  const saveId = useId();
  const saveButton = useRef<HTMLButtonElement>(null);
  const contact = useRef<HTMLDivElement>(null);
  const closeSave = (saved: boolean) => {
    setSaving(false);
    // Saved: the number takes the place of the form and its button, once drawn.
    if (saved) setTimeout(() => contact.current?.querySelector("a")?.focus());
    else saveButton.current?.focus();
  };
  const called = h.called ? (
    <span className={detail ? "p3r-small is-called" : "p3r-vote is-called"}>
      <Icon name="phone" /> <span>Called</span>
    </span>
  ) : (
    <button type="button" className={detail ? "p3r-small" : "p3r-vote"} aria-label="Mark called" onClick={() => marks.called(l)}>
      <Icon name="phone" /> {detail ? "Mark called" : "Called?"}
    </button>
  );
  return (
    <>
      {h.viewed_by.length > 0 && <p className="p3r-meta">Viewed by {h.viewed_by.join(", ")}</p>}
      {l.contact && (
        <div ref={contact}>
          <ContactBox c={l.contact} marks={marks} />
        </div>
      )}
      {!l.contact && saving && <SaveNumber id={saveId} l={l} marks={marks} onClose={closeSave} />}
      <div className="p3r-foot">
        {!detail && children}
        {!l.contact && !manual && (canReveal || onSignIn) && (
          <button type="button" className={`p3r-small${detail ? " is-main" : ""}`} disabled={busy} onClick={() => (canReveal ? marks.reveal(l) : onSignIn?.())}>
            {busy ? "Getting the number…" : "Get owner's number"}
          </button>
        )}
        {!l.contact && l.contact_mode && canSave && (
          <button
            ref={saveButton}
            type="button"
            className={`p3r-small${!manual ? " is-quiet" : detail ? " is-main" : ""}`}
            aria-expanded={onNoHousehold ? undefined : saving}
            aria-controls={saving ? saveId : undefined}
            onClick={onNoHousehold ?? (() => setSaving(!saving))}
          >
            {manual ? "Save owner's number" : "I have it already"}
          </button>
        )}
        {detail && called}
        {detail && children}
        {clearDislike && h.my_mark === "dislike" && (
          <button type="button" className="p3r-small" onClick={() => marks.mark(l, "clear")}>
            Remove my not for us
          </button>
        )}
      </div>
      <div className="p3r-marks">
        <button type="button" className="p3r-vote" aria-pressed={h.my_mark === "like"} aria-label={`Like (${h.likes})`} onClick={() => marks.mark(l, h.my_mark === "like" ? "clear" : "like")}>
          <Icon name="up" /> Like {h.likes}
        </button>
        <button type="button" className="p3r-vote" aria-pressed={h.my_mark === "dislike"} aria-label={`Not for us (${h.dislikes})`} onClick={() => marks.mark(l, h.my_mark === "dislike" ? "clear" : "dislike")}>
          <Icon name="down" /> Not for us {h.dislikes}
        </button>
        {!detail && called}
      </div>
    </>
  );
}

/** "Liked · Undo" for 10 s; one at a time, the newest replaces it. Errors show here too. */
export function UndoToast({ marks }: { marks: FlatMarks }) {
  const t = marks.toast;
  return (
    <div className="p3r-toastbox" role="status" aria-live="polite">
      {t && (
        <div key={`${t.text}-${t.token ?? ""}`} className={`p3r-toast${t.error ? " is-error" : ""}`}>
          <span>{t.text}</span>
          {t.token && (
            <button type="button" className="p3r-small" onClick={marks.undo}>
              Undo
            </button>
          )}
          <button type="button" className="p3r-x" aria-label="Dismiss" onClick={marks.dismiss}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}

/** `why`: this row is where "Get owner's number" led; the line says what is missing, and the row takes the focus. */
function SiteRow({ s, hh, owner, why }: { s: SiteConn; hh: Household; owner: boolean; why?: string }) {
  const row = useRef<HTMLLIElement>(null);
  const whyId = useId();
  useEffect(() => {
    if (why) (row.current?.querySelector("input") ?? row.current)?.focus();
  }, [why]);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const step = hh.steps[s.site];
  const name = siteName(s.site);
  const waiting = s.status === "blocked" && s.retry_after != null && s.retry_after > 0;
  const status =
    s.status === "connected"
      ? ["Connected", s.phone_last4 && `phone ••${s.phone_last4}`, s.plan && `plan ${s.plan}`].filter(Boolean).join(" · ")
      : s.status === "pending"
        ? "Signing in"
        : s.status === "blocked"
          ? `Refused${s.detail ? `: ${s.detail}` : ""}`
          : "Not connected";
  return (
    <li ref={row} tabIndex={-1} className={`p3r-site is-${s.status}`}>
      <div className="p3r-site-head">
        <b>{name}</b>
        <span>{status}</span>
      </div>
      {why && (
        <p id={whyId} className="p3r-ok">
          {why}
        </p>
      )}
      {waiting && (
        <div className="p3r-chips">
          <span className="p3r-meta">{`Paused for ${waitText(s.retry_after!)}${owner ? "" : ". The household owner can try again then."}`}</span>
          {owner && (
            <button type="button" className="p3r-small" onClick={() => hh.retry(s.site)}>
              Try again
            </button>
          )}
        </div>
      )}
      {owner && step && (
        <form
          className="p3r-step"
          onSubmit={(e) => {
            e.preventDefault();
            void hh.answer(s.site, code.trim());
            setCode("");
          }}
        >
          <p className="p3r-note">{step.message}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- the site's captcha, a data URL, typed by the person */}
          {step.ask === "captcha" && step.captcha_image && <img className="p3r-captcha" src={step.captcha_image} alt={`${name} captcha picture`} />}
          <div className="p3r-row">
            <input
              type="text"
              autoComplete="off"
              aria-label={step.ask === "otp" ? `Code ${name} sent to your phone` : `Letters in the ${name} picture`}
              value={code}
              maxLength={20}
              onChange={(e) => setCode(e.target.value)}
            />
            <button type="submit" className="p3r-small" disabled={!code.trim()}>
              Send
            </button>
            <button type="button" className="p3r-small" onClick={() => hh.cancel(s.site)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {owner && !step && s.status !== "connected" && !waiting && (
        <form
          className="p3r-row"
          onSubmit={(e) => {
            e.preventDefault();
            void hh.connect(s.site, phone);
          }}
        >
          <input type="tel" inputMode="numeric" autoComplete="off" placeholder="10-digit mobile" aria-label={`${name} mobile number`} aria-describedby={why && whyId} value={phone} onChange={(e) => setPhone(e.target.value)} />
          <button type="submit" className="p3r-small" disabled={!phone.trim()}>
            Connect
          </button>
        </form>
      )}
      {hh.siteMsg[s.site] && <p className="p3r-note">{hh.siteMsg[s.site]}</p>}
    </li>
  );
}

/** A read that failed: what, why, and a Retry. Never shown as an empty result. */
export function ReadError({ what, error, onRetry }: { what: string; error: string; onRetry: () => void }) {
  return (
    <div className="p3r-error" role="alert">
      Couldn&apos;t read {what}: {error}{" "}
      <button type="button" className="p3r-small" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

/** Create a household, its members (owner manages), and the owner's site sign-ins. `want`: the site a number was asked from, or "save". */
export function HouseholdPanel({ hh, me, want }: { hh: Household; me: string; want?: string }) {
  const [name, setName] = useState("Our flat hunt");
  const create = useRef<HTMLButtonElement>(null);
  const whyId = useId();
  const none = hh.mem === null;
  useEffect(() => {
    if (none && want) create.current?.focus();
  }, [none, want]);
  const [user, setUser] = useState("");
  const m = hh.mem;
  const readError = hh.loadError && <ReadError what="your household" error={hh.loadError} onRetry={() => void hh.reload()} />;
  if (m === undefined) return readError || <WidgetLoader label="Reading your household…" className="p3r-wl" />;
  const owner = m?.my_role === "owner";
  const pending = m?.invites ?? [];
  return (
    <section className="p3r-panel p3r-in" aria-label="Household">
      <h3 className="p3r-h">{m ? m.name : "Household"}</h3>
      {readError}
      {hh.invites.length > 0 && (
        <ul className="p3r-invites" aria-label="Invites">
          {hh.invites.map((i) => (
            <li key={i.id}>
              <p className="p3r-ok">
                {i.owner} invited you to {i.name}
              </p>
              <p className="p3r-note">Accepting shares your likes and dislikes with the household.</p>
              <div className="p3r-row">
                <button type="button" className="p3r-small is-main" onClick={() => hh.accept(i.id)}>
                  Accept
                </button>
                <button type="button" className="p3r-small" onClick={() => hh.decline(i.id)}>
                  Decline
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!m ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void hh.create(name.trim());
          }}
        >
          {want && (
            <p id={whyId} className="p3r-ok">
              {want === "save"
                ? "To save an owner's number, create a household first: it keeps the numbers you save."
                : `To get an owner's number from ${siteName(want)}, create a household, then sign in to ${siteName(want)}.`}
            </p>
          )}
          <p className="p3r-note">Hunting with someone? A household shares likes, lists, contacts and the owner&apos;s site sign-ins.</p>
          <div className="p3r-row">
            <input type="text" aria-label="Household name" placeholder="Our flat hunt" value={name} onChange={(e) => setName(e.target.value)} />
            <button ref={create} type="submit" className="p3r-small is-main" disabled={!name.trim()} aria-describedby={want && whyId}>
              Create
            </button>
          </div>
          <span className="p3r-label p3r-sites-soon">Then sign in to a site to get its owners&apos; numbers</span>
          <ul className="p3r-sites">
            {SIGN_IN_SITES.map((x) => (
              <li key={x} className="p3r-site">
                <b>{siteName(x)}</b>
              </li>
            ))}
          </ul>
        </form>
      ) : (
        <>
          <p className="p3r-info">Everyone in this household uses {m.owner === me ? "your" : `${m.owner}'s`} site accounts.</p>
          <span className="p3r-label">
            Members · {m.members.length + pending.length} of {m.max_members}
          </span>
          <ul className="p3r-members">
            {m.members.map((x) => (
              <li key={x.username}>
                <span>{x.username}</span>
                <span className="p3r-meta">{x.role}</span>
                {owner && x.role !== "owner" && (
                  <button type="button" className="p3r-small" aria-label={`Remove ${x.username}`} onClick={() => hh.removeMember(x.username)}>
                    Remove
                  </button>
                )}
              </li>
            ))}
            {pending.map((i) => (
              <li key={`i-${i.id}`}>
                <span>{i.username}</span>
                <span className="p3r-meta">invited</span>
                <button type="button" className="p3r-small" aria-label={`Cancel the invite to ${i.username}`} onClick={() => hh.cancelInvite(i.id)}>
                  Cancel
                </button>
              </li>
            ))}
          </ul>
          {owner && m.members.length + pending.length < m.max_members && (
            <form
              className="p3r-row"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await hh.invite(user.trim())) setUser("");
              }}
            >
              <input type="text" aria-label="GitHub username to invite" placeholder="GitHub username" value={user} onChange={(e) => setUser(e.target.value)} />
              <button type="submit" className="p3r-small" disabled={!user.trim()}>
                Invite
              </button>
            </form>
          )}
          <span className="p3r-label">
            Site sign-ins
          </span>
          {owner && <p className="p3r-note">You type every code and picture yourself; the hub never fills them in.</p>}
          <ul className="p3r-sites">
            {hh.sites.map((s) => (
              <SiteRow
                key={s.site}
                s={s}
                hh={hh}
                owner={owner}
                why={
                  want !== s.site || hh.canReveal(s.site)
                    ? undefined
                    : owner
                      ? `To get an owner's number, sign in to ${siteName(s.site)} here.`
                      : `Ask ${m.owner} to sign in to ${siteName(s.site)}.`
                }
              />
            ))}
          </ul>
        </>
      )}
      {hh.error && (
        <p className="p3r-error" role="alert">
          {hh.error}
        </p>
      )}
    </section>
  );
}

/** The household's revealed numbers, with "Who answered?" waiting on the ones this user revealed. */
export function ContactBook({ marks }: { marks: FlatMarks }) {
  const shown = marks.book.filter((c) => !c.hidden);
  return (
    <section className="p3r-panel p3r-in" aria-label="Contact book">
      <h3 className="p3r-h">Contact book</h3>
      {marks.bookError && <ReadError what="the contact book" error={marks.bookError} onRetry={() => void marks.loadBook()} />}
      {marks.pending.length > 0 && <p className="p3r-ok">Who answered? {marks.pending.length} waiting for your answer.</p>}
      {marks.bookError && shown.length === 0 ? null : shown.length === 0 ? (
        <p className="p3r-note">No numbers yet. Get one from a listing.</p>
      ) : (
        <ul className="p3r-book">
          {shown.map((c) => (
            <li key={`${c.source}:${c.listing_id}`}>
              <span className="p3r-label">{c.title ? `${c.title} · ${siteName(c.source)}` : `${siteName(c.source)} listing ${c.listing_id}`}</span>
              <ContactBox c={c} marks={marks} onHide={() => marks.hideContact(c)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
