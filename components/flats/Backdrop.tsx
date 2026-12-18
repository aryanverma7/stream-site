/**
 * The flats page's fixed backdrop, all flat cel-shaded SVG (original drawing, no game assets): water seen from below
 * (posterised caustic blobs near the top, drifting slowly), big sweeping bands of lighter and darker blue, a clock face,
 * a few pink and white shards, and two huge cropped words (FLATS down the left edge, HOME at the bottom).
 */

/** A calm faceted blob: n points round an ellipse, each radius jittered a little by a seeded generator (same shape every render). */
function blob(cx: number, cy: number, rx: number, ry: number, seed: number, n = 9): string {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 0.82 + rnd() * 0.26;
    pts.push(`${(cx + Math.cos(a) * rx * k).toFixed(0)},${(cy + Math.sin(a) * ry * k).toFixed(0)}`);
  }
  return pts.join(" ");
}

/*
 * The water lives in a 2880x400 box drawn with `xMidYMin slice`: it scales evenly (never stretched) and the middle of
 * it is what shows, about 2240 wide at 1440 and 2490 at 2560, the whole 400 tall at both.
 */
// The surface: one flat band along the top with a gently stepped lower edge.
const SURFACE = (() => {
  const pts = ["-20,0", "2900,0"];
  for (let i = 0, x = 2900; x >= -20; i++, x -= 160) pts.push(`${x},${36 + [0, 14, 6, 18][i % 4]}`);
  return pts.join(" ");
})();
// [cx, cy, rx, ry, seed]: a row of big flat ripples under the surface, a smaller sparser row, then a few at the bottom.
const LIGHT: number[][] = [
  [140, 100, 230, 34, 3], [620, 116, 260, 36, 7], [1120, 96, 240, 32, 11], [1620, 118, 260, 36, 5], [2120, 98, 240, 34, 9], [2620, 114, 250, 34, 13],
  [380, 214, 170, 24, 17], [940, 228, 180, 24, 19], [1500, 210, 170, 22, 23], [2060, 226, 180, 24, 29], [2600, 212, 160, 22, 31],
  [660, 320, 110, 16, 37], [1780, 326, 120, 16, 41], [2380, 330, 100, 14, 43],
];
const PALE: number[][] = [[600, 110, 120, 14, 47], [1640, 114, 130, 14, 53], [2120, 94, 100, 12, 59], [1120, 92, 90, 12, 61]];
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
      <div className="p3r-water">
        <svg viewBox="0 0 2880 400" preserveAspectRatio="xMidYMin slice">
          <polygon className="is-light" points={SURFACE} />
          {LIGHT.map(([x, y, rx, ry, s]) => (
            <polygon key={s} className="is-light" points={blob(x, y, rx, ry, s)} />
          ))}
          {PALE.map(([x, y, rx, ry, s]) => (
            <polygon key={s} className="is-pale" points={blob(x, y, rx, ry, s, 7)} />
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
