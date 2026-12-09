"use client";

import { useState } from "react";
import { useGoogleUsage, type GoogleApiUsage } from "@/lib/useGoogleUsage";

const BUTTON =
  "menu-pop label border-2 border-phosphor bg-ink px-3 py-1.5 text-xs text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";
const MAX = 100000;

function level(u: GoogleApiUsage): "ok" | "warn" | "full" {
  if (u.cap_day <= 0) return "ok";
  if (u.today >= u.cap_day) return "full";
  return u.today >= 0.8 * u.cap_day ? "warn" : "ok";
}

function UsageRow({ label, u }: { label: string; u: GoogleApiUsage }) {
  const state = level(u);
  const pct = u.cap_day > 0 ? Math.min(100, (u.today / u.cap_day) * 100) : 0;
  // Whole class names, so Tailwind's scanner sees them.
  const [text, bar] =
    state === "full" ? ["text-rec", "bg-rec"] : state === "warn" ? ["text-amber", "bg-amber"] : ["text-signal", "bg-signal"];
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="label text-phosphor">{label}</p>
        <p className={`text-sm tabular-nums ${text}`}>
          {u.today} / {u.cap_day > 0 ? u.cap_day : "off"} today
        </p>
      </div>
      <div className="h-1 bg-seam" role="meter" aria-label={`${label} used today`} aria-valuenow={u.today} data-state={state}>
        <div className={`h-full ${bar}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-sm text-dim">This month: {u.month} requests</p>
    </div>
  );
}

function valid(v: string): boolean {
  return /^\d+$/.test(v) && Number(v) <= MAX;
}

/** The hub's billed Google requests (Routes for commute, Places for type-ahead) and their daily caps. */
export function GoogleUsageCard({ refreshKey }: { refreshKey?: unknown }) {
  const { usage, unavailable, saving, saveError, save } = useGoogleUsage(refreshKey);
  // null = untouched: show the backend's number, so a refresh or a save shows the current cap.
  const [routes, setRoutes] = useState<string | null>(null);
  const [places, setPlaces] = useState<string | null>(null);

  if (unavailable) return <p className="text-sm text-dim">Google usage is not available on this backend.</p>;
  if (!usage?.routes || !usage.places) return null;

  const r = routes ?? String(usage.routes.cap_day);
  const p = places ?? String(usage.places.cap_day);
  const changed = Number(r) !== usage.routes.cap_day || Number(p) !== usage.places.cap_day;
  const canSave = !saving && valid(r) && valid(p) && changed;

  const onSave = async () => {
    if (await save(Number(r), Number(p))) {
      setRoutes(null);
      setPlaces(null);
    }
  };

  return (
    <section className="slab slab-sm relative flex flex-col gap-4 p-4">
      <h3 className="label text-2xl text-phosphor">Google usage</h3>
      <UsageRow label="Routes (commute)" u={usage.routes} />
      <UsageRow label="Places (type-ahead)" u={usage.places} />
      {usage.note && <p className="text-sm text-dim">{usage.note}</p>}
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm text-dim">
          Routes per day
          <input
            type="number"
            min={0}
            max={MAX}
            step={1}
            className="w-28 border-2 border-seam bg-ink px-2 py-1 text-phosphor"
            value={r}
            onChange={(e) => setRoutes(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-dim">
          Type-ahead per day
          <input
            type="number"
            min={0}
            max={MAX}
            step={1}
            className="w-28 border-2 border-seam bg-ink px-2 py-1 text-phosphor"
            value={p}
            onChange={(e) => setPlaces(e.target.value)}
          />
        </label>
        <button type="button" className={BUTTON} disabled={!canSave} onClick={onSave}>
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
      <p className="text-sm text-dim">0 turns that Google call off.</p>
      {saveError && (
        <p role="alert" className="text-sm text-rec">
          {saveError}
        </p>
      )}
    </section>
  );
}
