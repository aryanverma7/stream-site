"use client";

import { useState } from "react";
import { useGoogleUsage, type GoogleApiUsage } from "@/lib/useGoogleUsage";

const BUTTON =
  "menu-pop label border-2 border-phosphor bg-ink px-3 py-1.5 text-xs text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";
const INPUT = "w-28 border-2 border-seam bg-ink px-2 py-1 text-phosphor";
const MAX = 100000;
const LIMIT_MAX = 10000000;
const DEFAULT_NOTE = "Estimates from this server's counts, not Google's billing.";
const REASONS: Record<string, string> = {
  stopped: "stopped by you",
  daily: "daily limit reached",
  monthly: "monthly spend limit reached",
};

/** Whole rupees, Indian grouping (₹1,23,456); "—" when the backend sent no number. */
export function inr(n: unknown): string {
  return typeof n === "number" && Number.isFinite(n) ? `₹${Math.round(n).toLocaleString("en-IN")}` : "—";
}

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

function valid(v: string, max: number): boolean {
  return /^\d+$/.test(v) && Number(v) <= max;
}

/** The hub's billed Google requests (Routes for commute, Places for type-ahead): spend, limits and a stop switch. */
export function GoogleUsageCard({ refreshKey }: { refreshKey?: unknown }) {
  const { usage, unavailable, saving, saveError, save } = useGoogleUsage(refreshKey);
  // null = untouched: show the backend's value, so a refresh or a save shows the current setting.
  const [routes, setRoutes] = useState<string | null>(null);
  const [places, setPlaces] = useState<string | null>(null);
  const [limit, setLimit] = useState<string | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);

  if (unavailable) return <p className="text-sm text-dim">Google usage is not available on this backend.</p>;
  if (!usage?.routes || !usage.places) return null;

  const spend = usage.spend ?? {};
  const savedLimit = typeof spend.month_limit_inr === "number" ? spend.month_limit_inr : 0;
  const savedOn = usage.enabled !== false;
  const r = routes ?? String(usage.routes.cap_day);
  const p = places ?? String(usage.places.cap_day);
  const l = limit ?? String(savedLimit);
  const on = enabled ?? savedOn;
  const changed =
    Number(r) !== usage.routes.cap_day || Number(p) !== usage.places.cap_day || Number(l) !== savedLimit || on !== savedOn;
  const canSave = !saving && valid(r, MAX) && valid(p, MAX) && valid(l, LIMIT_MAX) && changed;
  const note = typeof usage.note === "string" && usage.note ? usage.note : DEFAULT_NOTE;
  const banners = (
    [
      ["Routes (commute)", usage.blocked?.routes],
      ["Places (type-ahead)", usage.blocked?.places],
    ] as const
  ).filter(([, why]) => why);

  const onSave = async () => {
    if (await save({ routes_per_day: Number(r), places_per_day: Number(p), enabled: on, month_limit_inr: Number(l) })) {
      setRoutes(null);
      setPlaces(null);
      setLimit(null);
      setEnabled(null);
    }
  };

  return (
    <section className="slab slab-sm relative flex flex-col gap-4 p-4">
      <h3 className="label text-2xl text-phosphor">Google usage</h3>
      {banners.map(([label, why]) => (
        <p key={label} role="status" className="border-2 border-rec px-3 py-2 text-sm text-rec">
          {label} paused: {(typeof why === "string" && REASONS[why]) || "refused by the backend"}.
        </p>
      ))}
      <div className="flex flex-wrap gap-6">
        <div>
          <p className="text-sm text-dim">Spent today</p>
          <p className="text-3xl tabular-nums text-phosphor">{inr(spend.today_inr)}</p>
        </div>
        <div>
          <p className="text-sm text-dim">Spent this month</p>
          <p className="text-3xl tabular-nums text-phosphor">{inr(spend.month_inr)}</p>
        </div>
      </div>
      <p className="text-sm text-dim">
        This month: Routes {inr(spend.routes_month_inr)} · Places {inr(spend.places_month_inr)}
      </p>
      <p className="text-sm text-dim">{note}</p>
      <UsageRow label="Routes (commute)" u={usage.routes} />
      <UsageRow label="Places (type-ahead)" u={usage.places} />
      <div className="flex flex-wrap items-end gap-3">
        <button type="button" role="switch" aria-checked={on} className={BUTTON} onClick={() => setEnabled(!on)}>
          {on ? "Stop Google" : "Resume Google"}
        </button>
        <label className="flex flex-col gap-1 text-sm text-dim">
          Routes per day
          <input type="number" min={0} max={MAX} step={1} className={INPUT} value={r} onChange={(e) => setRoutes(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm text-dim">
          Type-ahead per day
          <input type="number" min={0} max={MAX} step={1} className={INPUT} value={p} onChange={(e) => setPlaces(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm text-dim">
          Monthly limit (₹)
          <input type="number" min={0} max={LIMIT_MAX} step={1} className={INPUT} value={l} onChange={(e) => setLimit(e.target.value)} />
        </label>
        <button type="button" className={BUTTON} disabled={!canSave} onClick={onSave}>
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
      <p className="text-sm text-dim">
        A daily limit of 0 turns that Google call off; a monthly limit of 0 means none.
      </p>
      {saveError && (
        <p role="alert" className="text-sm text-rec">
          {saveError}
        </p>
      )}
    </section>
  );
}
