"use client";

import { WidgetLoader } from "@/components/WidgetLoader";
import { useEffect, useState } from "react";

/**
 * Twitch's official embed player. Requires the real hostname as `parent` -
 * a security requirement on Twitch's end, not something that can be
 * relative. Read from the browser at runtime rather than hardcoded, so it
 * keeps working correctly regardless of which domain the page is actually
 * viewed from.
 */
export function TwitchEmbed({ channel }: { channel: string }) {
  const [parent, setParent] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- pre-existing mount-time load/sync; restructuring would change behavior
    setParent(window.location.hostname);
  }, []);

  if (!parent) return <WidgetLoader overlay label="Loading the player" />;

  return (
    <>
      {!loaded && <WidgetLoader overlay label="Loading the player" />}
      <iframe
        src={`https://player.twitch.tv/?channel=${channel}&parent=${parent}&muted=true`}
        height="100%"
        width="100%"
        allowFullScreen
        onLoad={() => setLoaded(true)}
        title={`${channel} on Twitch`}
      />
    </>
  );
}
