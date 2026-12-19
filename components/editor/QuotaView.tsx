"use client";

import { useBusy } from "@/lib/useBusy";
import { BusyButton } from "@/components/BusyButton";
import { WidgetLoader } from "@/components/WidgetLoader";
import { useState } from "react";
import { routeHash } from "@/lib/useHashRoute";
import { KIND_LABEL } from "@/lib/useProject";
import {
  addDays,
  dayLabel,
  daysLeft,
  itemLabel,
  today,
  useGames,
  useQuota,
  weekLabel,
  type NewFormat,
  type Quota,
  type QuotaFormat,
  type QuotaItem,
  type QuotaWeek,
} from "@/lib/useQuota";
import { useAsk } from "./AskDialog";
import { QuotaCalendar } from "./QuotaCalendar";

const btn = "menu-pop label border-2 border-phosphor bg-ink px-3 py-1.5 text-xs text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";
const field = "border-2 border-seam bg-ink px-2 py-1 text-sm focus:border-phosphor focus:outline-none";

const STATUS: Record<QuotaWeek["status"], [string, string]> = {
  met: ["Met", "bg-signal text-ink"],
  missed: ["Missed", "bg-rec text-ink"],
  excused: ["Excused", "bg-bezel-2 text-dim"],
  in_progress: ["This week", "bg-phosphor text-ink"],
};

export function StatusChip({ status }: { status: QuotaWeek["status"] }) {
  const [label, tone] = STATUS[status];
  return <span className={`label inline-block px-2 py-0.5 text-xs ${tone}`}>{label}</span>;
}

const NAMES = { videos: ["video", "videos"], reels: ["reel or clip", "reels & clips"] } as const;

/** "1 video, 3 reels & clips" short, or "+1 reel" extra; "" when exactly on target. */
export function gap(w: QuotaWeek): string {
  const part = (n: number, k: "videos" | "reels") => `${n} ${NAMES[k][n === 1 ? 0 : 1]}`;
  const short = (["videos", "reels"] as const).filter((k) => w.short[k]).map((k) => part(w.short[k], k));
  if (short.length) return `${short.join(", ")} short`;
  const extra = (["videos", "reels"] as const)
    .filter((k) => w.done[k] > w.target[k])
    .map((k) => `+${part(w.done[k] - w.target[k], k)}`);
  return extra.join(", ");
}

function Meter({ label, done, target }: { label: string; done: number; target: number }) {
  const pct = target ? Math.min(100, (done / target) * 100) : 100;
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="label text-sm">{label}</span>
        <span className="osd text-2xl">
          {done}
          <span className="text-dim">/{target}</span>
        </span>
      </div>
      <div className="h-2 border border-seam bg-bezel-2" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={target} aria-valuenow={done}>
        <div className={`h-full ${done >= target ? "bg-signal" : "bg-field"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** "6 GTA clips & reels, 4 Deadlock clips & reels to go" for the format applying now (the week's last segment). */
export function itemsLeft(w: QuotaWeek): string {
  const seg = w.segments?.at(-1);
  if (!seg) return "";
  const left = seg.items.filter((i) => i.done < i.target).map((i) => itemLabel(i, i.target - i.done));
  return left.length ? `${left.join(", ")} to go` : "";
}

/** This week at a glance: meters per item of the applying format (or the old two), days left, and the status. */
export function QuotaWeekCard({ week, endsAt, link = false }: { week: QuotaWeek; endsAt: number; link?: boolean }) {
  const seg = week.segments?.at(-1);
  const left = itemsLeft(week);
  return (
    <div className="slab relative space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="label text-sm text-dim">This week · {weekLabel(week.week)}</h3>
        <StatusChip status={week.status} />
        {week.status === "in_progress" && <span className="text-sm text-dim">{daysLeft(endsAt)} days left</span>}
        {link && (
          <a href={routeHash({ view: "quota" })} className="ml-auto text-sm text-dim hover:text-phosphor hover:underline">
            Quota →
          </a>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {seg ? (
          seg.items.map((i, n) => <Meter key={n} label={itemLabel(i, i.count).replace(/^\d+ /, "")} done={i.done} target={i.target} />)
        ) : (
          <>
            <Meter label="Videos" done={week.done.videos} target={week.target.videos} />
            <Meter label="Reels & clips" done={week.done.reels} target={week.target.reels} />
          </>
        )}
      </div>
      {week.status === "in_progress" && left && <p className="text-sm text-dim">{left}</p>}
    </div>
  );
}

const DEFAULT_MINUTES = { short: 1, video: 10 } as const;
const newItem = (kind: QuotaItem["kind"] = "short"): QuotaItem => ({ kind, game: null, count: kind === "short" ? 14 : 2, minutes: DEFAULT_MINUTES[kind] });
const cleanItems = (items: QuotaItem[]) => items.map((i) => ({ ...i, game: i.game?.trim() || null }));
const minutesOf = (items: QuotaItem[]) => Math.round(items.reduce((s, i) => s + i.count * i.minutes, 0) * 10) / 10;

/** Item rows shared by the new-format and default forms; games come from the page's one datalist. */
function ItemRows({ items, onChange }: { items: QuotaItem[]; onChange: (items: QuotaItem[]) => void }) {
  const set = (n: number, patch: Partial<QuotaItem>) => onChange(items.map((it, i) => (i === n ? { ...it, ...patch } : it)));
  return (
    <div className="space-y-2">
      {items.map((it, n) => (
        <div key={n} className="flex flex-wrap items-end gap-2">
          <label className="space-y-1 text-xs text-dim">
            <span className="label block">Kind</span>
            <select
              value={it.kind}
              onChange={(e) => {
                const kind = e.target.value as QuotaItem["kind"];
                set(n, { kind, minutes: DEFAULT_MINUTES[kind] });
              }}
              className={field}
            >
              <option value="short">Clips & reels</option>
              <option value="video">Videos</option>
            </select>
          </label>
          <label className="space-y-1 text-xs text-dim">
            <span className="label block">Game</span>
            <input list="quota-games" maxLength={40} placeholder="any game" value={it.game ?? ""} onChange={(e) => set(n, { game: e.target.value.trim() ? e.target.value : null })} className={`${field} w-36`} />
          </label>
          <label className="space-y-1 text-xs text-dim">
            <span className="label block">Count</span>
            <input type="number" required min={0} max={100} step={1} value={it.count} onChange={(e) => set(n, { count: Number(e.target.value) })} className={`${field} w-20`} />
          </label>
          <label className="space-y-1 text-xs text-dim">
            <span className="label block">Minutes each</span>
            <input type="number" required min={0.1} max={120} step={0.1} value={it.minutes} onChange={(e) => set(n, { minutes: Number(e.target.value) })} className={`${field} w-20`} />
          </label>
          {items.length > 1 && (
            <button type="button" className={btn} onClick={() => onChange(items.filter((_, i) => i !== n))}>
              Remove
            </button>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        {items.length < 8 && (
          <button type="button" className={btn} onClick={() => onChange([...items, newItem()])}>
            Add item
          </button>
        )}
        <span className="text-sm text-dim">about {minutesOf(items)} minutes a week</span>
      </div>
    </div>
  );
}

type Period = "1w" | "2w" | "date" | "open";
const PERIODS: [Period, string][] = [
  ["1w", "1 week"],
  ["2w", "2 weeks"],
  ["date", "Until a date"],
  ["open", "Until I stop it"],
];

/** The end_date a period choice means (inclusive; null = until stopped). */
export function endDate(period: Period, start: string, until: string): string | null {
  return period === "1w" ? addDays(start, 6) : period === "2w" ? addDays(start, 13) : period === "date" ? until : null;
}

type Run = (f: () => Promise<void>, ok: string) => Promise<boolean>;

function NewFormatForm({ run, onCreate }: { run: Run; onCreate: (f: NewFormat) => Promise<void> }) {
  const now = today();
  const [name, setName] = useState("");
  const [items, setItems] = useState<QuotaItem[]>([newItem()]);
  const [period, setPeriod] = useState<Period>("1w");
  const [start, setStart] = useState(now);
  const [until, setUntil] = useState(addDays(now, 6));
  const [busy, once] = useBusy();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void once(async () => {
          const ok = await run(() => onCreate({ name: name.trim(), items: cleanItems(items), start_date: start, end_date: endDate(period, start, until) }), "Format saved.");
          if (ok) {
            setName("");
            setItems([newItem()]);
          }
        });
      }}
    >
      <h4 className="label text-sm">New format</h4>
      <label className="block space-y-1 text-xs text-dim">
        <span className="label block">Name</span>
        <input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={`${field} w-64`} />
      </label>
      <ItemRows items={items} onChange={setItems} />
      <div className="flex flex-wrap items-end gap-2">
        {PERIODS.map(([p, label]) => (
          <button key={p} type="button" aria-pressed={period === p} className={`${btn} ${period === p ? "bg-phosphor! text-ink!" : ""}`} onClick={() => setPeriod(p)}>
            {label}
          </button>
        ))}
        {period === "date" && (
          <label className="space-y-1 text-xs text-dim">
            <span className="label block">Last day</span>
            <input type="date" required min={start} value={until} onChange={(e) => setUntil(e.target.value)} className={field} />
          </label>
        )}
        <label className="space-y-1 text-xs text-dim">
          <span className="label block">Starts</span>
          <input type="date" required min={now} value={start} onChange={(e) => setStart(e.target.value)} className={field} />
        </label>
      </div>
      <button type="submit" aria-busy={busy} aria-disabled={busy || undefined} className={btn}>
        Save format
      </button>
    </form>
  );
}

function DefaultForm({ initial, run, onSave }: { initial: { name: string; items: QuotaItem[] }; run: Run; onSave: (d: { name: string; items: QuotaItem[] }) => Promise<void> }) {
  const [name, setName] = useState(initial.name);
  const [items, setItems] = useState(initial.items);
  const [busy, once] = useBusy();
  return (
    <details>
      <summary className="label cursor-pointer text-sm">Default format</summary>
      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void once(() => run(() => onSave({ name: name.trim(), items: cleanItems(items) }), "Default saved."));
        }}
      >
        <p className="text-sm text-dim">Applies whenever no other format does.</p>
        <label className="block space-y-1 text-xs text-dim">
          <span className="label block">Name</span>
          <input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={`${field} w-64`} />
        </label>
        <ItemRows items={items} onChange={setItems} />
        <button type="submit" aria-busy={busy} aria-disabled={busy || undefined} className={btn}>
          Save default
        </button>
      </form>
    </details>
  );
}

const itemsText = (items: QuotaItem[]) => items.map((i) => itemLabel(i, i.count)).join(", ");
const periodText = (f: QuotaFormat) => `${dayLabel(f.start_date)} ${f.end_date ? `until ${dayLabel(f.end_date)}` : "until you stop it"}`;

/** The streamer's formats: what applies now (with Stop), upcoming, past, a new one, and the default. */
function Formats({ quota, games, createFormat, stopFormat, deleteFormat, setDefault }: {
  quota: Quota & { formats: QuotaFormat[] };
  games: string[];
  createFormat: (f: NewFormat) => Promise<void>;
  stopFormat: (id: number, date: string) => Promise<void>;
  deleteFormat: (id: number) => Promise<void>;
  setDefault: (d: { name: string; items: QuotaItem[] }) => Promise<void>;
}) {
  const now = today();
  const [stopOn, setStopOn] = useState(now);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run: Run = async (f, ok) => {
    setMsg(null);
    try {
      await f();
      setMsg({ ok: true, text: ok });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
      return false;
    }
  };
  const active = quota.formats.find((f) => f.active);
  const upcoming = quota.formats.filter((f) => f.start_date > now);
  const past = quota.formats.filter((f) => !f.active && f.start_date <= now);
  const def = quota.default ?? { name: "Default", items: [] };

  return (
    <section className="slab relative space-y-4 p-4" aria-label="Formats">
      <h3 className="label text-sm">Formats</h3>
      <datalist id="quota-games">
        {games.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
      <div className="space-y-2">
        <p>
          <span className="label text-xs text-dim">Current: </span>
          <span className="font-bold">{active?.name ?? def.name}</span> · {itemsText(active?.items ?? def.items)} ·{" "}
          {active ? (active.end_date ? `until ${dayLabel(active.end_date)}` : "until you stop it") : "the default"}
        </p>
        {active && (
          <div className="flex flex-wrap items-end gap-2">
            <BusyButton className={btn} onClick={() => run(() => stopFormat(active.id, now), "Stopped. Today is back on the default.")}>
              Stop today
            </BusyButton>
            <label className="space-y-1 text-xs text-dim">
              <span className="label block">Stop on</span>
              <input type="date" min={now} value={stopOn} onChange={(e) => setStopOn(e.target.value)} className={field} />
            </label>
            <BusyButton className={btn} onClick={() => run(() => stopFormat(active.id, stopOn), `Stops on ${dayLabel(stopOn)}.`)}>
              Stop
            </BusyButton>
          </div>
        )}
      </div>
      {upcoming.length > 0 && (
        <ul className="space-y-1">
          {upcoming.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="label text-xs text-dim">Upcoming</span>
              <span className="font-bold">{f.name}</span>
              <span className="text-dim">
                {itemsText(f.items)} · {periodText(f)}
              </span>
              <BusyButton className={btn} onClick={() => run(() => deleteFormat(f.id), "Deleted.")}>
                Delete
              </BusyButton>
            </li>
          ))}
        </ul>
      )}
      {past.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-dim">{past.length} past</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {past.map((f) => (
              <li key={f.id}>
                <span className="font-bold">{f.name}</span> <span className="text-dim">{itemsText(f.items)} · {periodText(f)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-signal" : "text-rec"}`}>
          {msg.text}
        </p>
      )}
      <NewFormatForm run={run} onCreate={createFormat} />
      <DefaultForm key={JSON.stringify(def)} initial={def} run={run} onSave={setDefault} />
    </section>
  );
}

/** The streamer's start-week setting; works with or without formats. */
function StartWeek({ start, onSave }: { start: string; onSave: (w: string) => Promise<void> }) {
  const [week, setWeek] = useState(start);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="space-y-1 text-xs text-dim">
        <span className="label block">Tracking starts (a Monday)</span>
        <input type="date" value={week} onChange={(e) => setWeek(e.target.value)} className={field} />
      </label>
      <BusyButton
        className={btn}
        onClick={() =>
          onSave(week).then(
            () => setMsg({ ok: true, text: "Start week saved." }),
            (e: Error) => setMsg({ ok: false, text: e.message }),
          )
        }
      >
        Save start
      </BusyButton>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-signal" : "text-rec"}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

/** Home's quota card. Says nothing when the quota can't be read (an older backend has none). */
export function QuotaCard() {
  const { quota, error } = useQuota();
  if (!quota && !error) return <WidgetLoader label="Loading the quota" />;
  if (!quota?.weeks.length) return null;
  return <QuotaWeekCard week={quota.weeks[0]} endsAt={quota.week_ends_at} link />;
}

/** Every week from the start: target vs delivered, Met / Missed / Excused, and what counted. */
export function QuotaView({ role }: { role: "admin" | "editor" }) {
  const { quota, error, setStart, setExcused, createFormat, stopFormat, deleteFormat, setDefault } = useQuota();
  const games = useGames();
  const ask = useAsk();
  const [actionError, setActionError] = useState<string | null>(null);
  const isAdmin = role === "admin";
  const past = quota?.weeks.filter((w) => w.status !== "in_progress") ?? [];
  const missed = past.filter((w) => w.status === "missed").length;

  async function excuse(w: QuotaWeek) {
    setActionError(null);
    try {
      if (w.excused) {
        await setExcused(w.week, false);
        return;
      }
      const note = await ask.prompt({ title: `Excuse ${weekLabel(w.week)}?`, label: "Reason (optional)", confirmLabel: "Excuse week" });
      if (note !== null) await setExcused(w.week, true, note);
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  return (
    <section className="space-y-6">
      <h2 tabIndex={-1} className="stencil tilt slam text-4xl">
        Quota
      </h2>
      {(error || actionError) && (
        <p role="alert" className="text-rec">
          {error || actionError}
        </p>
      )}
      {!quota && !error && <WidgetLoader label="Loading the quota" />}
      {quota && (
        <>
          {quota.weeks[0] && <QuotaWeekCard week={quota.weeks[0]} endsAt={quota.week_ends_at} />}
          <p className="text-sm text-dim">
            {!quota.formats && `${quota.targets.videos} videos and ${quota.targets.reels} reels & clips a week. `}A video, clip or reel counts in the week its
            Final version was uploaded.
            {past.length > 0 && ` ${missed} of ${past.length} past week${past.length === 1 ? "" : "s"} missed.`}
          </p>
          {isAdmin && <StartWeek key={quota.start_week} start={quota.start_week} onSave={setStart} />}
          {isAdmin && quota.formats && (
            <Formats
              quota={quota as Quota & { formats: QuotaFormat[] }}
              games={games}
              createFormat={createFormat}
              stopFormat={stopFormat}
              deleteFormat={deleteFormat}
              setDefault={setDefault}
            />
          )}

          <QuotaCalendar weeks={quota.weeks} startWeek={quota.start_week} />
          {/* Below 640px each week stacks (dates + status, then counts) so nothing scrolls sideways. */}
          <div className="sm:overflow-x-auto">
            <table className="block w-full text-left text-sm sm:table sm:min-w-[34rem]">
              <thead className="label hidden text-xs text-dim sm:table-header-group">
                <tr>
                  <th className="px-2 py-2">Week</th>
                  <th className="px-2 py-2">Videos</th>
                  <th className="px-2 py-2">Reels & clips</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Difference</th>
                </tr>
              </thead>
              {quota.weeks.map((w) => (
                <tbody key={w.week} className="block border-t-2 border-seam sm:table-row-group">
                  <tr className="grid grid-cols-2 items-center sm:table-row">
                    <td className="order-1 px-2 py-2 font-bold">
                      {weekLabel(w.week)}
                      {!!w.leave_days && (
                        <span className="block text-xs font-normal text-dim">
                          {w.leave_days} leave day{w.leave_days === 1 ? "" : "s"}
                        </span>
                      )}
                    </td>
                    <td className="order-3 px-2 py-1 osd text-lg sm:py-2">
                      <span className="label mr-1 text-xs text-dim sm:hidden">Videos</span>
                      {w.done.videos}/{w.target.videos}
                    </td>
                    <td className="order-3 px-2 py-1 osd text-lg sm:py-2">
                      <span className="label mr-1 text-xs text-dim sm:hidden">Reels & clips</span>
                      {w.done.reels}/{w.target.reels}
                    </td>
                    <td className="order-2 justify-self-end px-2 py-2">
                      <StatusChip status={w.status} />
                    </td>
                    <td className={`order-3 col-span-2 px-2 py-1 sm:py-2 ${w.status === "missed" ? "text-rec" : "text-dim"}`}>
                      {w.status === "excused" && w.note ? w.note : gap(w)}
                    </td>
                  </tr>
                  <tr className="block sm:table-row">
                    <td colSpan={5} className="block px-2 pb-3 sm:table-cell">
                      {w.segments?.map((s, n) => (
                        <p key={n} className="text-xs">
                          {w.segments!.length > 1 && <span className="text-dim">{s.name} ({s.days} days): </span>}
                          {s.items.map((i) => `${i.done} / ${itemLabel(i, i.target)}`).join(", ")}
                        </p>
                      ))}
                      {(w.segments?.length ?? 0) > 1 && (
                        <p className="text-xs text-dim">
                          Mixed week: {w.done_minutes} of about {w.target_minutes} minutes
                        </p>
                      )}
                      <details>
                        <summary className="cursor-pointer text-xs text-dim">
                          {w.edits.length} delivered
                        </summary>
                        <ul className="mt-2 grid gap-1">
                          {w.edits.map((t) => (
                            <li key={t.id} className="flex flex-wrap gap-2">
                              <span className="label text-xs text-dim">{KIND_LABEL[t.kind]}</span>
                              <a href={routeHash({ view: "edit", projectId: t.project_id, editId: t.id })} className="hover:underline">
                                {t.name}
                              </a>
                              <span className="text-dim">
                                {t.project_name} · uploaded {new Date(t.final_upload_at * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                              </span>
                            </li>
                          ))}
                        </ul>
                        {isAdmin && w.status !== "met" && (
                          <BusyButton className={`${btn} mt-2`} onClick={() => excuse(w)}>
                            {w.excused ? "Un-excuse week" : "Excuse week"}
                          </BusyButton>
                        )}
                      </details>
                    </td>
                  </tr>
                </tbody>
              ))}
            </table>
          </div>
        </>
      )}
      {ask.dialog}
    </section>
  );
}
