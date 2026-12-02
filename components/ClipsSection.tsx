"use client";

import { Loading } from "@/components/Loading";
import { useState } from "react";
import { useClips, Clip } from "@/lib/useClips";
import { useShorts } from "@/lib/useShorts";
import { ClipCard } from "./ClipCard";
import { ClipModal } from "./ClipModal";
import { ShortCard } from "./ShortCard";

/**
 * The top YouTube Shorts (up to 4). When there are none, or the request
 * fails, the clips uploaded to the backend by hand are shown instead.
 */
export function ClipsSection() {
  const { shorts, loading } = useShorts();

  return (
    <section className="w-full px-4 py-16 text-phosphor sm:px-6 md:py-24">
      <div className="mx-auto flex max-w-6xl flex-col gap-8">
        <h2 className="stencil tilt text-[clamp(3rem,9vw,5.5rem)] text-phosphor">Clips</h2>

        {loading && <p className="text-lg"><Loading label="Loading clips..." /></p>}

        {!loading && shorts.length === 0 && <UploadedClips />}

        {shorts.length > 0 && (
          <div className="grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-4">
            {shorts.map((short) => (
              <ShortCard key={short.id} short={short} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function UploadedClips() {
  const { clips, loading } = useClips();
  const [expandedClip, setExpandedClip] = useState<Clip | null>(null);

  return (
    <>
      {loading && <p className="text-lg"><Loading label="Loading clips..." /></p>}

      {!loading && clips.length === 0 && (
        <div className="slab slab-sm relative flex items-center gap-4 p-6">
          {/* eslint-disable-next-line @next/next/no-img-element -- static export, local sticker */}
          <img src="/stickers/huh.png" alt="" className="sticker w-16 rotate-[-6deg]" />
          <p className="text-sm text-dim">No clips uploaded yet - check back soon.</p>
        </div>
      )}

      {!loading && clips.length > 0 && (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {clips.map((clip) => (
            <ClipCard key={clip.filename} clip={clip} onExpand={setExpandedClip} />
          ))}
        </div>
      )}

      {expandedClip && <ClipModal clip={expandedClip} onClose={() => setExpandedClip(null)} />}
    </>
  );
}
