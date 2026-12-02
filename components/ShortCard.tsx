import { Short } from "@/lib/useShorts";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** A vertical 9:16 card that opens the Short on YouTube. The id was validated by useShorts. */
export function ShortCard({ short }: { short: Short }) {
  return (
    <a
      href={`https://www.youtube.com/shorts/${short.id}`}
      target="_blank"
      rel="noopener noreferrer"
      className="slab slab-sm group relative flex flex-col p-[3px] transition-transform duration-150 ease-out hover:-translate-y-1 hover:-rotate-1"
    >
      <span className="crt relative block aspect-[9/16] overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element -- static export, external YouTube thumbnail URL */}
        <img src={short.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" />
      </span>
      <span className="flex flex-col gap-1 px-3 py-2.5">
        <span className="line-clamp-2 text-sm font-bold leading-snug text-phosphor group-hover:text-field-hot">{short.title}</span>
        <span className="text-xs text-dim">
          {compact.format(short.views)} {short.views === 1 ? "view" : "views"}
        </span>
      </span>
    </a>
  );
}
