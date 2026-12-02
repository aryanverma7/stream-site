"use client";

import { useEffect, useState } from "react";

export interface Short {
  id: string;
  title: string;
  thumbnail: string;
  views: number;
  likes: number;
  published_at: string;
  url: string;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * The best YouTube Shorts, fetched once on mount. Backend contract:
 * GET /api/public/shorts answers {"shorts": [{id, title, thumbnail, views,
 * likes, published_at, url}]}, up to 4, best first; [] when YouTube is not
 * set up, or is failing with nothing cached. An older backend without the
 * route fails here, which also reads as [].
 */
export function useShorts(): { shorts: Short[]; loading: boolean } {
  const [shorts, setShorts] = useState<Short[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/public/shorts")
      .then((res) => res.json())
      .then((data) => {
        if (cancelled || !Array.isArray(data.shorts)) return;
        // Ids go into URLs, so anything that is not a YouTube video id is dropped.
        setShorts(data.shorts.filter((s: Short | null) => s && VIDEO_ID.test(s.id)).slice(0, 4));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return { shorts, loading };
}
