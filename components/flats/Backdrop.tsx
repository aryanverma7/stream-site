"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The flats page's fixed backdrop (original drawing, no game assets): the water surface seen from below (a ray-cast
 * WebGL scene: waves, Snell's window, caustics, light shafts, marine snow), a clock face cropped by the left edge showing the real time, a few pink and white shards, and two huge cropped
 * words (FLATS down the right edge, HOME at the bottom).
 */

/*
 * A real 3D scene, ray-cast per pixel: the camera floats DEPTH units under a water surface (y = 0), looking ahead and
 * a little up (PITCH), so the surface stretches away overhead to a hazy horizon. Waves are a height field (directional
 * swells plus ripples whose detail fades with distance, so the far surface never shimmers). Each view ray is refracted
 * out through the surface normal: where waves tilt towards it, the bright sky shows through (Snell's window, sparkling
 * along the crests); elsewhere it is totally reflected and mirrors the deep blue below. Caustics play on the underside,
 * soft light shafts fan down from the surface, distance fog pulls everything to the water's blue, and fine particles
 * drift. Rays are built in CSS pixels from a fixed horizon line, so nothing stretches: a taller window shows more depth.
 */
const FRAG = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uPx;
uniform float uT;
const float DEPTH = 3.2;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float height(vec2 p, float t, float det) {
  float h = 0.16 * sin(dot(p, vec2(0.42, 0.18)) + t * 0.62)
    + 0.12 * sin(dot(p, vec2(-0.27, 0.55)) + t * 0.51)
    + 0.08 * sin(dot(p, vec2(0.83, -0.39)) + t * 0.77)
    + 0.05 * sin(dot(p, vec2(-1.1, -0.7)) + t * 0.95) * det
    + 0.035 * sin(dot(p, vec2(1.6, 1.05)) + t * 1.2) * det;
  vec2 q = p * 2.1 + vec2(t * 0.16, -t * 0.11);
  float a = 0.075 * det;
  for (int i = 0; i < 4; i++) {
    h += a * (noise(q) - 0.5);
    q = mat2(1.6, 1.2, -1.2, 1.6) * q;
    a *= 0.5;
  }
  return h;
}
// Dave Hoskins-style tileless caustic net: thin bright lines that wander slowly.
float caustic(vec2 p, float t) {
  vec2 i = p;
  float c = 1.0, inten = 0.005;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - (3.5 / float(n + 1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
  }
  c /= 4.0;
  c = 1.17 - pow(c, 1.4);
  return pow(clamp(c, 0.0, 1.0), 8.0);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * uPx;
  float W = uRes.x * uPx, H = uRes.y * uPx;
  float t = uT;
  // The horizon sits at 300 css px down (never scaled), so the surface band keeps its size at every window.
  vec2 uv = vec2(p.x - W * 0.5, 300.0 - p.y) / 620.0;
  vec3 rd = normalize(vec3(uv.x, uv.y * 1.7 + 0.26, 1.0));
  vec3 ro = vec3(0.0, -DEPTH, t * 0.35);
  vec3 deep = vec3(0.0, 0.07, 0.52);
  vec3 haze = vec3(0.06, 0.42, 0.86);
  // Under the horizon: the open water, from the haze down to the deep blue (continuous with the fogged surface).
  vec3 col = mix(haze, deep, pow(clamp(-rd.y * 2.2, 0.0, 1.0), 0.7));
  float dist = 60.0;
  if (rd.y > 0.002) {
    float tt = DEPTH / rd.y;
    float det = clamp(1.6 / (1.0 + tt * 0.06) - 0.4, 0.0, 1.0);
    vec3 hp = ro + rd * tt;
    tt = (DEPTH + height(hp.xz, t, det)) / rd.y;
    hp = ro + rd * tt;
    dist = tt;
    float e = 0.04 + tt * 0.004;
    float h0 = height(hp.xz, t, det);
    vec2 g = vec2(height(hp.xz + vec2(e, 0.0), t, det) - h0, height(hp.xz + vec2(0.0, e), t, det) - h0) / e;
    vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 tr = refract(rd, -n, 1.33);
    float ct = clamp(dot(tr, n), 0.0, 1.0);
    float T = dot(tr, tr) > 0.0 ? (1.0 - pow(1.0 - ct, 5.0)) * smoothstep(0.0, 0.55, ct) : 0.0;
    vec3 sky = mix(vec3(0.45, 0.82, 1.0), vec3(0.95, 1.0, 1.0), smoothstep(0.3, 0.95, tr.y));
    vec3 sun = normalize(vec3(-0.2, 0.75, 0.6));
    sky += vec3(1.0, 0.98, 0.9) * pow(max(dot(tr, sun), 0.0), 60.0) * 1.6;
    // Totally reflected rays mirror the water below: darker straight down, lighter towards the haze.
    vec3 rf = reflect(rd, -n);
    vec3 mirror = mix(haze * 0.95, deep * 1.2, clamp(-rf.y * 2.0, 0.0, 1.0));
    col = mix(mirror, sky, T);
    col += vec3(0.7, 0.95, 1.0) * caustic(hp.xz * 0.55 + vec2(3.0, 7.0), t * 0.45) * 0.35 * det;
    col = mix(col, haze, 1.0 - exp(-dist * 0.028));
  }
  // Light shafts: soft fans from a point above the top edge, drifting slowly, fading with depth.
  vec2 src = vec2(W * 0.62, -260.0);
  vec2 d = p - src;
  float ang = atan(d.x, d.y);
  float shaft = noise(vec2(ang * 9.0 + t * 0.04, t * 0.03)) * noise(vec2(ang * 23.0 - t * 0.05, 4.0));
  shaft = smoothstep(0.18, 0.6, shaft);
  float fall = smoothstep(260.0, 520.0, length(d)) * (1.0 - smoothstep(0.15, 0.95, p.y / H));
  col += vec3(0.55, 0.85, 1.0) * shaft * fall * 0.22;
  // Fine particles drifting in the water (two depths, parallax).
  float snow = 0.0;
  for (int l = 0; l < 2; l++) {
    float fl = float(l);
    float sz = 70.0 + fl * 60.0;
    vec2 sp = p - vec2(sin(t * 0.08 + fl * 2.0) * 24.0, -t * (3.0 + fl * 4.0));
    vec2 cell = floor(sp / sz);
    if (hash(cell + fl * 13.0) > 0.55 && p.y > 260.0) {
      vec2 cc = vec2(hash(cell + 3.1), hash(cell + 7.7)) * 0.7 + 0.15;
      float r = length((fract(sp / sz) - cc) * sz);
      snow += (1.0 - smoothstep(0.6 + fl * 0.6, 2.2 + fl, r)) * (0.12 + 0.1 * fl);
    }
  }
  col += vec3(0.75, 0.92, 1.0) * snow;
  // A gentle vignette towards the bottom corners, and a soft tone curve so highlights roll off instead of clipping.
  col *= 1.0 - 0.25 * pow(abs(p.x / W - 0.5) * 2.0, 3.0) * smoothstep(0.4, 1.0, p.y / H);
  col = 1.0 - exp(-col * 1.35);
  gl_FragColor = vec4(col, 1.0);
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

const NUMERALS = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
const TICKS = Array.from({ length: 60 }, (_, i) => i);
const HANDS = [["hour", 43200, -46, 8], ["minute", 3600, -66, 10], ["second", 60, -82, 16]] as const;

/** Hand angles in degrees, clockwise from 12, for a local time. */
export function handAngles(d: Date) {
  const s = d.getSeconds() + d.getMilliseconds() / 1000;
  const m = d.getMinutes() + s / 60;
  return { hour: ((d.getHours() % 12) + m / 60) * 30, minute: m * 6, second: s * 6 };
}

/*
 * The hands start at the time read on mount (client only, so the static export never bakes one in) through the
 * `rotate` property, and a linear CSS animation on `transform` turns them a full circle per 12 h / 60 min / 60 s from
 * there, so they keep real time with no JS loop. Reduced motion drops the animation and leaves them still at that time.
 */
function Clock() {
  const [at, setAt] = useState<ReturnType<typeof handAngles> | null>(null);
  useEffect(() => setAt(handAngles(new Date())), []);
  return (
    <svg className="p3r-clock" viewBox="-100 -100 200 200">
      <circle r="97" />
      {TICKS.map((i) => (
        <line key={i} y1={-97} y2={i % 5 ? -92 : -86} className={i % 5 ? undefined : "is-five"} transform={`rotate(${i * 6})`} />
      ))}
      {NUMERALS.map((n, i) => {
        const a = (i / 12) * Math.PI * 2;
        return (
          <text key={n} x={(Math.sin(a) * 74).toFixed(1)} y={(-Math.cos(a) * 74).toFixed(1)}>
            {n}
          </text>
        );
      })}
      {at &&
        HANDS.map(([k, period, tip, tail]) => (
          <g key={k} className={`is-hand is-${k}`} style={{ rotate: `${at[k].toFixed(2)}deg`, animationDuration: `${period}s` }}>
            <line y1={tail} y2={tip} />
          </g>
        ))}
      <circle className="is-pin" r="2.5" />
    </svg>
  );
}

export function Backdrop() {
  return (
    <div className="p3r-sky" aria-hidden="true">
      <div className="p3r-water">
        <WaterCanvas />
      </div>
      <Clock />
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
