"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
}

/** A sign-in step: `ask` null means signed in. The image is shown for the person to type; never filled in. */
export interface Step {
  login_id: string | null;
  ask: "otp" | "captcha" | null;
  captcha_image: string | null;
  message: string;
}

export type MarkKind = "like" | "dislike" | "clear";
export type ListKind = "liked" | "disliked" | "viewed" | "called";
export const LIST_KINDS: [ListKind, string][] = [
  ["liked", "Liked"],
  ["disliked", "Disliked"],
  ["viewed", "Viewed"],
  ["called", "Called"],
];
export const EMPTY_COUNTS: HouseholdCounts = { likes: 0, dislikes: 0, my_mark: null, viewed_by: [], called: false };
export const UNDO_MS = 10_000;

export const keyOf = (source: string, id: string) => `${source}:${id}`;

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

const MARK_TEXT: Record<MarkKind, string> = { like: "Liked", dislike: "Disliked", clear: "Cleared" };

async function call(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const b = await res.json().catch(() => ({}));
  if (!res.ok) {
    const wait = typeof b.retry_after === "number" && b.retry_after > 0 ? ` (try again in ${waitText(b.retry_after)})` : "";
    throw new Error(`${b.error ?? `Failed (${res.status})`}${wait}`);
  }
  return b;
}
const message = (e: unknown) => (e instanceof Error ? e.message : "Failed");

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
export function useFlatMarks(me: string) {
  const [counts, setCounts] = useState<Record<string, { h: HouseholdCounts; v: number }>>({});
  const [contacts, setContacts] = useState<Record<string, Contact>>({});
  const [stay, setStay] = useState<string[]>([]); // revealed here: the card stays until the next search
  const [toast, setToast] = useState<Toast | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const versionRef = useRef(0);
  const bump = () => setVersion(++versionRef.current);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [toast]);

  const loadBook = useCallback(async () => {
    try {
      const b = await call("/api/flats/contacts");
      const m: Record<string, Contact> = {};
      for (const c of (b.contacts ?? []) as Contact[]) m[keyOf(c.source, c.listing_id)] = c;
      setContacts((old) => ({ ...old, ...m }));
    } catch {
      /* no household yet: an empty book */
    }
  }, []);

  /**
   * The listing with this page's latest household counts and contact. `readAt` is the `version` the listing was read
   * from the hub at: changes made before it are already in it (and newer than ours, if someone else marked it since).
   */
  const view = useCallback(
    (l: Listing, readAt = -1): Listing => {
      const k = keyOf(l.source, l.id);
      const own = l.contact ? contacts[keyOf(l.contact.source, l.contact.listing_id)] ?? l.contact : null;
      const contact = contacts[k] ?? own;
      const o = counts[k];
      const household = (o && o.v >= readAt ? o.h : l.household) ?? EMPTY_COUNTS;
      return { ...l, household, contact, hidden: isHidden(household, contact) && !stay.includes(k) };
    },
    [counts, contacts, stay],
  );

  const run = async (text: string, apply: () => void, revert: () => void, req: () => Promise<{ undo_token?: string }>) => {
    apply();
    try {
      const b = await req();
      setToast({ text, token: b.undo_token, apply, revert });
      bump();
    } catch (e) {
      revert();
      setToast({ text: message(e), error: true });
    }
  };

  const setCount = (k: string, h: HouseholdCounts) => setCounts((m) => ({ ...m, [k]: { h, v: versionRef.current } }));
  const setContact = (c: Contact) => setContacts((m) => ({ ...m, [keyOf(c.source, c.listing_id)]: c }));

  const mark = (l: Listing, kind: MarkKind) => {
    const k = keyOf(l.source, l.id);
    const before = l.household ?? EMPTY_COUNTS; // callers pass the listing as shown (from view())
    const text = kind === "clear" ? (before.my_mark === "like" ? "Unliked" : "Dislike cleared") : MARK_TEXT[kind];
    return run(
      text,
      () => setCount(k, applyMark(before, kind)),
      () => setCount(k, before),
      () => call("/api/flats/marks", "POST", { source: l.source, id: l.id, kind }),
    );
  };

  const called = (l: Listing) => {
    const k = keyOf(l.source, l.id);
    const before = l.household ?? EMPTY_COUNTS; // callers pass the listing as shown (from view())
    return run(
      "Marked called",
      () => setCount(k, { ...before, called: true }),
      () => setCount(k, before),
      () => call("/api/flats/called", "POST", { source: l.source, id: l.id }),
    );
  };

  const hideContact = (c: Contact) =>
    run(
      "Contact hidden",
      () => setContact({ ...c, hidden: true }),
      () => setContact(c),
      () => call("/api/flats/contacts/hide", "POST", { source: c.source, id: c.listing_id, hidden: true }),
    );

  /** Sent when a listing's detail opens; no toast (opening it again is the same fact). */
  const viewed = (l: Listing) => {
    const k = keyOf(l.source, l.id);
    const before = l.household ?? EMPTY_COUNTS; // callers pass the listing as shown (from view())
    if (!before.viewed_by.includes(me)) setCount(k, { ...before, viewed_by: [...before.viewed_by, me] });
    call("/api/flats/viewed", "POST", { source: l.source, id: l.id }).then(
      () => bump(),
      () => setCount(k, before),
    );
  };

  const reveal = async (l: Listing) => {
    const k = keyOf(l.source, l.id);
    setBusy(k);
    try {
      const b = await call("/api/flats/contacts/reveal", "POST", { source: l.source, id: l.id });
      setContacts((m) => ({ ...m, [k]: b.contact, [keyOf(b.contact.source, b.contact.listing_id)]: b.contact }));
      setStay((s) => [...s, k]);
      bump();
    } catch (e) {
      setToast({ text: message(e), error: true });
    } finally {
      setBusy(null);
    }
  };

  const vote = async (c: Contact, v: Verdict) => {
    setContact(applyVote(c, v));
    try {
      const b = await call("/api/flats/votes", "POST", { phone: c.phone, verdict: v, source: c.source, listing_id: c.listing_id });
      setContacts((m) => {
        const k = keyOf(c.source, c.listing_id);
        return { ...m, [k]: { ...m[k], votes: b.votes, likely_broker: b.likely_broker } };
      });
    } catch (e) {
      setContact(c);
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
    .filter((c, i, all) => all.findIndex((x) => x.source === c.source && x.listing_id === c.listing_id) === i)
    .sort((a, b) => b.revealed_at - a.revealed_at);
  const pending = book.filter((c) => c.revealed_by === me && c.my_vote === null && !c.hidden);

  return { view, mark, called, hideContact, viewed, reveal, vote, undo, toast, dismiss: () => setToast(null), busy, version, loadBook, book, pending, newSearch: () => setStay([]) };
}

export type FlatMarks = ReturnType<typeof useFlatMarks>;

/** The household's four lists, re-read whenever `version` changes; `readAt` is the version they were read at. */
export function useFlatLists(version: number) {
  const [read, setRead] = useState<{ lists: Partial<Record<ListKind, Listing[]>>; readAt: number }>({ lists: {}, readAt: -1 });
  useEffect(() => {
    let alive = true;
    // A list the hub will not give (no household yet) is an empty list, as for the contact book.
    const one = (k: ListKind) => call(`/api/flats/lists?kind=${k}`).then((b) => (b.listings ?? []) as Listing[], () => []);
    Promise.all(LIST_KINDS.map(([k]) => one(k).then((ls) => [k, ls] as const))).then((all) => {
      if (alive) setRead({ lists: Object.fromEntries(all), readAt: version });
    });
    return () => {
      alive = false;
    };
  }, [version]);
  return read;
}

/** The household (mem), its members and the owner's site sign-ins. */
export function useHousehold() {
  const [mem, setMem] = useState<Mem | null | undefined>(undefined);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [sites, setSites] = useState<SiteConn[]>([]);
  const [steps, setSteps] = useState<Record<string, Step>>({});
  const [siteMsg, setSiteMsg] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  const loadSites = useCallback(async () => {
    try {
      const b = await call("/api/flats/mem/sites");
      if (alive.current) setSites(b.sites ?? []);
    } catch {
      if (alive.current) setSites([]);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const b = await call("/api/flats/mem");
      if (!alive.current) return;
      setMem(b.mem ?? null);
      setInvites(b.invites ?? []);
      if (b.mem) await loadSites();
    } catch (e) {
      if (alive.current) {
        setMem(null);
        setError(message(e));
      }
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

  const cancel = (site: string) =>
    setSteps((m) => {
      const rest = { ...m };
      delete rest[site];
      return rest;
    });
  const step = async (site: string, f: () => Promise<Step>) => {
    setSiteMsg((m) => ({ ...m, [site]: "" }));
    try {
      const s = await f();
      if (s.ask) setSteps((m) => ({ ...m, [site]: s }));
      else {
        cancel(site);
        setSiteMsg((m) => ({ ...m, [site]: s.message || "Connected" }));
      }
    } catch (e) {
      setSiteMsg((m) => ({ ...m, [site]: message(e) }));
    }
    await loadSites();
  };
  const connect = (site: string, phone: string) => step(site, () => call(`/api/flats/mem/sites/${site}/login`, "POST", { phone }));
  const answer = (site: string, text: string) =>
    step(site, () => call(`/api/flats/mem/sites/${site}/login/${encodeURIComponent(steps[site]?.login_id ?? "")}`, "POST", { answer: text }));
  const retry = async (site: string) => {
    try {
      await call(`/api/flats/mem/sites/${site}/retry`, "POST");
      setSiteMsg((m) => ({ ...m, [site]: "Cleared: connect again or reveal a contact." }));
    } catch (e) {
      setSiteMsg((m) => ({ ...m, [site]: message(e) }));
    }
    await loadSites();
  };

  /** Whether this user may reveal a contact from that site (the household has it signed in). */
  const canReveal = (source: string) => !!mem && sites.some((s) => s.site === source && (s.status === "connected" || s.status === "blocked"));

  return { mem, invites, sites, steps, siteMsg, error, create, invite, cancelInvite, accept, decline, removeMember, connect, answer, cancel, retry, canReveal };
}

export type Household = ReturnType<typeof useHousehold>;
