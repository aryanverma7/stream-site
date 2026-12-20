"use client";

import { BusyButton } from "@/components/BusyButton";
import { WidgetLoader } from "@/components/WidgetLoader";
import { useCallback, useEffect, useRef, useState } from "react";
import { dropToken, withToken } from "@/lib/googleToken";
import { routeHash } from "@/lib/useHashRoute";
import { formatTime } from "@/lib/timecode";
import {
  mergeIntervals,
  parseTags,
  playedStep,
  refApi,
  REF_MAX_BYTES,
  FOLDER_MAX,
  TYPE_LENGTH,
  useRefs,
  watchText,
  youtubeId,
  type Ref,
  type RefFilter,
} from "@/lib/useRefs";
import { useAsk } from "./AskDialog";
import { VideoFileField } from "./UploadDrop";

const btn =
  "menu-pop label border-2 border-phosphor bg-ink px-3 py-1.5 text-xs text-phosphor hover:bg-phosphor hover:text-ink disabled:opacity-40";
const field =
  "w-full border border-seam bg-ink px-3 py-2 text-sm text-phosphor";
const FLUSH_MS = 10_000;
export const WATCH_FIRST = "Watch the whole reel first";

type Role = "admin" | "editor";

/** Calls `flush` every FLUSH_MS, when the tab is hidden and when the player closes, so little is lost. */
function useFlush(flush: () => void) {
  const fn = useRef(flush);
  useEffect(() => {
    fn.current = flush;
  });
  useEffect(() => {
    const t = setInterval(() => fn.current(), FLUSH_MS);
    const onHide = () => document.visibilityState === "hidden" && fn.current();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onHide);
      fn.current();
    };
  }, []);
}

/** Collects played intervals and reports them; shared by the YouTube and file players. */
function usePlayed(r: Ref, onChange: (r: Ref) => void) {
  const pending = useRef<[number, number][]>([]);
  const prev = useRef<number | null>(null);
  const duration = useRef<number | undefined>(undefined);
  useFlush(() => {
    const played = mergeIntervals(pending.current);
    if (
      !played.length &&
      !(duration.current && duration.current > (r.duration_s ?? 0))
    )
      return;
    pending.current = [];
    refApi.progress(r.id, played, duration.current).then(onChange, () => {
      pending.current.push(...played); // tried again with the next report
    });
  });
  /** A sample of the playhead while playing; `null` when paused, seeking or hidden. Stable: it only touches refs. */
  const sample = useCallback((t: number | null, d?: number) => {
    if (d && Number.isFinite(d)) duration.current = d;
    const visible =
      typeof document === "undefined" || document.visibilityState === "visible";
    if (t === null || !visible) {
      prev.current = null;
      return;
    }
    const step = playedStep(prev.current, t);
    if (step) pending.current.push(step);
    prev.current = t;
  }, []);
  return sample;
}

type YTPlayer = {
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
};
declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement, o: object) => YTPlayer };
    onYouTubeIframeAPIReady?: () => void;
  }
}
let ytLoading: Promise<void> | null = null;
function loadYouTube(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  ytLoading ??= new Promise<void>((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve();
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => {
      ytLoading = null;
      reject(new Error("YouTube's player did not load"));
    };
    document.head.appendChild(s);
  });
  return ytLoading;
}

function YouTubePlayer({
  r,
  onChange,
}: {
  r: Ref;
  onChange: (r: Ref) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const sample = usePlayed(r, onChange);

  useEffect(() => {
    let player: YTPlayer | null = null;
    let t: ReturnType<typeof setInterval> | undefined;
    let gone = false;
    loadYouTube()
      .then(() => {
        if (gone || !box.current || !window.YT) return;
        const el = document.createElement("div");
        box.current.appendChild(el);
        player = new window.YT.Player(el, {
          videoId: youtubeId(r.url!),
          host: "https://www.youtube-nocookie.com",
          width: "100%",
          height: "100%",
          playerVars: { playsinline: 1, rel: 0 },
        });
        t = setInterval(() => {
          const p = player;
          if (!p?.getPlayerState) return;
          sample(
            p.getPlayerState() === 1 ? p.getCurrentTime() : null,
            p.getDuration(),
          );
        }, 1000);
      })
      .catch((e: Error) => setError(e.message));
    return () => {
      gone = true;
      clearInterval(t);
      player?.destroy?.();
    };
  }, [r.url, sample]);

  if (error)
    return (
      <p role="alert" className="text-rec">
        {error}
      </p>
    );
  return <div ref={box} className="aspect-[9/16] w-full max-w-sm bg-ink" />;
}

function FilePlayer({ r, onChange }: { r: Ref; onChange: (r: Ref) => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sample = usePlayed(r, onChange);

  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    // ponytail: the whole file into memory (a reel is a few MB, at most 500). Stream through the media worker if they grow.
    refApi
      .mediaLink(r.id)
      .then((l) => withToken(l))
      .then(async (l) => {
        const res = await fetch(l.url, {
          headers: { Authorization: `Bearer ${l.access_token}` },
        });
        if (res.status === 401 && l.auth === "own_google")
          dropToken(l.access_token!); // a stale sign-in: ask again
        return res;
      })
      .then((res) => {
        if (!res.ok) throw new Error(`Google refused the file (${res.status})`);
        return res.blob();
      })
      .then((b) => {
        if (gone) return;
        url = URL.createObjectURL(b);
        setSrc(url);
      })
      .catch((e: Error) => !gone && setError(e.message));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [r.id]);

  if (error)
    return (
      <p role="alert" className="text-rec">
        {error}
      </p>
    );
  if (!src)
    return <WidgetLoader label="Loading the reel…" className="text-base" />;
  return (
    <video
      src={src}
      controls
      playsInline
      aria-label={r.title}
      className="max-h-[80vh] w-full max-w-sm bg-ink"
      onTimeUpdate={(e) => {
        const v = e.currentTarget;
        sample(v.paused || v.seeking ? null : v.currentTime, v.duration);
      }}
      onSeeking={() => sample(null)}
      onPause={() => sample(null)}
    />
  );
}

/**
 * Instagram's embed says nothing to the page, so this counts what can be seen
 * from outside it: a click into the player (the window loses focus to the
 * frame) and the seconds it is at least half on screen with the tab visible.
 */
function InstagramPlayer({
  r,
  onChange,
}: {
  r: Ref;
  onChange: (r: Ref) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const pressed = useRef(false);
  const sentPressed = useRef(false);
  const seconds = useRef(0);
  const onScreen = useRef(false);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onBlur = () =>
      setTimeout(() => {
        if (document.activeElement === el) pressed.current = true;
      });
    window.addEventListener("blur", onBlur);
    const io = new IntersectionObserver(
      ([e]) => (onScreen.current = e.intersectionRatio >= 0.5),
      { threshold: [0, 0.5, 1] },
    );
    io.observe(el);
    const t = setInterval(() => {
      if (onScreen.current && document.visibilityState === "visible")
        seconds.current += 1;
    }, 1000);
    return () => {
      window.removeEventListener("blur", onBlur);
      io.disconnect();
      clearInterval(t);
    };
  }, []);

  useFlush(() => {
    const s = seconds.current;
    if (!s && pressed.current === sentPressed.current) return;
    seconds.current = 0;
    const p = pressed.current;
    refApi.view(r.id, p, s).then(
      (x) => {
        sentPressed.current = p;
        onChange(x);
      },
      () => (seconds.current += s),
    );
  });

  return (
    <iframe
      ref={frame}
      src={`${r.url!.replace(/\/?$/, "/")}embed/`}
      title={`${r.title} on Instagram`}
      allow="autoplay; encrypted-media; picture-in-picture"
      className="h-[min(720px,85vh)] w-full max-w-sm border-0 bg-white"
    />
  );
}

function Player({ r, onChange }: { r: Ref; onChange: (r: Ref) => void }) {
  if (r.drive_file_id) return <FilePlayer r={r} onChange={onChange} />;
  if (r.kind === "file" || !r.url)
    return <p className="text-sm text-dim">This upload never finished.</p>;
  if (r.kind === "youtube") return <YouTubePlayer r={r} onChange={onChange} />;
  return <InstagramPlayer r={r} onChange={onChange} />;
}

function RefCard({
  r,
  role,
  open,
  onOpen,
  onChange,
  onGone,
  onMoved,
  onTag,
}: {
  r: Ref;
  role: Role;
  open: boolean;
  onOpen: (open: boolean) => void;
  onChange: (r: Ref) => void;
  onGone: () => void;
  onMoved: () => void;
  onTag: (t: string) => void;
}) {
  const ask = useAsk();
  const [error, setError] = useState<string | null>(null);
  const locked = role !== "admin" && !r.watched_at;
  const archived = r.status === "archived";
  const act = async (f: () => Promise<unknown>) => {
    setError(null);
    try {
      await f();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const [moving, setMoving] = useState(false);
  const [folder, setFolder] = useState("");
  const move = (to: string | null) =>
    act(async () => {
      onChange(await refApi.setFolder(r.id, to));
      setMoving(false);
      onMoved();
    });
  const link = r.kind === "file" ? null : (r.source_url ?? r.url);
  return (
    <li
      className={`slab slab-sm relative space-y-3 px-4 py-3 ${r.watched_at ? "" : "slab-alert"}`}
    >
      {ask.dialog}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="osd min-w-0 break-words text-lg">{r.title}</h3>
        {r.game && <span className="label text-xs text-dim">{r.game}</span>}
        <span className="label text-[10px] text-dim">
          {r.kind === "file"
            ? "Upload"
            : r.kind === "youtube"
              ? "YouTube"
              : "Instagram"}
        </span>
        {r.duration_s ? (
          <span className="text-xs text-dim">{formatTime(r.duration_s)}</span>
        ) : null}
        {r.folder && (
          <span className="label border border-phosphor px-2 py-0.5 text-[10px] text-phosphor">
            <span className="sr-only">Folder: </span>
            {r.folder}
          </span>
        )}
        <span
          className={`ml-auto text-sm font-bold ${r.watched_at ? "text-phosphor" : "text-rec"}`}
        >
          {watchText(r, role)}
        </span>
      </div>
      {r.tags.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Tags">
          {r.tags.map((t) => (
            <li key={t}>
              <button
                type="button"
                onClick={() => onTag(t)}
                className="border border-seam px-2 py-0.5 text-xs text-dim hover:text-phosphor"
                aria-label={`Show reels tagged ${t}`}
              >
                #{t}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => onOpen(!open)}
          className={btn}
        >
          {open ? "Close" : "Watch"}
        </button>
        {link && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-dim underline"
          >
            Open on {r.kind === "youtube" ? "YouTube" : "Instagram"}
          </a>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {locked && (
            <span className="text-xs text-dim" id={`ref-${r.id}-lock`}>
              {WATCH_FIRST}
            </span>
          )}
          <BusyButton
            disabled={locked}
            aria-describedby={locked ? `ref-${r.id}-lock` : undefined}
            onClick={() =>
              act(async () => (await refApi.archive(r.id, !archived), onGone()))
            }
            className={btn}
          >
            {archived ? "Unarchive" : "Archive"}
          </BusyButton>
          <button
            type="button"
            disabled={locked}
            aria-describedby={locked ? `ref-${r.id}-lock` : undefined}
            aria-expanded={moving}
            onClick={() => (setMoving(!moving), setFolder(r.folder ?? ""))}
            className={btn}
          >
            Move to folder
          </button>
          {role === "admin" && (
            <BusyButton
              onClick={() =>
                act(async () => {
                  if (
                    !(await ask.confirm({
                      title: `Delete "${r.title}"?`,
                      message: "It is gone for good, file included.",
                      confirmLabel: "Delete",
                      danger: true,
                    }))
                  )
                    return;
                  await refApi.remove(r.id);
                  onGone();
                })
              }
              className={btn}
            >
              Delete
            </BusyButton>
          )}
        </span>
      </div>
      {moving && !locked && (
        <form
          aria-label={`Move "${r.title}" to a folder`}
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void move(folder.trim());
          }}
        >
          <label className="min-w-[10rem] flex-1 space-y-1 text-xs text-dim">
            <span className="label block">Folder</span>
            <input
              required
              list="ref-folders"
              maxLength={FOLDER_MAX}
              placeholder="New or existing folder"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              className={field}
            />
          </label>
          <button type="submit" disabled={!folder.trim()} className={btn}>
            Save
          </button>
          {r.folder && (
            <button
              type="button"
              onClick={() => void move(null)}
              className={btn}
            >
              Remove from folder
            </button>
          )}
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-rec">
          {error}
        </p>
      )}
      {open && <Player r={r} onChange={onChange} />}
    </li>
  );
}

/** Reads a picked video's length in the browser, so the bar works before anyone plays it. */
function videoLength(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (d?: number) => (
      URL.revokeObjectURL(url),
      resolve(d && Number.isFinite(d) && d > 0 ? d : undefined)
    );
    v.preload = "metadata";
    v.onloadedmetadata = () => done(v.duration);
    v.onerror = () => done();
    setTimeout(() => done(), 5000);
    v.src = url;
  });
}

function AddRef({ games, onAdded }: { games: string[]; onAdded: () => void }) {
  const [mode, setMode] = useState<"link" | "file">("link");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [game, setGame] = useState("");
  const [tags, setTags] = useState("");
  const [length, setLength] = useState("");
  const [needLength, setNeedLength] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lengthBox = useRef<HTMLInputElement>(null);
  const youtube = /youtube\.com|youtu\.be/i.test(url);
  const lengthNeeded = youtube || needLength;

  async function add() {
    setBusy(true);
    setError(null);
    const b = {
      title: title.trim(),
      game: game.trim(),
      tags: parseTags(tags),
      ...(Number(length) > 0 && { duration_s: Number(length) }),
    };
    try {
      if (mode === "link") await refApi.addLink({ ...b, url: url.trim() });
      else {
        if (!file) return;
        if (file.size > REF_MAX_BYTES)
          throw new Error("A video file up to 500 MB");
        const d = await videoLength(file);
        await refApi.upload(
          file,
          { ...b, ...(d && { duration_s: d }) },
          (s, t) => setSent(`${Math.floor((s / t) * 100)}%`),
        );
      }
      setUrl("");
      setFile(null);
      setTitle("");
      setTags("");
      setLength("");
      setNeedLength(false);
      onAdded();
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg);
      if (msg === TYPE_LENGTH) {
        setNeedLength(true);
        setTimeout(() => lengthBox.current?.focus());
      }
    } finally {
      setBusy(false);
      setSent(null);
    }
  }

  return (
    <form
      aria-label="Add a reference reel"
      className="slab slab-sm relative grid gap-3 p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void add();
      }}
    >
      <fieldset className="flex gap-2 sm:col-span-2">
        <legend className="label mb-1 text-xs text-dim">Add by</legend>
        {(["link", "file"] as const).map((m) => (
          <label
            key={m}
            className={`menu-pop label cursor-pointer px-3 py-1.5 text-sm ${mode === m ? "menu-on" : "border-2 border-phosphor"}`}
          >
            <input
              type="radio"
              name="ref-mode"
              value={m}
              checked={mode === m}
              onChange={() => (setMode(m), setLength(""), setNeedLength(false))}
              className="sr-only"
            />
            {m === "link" ? "Instagram or YouTube link" : "Upload a file"}
          </label>
        ))}
      </fieldset>
      {mode === "link" ? (
        <label className="space-y-1 text-xs text-dim sm:col-span-2">
          <span className="label">Link</span>
          <input
            required
            inputMode="url"
            placeholder="instagram.com/reel/… or youtube.com/shorts/…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className={field}
          />
        </label>
      ) : (
        <div className="sm:col-span-2">
          <VideoFileField
            file={file}
            onFile={setFile}
            label="Reel file"
            hint="Up to 500 MB."
          />
        </div>
      )}
      <label className="space-y-1 text-xs text-dim">
        <span className="label">Title</span>
        <input
          required
          maxLength={120}
          placeholder="What to learn from it, e.g. Fast hook, text on beat"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={field}
        />
      </label>
      <label className="space-y-1 text-xs text-dim">
        <span className="label">Game</span>
        <input
          list="ref-games"
          maxLength={40}
          placeholder="No game"
          value={game}
          onChange={(e) => setGame(e.target.value)}
          className={field}
        />
        <datalist id="ref-games">
          {games.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
      </label>
      <div className="space-y-1 text-xs text-dim">
        <label className="block space-y-1">
          <span className="label">Tags</span>
          <input
            placeholder="hook, captions, pacing"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            className={field}
            aria-describedby="ref-tags-help"
          />
        </label>
        <p id="ref-tags-help">Comma separated, up to 10.</p>
      </div>
      {mode === "link" && (
        <div className="space-y-1 text-xs text-dim">
          <label className="block space-y-1">
            <span className="label">Length in seconds</span>
            <input
              ref={lengthBox}
              type="number"
              min={1}
              max={86400}
              step="any"
              required={lengthNeeded}
              value={length}
              onChange={(e) => setLength(e.target.value)}
              className={field}
              aria-describedby="ref-length-help"
            />
          </label>
          <p id="ref-length-help">
            {youtube
              ? "Required for YouTube: the reel's length, from the player."
              : needLength
              ? "The hub could not read it: type it from the reel."
              : "Optional: the hub reads it from Instagram."}
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-rec sm:col-span-2">
          {error}
        </p>
      )}
      <button
        type="submit"
        aria-busy={busy}
        disabled={
          busy ||
          !title.trim() ||
          (mode === "link"
            ? !url.trim() || (lengthNeeded && !(Number(length) > 0))
            : !file)
        }
        className={`${btn} justify-self-start`}
      >
        {busy ? (sent ? `Uploading ${sent}` : "Adding…") : "Add"}
      </button>
    </form>
  );
}

/**
 * Reels the streamer recommends to the editor. Each shows whether the editor
 * has watched it (90% of it, counted by the backend from the editor's own
 * plays); the editor may archive or delete one only after that.
 */
export function RecommendedView({
  role,
  refId,
}: {
  role: Role;
  refId?: number;
}) {
  const [filter, setFilter] = useState<RefFilter>({
    q: "",
    game: "",
    tag: "",
    status: "live",
    folder: "",
  });
  const [typed, setTyped] = useState("");
  const [adding, setAdding] = useState(false);
  const { refs, folders, error, reload, put } = useRefs(filter);
  const shelves = [
    {
      key: "all",
      label: "All",
      on: filter.status === "live" && !filter.folder,
      set: { status: "live" as const, folder: "" },
    },
    ...folders.map((f) => ({
      key: `f-${f.name}`,
      label: `${f.name} (${f.count})`,
      on:
        filter.status === "live" &&
        filter.folder.toLowerCase() === f.name.toLowerCase(),
      set: { status: "live" as const, folder: f.name },
    })),
    {
      key: "archived",
      label: "Archived",
      on: filter.status === "archived",
      set: { status: "archived" as const, folder: "" },
    },
  ];
  const [games, setGames] = useState<string[]>([]);
  const open = refId ?? null;
  const setOpen = (id: number | null) =>
    window.location.replace(
      routeHash(
        id ? { view: "recommended", refId: id } : { view: "recommended" },
      ),
    );

  useEffect(() => {
    const t = setTimeout(
      () =>
        setFilter((f) =>
          f.q === typed.trim() ? f : { ...f, q: typed.trim() },
        ),
      250,
    );
    return () => clearTimeout(t);
  }, [typed]);

  // the game list only ever grows while the page is open, so filtering by one game keeps the others offered
  const seen = refs?.map((r) => r.game).filter((g): g is string => !!g) ?? [];
  if (seen.some((g) => !games.includes(g)))
    setGames([...new Set([...games, ...seen])].sort());

  const unseen = refs?.filter((r) => !r.watched_at).length ?? 0;
  return (
    <section className="space-y-6">
      <h2 tabIndex={-1} className="stencil tilt slam text-4xl">
        Recommended
      </h2>
      <p className="text-sm text-dim">
        {role === "admin"
          ? "Reels for your editor to learn from. Each shows whether they have watched it through."
          : "Reels to learn from. Watch each one through; then you can archive it or move it to a folder."}
        {refs &&
          filter.status === "live" &&
          unseen > 0 &&
          ` ${unseen} not watched yet.`}
      </p>
      {role === "admin" && (
        <div className="space-y-3">
          <button
            type="button"
            aria-expanded={adding}
            onClick={() => setAdding(!adding)}
            className={btn}
          >
            {adding ? "Close" : "Add a reel"}
          </button>
          {adding && <AddRef games={games} onAdded={reload} />}
        </div>
      )}
      <div role="group" aria-label="Folders" className="flex flex-wrap gap-2">
        {shelves.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={s.on}
            onClick={() => setFilter({ ...filter, ...s.set })}
            className={`menu-pop label px-3 py-1.5 text-sm ${s.on ? "menu-on" : "border-2 border-phosphor"}`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <datalist id="ref-folders">
        {folders.map((f) => (
          <option key={f.name} value={f.name} />
        ))}
      </datalist>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[12rem] flex-1 space-y-1 text-xs text-dim">
          <span className="label block">Search</span>
          <input
            type="search"
            placeholder="Title, game or tag"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className={field}
          />
        </label>
        <label className="space-y-1 text-xs text-dim">
          <span className="label block">Game</span>
          <select
            value={filter.game}
            onChange={(e) => setFilter({ ...filter, game: e.target.value })}
            className={field}
          >
            <option value="">All games</option>
            {games.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
        {filter.tag && (
          <button
            type="button"
            onClick={() => setFilter({ ...filter, tag: "" })}
            className={btn}
            aria-label={`Stop filtering by tag ${filter.tag}`}
          >
            #{filter.tag} ✕
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-rec">
          {error}
        </p>
      )}
      {!refs && !error && (
        <WidgetLoader label="Loading reels…" className="text-base" />
      )}
      {refs && refs.length === 0 && (
        <p className="text-sm text-dim">
          {filter.q || filter.game || filter.tag || filter.folder
            ? "No reels match."
            : filter.status === "archived"
              ? "Nothing archived."
              : role === "admin"
                ? "No reels yet: add one above."
                : "No reels yet."}
        </p>
      )}
      {refs && refs.length > 0 && (
        <ul className="grid gap-3">
          {refs.map((r) => (
            <RefCard
              key={r.id}
              r={r}
              role={role}
              open={open === r.id}
              onOpen={(o) => setOpen(o ? r.id : null)}
              onChange={put}
              onGone={() => {
                if (open === r.id) setOpen(null);
                reload();
              }}
              onMoved={reload}
              onTag={(t) => setFilter({ ...filter, tag: t })}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
