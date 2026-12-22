# Theme: Persona 5 style (adopted 2026-11-18)

The restyle of the whole site in the same world as the OBS widgets (`widgets/THEME.md`): red, black
and white comic panels, ransom-note cut-out lettering, slanted black slabs with a white stroke and a hard
red offset shadow, starbursts, speech bubbles and snappy motion. It is an original design in that style.
No Atlus logos, fonts, character art or assets: the type is Google Fonts and every shape is CSS or inline
SVG. Only the look changed: routes, behaviour, data flow and accessible names are the same as `main`.
This is the site's look since 2026-11-18; `DESIGN.md` describes the "Security Feed" look it replaced.

## The idea

Every surface is a page of a comic pasted together from cut-outs. Panels are black slabs drawn slightly
slanted, with a white stroke and a red shadow offset down and right. Panel names sit on cut strips (white
with black text, or red). The important words are stamped: Anton caps with a red offset, or ransom-note
letters cut from five papers. Things arrive by slamming in and overshooting a little, then they hold still.

- **Homepage**: the calling card (`components/HeroScene2.tsx`): cut-paper shards blow across a red room
  (`#d80f1d`) while a hand-cut card turns in the middle; five taps on the card open `/admin`. A black
  starburst turns slowly behind the title, a black slash carries it, and DUALBLADEX is cut out in ransom
  letters that slam in one by one. Sections below are black with a faint red halftone; the donate wall is
  the red field.
- **Admin**: red halftone header with the ransom mark; a black menu rail whose items skew and pop, the
  current one a white slanted slab. Status tiles are slabs with cut strips (white OK, amber Check, red Lost,
  grey Off/No report). The summary bar is a tilted red/amber band; "All feeds OK" and the roulette winner
  get a starburst.
- **Editor**: the same header and menu, slabs for cards and panels, the review player in a white frame with
  a red shadow, comments as speech bubbles, the "uploads ready" popup as a paper speech bubble, and the
  dialogs as slabs that slam in over a red-slashed halftone backdrop. Plan 6's screens follow suit: the
  "can't play" bar is a red hazard strip on the video, Share and Export markers are flat slabs under a cut
  strip (red, white), Guest notes an amber slab, side by side two framed panes with red shadows, attachment
  thumbnails pasted cut-outs, and the guest page `/s` gets the same red header with a "Shared video" tag.

## Tokens (`app/globals.css`)

The token names are the old ones, so components kept their utility classes; only the values changed.

| Token | Value | Use |
|---|---|---|
| `--ink` | `#0b0b0b` | Page, slabs' text on red/white |
| `--bezel` / `--bezel-2` | `#151313` / `#221e1e` | Panel body / raised strip, hover |
| `--seam` | `#5c5555` | Hairlines and input borders inside panels |
| `--field` | `#ff1f30` | The red: fills with black text (5.1:1), red text on black (5.1:1) |
| `--field-hot` | `#ff5562` | Hover of anything red |
| `--field-deep` | `#e60012` | Offset shadows, starbursts (the widgets' `--red`) |
| `--blood` | `#8f000b` | Second red |
| `--phosphor` | `#ffffff` | Text, strokes |
| `--paper` | `#f4f1ea` | Cut-out paper |
| `--dim` | `#b9b4ab` | Quiet text (well over 4.5:1 on the panels) |
| `--rec` / `--signal` / `--amber` | `#ff3b3b` / `#9be86a` / `#ffc21a` | Lost or live / healthy / check |

Text on red is always black. White text on red is used only at display sizes.

Shape classes: `.slab` (slanted panel on a `::before`; needs a position; not for scroll containers, and it
is a stacking context, which is why `useAsk` portals its dialog to `<body>`), `.slab-sm`, `.slab-alert`,
`.slab-warn`, `.slab-ok`, `.slab-flat` (unslanted, for popovers and scrolling panels), `.strip-cut`,
`.tag`, `.bubble`, `.bubble-paper`, `.burst`, `.ransom` (via `<Ransom text>` in `components/Hero.tsx`),
`.wallpaper` (red halftone field; as a button it is the primary action), `.hazard`, `.tilt`.

## Type (one `<link>` in `app/layout.tsx`, never `next/font`)

- **Anton** (`.stencil`, `--font-stencil`): display caps with a red offset. Titles, headings, big numbers.
- **Archivo Black** (`.label`, `.tag`, `--font-tag`): controls, tags, status words.
- **Bebas Neue** (`.osd`, `--font-osd`): strip names, clocks, counters.
- **Archivo**: body text. **Martian Mono**: logs, config keys, the raw JSON editor.
- **Ransom letters** use all four plus paper colours; the paper per letter comes from its position and code,
  never at random, so the word renders the same every time. The letters are `aria-hidden`; an `sr-only`
  copy carries the word.

## Motion

- Slam in: `cubic-bezier(.2,1.4,.4,1)`, 300 to 380 ms. Headings, the summary band, dialogs, toasts, the
  break countdown.
- View change: the admin tab body and the editor view slam in while a red diagonal slash wipes across them
  (`.wipe`, 380 ms, a background moving inside the element's own box, `pointer-events: none`).
- Starburst pops (`.burst`, 380 ms) on: Settings "Saved.", an upload finishing, the roulette winner, "All
  feeds OK", the bell's unseen count, the uploads-ready popup.
- Menu items (`.menu-pop`) skew and scale on hover and keyboard focus, 150 ms; the current item stays
  skewed on a white slab.
- Loops are slow: the hero starburst turns once in 40 s; the live dot blinks at 0.8 Hz; the static
  texture changes 3 times a second. Nothing flashes faster than 3 times a second.
- Nothing waits on an animation: entries only, closing is instant, overlays never take pointer events.
- Loading: `components/Loading.tsx` everywhere something loads (a red star ratcheting round with a kick,
  the word leaning); `overlay` puts it over a video while it buffers (review player, `/s`).
- Controls (`lib/sakuga.ts`, ported in part from MIT sakuga-vfx, mounted once by `SakugaFx` in the layout
  through document-level listeners): buttons, tabs, the scrub slider and checkboxes squash on a spring while
  pressed and overshoot on release; one fixed canvas (`canvas.sakuga-fx`, no pointer events) draws a red
  impact star with BAM! on primary (`.wallpaper`) buttons, a slash on tabs and menu items, CHECK! on a
  checkbox turning on, smoke behind a fast scrub, and an impact on any `.toast-in` arriving.
- `prefers-reduced-motion: reduce`: every slam, wipe, pop, lean, loop, squash and canvas effect is off;
  changes become a 150 ms fade and the loading mark is a still frame.

## Focus

`:focus-visible` is a 3 px white keyline with a black gap and the red offset behind it, readable on black,
red and white. It overrides the old per-component outline utilities.

## Screenshots

`screenshots/*.png`, made by `screenshots/harness/shoot.mjs` against `out/` (run `npx next build` first;
under WSL set `LD_LIBRARY_PATH` as in the README). It reuses the browser checks' mock backend and mock Drive
from `e2e/mocks.ts` and answers every other `/api` call with canned data in the script.

- `home-desktop.png`, `home-phone.png`: the homepage, offline.
- `admin-status.png`, `admin-settings.png`, `admin-break.png`.
- `editor-home-desktop.png`, `editor-home-phone.png`, `editor-bell.png`, `editor-project.png`,
  `editor-tape.png` (versions), `editor-review.png` (review player with comments), `editor-dialog.png`.
- `flats-p3r-desktop.png`, `flats-p3r-phone.png`, `flats-p3r-loading.png`, `flats-p3r-card.png`: made by `e2e/flats.spec.ts` (`npx playwright test -c e2e flats.spec.ts`).

## Flats page (its own look)

`/flats` alone does not use the Persona 5 theme. It is a moonlit sea behind night-blue slabs and slanted white blades,
in the mood of Persona 3: blue, white and cyan only, all original drawing, no game assets. Every rule lives in
`components/flats/flats.css` under the root class `.p3r`, so nothing leaks into the rest of the site.

- **Tokens** (custom properties on `.p3r`): surfaces `--night #061024`, `--panel #0a1f4d`, `--raise #12357a`,
  `--field #061538`; borders `--line #24509c`, `--line2 #4f86d9` (controls); text `--fg #eef5ff`, `--fg2 #b4c8e8`,
  `--onsea #d5e4fb` (secondary text straight on the sea; `--fg` on a phone), `--deep #0a2a78` on white; accent
  `--moon #5fd4ff` and `--moon2 #c9efff`, with `--ink #04112a` on them; `--blue #1769ff` for slabs and echoes, never
  text; states `--good #8ff0c8`, `--warn #ffd48a`, `--bad #ffb3b8`.
- **Backdrop** (`Backdrop.tsx`): one fixed WebGL canvas, a ray-cast night sea with its horizon 300 css px down.
  Scale 1, at most 2.4 megapixels; when 30 frames average over 40 ms the scale drops by a quarter, never below 0.4.
  About 30 fps, paused in a hidden tab. Without WebGL the CSS gradient on `.p3r-sky` shows.
- **The moon** (disc and glitter) is there only on search and signed out (`data-view="search"`). Results, a listing,
  lists and household (`data-view="work"`) get one still frame without it under a 72% night-blue veil, so nothing
  bright sits behind text. Reduced motion: a still frame everywhere. `moonAt` places it: on a phone (760 px and less) it is
  smaller and by the right edge, clear of the heading.
- **Top bar:** one row with the brand, the sections (Find flats, Our lists, Household; the current one is a white
  blade with a cyan echo) and the account. On a phone the sections take a second row.
- **Type:** Kanit italic 600 to 900 for the brand, headings, sections, labels, buttons, names and prices; Barlow for
  running text and typed values. Loaded by a `<link>` the page itself renders (React hoists it to `<head>`), never
  `next/font`, and only on this page.
- **Slabs** (`.p3r-panel`, `.p3r-card`, `.p3r-tour`): the top right and bottom left corners are cut (`--cut`). The face is
  `::before` and the bright slab under it, showing 6 px at the left and bottom, is `::after`; the element itself is never
  clipped, so the pick-list hangs out freely. A panel's own heading (`.p3r-panel > .p3r-h`) sits on a white blade.
- **Blades:** every slanted control draws its shape on `::before` (`--blade` its colour, `--echo` its shadow), so the
  lettering is slanted once, by the font. Never skew the control itself. Chosen = white blade, blue echo.
- **Controls, one of each:** text box and select (`--field` over a cyan line), segmented control (`.p3r-seg`), secondary
  button (`.p3r-small`), primary button (`.p3r-go`, or `.p3r-small.is-main` inside a panel; Details on a card stays
  quiet). Radios, checkboxes and the slider are drawn from the tokens, and native again in forced colours.
- **Messages:** a strip with one slanted end. Its edge is a layer of its own (`--edge` under `--fill`), so the clip
  never cuts it off.
- **Cards** in a row share a height, except while one of the list holds a save form or a number (`:has(.p3r-contact)`):
  then each keeps its own, so its neighbours get no hole.
- **Focus:** one 2 px ring (`--ring`: `--moon2`, dark on white and cyan) and no shadow, `!important` because the site-wide
  ring is. On a blade it is on the slanted layer. Photo strips and the row of marks have it inside.
- **Loaders:** `PageLoader` under `.p3r` is a rising moon, LOADING bobbing in a wave and rings spreading below; a search in
  progress has the same moon and rings, small (`.p3r-moonload`). `WidgetLoader` is three glass shards that turn a third at
  a time and snap. The markup is the shared one; other pages keep their own look.
- **Clicks** (`ripple` in `lib/sakuga.ts`, while `<html>` wears `.p3r-on`): two water rings, a short slash and a few shards,
  450 ms at most. Buttons draw it for a pointer only: a key, also Enter in a text box, draws nothing. Ticking a checkbox
  draws a small one at the box, by pointer or key.
- **Motion:** slabs and the undo toast slide in from the left in 200 ms, one 40 ms after another. Reduced motion: a view
  only fades, both loaders and the clicks are still.
- **Pictures for review:** `e2e/flats.spec.ts` writes the views, both loaders and three moments of a click at 390,
  1440 and 2560 px to `screenshots/flats-sea-*.png` (git-ignored).
