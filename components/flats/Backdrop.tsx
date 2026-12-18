"use client";

import { useEffect, useRef } from "react";

/**
 * The flats page's fixed backdrop (original drawing, no game assets): the water surface seen from below (a WebGL
 * shader for the shimmering surface band and soft drifting caustics over a static CSS gradient, swaying god rays,
 * slow bubbles), big sweeping bands of lighter and darker blue, a clock face, a few pink and white shards, and two
 * huge cropped words (FLATS down the left edge, HOME at the bottom).
 */

/*
 * The shader works in CSS pixels (y down from the top), so ripples keep their size at every width: nothing stretches.
 * Output is premultiplied pale/white light over transparent, fading out by about 30vh.
 */
const FRAG = `precision mediump float;
uniform vec2 uRes;
uniform float uPx;
uniform float uT;
float net(vec2 q, float t) {
  for (int k = 0; k < 3; k++) {
    float f = float(k);
    q += 0.55 * vec2(sin(q.y * 1.7 + t * 0.35 + f * 1.3), cos(q.x * 1.5 - t * 0.3 + f * 2.1));
  }
  return pow(1.0 - abs(sin(q.x * 2.2) * sin(q.y * 2.2)), 9.0);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * uPx;
  float y = p.y / (uRes.y * uPx);
  float t = uT;
  float line = 30.0 + 9.0 * sin(p.x / 170.0 + t * 0.25) + 5.0 * sin(p.x / 63.0 - t * 0.4) + 2.5 * sin(p.x / 29.0 + t * 0.6);
  float above = 1.0 - smoothstep(line - 7.0, line + 7.0, p.y);
  float band = above * (0.5 + 0.35 * net(p / 55.0, t * 1.4));
  float rim = exp(-pow((p.y - line) / 3.5, 2.0)) * 0.55;
  float c = net(p / 140.0, t) * 0.7 + net(p / 85.0 + 3.7, t * 1.2) * 0.35;
  float fade = pow(1.0 - y, 2.2) * smoothstep(line - 2.0, line + 40.0, p.y);
  float a = clamp(band * 0.8 + rim + c * 0.34 * fade, 0.0, 1.0);
  vec3 col = mix(vec3(0.79, 0.96, 1.0), vec3(1.0), clamp(band + rim, 0.0, 1.0));
  gl_FragColor = vec4(col * a, a);
}`;
const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
/** Canvas pixels per CSS pixel: half resolution (the light is soft anyway), never above a device pixel ratio of 1. */
const RES = 0.5;

/**
 * One rAF loop at ~30 fps, paused while the tab is hidden; under reduced motion one still frame. Without WebGL the
 * canvas stays empty and the CSS surface gradient under it is the static fallback. `data-motion` says which ran.
 */
function WaterCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || typeof WebGLRenderingContext === "undefined") return;
    const gl = cv.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return;
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(prog, "uRes"), uPx = gl.getUniformLocation(prog, "uPx"), uT = gl.getUniformLocation(prog, "uT");
    const scale = Math.min(window.devicePixelRatio || 1, 1) * RES;
    const size = () => {
      cv.width = Math.max(1, Math.ceil(cv.clientWidth * scale));
      cv.height = Math.max(1, Math.ceil(cv.clientHeight * scale));
      gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform2f(uRes, cv.width, cv.height);
      gl.uniform1f(uPx, 1 / scale);
    };
    let raf = 0, last = 0, t = 20;
    const draw = () => {
      gl.uniform1f(uT, t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 33) return;
      t += (Math.min(now - last, 100) / 1000) * 0.6; // slow: 0.6 shader seconds per second
      last = now;
      draw();
    };
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };
    const onResize = () => {
      size();
      draw();
    };
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    onResize();
    cv.dataset.motion = still ? "still" : "loop";
    window.addEventListener("resize", onResize);
    if (!still) {
      document.addEventListener("visibilitychange", onVis);
      onVis();
    }
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  return <canvas ref={ref} />;
}

// God rays: [left %, width px, angle deg, sway seconds]. Fixed pixel widths, so they never stretch with the window.
const RAYS: number[][] = [[22, 90, 14, 17], [38, 60, 11, 21], [55, 130, 8, 19], [71, 70, 5, 23], [86, 110, 2, 25]];
// Bubbles in a 1440x800 box (xMidYMin slice): [x, start y, radius, seconds, delay]
const BUBBLES: number[][] = [
  [560, 760, 5, 19, 0], [700, 720, 3, 16, 6], [820, 780, 7, 24, 11], [960, 740, 4, 18, 3], [1180, 770, 5, 21, 14], [380, 750, 4, 22, 8],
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
      <div className="p3r-rays">
        {RAYS.map(([x, w, a, t]) => (
          <i key={x} style={{ left: `${x}%`, width: w, ["--a" as string]: `${a}deg`, animationDuration: `${t}s` }} />
        ))}
      </div>
      <svg className="p3r-depth" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMin slice">
        {BUBBLES.map(([x, y, r, t, d]) => (
          <circle key={x} className="is-bubble" cx={x} cy={y} r={r} style={{ animationDuration: `${t}s`, animationDelay: `-${d}s` }} />
        ))}
      </svg>
      <div className="p3r-water">
        <WaterCanvas />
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
