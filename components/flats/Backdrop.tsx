/**
 * The flats page's fixed backdrop, all flat cel-shaded SVG (original drawing, no game assets): the surface seen from
 * underwater (sliding wave bands, a drifting caustic net, light shafts, rising bubbles), big sweeping bands of lighter and darker blue, a clock face,
 * a few pink and white shards, and two huge cropped words (FLATS down the left edge, HOME at the bottom).
 */

/*
 * The water lives in a 2880x400 box drawn with `xMidYMin slice`: it scales evenly (never stretched) and the middle of
 * it is what shows. Everything is drawn wider than the box, so a sideways drift never shows an edge.
 */
const W = 2880;

/** A wave band filled from the top down to a sine line at `y`; it repeats every `period`, so sliding it by one period loops seamlessly. */
function wave(y: number, amp: number, period: number): string {
  const pts = [`${-period},-10`];
  for (let x = -period; x <= W + period; x += 24) pts.push(`${x},${(y + Math.sin((x / period) * Math.PI * 2) * amp).toFixed(1)}`);
  pts.push(`${W + period},-10`);
  return pts.join(" ");
}
// [y, amplitude, period, class]: back to front; each layer slides by its own period at its own speed (flats.css).
const WAVES: [number, number, number, string][] = [
  [70, 10, 600, "is-w1"],
  [46, 8, 420, "is-w2"],
  [20, 5, 300, "is-w3"],
];

/*
 * The caustic net: a jittered honeycomb (brick-wall topology: every horizontal edge, every other vertical, so each node
 * joins three lines, which reads as Voronoi cells). One path per row, each row fainter and thinner than the one above,
 * stepped rather than blended (cel style), gone by y 380 (about 30vh).
 */
const CAUSTIC_ROWS = (() => {
  let s = 11;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const cols = 38, rows = 8, dx = 84, dy = 44;
  const p = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => [-160 + c * dx + (r % 2) * (dx / 2) + rnd() * 22, 74 + r * dy + rnd() * 12]),
  );
  const pt = ([x, y]: number[]) => `${x.toFixed(0)} ${y.toFixed(0)}`;
  return p.slice(0, rows - 1).map((row, r) => {
    let d = "";
    for (let c = 0; c < cols - 1; c++) d += `M${pt(row[c])}L${pt(row[c + 1])}`;
    for (let c = (r % 2); c < cols; c += 2) d += `M${pt(row[c])}L${pt(p[r + 1][c])}`;
    return d;
  });
})();

// Light shafts in a 1440x800 box (xMidYMin slice): slanted, widening downward, fanning from a point up-left of the surface.
const SHAFTS: [number, number][] = [[430, 34], [640, 26], [860, 44], [1080, 22]]; // [top x, top width]
function shaft(x: number, w: number, y0: number, y1: number): string {
  // Each edge leans right in proportion to its distance from x 200, so the shafts lean and spread apart going down.
  const at = (ex: number, y: number) => ex + ((ex - 200) / 400) * y * 0.32;
  return `${at(x, y0)},${y0} ${at(x + w, y0)},${y0} ${at(x + w, y1)},${y1} ${at(x, y1)},${y1}`;
}
// [x, start y, radius, seconds, delay]
const BUBBLES: number[][] = [
  [560, 760, 5, 11, 0], [700, 720, 3, 9, 4], [820, 780, 7, 14, 7], [960, 740, 4, 10, 2], [1180, 770, 5, 12, 9], [380, 750, 4, 13, 6],
];
const NUMERALS = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"];

export function Backdrop() {
  return (
    <div className="p3r-sky" aria-hidden="true">
      <svg className="p3r-bands" viewBox="0 0 1440 1000" preserveAspectRatio="none">
        {/* Both bands leave by the side edges, never the bottom, so the fixed layer ends on the page's own colour. */}
        <path className="is-light" d="M-200 860 C 200 620 620 540 1640 380 L 1640 500 C 760 640 360 740 -200 960 Z" />
        <path className="is-dark" d="M-200 900 C 200 760 600 700 1640 620 L 1640 740 C 700 790 300 840 -200 960 Z" />
        <path className="is-line" d="M-200 640 C 260 360 780 300 1640 120" vectorEffect="non-scaling-stroke" />
      </svg>
      <svg className="p3r-clock" viewBox="-100 -100 200 200">
        <circle r="92" />
        <circle r="72" />
        {NUMERALS.map((n, i) => {
          const a = (i / 12) * Math.PI * 2;
          return (
            <text key={n} x={(Math.sin(a) * 82).toFixed(1)} y={(-Math.cos(a) * 82).toFixed(1)} transform={`rotate(${i * 30} ${(Math.sin(a) * 82).toFixed(1)} ${(-Math.cos(a) * 82).toFixed(1)})`}>
              {n}
            </text>
          );
        })}
        <path d="M0 6 L-3 0 L0 -48 L3 0 Z" transform="rotate(38)" />
        <path d="M0 8 L-2 0 L0 -66 L2 0 Z" transform="rotate(-62)" />
        <circle className="is-pin" r="4" />
      </svg>
      <svg className="p3r-depth" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMin slice">
        {SHAFTS.map(([x, w]) => (
          <g key={x} className="is-shaft">
            <polygon points={shaft(x, w, 0, 260)} />
            <polygon points={shaft(x, w, 260, 520)} opacity="0.55" />
            <polygon points={shaft(x, w, 520, 800)} opacity="0.25" />
          </g>
        ))}
        {BUBBLES.map(([x, y, r, t, d]) => (
          <circle key={x} className="is-bubble" cx={x} cy={y} r={r} style={{ animationDuration: `${t}s`, animationDelay: `-${d}s` }} />
        ))}
      </svg>
      <div className="p3r-water">
        <svg viewBox={`0 0 ${W} 400`} preserveAspectRatio="xMidYMin slice">
          <g className="is-caustic">
            {CAUSTIC_ROWS.map((d, r) => (
              <path key={r} d={d} opacity={(0.6 * (1 - r / 7)).toFixed(2)} strokeWidth={2.6 - r * 0.28} />
            ))}
          </g>
          {WAVES.map(([y, a, p, c]) => (
            <polygon key={c} className={c} points={wave(y, a, p)} style={{ ["--p" as string]: `${-p}px` }} />
          ))}
        </svg>
      </div>
      <svg className="p3r-shards" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
        <polygon className="is-pink" points="1190,210 1214,200 1206,232" />
        <polygon className="is-pink" points="1250,300 1262,290 1268,312" />
        <polygon className="is-white" points="1120,330 1150,318 1136,350" />
        <polygon className="is-cyan" points="1300,170 1330,180 1310,196" />
        <polygon className="is-pink" points="210,560 226,548 230,574" />
        <polygon className="is-white" points="1340,420 1352,400 1362,428" />
      </svg>
      <span className="p3r-bigword is-side">FLATS</span>
    </div>
  );
}

/** HOME sits at the bottom of the whole page (it scrolls), not of the window, so no fixed edge cuts it mid-page. */
export function FootWord() {
  return (
    <div className="p3r-footword" aria-hidden="true">
      <span className="p3r-bigword is-foot">HOME</span>
    </div>
  );
}

/** White glass shards scattering off the black title panel. */
export function TitleShards() {
  return (
    <svg className="p3r-titleshards" viewBox="0 0 120 80" aria-hidden="true">
      <polygon points="8,40 22,30 16,52" />
      <polygon points="30,14 40,10 36,26" />
      <polygon points="46,52 60,44 52,64" />
      <polygon points="66,22 74,20 70,32" />
      <polygon points="84,46 96,40 90,58" />
      <polygon points="102,16 108,14 106,24" />
      <polygon className="is-pink" points="56,6 62,4 60,12" />
    </svg>
  );
}
