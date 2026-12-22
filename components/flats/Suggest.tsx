"use client";

import { useEffect, useId, useRef, useState } from "react";
import { matchCities } from "@/lib/flatPlaces";

interface Hint {
  value: string;
  label: string;
}

/**
 * A text box with a pick-list under it. `kind` "city" suggests from a fixed list; "area" and "place" ask the hub
 * (which asks OpenStreetMap) after a short pause. The box stays a plain text box when nothing comes back.
 * The route is stream-backend's `GET /api/flats/suggest` (flats/suggest.py), served by the same hub as the page.
 * Enter picks the highlighted hint; with none highlighted it goes to `onEnter` (the area box adds its chip there).
 */
export function Suggest({
  kind,
  city = "",
  value,
  onChange,
  onPick,
  onEnter,
  label,
  placeholder,
  required,
  describedBy,
}: {
  kind: "city" | "area" | "place";
  city?: string;
  value: string;
  onChange: (v: string) => void;
  onPick?: (v: string) => void;
  onEnter?: () => void;
  label: string;
  placeholder?: string;
  required?: boolean;
  /** The id of an error about this box; the box is marked invalid while it is set. */
  describedBy?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [got, setGot] = useState<Hint[]>([]);
  const skip = useRef<string | null>(null); // the text a pick just put in the box: no need to ask about it
  const text = value.trim();

  useEffect(() => {
    if (kind === "city" || text.length < 2 || skip.current === value) return;
    let live = true;
    const t = setTimeout(() => {
      fetch(`/api/flats/suggest?${new URLSearchParams({ kind, q: text, city })}`, { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((b: { items?: Hint[] }) => live && setGot(Array.isArray(b.items) ? b.items : []))
        .catch(() => live && setGot([]));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [kind, city, text, value]);

  const hints: Hint[] = kind === "city" ? matchCities(value).map((c) => ({ value: c, label: c })) : text.length >= 2 ? got : [];
  const shown = open ? hints : [];
  const pick = (h: Hint) => {
    skip.current = h.value;
    setOpen(false);
    setActive(-1);
    if (onPick) onPick(h.value);
    else onChange(h.value);
  };

  return (
    <div className="p3r-suggest">
      <input
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={shown.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 && shown[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        required={required}
        aria-invalid={describedBy ? true : undefined}
        aria-describedby={describedBy}
        onChange={(e) => {
          skip.current = null;
          setOpen(true);
          setActive(-1);
          onChange(e.target.value);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && shown.length) {
            e.preventDefault();
            setActive((active + 1) % shown.length);
          } else if (e.key === "ArrowUp" && shown.length) {
            e.preventDefault();
            setActive((active - 1 + shown.length) % shown.length);
          } else if (e.key === "Escape") setOpen(false);
          else if (e.key === "Enter") {
            if (shown[active]) {
              e.preventDefault();
              pick(shown[active]);
            } else if (onEnter) {
              e.preventDefault();
              onEnter();
            }
          }
        }}
      />
      {shown.length > 0 && (
        <ul id={`${id}-list`} role="listbox" aria-label={`${label} suggestions`}>
          {shown.map((h, i) => (
            <li key={`${i}-${h.label}`} id={`${id}-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(h)}>
              {h.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
