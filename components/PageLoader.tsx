import type { CSSProperties } from "react";

const PAPERS = [3, 1, 2, 0, 4, 1, 2];

/**
 * The page loader: ransom-note letters jumping in turn while red slashes cross the screen. Full screen
 * while a page has nothing to show. `fill` takes only the content area, for a route change inside a page
 * whose menu must stay usable. One part of a page waiting is WidgetLoader. Reduced motion: a still poster.
 */
export function PageLoader({ label = "Loading the page", fill = false }: { label?: string; fill?: boolean }) {
  return (
    <div role="status" aria-label={label} className={`page-loader ${fill ? "page-loader-fill" : ""}`}>
      <span aria-hidden="true" className="ransom relative z-10 text-[clamp(3rem,12vw,7rem)]">
        {[..."Loading"].map((ch, i) => (
          <span key={i} className="page-loader-letter" style={{ "--i": i } as CSSProperties}>
            <span className={`inline-block px-[0.09em] pt-[0.04em] rn${PAPERS[i]}`}>{ch}</span>
          </span>
        ))}
      </span>
    </div>
  );
}
