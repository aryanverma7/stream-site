"use client";

import { GoogleUsageCard } from "./GoogleUsageCard";
import type { ScraperAlert, ScraperHealthState, ScraperSource, When } from "@/lib/useScraperHealth";

const BUTTON =
  "menu-pop label border-2 border-phosphor bg-ink px-3 py-1.5 text-xs text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";

function toDate(v: When | undefined): Date | null {
  if (v === null || v === undefined || v === "") return null;
  const d = typeof v === "number" ? new Date(v * 1000) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmt(v: When | undefined): string {
  const d = toDate(v);
  return d ? d.toLocaleString([], { hour12: false, month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "never";
}

function lastAlert(v: ScraperSource["last_alert"]): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "object") return `${v.kind ?? "alert"} · ${fmt(v.at)}`;
  return fmt(v);
}

function SourceRow({ s, at, busy, act }: { s: ScraperSource; at: number; busy: boolean; act: ScraperHealthState["act"] }) {
  const wait = s.wait_seconds ?? 0;
  const alert = lastAlert(s.last_alert);
  return (
    <li className={`slab slab-sm relative p-4 ${wait > 0 ? "slab-warn" : "slab-ok"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="label text-lg text-phosphor">{s.name}</p>
        <p className={`label text-sm ${wait > 0 ? "text-amber" : "text-signal"}`}>
          {wait > 0 ? `Waiting ${Math.ceil(wait / 60)}m` : "OK"}
        </p>
      </div>
      {wait > 0 && (
        <p className="text-sm text-dim">
          Resets {fmt(at + wait)}
          {s.blocked_n ? ` · refused ${s.blocked_n}x` : ""}
        </p>
      )}
      <p className="text-sm text-dim">Last OK: {fmt(s.last_ok)}</p>
      {alert && <p className="text-sm text-dim">Last alert: {alert}</p>}
      {wait > 0 && (
        <button
          type="button"
          className={`${BUTTON} mt-3`}
          disabled={busy}
          onClick={() => act(`sources/${encodeURIComponent(s.name)}/clear-wait`)}
        >
          Try again now
        </button>
      )}
    </li>
  );
}

function AlertRow({ a }: { a: ScraperAlert }) {
  return (
    <li className={`grid gap-1 border-b border-seam py-2 text-sm sm:grid-cols-[9rem_8rem_11rem_1fr] sm:gap-x-3 ${a.acked ? "text-dim" : "text-phosphor"}`}>
      <span className="tabular-nums">{fmt(a.at)}</span>
      <span className="label">{a.source ?? "?"}</span>
      <span className="text-amber">{a.kind ?? "?"}</span>
      <span className="break-words">{a.message ?? ""}</span>
    </li>
  );
}

/** The flat finder's scrapers: per-source backoff, and the alerts they raised. */
export function ScraperHealthPanel({ state }: { state: ScraperHealthState }) {
  const { health, loading, error, actionError, tooOld, busy, act } = state;

  if (tooOld) return <p className="text-dim">The backend is too old for scraper health. Update it to see this tab.</p>;
  if (loading && !health) return <p className="text-dim">Loading scraper health...</p>;
  if (!health) return <p className="text-rec">Could not load scraper health.</p>;

  const sources = health.sources ?? [];
  const alerts = health.alerts ?? [];
  return (
    <div className="flex flex-col gap-8">
      <section>
        <h2 className="stencil tilt mb-4 text-4xl text-phosphor">Scraper health</h2>
        {actionError && (
          <p role="alert" className="mb-3 text-sm text-rec">
            {actionError}
          </p>
        )}
        {error && <p className="mb-3 text-sm text-rec">Last update failed; showing the previous answer.</p>}
        {health.browser && (
          <p className="mb-3 text-sm text-dim">
            Browser fetcher:{" "}
            {health.browser.mode === "off"
              ? "off (99acres and Housing.com need it; see scripts/install_browser.sh)"
              : health.browser.installed
                ? `${health.browser.mode}, installed`
                : `${health.browser.mode} is set but not installed on the hub (run scripts/install_browser.sh there)`}
          </p>
        )}
        {sources.length === 0 ? (
          <p className="text-dim">No sources reported.</p>
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {sources.map((s) => (
              <SourceRow key={s.name} s={s} at={health.fetched_at ?? 0} busy={busy} act={act} />
            ))}
          </ul>
        )}
      </section>
      <GoogleUsageCard refreshKey={health.fetched_at} />
      <section>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h3 className="label text-2xl text-phosphor">Alerts</h3>
          <span className="text-sm text-dim">{health.unacked ?? 0} new</span>
          <button type="button" className={BUTTON} disabled={busy || !health.unacked} onClick={() => act("alerts/ack", "POST", { all: true })}>
            Acknowledge all
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={busy || alerts.length === 0}
            onClick={() => window.confirm("Clear every scraper alert?") && act("alerts", "DELETE")}
          >
            Clear
          </button>
        </div>
        {alerts.length === 0 ? (
          <p className="text-dim">No alerts.</p>
        ) : (
          <ul>
            {alerts.map((a) => (
              <AlertRow key={a.id} a={a} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
