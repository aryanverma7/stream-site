/**
 * The editor's own Google sign-in (Google Identity Services, token flow).
 *
 * Backend contract (stream-backend, branch editor-google). The three link
 * routes, GET /api/editor/iterations/{id}/media-link, projects/{id}/media-link
 * and attachments/{id}/link, answer by role:
 * - admin:  { url, access_token, expires_in, auth: "backend" }
 * - editor: { url, auth: "own_google" } and NO access_token: the browser reads
 *   the file with the editor's own Google account, which each file is shared
 *   with. Asking for an attachment's link shares that attachment first.
 * A backend older than that sends a token and no `auth`; it is used as it is.
 * GET /api/editor/me adds google_client_id and editor_google_email, and PAGE_CSP
 * already allows the script from accounts.google.com.
 *
 * The token is kept in this module's memory only (never storage or a URL) and
 * lasts about an hour. Google opens a popup for each new one, which needs a
 * click, so whatever needs a token waits for the banner (GoogleSignIn).
 */
import { useSyncExternalStore } from "react";

/** Read-only: enough to read files other people shared with this account, which drive.file is not. */
export const SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const GSI_SRC = "https://accounts.google.com/gsi/client";
const ABOUT = "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)";
/** A token with less left than this is not handed out (fastDownload replaces its link at the same point). */
export const MIN_LEFT_MS = 2 * 60_000;
/** The banner comes back this long before the end, so a long download need not stop. */
export const RENEW_LEFT_MS = 10 * 60_000;

type TokenResponse = { access_token?: string; expires_in?: number | string; scope?: string; error?: string };
type TokenClient = { requestAccessToken(o?: { prompt?: string }): void };
type Gsi = {
  initTokenClient(c: {
    client_id: string;
    scope: string;
    login_hint?: string;
    callback(r: TokenResponse): void;
    error_callback(e: { type?: string }): void;
  }): TokenClient;
};
const gsi = () => (window as unknown as { google?: { accounts?: { oauth2?: Gsi } } }).google?.accounts?.oauth2;

/** "soon": still usable, but it runs out in RENEW_LEFT_MS. */
export type GoogleState = { status: "none" | "soon" | "ok"; error: string | null };
const START: GoogleState = { status: "none", error: null };

let token: { value: string; expiresAt: number } | null = null;
let state = START;
let wrongAccount = false;
let waiters: (() => void)[] = [];
const listeners = new Set<() => void>();
let timers: ReturnType<typeof setTimeout>[] = [];

const left = () => (token ? token.expiresAt - Date.now() : 0);
function update(error: string | null = state.error) {
  const status = left() < MIN_LEFT_MS ? "none" : left() < RENEW_LEFT_MS ? "soon" : "ok";
  if (status === state.status && error === state.error) return;
  state = { status, error };
  listeners.forEach((f) => f());
}

function setToken(value: string, expiresIn: number) {
  token = { value, expiresAt: Date.now() + expiresIn * 1000 };
  timers.forEach(clearTimeout);
  timers = [RENEW_LEFT_MS, MIN_LEFT_MS].map((ms) => setTimeout(() => update(), Math.max(0, left() - ms) + 50));
  update(null);
  if (left() < MIN_LEFT_MS) return;
  const ready = waiters;
  waiters = [];
  ready.forEach((f) => f());
}

/** Forgets a token Drive refused with a 401; any other token (the streamer's, or a newer one) is left alone. */
export function dropToken(refused: string) {
  if (token?.value !== refused) return;
  token = null;
  update();
}

/**
 * Completes a link: "own_google" gets the editor's token, waiting for the
 * sign-in when there is none (so a download carries on by itself after the
 * click); any other link already has its own.
 */
export async function withToken<L extends { auth?: string }>(link: L): Promise<L> {
  if (link.auth !== "own_google") return link;
  while (left() < MIN_LEFT_MS) {
    update(); // a laptop that slept may be ahead of the timers
    await new Promise<void>((res) => waiters.push(res));
  }
  return { ...link, access_token: token!.value, expires_in: Math.floor(left() / 1000) };
}

let loading: Promise<void> | null = null;
/** Loads Google's script once; a failed load can be tried again. */
export function loadGsi(): Promise<void> {
  if (gsi()) return Promise.resolve();
  loading ??= new Promise<void>((res, rej) => {
    const s = document.createElement("script");
    s.src = GSI_SRC;
    s.async = true;
    s.onload = () => res();
    s.onerror = () => {
      s.remove();
      loading = null;
      rej(new Error("Could not load Google's sign-in. Check the connection or an ad blocker."));
    };
    document.head.append(s);
  });
  return loading;
}

/** Opens Google's popup. Call it inside the click, after loadGsi, or the browser blocks the popup. */
export function signIn(clientId: string, email: string) {
  const lib = gsi();
  if (!lib) return update("Google's sign-in did not load. Reload the page.");
  lib
    .initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      ...(email && { login_hint: email }),
      callback: (r) => void accept(r, email),
      error_callback: (e) => update(e.type === "popup_failed_to_open" ? "The browser blocked Google's window. Allow popups for this site." : "The Google sign-in was closed before it finished."),
    })
    // Google asks for consent only the first time; after a wrong account, let them pick another
    .requestAccessToken({ prompt: wrongAccount ? "select_account" : "" });
}

async function accept(r: TokenResponse, email: string) {
  if (!r.access_token || r.error) return update("Google did not sign you in. Try again.");
  if (!r.scope?.split(" ").includes(SCOPE)) return update("Google Drive access was not allowed. Sign in again and allow it.");
  const at = Date.now();
  // The files are shared with one account only: another one would just see "no longer on Drive".
  // If Google cannot be asked, the token is used anyway.
  const who = await fetch(ABOUT, { headers: { Authorization: `Bearer ${r.access_token}` } })
    .then(async (res) => (res.ok ? (((await res.json()) as { user?: { emailAddress?: string } }).user?.emailAddress ?? "") : ""))
    .catch(() => "");
  wrongAccount = !!who && !!email && who.toLowerCase() !== email.toLowerCase();
  if (wrongAccount) return update(`You signed in as ${who}. The files are shared with ${email}: sign in with that account.`);
  setToken(r.access_token, Number(r.expires_in) - (Date.now() - at) / 1000);
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const useGoogleState = () => useSyncExternalStore(subscribe, () => state, () => START);

export function resetForTests() {
  timers.forEach(clearTimeout);
  token = null;
  state = START;
  wrongAccount = false;
  waiters = [];
  loading = null;
}
