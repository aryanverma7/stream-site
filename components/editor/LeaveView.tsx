"use client";

import { BusyButton } from "@/components/BusyButton";
import { WidgetLoader } from "@/components/WidgetLoader";
import { useBusy } from "@/lib/useBusy";
import { useEffect, useState } from "react";
import { routeHash } from "@/lib/useHashRoute";
import { canCancel, today, useLeaves, type Leave, type LeaveData, type LeaveKind } from "@/lib/useLeaves";

const btn = "menu-pop label border-2 border-phosphor bg-ink px-3 py-1.5 text-xs text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";
const field = "border border-seam bg-ink px-3 py-2 text-sm text-phosphor";
const KIND: Record<LeaveKind, string> = { sick: "Sick", exam: "Exam" };

/** "Sick 1 of 2 left this month · Exam 4 of 4 left this quarter" */
function balanceText(b: LeaveData["balance"]) {
  return `Sick ${b.sick.allowed - b.sick.used} of ${b.sick.allowed} left this month · Exam ${b.exam.allowed - b.exam.used} of ${b.exam.allowed} left this quarter`;
}

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

/** Home's leave card: what is left, and a link to take some. */
export function LeaveCard() {
  const { data } = useLeaves();
  if (!data) return null;
  return (
    <div className="slab slab-sm relative flex flex-wrap items-center gap-3 px-4 py-3">
      <span className="label text-sm text-dim">Leave</span>
      <span className="text-sm">{balanceText(data.balance)}</span>
      <a href={routeHash({ view: "leave" })} className="ml-auto text-sm font-bold hover:underline">
        Take leave →
      </a>
    </div>
  );
}

function LeaveRow({ l, cancel, allowed }: { l: Leave; cancel: (id: number) => Promise<boolean>; allowed: boolean }) {
  const gone = l.cancelled_at != null;
  return (
    <li className={`slab slab-sm relative flex flex-wrap items-center gap-3 px-4 py-3 ${gone ? "text-dim line-through" : ""}`}>
      <span className="osd text-lg">{dayLabel(l.day)}</span>
      <span className="label text-xs">{KIND[l.kind]}</span>
      {l.note && <span className="text-sm text-dim">{l.note}</span>}
      {gone && <span className="sr-only">(cancelled)</span>}
      {allowed && (
        <BusyButton aria-label={`Cancel leave on ${l.day}`} onClick={() => cancel(l.id)} className={`${btn} ml-auto`}>
          Cancel
        </BusyButton>
      )}
    </li>
  );
}

/** Take sick or exam leave, see what is left, cancel what is allowed. */
export function LeaveView({ role, username }: { role: "admin" | "editor"; username: string }) {
  const { data, error, take, cancel } = useLeaves();
  const [kind, setKind] = useState<LeaveKind>("sick");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [busy, run] = useBusy();

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const now = today();
  const upcoming = data?.leaves.filter((l) => l.day >= now).sort((a, b) => a.day.localeCompare(b.day)) ?? [];
  const recent = data?.leaves.filter((l) => l.day < now).sort((a, b) => b.day.localeCompare(a.day)) ?? [];
  const list = (ls: Leave[]) => (
    <ul className="grid gap-2">
      {ls.map((l) => (
        <LeaveRow key={l.id} l={l} cancel={cancel} allowed={canCancel(l, role, username, now)} />
      ))}
    </ul>
  );

  return (
    <section className="space-y-6">
      <h2 tabIndex={-1} className="stencil tilt slam text-4xl">
        Leave
      </h2>
      {data && <p className="text-sm text-dim">{balanceText(data.balance)}</p>}
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            if (await take(kind, from, to, note)) {
              setTo("");
              setNote("");
              setToast("Leave taken.");
            }
          });
        }}
      >
        <fieldset className="flex gap-2">
          <legend className="label mb-1 text-xs text-dim">Kind</legend>
          {(["sick", "exam"] as const).map((k) => (
            <label key={k} className={`menu-pop label cursor-pointer px-3 py-1.5 text-sm ${kind === k ? "menu-on" : "border-2 border-phosphor"}`}>
              <input type="radio" name="leave-kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
              {KIND[k]}
            </label>
          ))}
        </fieldset>
        <label className="space-y-1 text-xs text-dim">
          <span className="label block">From</span>
          <input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} className={field} />
        </label>
        <label className="space-y-1 text-xs text-dim">
          <span className="label block">To (optional)</span>
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={field} />
        </label>
        <label className="min-w-40 flex-1 space-y-1 text-xs text-dim">
          <span className="label block">Note (optional)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} className={`${field} w-full`} />
        </label>
        <button type="submit" aria-busy={busy} aria-disabled={busy || undefined} className={btn}>
          Take leave
        </button>
      </form>
      <p role="status" className={toast ? "toast-in border-2 border-signal bg-ink px-3 py-2 text-signal" : "sr-only"}>
        {toast ?? ""}
      </p>
      {error && (
        <p role="alert" className="text-rec">
          {error}
        </p>
      )}
      {!data && !error && <WidgetLoader label="Loading leave" />}
      {data && (
        <>
          <div className="space-y-2">
            <h3 className="label text-sm text-dim">Upcoming</h3>
            {upcoming.length === 0 && <p className="text-sm text-dim">No leave coming up.</p>}
            {list(upcoming)}
          </div>
          {recent.length > 0 && (
            <div className="space-y-2">
              <h3 className="label text-sm text-dim">Recent</h3>
              {list(recent)}
            </div>
          )}
        </>
      )}
    </section>
  );
}
