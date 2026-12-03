/**
 * The small loader, for one panel, list, card or player that is still fetching: a red star that ratchets
 * round with a kick, and the words beside it. The whole page waiting is PageLoader. `overlay` centres it
 * over a video; `bare` hides the words (they stay as the accessible name). Reduced motion: a still star.
 */
export function WidgetLoader({
  label = "Loading…",
  overlay = false,
  bare = false,
  className = "text-lg",
}: {
  label?: string;
  overlay?: boolean;
  bare?: boolean;
  className?: string;
}) {
  const mark = (
    <span role="status" aria-label={label} className={`loader ${overlay ? "bg-ink/80 px-3 py-1.5" : ""} ${className}`}>
      <span className="loader-star" aria-hidden="true">
        <span />
      </span>
      {!bare && <span className="osd loader-word">{label}</span>}
    </span>
  );
  if (!overlay) return mark;
  return <span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">{mark}</span>;
}
