"use client";

import { useEffect, useState } from "react";

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const two = (n: number) => String(n).padStart(2, "0");

/** The camcorder's burned-in date and time, as a tape would show it: "DEC 15 2026  10:42:07 AM" (wraps to two lines on screen). */
export function camDate(d: Date): string {
  const h = d.getHours() % 12 || 12;
  return `${MONTHS[d.getMonth()]} ${two(d.getDate())} ${d.getFullYear()}  ${two(h)}:${two(d.getMinutes())}:${two(d.getSeconds())} ${d.getHours() < 12 ? "AM" : "PM"}`;
}

/** Camcorder overlay in the corners of wide screens: decoration only, hidden from screen readers, never takes a click. */
export function SecOsd() {
  const [now, setNow] = useState<Date | null>(null); // null on the server and first paint, so hydration matches
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div aria-hidden="true" className="sec-osd">
      <span className="sec-osd-play">PLAY ▶ SP</span>
      <span className="sec-osd-time">{now ? camDate(now) : ""}</span>
    </div>
  );
}
