"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { siteName } from "./flatImport";
import type { Listing } from "./useFlatSearch";

/** A listing's household view (backend flats/household.py `household()`). */
export interface HouseholdCounts {
  likes: number;
  dislikes: number;
  my_mark: "like" | "dislike" | null;
  viewed_by: string[];
  called: boolean;
}

export type Verdict = "owner" | "broker" | "unsure";
export interface Votes {
  owner: number;
  broker: number;
  unsure: number;
}

/** A revealed contact as a household member sees it (household.py `shown()`). */
export interface Contact {
  source: string;
  listing_id: string;
  name: string | null;
  phone: string;
  said_role: string | null;
  virtual: boolean;
  revealed_by: string;
  revealed_at: number;
  hidden: boolean;
  votes: Votes;
  my_vote: Verdict | null;
  likely_broker: boolean;
  mismatch: boolean;
  /** Task 163, absent on an older hub: the flat's society or area, and whether a person typed the number in. */
  title?: string | null;
  added?: boolean;
}

/** A number typed in by hand; an empty name or role is left out. */
export interface NewContact {
  phone: string;
  name: string;
  role: "" | "owner" | "agent" | "builder";
}

export interface Mem {
  id: number;
  name: string;
  owner: string;
  my_role: "owner" | "contributor";
  members: { username: string; role: string }[];
  max_members: number;
  /** The owner's pending invites (only the owner gets them); each holds a place. */
  invites?: { id: number; username: string }[];
}

/** An invite to someone else's household, as the invitee sees it. */
export interface Invite {
  id: number;
  name: string;
  owner: string;
}

export interface SiteConn {
  site: string;
  status: "connected" | "pending" | "blocked" | "signed_out";
  detail: string | null;
  phone_last4: string | null;
  plan: string | null;
  retry_after: number | null;
  /** The other members whose sign-in here works for the whole household; absent on an older hub. */
  shared_by?: string[];
}

/** A sign-in step: `ask` null means signed in. The image is shown for the person to type; never filled in. */
export interface Step {
  login_id: string | null;
  ask: "otp" | "captcha" | null;
  captcha_image: string | null;
  message: string;
  /** The end of the number the code goes to: all the page ever keeps of it. */
  phone_last4?: string | null;
  /** This sign-in began with a picture, so it has two steps. */
  picture?: boolean;
  /** The last answer was wrong: `message` says so. */
  again?: boolean;
}

/** The code a flat's number is waiting for. `ask` null: it ended without the number, and `error` says why. */
export interface Ask extends Step {
  site: string;
  error?: string;
}

export type MarkKind = "like" | "dislike" | "clear";
export type ListKind = "liked" | "disliked" | "viewed" | "called";
export const LIST_KINDS: [ListKind, string][] = [
  ["liked", "Liked"],
  ["disliked", "Not for us"],
  ["viewed", "Viewed"],
  ["called", "Called"],
];
export const EMPTY_COUNTS: HouseholdCounts = { likes: 0, dislikes: 0, my_mark: null, viewed_by: [], called: false };
export const UNDO_MS = 10_000;

export const keyOf = (source: string, id: string) => `${source}:${id}`;
/** One saving of a number: the same flat's number saved again later is another one. */
const savingOf = (c: Contact) => `${keyOf(c.source, c.listing_id)}:${c.revealed_at}:${c.phone}`;

/** The counts after this user's mark changes (one like-or-dislike per person). */
export function applyMark(h: HouseholdCounts, kind: MarkKind): HouseholdCounts {
  const n = { ...h };
  if (h.my_mark === "like") n.likes--;
  if (h.my_mark === "dislike") n.dislikes--;
  if (kind === "like") n.likes++;
  if (kind === "dislike") n.dislikes++;
  n.my_mark = kind === "clear" ? null : kind;
  return n;
}

/** The tally after this user's vote (a new vote replaces theirs). */
export function applyVote(c: Contact, v: Verdict): Contact {
  const votes = { ...c.votes };
  if (c.my_vote) votes[c.my_vote]--;
  votes[v]++;
  return { ...c, votes, my_vote: v, mismatch: c.said_role === "owner" && votes.broker > votes.owner };
}

/** The backend's hide rule: the household leans against it, called it, or has its number. */
export const isHidden = (h: HouseholdCounts, contact: Contact | null | undefined) => h.dislikes > h.likes || h.called || !!contact;

/** Which list a listing belongs in, by its (possibly just changed) household view. */
export function inList(l: Listing, kind: ListKind): boolean {
  const h = l.household ?? EMPTY_COUNTS;
  if (kind === "liked") return h.likes > 0;
  if (kind === "disliked") return h.dislikes > 0;
  if (kind === "viewed") return h.viewed_by.length > 0;
  return h.called || !!l.contact;
}

/** "12 min" / "3 h" for a retry_after in seconds. */
export function waitText(seconds: number): string {
  const m = Math.max(1, Math.ceil(seconds / 60));
  return m < 60 ? `${m} min` : `${Math.ceil(m / 60)} h`;
}

const MARK_TEXT: Record<MarkKind, string> = { like: "Liked", dislike: "Marked not for us", clear: "Not for us removed" };

/** The sites whose owners' numbers a household can get, for someone in no household yet (the hub lists them only to a member). */
export const SIGN_IN_SITES = ["nobroker", "magicbricks"];

interface ErrorBody {
  error?: string;
  retry_after?: number | null;
}
function errorText(b: ErrorBody, status: number): string {
  const wait = typeof b.retry_after === "number" && b.retry_after > 0 ? ` (try again in ${waitText(b.retry_after)})` : "";
  return `${b.error ?? `Failed (${status})`}${wait}`;
}

async function call(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const b = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(errorText(b, res.status)), { status: res.status, body: b });
  return b;
}
const message = (e: unknown) => (e instanceof Error ? e.message : "Failed");
/** A 409: the household or a site sign-in changed under this request (e.g. cancelled by Disconnect or a delete). */
const conflict = (e: unknown) => (e as { status?: number }).status === 409;
/** The hub dropped this sign-in (too many wrong codes, expired, refused, cancelled): only a new one helps. Its 409s for
 * "still waiting" and "already checking", and a lost network, leave it open for another try. */
const loginEnded = (e: unknown) => [400, 404, 409].includes((e as { status?: number }).status ?? 0) && !/^(still waiting|already checking)/i.test(message(e));
const loginUrl = (site: string, id: string | null) => `/api/flats/mem/sites/${site}/login/${encodeURIComponent(id ?? "")}`;
/** A 403 on a household read: this user is in no household yet, so the list is honestly empty. */
const noHousehold = (e: unknown) => (e as { status?: number }).status === 403;

export interface Toast {
  text: string;
  error?: boolean;
  token?: string;
  apply?: () => void;
  revert?: () => void;
}

/**
 * The household's marks on listings, its contacts and the one undo toast. Every change is applied at once and
 * rolled back if the hub refuses; a change the hub took shows "<what> · Undo" for 10 s. `version` goes up after each
 * change the hub took, so lists can re-read.
 */
export function useFlatMarks(me: string, onSitesChange?: () => void) {
  const [counts, setCounts] = useState<Record<string, { h: HouseholdCounts; v: number }>>({});
  const [contacts, setContacts] = useState<Record<string, Contact>>({});
  // Numbers taken back with Undo (savingOf). Skipped wherever contacts are read, since a copy can still come from a
  // listing opened before the Undo or from a reply sent before it.
  const [undone, setUndone] = useState<string[]>([]);
  const [stay, setStay] = useState<string[]>([]); // revealed here: the card stays until the next search
  const [toast, setToast] = useState<Toast | null>(null);
  const [busy, setBusy] = useState<string[]>([]); // listings whose Reveal is in flight
  const inFlight = useRef(new Set<string>());
  const [asks, setAsks] = useState<Record<string, Ask>>({}); // by listing: shown on its card and in Details alike
  const [version, setVersion] = useState(0);
  const [bookError, setBookError] = useState<string | null>(null);
  const versionRef = useRef(0);
  const searchGen = useRef(0);
  const bump = () => setVersion(++versionRef.current);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [toast]);

  const loadBook = useCallback(async () => {
    setBookError(null);
    try {
      const b = await call("/api/flats/contacts");
      const m: Record<string, Contact> = {};
      for (const c of (b.contacts ?? []) as Contact[]) m[keyOf(c.source, c.listing_id)] = c;
      setContacts((old) => ({ ...old, ...m }));
    } catch (e) {
      if (!noHousehold(e)) setBookError(message(e)); // no household yet: an empty book
    }
  }, []);

  /**
   * The listing with this page's latest household counts and contact. `readAt` is the `version` the listing was read
   * from the hub at: changes made before it are already in it (and newer than ours, if someone else marked it since).
   */
  const view = useCallback(
    (l: Listing, readAt = -1): Listing => {
      const k = keyOf(l.source, l.id);
      const kept = (c: Contact | null | undefined) => (c && !undone.includes(savingOf(c)) ? c : null);
      const own = l.contact ? kept(contacts[keyOf(l.contact.source, l.contact.listing_id)]) ?? kept(l.contact) : null;
      const contact = kept(contacts[k]) ?? own;
      const o = counts[k];
      const household = (o && o.v >= readAt ? o.h : l.household) ?? EMPTY_COUNTS;
      return { ...l, household, contact, hidden: isHidden(household, contact) && !stay.includes(k) };
    },
    [counts, contacts, undone, stay],
  );

  /** `fail` undoes `apply` when the hub refuses; `revert` is what Undo does after the hub took it. */
  const run = async (text: string, apply: () => void, revert: () => void, req: () => Promise<{ undo_token?: string }>, fail = revert) => {
    apply();
    const gen = searchGen.current;
    try {
      const b = await req();
      if (gen !== searchGen.current) return; // a new search came first: its results already show this, no Undo
      setToast({ text, token: b.undo_token, apply, revert });
      bump();
    } catch (e) {
      fail();
      setToast({ text: message(e), error: true });
    }
  };

  type Entry = { h: HouseholdCounts; v: number };
  const setCount = (k: string, h: HouseholdCounts): Entry => {
    const e = { h, v: versionRef.current };
    setCounts((m) => ({ ...m, [k]: e }));
    return e;
  };
  /** Back to `before`, unless a later change (or a new search) has replaced `mine` since: that one is newer. */
  const revertIf = (k: string, mine: Entry | null, before: HouseholdCounts) =>
    setCounts((m) => (mine && m[k] === mine ? { ...m, [k]: { h: before, v: versionRef.current } } : m));
  /** One optimistic change to a listing's counts. */
  const change = (l: Listing, text: string, after: (h: HouseholdCounts) => HouseholdCounts, url: string, body: object) => {
    const k = keyOf(l.source, l.id);
    const before = l.household ?? EMPTY_COUNTS; // callers pass the listing as shown (from view())
    let mine: Entry | null = null;
    return run(
      text,
      () => (mine = setCount(k, after(before))),
      () => revertIf(k, mine, before), // Undo after a new search or a later change leaves those alone
      () => call(url, "POST", body),
    );
  };
  // A contact is kept under its own key and, once revealed here, under the listing's key too: every copy changes together.
  // One not held yet (it came with a listing, revealed by someone else) is added as f(c) under its own key.
  const putContact = (c: Contact, f: (c: Contact) => Contact) =>
    setContacts((m) => {
      const n = { ...m };
      let found = false;
      for (const [key, x] of Object.entries(m))
        if (x.source === c.source && x.listing_id === c.listing_id) {
          n[key] = f(x);
          found = true;
        }
      if (!found) n[keyOf(c.source, c.listing_id)] = f(c);
      return n;
    });
  const setContact = (c: Contact) => putContact(c, () => c);
  /** Every copy back to `before`, unless something later (another vote, the hub's reply) has replaced `mine` since. */
  const revertContact = (mine: Contact, before: Contact) =>
    setContacts((m) => {
      const n = { ...m };
      for (const [key, x] of Object.entries(m)) if (x === mine) n[key] = before;
      return n;
    });

  const mark = (l: Listing, kind: MarkKind) => {
    const before = l.household ?? EMPTY_COUNTS;
    const text = kind === "clear" && before.my_mark === "like" ? "Unliked" : MARK_TEXT[kind];
    return change(l, text, (h) => applyMark(h, kind), "/api/flats/marks", { source: l.source, id: l.id, kind });
  };

  const called = (l: Listing) => change(l, "Marked called", (h) => ({ ...h, called: true }), "/api/flats/called", { source: l.source, id: l.id });

  const hideContact = (c: Contact) => {
    const mine = { ...c, hidden: true };
    return run(
      "Contact hidden",
      () => setContact(mine),
      () => revertContact(mine, c),
      () => call("/api/flats/contacts/hide", "POST", { source: c.source, id: c.listing_id, hidden: true }),
    );
  };

  /** Sent when a listing's detail opens; no toast (opening it again is the same fact). */
  const viewed = (l: Listing) => {
    const k = keyOf(l.source, l.id);
    const before = l.household ?? EMPTY_COUNTS; // callers pass the listing as shown (from view())
    const mine = before.viewed_by.includes(me) ? null : setCount(k, { ...before, viewed_by: [...before.viewed_by, me] });
    call("/api/flats/viewed", "POST", { source: l.source, id: l.id }).then(
      () => bump(),
      () => revertIf(k, mine, before),
    );
  };

  /** One request to the site per listing at a time: its reveal, or the answer to its code. */
  const once = async (k: string, f: () => Promise<void>) => {
    if (inFlight.current.has(k)) return;
    inFlight.current.add(k);
    setBusy([...inFlight.current]);
    try {
      await f();
    } finally {
      inFlight.current.delete(k);
      setBusy([...inFlight.current]);
    }
  };
  const revealed = (k: string, c: Contact) => {
    setContacts((m) => ({ ...m, [k]: c, [keyOf(c.source, c.listing_id)]: c }));
    setStay((s) => [...s, k]);
    bump();
  };
  const dropAsk = (k: string) =>
    setAsks((m) => {
      const rest = { ...m };
      delete rest[k];
      return rest;
    });

  const reveal = (l: Listing) => {
    const k = keyOf(l.source, l.id);
    return once(k, async () => {
      dropAsk(k); // why the last try ended
      try {
        revealed(k, (await call("/api/flats/contacts/reveal", "POST", { source: l.source, id: l.id })).contact);
      } catch (e) {
        const b = (e as { body?: Ask & { kind?: string } }).body;
        // The sign-in has ended and the site was already asked for a code: it is typed right here.
        if (b?.kind === "needs_otp" && b.login_id && b.ask)
          setAsks((m) => ({
            ...m,
            [k]: { site: b.site ?? l.source, login_id: b.login_id, ask: b.ask, captcha_image: b.captcha_image, message: b.message, phone_last4: b.phone_last4, picture: b.ask === "captcha" },
          }));
        // The hub writes the site's key ("Ask kim to sign in to nobroker again").
        else setToast({ text: message(e).replaceAll(`sign in to ${l.source} `, `sign in to ${siteName(l.source)} `), error: true });
        // The site signed someone out, was disconnected, or the household was deleted: show the household as it is now.
        if (conflict(e)) onSitesChange?.();
      }
    });
  };

  /** The code or the picture's text for a flat's number. The last answer brings the number itself, or why there is none. */
  const answerAsk = (l: Listing, text: string) => {
    const k = keyOf(l.source, l.id);
    const a = asks[k];
    if (!a?.ask) return;
    // A sign-in cancelled on the page meanwhile stays closed.
    const next = (n: Ask) => setAsks((m) => (m[k]?.login_id === a.login_id ? { ...m, [k]: n } : m));
    return once(k, async () => {
      try {
        const b = await call(loginUrl(a.site, a.login_id), "POST", { answer: text });
        if (b.ask) return next({ ...a, login_id: b.login_id, ask: b.ask, captcha_image: b.captcha_image, message: b.message, again: b.ask === a.ask, error: undefined });
        if (b.contact) {
          dropAsk(k);
          revealed(k, b.contact);
        } else next({ ...a, ask: null, error: `Signed in, but no number yet: ${errorText(b.reveal_error ?? {}, 200)}` });
        onSitesChange?.();
      } catch (e) {
        next({ ...a, ask: loginEnded(e) ? null : a.ask, error: message(e) });
        if (conflict(e)) onSitesChange?.();
      }
    });
  };
  const cancelAsk = (l: Listing) => dropAsk(keyOf(l.source, l.id));

  /** Save a number read on the site. Null when the hub took it, else why not (the form shows it and keeps what was typed). */
  const addContact = async (l: Listing, n: NewContact): Promise<string | null> => {
    const k = keyOf(l.source, l.id);
    const gen = searchGen.current;
    try {
      const b = await call("/api/flats/contacts/add", "POST", {
        source: l.source,
        id: l.id,
        phone: n.phone.trim(),
        ...(n.name.trim() ? { name: n.name.trim() } : {}),
        ...(n.role ? { role: n.role } : {}),
      });
      const c = b?.contact as Contact | undefined;
      if (typeof c?.phone !== "string") return "The hub's answer made no sense, so the number may not be saved. Try again.";
      // Also what a refused Undo does: only shown again, so a vote made since the save stays.
      const show = () => {
        setUndone((u) => u.filter((x) => x !== savingOf(c)));
        setStay((s) => [...s, k]);
      };
      // Undo drops every copy, voted on since or not: the hub forgets the number too.
      const revert = () => {
        setUndone((u) => [...u, savingOf(c)]);
        setStay((s) => s.filter((x) => x !== k));
      };
      setContacts((m) => ({ ...m, [k]: c, [keyOf(c.source, c.listing_id)]: c }));
      show();
      if (gen === searchGen.current) setToast({ text: "Number saved", token: b.undo_token, apply: show, revert });
      bump();
      return null;
    } catch (e) {
      return message(e);
    }
  };

  const vote = async (c: Contact, v: Verdict) => {
    const mine = applyVote(c, v);
    setContact(mine);
    try {
      const b = await call("/api/flats/votes", "POST", { phone: c.phone, verdict: v, source: c.source, listing_id: c.listing_id });
      putContact(mine, (x) => ({ ...x, votes: b.votes, likely_broker: b.likely_broker }));
    } catch (e) {
      revertContact(mine, c);
      setToast({ text: message(e), error: true });
    }
  };

  /** Undo the toast's change: back on the page at once, then on the hub; a refusal puts the change back. */
  const undo = async () => {
    const t = toast;
    if (!t?.token) return;
    setToast(null);
    t.revert?.();
    try {
      await call("/api/flats/undo", "POST", { undo_token: t.token });
      bump();
    } catch (e) {
      t.apply?.();
      setToast({ text: message(e), error: true });
    }
  };

  const book = Object.values(contacts)
    .filter((c) => !undone.includes(savingOf(c)))
    .filter((c, i, all) => all.findIndex((x) => x.source === c.source && x.listing_id === c.listing_id) === i)
    .sort((a, b) => b.revealed_at - a.revealed_at);
  const pending = book.filter((c) => c.revealed_by === me && c.my_vote === null && !c.hidden);
  // A new search reads every count fresh, so this page's own copies would only be stale. The open Undo goes too:
  // undoing on the hub what the new results already show would leave the cards wrong.
  const newSearch = () => {
    setStay([]);
    setCounts({});
    setToast(null);
    searchGen.current++;
  };

  return { view, mark, called, hideContact, viewed, reveal, asks, answerAsk, cancelAsk, addContact, vote, undo, toast, dismiss: () => setToast(null), busy, version, loadBook, bookError, book, pending, newSearch };
}

export type FlatMarks = ReturnType<typeof useFlatMarks>;

/**
 * The household's four lists, re-read whenever `version` changes; `readAt` is the version they were read at.
 * `error` is a failed read (never shown as empty lists); `retry` reads again.
 */
/**
 * A list entry with every field a card reads. The hub sends only `{source, id, household, contact}` for a flat it kept
 * no copy of: that one is marked `stub`, and the card shows just its site, id, counts and actions.
 */
export function filled(l: Partial<Listing>): Listing {
  const blank: Listing = {
    source: "", id: "", url: "", mode: "rent", price: null, bhk: null, title: "", deposit: null, carpet_sqft: null,
    builtup_sqft: null, furnishing: null, floor: null, total_floors: null, society_name: null, locality: null,
    posted_by: null, posted_at: null, image: null, area: null, distance_km: null, society_score: 0, society_verdict: "",
    society_reasons: [], unverified: [], also_on: [], first_seen: null, images: [], offers: [],
  };
  return {
    ...blank,
    ...l,
    mode: l.mode ?? "rent",
    society_reasons: l.society_reasons ?? [],
    unverified: l.unverified ?? [],
    also_on: l.also_on ?? [],
    images: l.images ?? [],
    offers: l.offers ?? [],
    stub: !l.url && !l.title,
  };
}

export function useFlatLists(version: number) {
  const [read, setRead] = useState<{ lists: Partial<Record<ListKind, Listing[]>>; readAt: number }>({ lists: {}, readAt: -1 });
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    // A list the hub will not give because there is no household yet is an empty list, as for the contact book.
    const one = (k: ListKind) =>
      call(`/api/flats/lists?kind=${k}`).then(
        (b) => ((b.listings ?? []) as Partial<Listing>[]).map(filled),
        (e) => {
          if (noHousehold(e)) return [];
          throw e;
        },
      );
    Promise.all(LIST_KINDS.map(([k]) => one(k).then((ls) => [k, ls] as const))).then(
      (all) => {
        if (!alive) return;
        setRead({ lists: Object.fromEntries(all), readAt: version });
        setError(null);
      },
      (e) => alive && setError(message(e)),
    );
    return () => {
      alive = false;
    };
  }, [version, attempt]);
  return { ...read, error, retry: () => setAttempt((n) => n + 1) };
}

/** Whether the hub keeps a sign-in (or just the number) of this person's own at that site. */
export const isMine = (s: SiteConn) => s.status === "connected" || !!s.phone_last4 || (s.status === "blocked" && !!s.detail);

/** The household (mem), its members, and the site sign-ins: this person's own, and who else shares one. */
export function useHousehold() {
  const [mem, setMem] = useState<Mem | null | undefined>(undefined);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [sites, setSites] = useState<SiteConn[]>([]);
  const [steps, setSteps] = useState<Record<string, Step>>({});
  const [siteMsg, setSiteMsg] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const alive = useRef(true);

  const loadSites = useCallback(async () => {
    try {
      const b = await call("/api/flats/mem/sites");
      if (alive.current) setSites(b.sites ?? []);
    } catch {
      if (alive.current) setSites([]);
    }
  }, []);

  // A failed read is never "no household": the last known one stays, with loadError and a Retry.
  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const b = await call("/api/flats/mem");
      if (!alive.current) return;
      setMem(b.mem ?? null);
      setInvites(b.invites ?? []);
      await loadSites(); // also in no household: one's own sign-ins can still be forgotten
    } catch (e) {
      if (alive.current) setLoadError(message(e));
    }
  }, [loadSites]);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  const act = async (f: () => Promise<{ mem?: Mem; invites?: Invite[] }>) => {
    setError(null);
    try {
      const b = await f();
      if (b.invites) setInvites(b.invites);
      if (b.mem) setMem(b.mem);
      if (b.mem) await loadSites();
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    }
  };
  const create = (name: string) => act(() => call("/api/flats/mem", "POST", { name }));
  const invite = (username: string) => act(() => call("/api/flats/mem/invites", "POST", { username }));
  const cancelInvite = (id: number) => act(() => call(`/api/flats/mem/invites/${id}`, "DELETE"));
  // Accepting joins that household, and every other invite lapses.
  const accept = (id: number) =>
    act(async () => {
      const b = await call(`/api/flats/mem/invites/${id}/accept`, "POST");
      return { ...b, invites: [] };
    });
  const decline = (id: number) => act(() => call(`/api/flats/mem/invites/${id}/decline`, "POST"));
  const removeMember = (username: string) => act(() => call(`/api/flats/mem/members/${encodeURIComponent(username)}`, "DELETE"));

  /** The sign-in request each site is waiting on: one at a time. Dropped by Cancel or Forget, its late reply is ignored. */
  const inFlight = useRef(new Map<string, symbol>());
  const [busySites, setBusySites] = useState<string[]>([]);
  const release = (site?: string) => {
    if (site) inFlight.current.delete(site);
    else inFlight.current.clear();
    setBusySites([...inFlight.current.keys()]);
  };
  const cancel = (site: string) => {
    release(site);
    setSteps((m) => {
      const rest = { ...m };
      delete rest[site];
      return rest;
    });
  };
  const step = async (site: string, last4: string | null | undefined, f: () => Promise<Step>) => {
    if (inFlight.current.has(site)) return false;
    const mine = Symbol(site);
    const dropped = () => inFlight.current.get(site) !== mine;
    inFlight.current.set(site, mine);
    setBusySites([...inFlight.current.keys()]);
    setSiteMsg((m) => ({ ...m, [site]: "" }));
    try {
      const s = await f();
      if (!s.ask) await loadSites(); // signed in: still busy until the row says so, or it would offer to send again
      if (dropped()) {
        if (s.ask) await loadSites();
        return true;
      }
      if (s.ask) {
        release(site);
        setSteps((m) => ({ ...m, [site]: { ...s, phone_last4: last4, picture: m[site]?.picture || s.ask === "captcha", again: m[site]?.ask === s.ask } }));
      } else {
        cancel(site);
        setSiteMsg((m) => ({ ...m, [site]: s.message || "Connected" }));
        return true;
      }
    } catch (e) {
      if (dropped()) {
        await loadSites();
        return false;
      }
      release(site);
      // The hub's 409 "This sign-in was cancelled": Disconnect or a household delete came first, so re-read the
      // household. (Its other 409, "Still waiting for the site", keeps the step.)
      if (conflict(e) && /cancelled/i.test(message(e))) {
        cancel(site);
        setSiteMsg((m) => ({ ...m, [site]: "This sign-in was cancelled: the site was disconnected or the household deleted meanwhile." }));
        await load();
        return false;
      }
      if (loginEnded(e)) cancel(site);
      setSiteMsg((m) => ({ ...m, [site]: message(e) }));
      await loadSites();
      return false;
    }
    await loadSites();
    return true;
  };
  /** Without a phone the code goes to the number the hub remembers. */
  const connect = (site: string, phone?: string) =>
    step(site, phone ? phone.replace(/\D/g, "").slice(-4) : sites.find((s) => s.site === site)?.phone_last4, () =>
      call(`/api/flats/mem/sites/${site}/login`, "POST", phone ? { phone } : {}),
    );
  const answer = (site: string, text: string) =>
    step(site, steps[site]?.phone_last4, () => call(loginUrl(site, steps[site]?.login_id ?? null), "POST", { answer: text }));
  /** Forget this person's own sign-in at one site, or at all of them: the session and the number. */
  const forget = (site?: string) =>
    act(async () => {
      await call(`/api/flats/mem/sites${site ? `/${site}` : ""}`, "DELETE");
      if (site) cancel(site);
      else {
        release();
        setSteps({});
      }
      setSiteMsg({});
      await loadSites();
      return {};
    });
  const retry = async (site: string) => {
    try {
      await call(`/api/flats/mem/sites/${site}/retry`, "POST");
      setSiteMsg((m) => ({ ...m, [site]: "Cleared: connect again or get an owner's number." }));
    } catch (e) {
      setSiteMsg((m) => ({ ...m, [site]: message(e) }));
    }
    await loadSites();
  };

  /** Whether a number can be asked for from that site: anyone in the household is connected, or a code brings this person's own sign-in back. */
  const canReveal = (source: string) => !!mem && sites.some((s) => s.site === source && (isMine(s) || !!s.shared_by?.length));

  return { mem, invites, sites, steps, busySites, siteMsg, error, loadError, reload: load, create, invite, cancelInvite, accept, decline, removeMember, connect, answer, cancel, forget, retry, canReveal };
}

export type Household = ReturnType<typeof useHousehold>;
