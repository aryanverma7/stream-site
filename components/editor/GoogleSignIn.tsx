"use client";

import { useEffect, useState } from "react";
import { loadGsi, signIn, useGoogleState } from "@/lib/googleToken";
import type { EditorMe } from "@/lib/useEditorMe";

/**
 * The editor's Google sign-in banner (lib/googleToken.ts says why). Shown to
 * role editor only, while there is no usable token or it is about to run out.
 * A backend without google_client_id in /me still sends tokens itself: no banner.
 */
export function GoogleSignIn({ me }: { me: EditorMe }) {
  const { status, error } = useGoogleState();
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const clientId = me.role === "editor" ? me.google_client_id : undefined;

  // Loaded before the click: the popup must open inside it.
  const load = () =>
    loadGsi().then(
      () => setReady(true),
      (e: Error) => setLoadError(e.message),
    );
  useEffect(() => {
    if (clientId) void load();
  }, [clientId]);

  if (clientId === undefined || status === "ok") return null;
  const email = me.editor_google_email ?? "";
  const problem = loadError ?? error;
  return (
    <section aria-label="Google sign-in" className="sticky top-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-b-4 border-ink bg-amber px-4 py-3 text-ink sm:px-6">
      <div className="min-w-0 flex-1 basis-64">
        {!clientId ? (
          <p>Google sign-in is not set up yet, so videos and images can&apos;t load. Tell the streamer: the Google client id is missing in Settings.</p>
        ) : status === "soon" ? (
          <p>Your Google sign-in runs out in a few minutes. Continue now so downloads don&apos;t stop.</p>
        ) : (
          <p>
            Sign in with Google{email && <> as <strong className="break-all">{email}</strong></>} to watch and download files.
          </p>
        )}
        {problem && (
          <p role="alert" className="mt-1 text-sm font-bold">
            {problem}
          </p>
        )}
      </div>
      {clientId && (
        <button
          type="button"
          disabled={!ready && !loadError}
          onClick={() => {
            if (ready) return signIn(clientId, email);
            setLoadError(null);
            void load();
          }}
          className="menu-pop label border-2 border-ink bg-ink px-3 py-2 text-sm text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-60"
        >
          {loadError ? "Try again" : status === "soon" ? "Continue with Google" : "Sign in with Google"}
        </button>
      )}
    </section>
  );
}
