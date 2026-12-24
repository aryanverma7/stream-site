"use client";

import { useRef, useState } from "react";

type Jump = { el: HTMLVideoElement; s: number; sent: number | null; check: () => void; end: () => void };

/**
 * Where a <video> is, and the one way to move it. A video lands one jump at a time: whatever is asked for meanwhile only
 * replaces the next one, or a drag on a phone would restart the seek on every move and never show a picture. Until a jump
 * has landed, and for as long as a finger holds the timeline, `at` is the moment asked for, whatever the video reports.
 */
export function useSeek(video: () => HTMLVideoElement | null | undefined) {
  const [at, setAt] = useState(0);
  const jump = useRef<Jump | null>(null);
  const held = useRef<{ resume: boolean } | null>(null);

  const begin = (el: HTMLVideoElement, s: number): Jump => {
    const over = new AbortController();
    const cold = el.readyState < 2;
    let tries = 0;
    const j: Jump = {
      el,
      s,
      sent: null,
      check: () => {
        if (el.seeking) return;
        if (j.s !== j.sent) {
          tries = 0;
          el.currentTime = j.sent = j.s;
        } else if (Math.abs(el.currentTime - j.s) > 0.25 && ++tries < 4) el.currentTime = j.s;
        else if (!cold || el.readyState > 2) j.end();
      },
      end: () => {
        over.abort();
        if (jump.current === j) jump.current = null;
      },
    };
    // Safari still goes to the start in the address (#t=) after a jump made while it was loading: put it right until it stays
    el.addEventListener("loadedmetadata", () => (el.currentTime = j.sent = j.s), { signal: over.signal });
    for (const e of ["seeked", "canplay", "playing"]) el.addEventListener(e, j.check, { signal: over.signal });
    return j;
  };

  const now = () => jump.current?.s ?? video()?.currentTime ?? 0;
  const seek = (s: number, play = false) => {
    const el = video();
    if (!el) return;
    if (jump.current?.el !== el) {
      jump.current?.end();
      jump.current = begin(el, s);
    }
    jump.current.s = s;
    jump.current.check();
    setAt(s);
    if (play) el.play().catch(() => null);
  };
  /** The timeline is taken hold of, or let go: the reel stands still in between, and plays on if it was playing. */
  const hold = (on: boolean) => {
    const el = video();
    if (on) {
      held.current = { resume: !!el && !el.paused && !el.ended };
      return el?.pause();
    }
    const resume = held.current?.resume;
    held.current = null;
    const j = jump.current;
    if (j && j.s !== j.sent) j.el.currentTime = j.sent = j.s; // the last word does not wait for the jump before it
    // not from the very end: that would start it over
    if (resume && el && !(el.duration - now() < 0.1)) el.play().catch(() => null);
  };
  return {
    at,
    now,
    seek,
    hold,
    /** What the video says about its own position. */
    onTime: (s: number) => {
      if (!jump.current && !held.current) setAt(s);
    },
    /** Another video takes over, at `s`. */
    reset: (s: number) => {
      jump.current?.end();
      held.current = null;
      setAt(s);
    },
  };
}
