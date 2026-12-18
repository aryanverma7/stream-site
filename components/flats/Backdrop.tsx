"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The flats page's fixed backdrop (original drawing, no game assets): the water surface seen from below (a ray-cast
 * WebGL scene: waves, Snell's window, caustics, light shafts, marine snow), big sweeping bands of lighter and darker
 * blue, a clock face cropped by the left edge showing the real time, a few pink and white shards, and two huge cropped
 * words (FLATS down the right edge, HOME at the bottom).
 */

/*
 * A real 3D scene, ray-cast per pixel. The camera sits DEPTH units under a water surface (y = 0), tilted up by PITCH.
 * The surface is a height field (5 slow directional waves plus fine fbm whose detail fades with distance, so the far
 * surface never shimmers). Each view ray is refracted out through the surface normal: inside Snell's window it sees the
 * bright sky, outside it is totally reflected back into the deep blue; fresnel blends the two. Caustics play on the
 * underside, a 6-step march adds soft light shafts, distance fog pulls far rays to the page's deep blue, and three
 * layers of marine snow drift down at different speeds (parallax). Rays are built in CSS pixels from a fixed point
 * near the top, so nothing stretches: a taller canvas only shows more depth. Output is premultiplied, fading to
 * transparent over the lower half.
 */
const FRAG = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uPx;
uniform float uT;
const float DEPTH = 5.0;
const float PITCH = 1.2;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float height(vec2 p, float t, float detail) {
  float h = 0.22 * sin(dot(p, vec2(0.38, 0.12)) + t * 0.55)
    + 0.16 * sin(dot(p, vec2(-0.21, 0.47)) + t * 0.47)
    + 0.10 * sin(dot(p, vec2(0.71, -0.33)) + t * 0.71)
    + 0.07 * sin(dot(p, vec2(-0.93, -0.58)) + t * 0.83)
    + 0.045 * sin(dot(p, vec2(1.31, 0.77)) + t * 1.02);
  float a = 0.035 * detail;
  vec2 q = p * 1.7 + vec2(t * 0.12, -t * 0.09);
  for (int i = 0; i < 3; i++) {
    h += a * (noise(q) - 0.5);
    q = mat2(1.6, 1.2, -1.2, 1.6) * q;
    a *= 0.5;
  }
  return h;
}
float caustic(vec2 q, float t) {
  for (int k = 0; k < 3; k++) {
    float f = float(k);
    q += 0.55 * vec2(sin(q.y * 1.7 + t * 0.35 + f * 1.3), cos(q.x * 1.5 - t * 0.3 + f * 2.1));
  }
  return pow(1.0 - abs(sin(q.x * 2.2) * sin(q.y * 2.2)), 8.0);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * uPx;
  float H = uRes.y * uPx;
  float y = p.y / H;
  float t = uT;
  vec2 uv = vec2(p.x - uRes.x * uPx * 0.5, 230.0 - p.y) / 700.0;
  vec3 fw = vec3(0.0, sin(PITCH), cos(PITCH));
  vec3 up = vec3(0.0, cos(PITCH), -sin(PITCH));
  vec3 rd = normalize(fw + uv.x * vec3(1.0, 0.0, 0.0) + uv.y * up);
  vec3 ro = vec3(0.0, -DEPTH, t * 0.12);
  vec3 deep = vec3(0.0, 0.098, 0.659);
  vec3 fogCol = mix(vec3(0.05, 0.36, 0.91), deep, smoothstep(0.2, 1.0, y));
  vec3 col = fogCol;
  float dist = 40.0;
  if (rd.y > 0.03) {
    float tt = DEPTH / rd.y;
    float det = 1.0 / (1.0 + tt * 0.12);
    vec3 hp = ro + rd * tt;
    tt = (DEPTH + height(hp.xz, t, det)) / rd.y;
    hp = ro + rd * tt;
    dist = tt;
    float e = 0.06;
    float h0 = height(hp.xz, t, det);
    vec2 g = vec2(height(hp.xz + vec2(e, 0.0), t, det) - h0, height(hp.xz + vec2(0.0, e), t, det) - h0) / e;
    vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 tr = refract(rd, -n, 1.33);
    float c = clamp(dot(rd, n), 0.0, 1.0);
    // Schlick on the air side: the transmitted ray grazes as the critical angle nears, so the window's rim fades
    // smoothly into total internal reflection instead of cutting off.
    float ct = clamp(dot(tr, n), 0.0, 1.0);
    float T = dot(tr, tr) > 0.0 ? (1.0 - (0.02 + 0.98 * pow(1.0 - ct, 5.0))) * smoothstep(0.0, 0.3, ct) : 0.0;
    vec3 sky = mix(vec3(0.55, 0.86, 1.0), vec3(0.97, 1.0, 1.0), smoothstep(0.5, 0.97, tr.y));
    vec3 refl = vec3(0.03, 0.3, 0.84) + vec3(0.05, 0.12, 0.1) * (1.0 - c);
    col = mix(refl, sky, T * 0.9);
    col += vec3(0.75, 0.95, 1.0) * caustic(hp.xz * 0.9, t * 0.8) * 0.12 * det;
  }
  col = mix(col, fogCol, 1.0 - exp(-dist * 0.045));
  vec3 L = normalize(vec3(0.25, 1.0, 0.15));
  float span = min(dist, 16.0), sh = 0.0;
  for (int i = 0; i < 6; i++) {
    vec3 q = ro + rd * ((float(i) + 0.5) / 6.0 * span);
    vec2 sp = q.xz - L.xz * q.y / L.y;
    sh += smoothstep(0.55, 0.95, noise(sp * 0.45 + vec2(t * 0.05, 0.0))) * exp(q.y * 0.3);
  }
  col += vec3(0.6, 0.88, 1.0) * sh / 6.0 * 0.3;
  float snow = 0.0;
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float sz = 46.0 + fl * 34.0;
    vec2 sp = p - vec2(sin(t * 0.1 + fl) * 18.0, t * (4.0 + fl * 5.0));
    vec2 cell = floor(sp / sz);
    if (hash(cell + fl * 17.0) > 0.6) {
      vec2 cc = vec2(hash(cell + 3.1), hash(cell + 7.7)) * 0.7 + 0.15;
      float d = length((fract(sp / sz) - cc) * sz);
      float rad = 1.2 + fl * 0.7;
      snow += (1.0 - smoothstep(rad * 0.4, rad + 1.2, d)) * (0.18 + 0.14 * fl);
    }
  }
  col += vec3(0.8, 0.95, 1.0) * snow;
  float a = 1.0 - smoothstep(0.45, 1.0, y);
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
      <svg className="p3r-bands" viewBox="0 0 1440 1000" preserveAspectRatio="none">
        {/* Both bands leave by the side edges, never the bottom, so the fixed layer ends on the page's own colour. */}
        <path className="is-light" d="M-200 860 C 200 620 620 540 1640 380 L 1640 500 C 760 640 360 740 -200 960 Z" />
        <path className="is-dark" d="M-200 900 C 200 760 600 700 1640 620 L 1640 740 C 700 790 300 840 -200 960 Z" />
        <path className="is-line" d="M-200 640 C 260 360 780 300 1640 120" vectorEffect="non-scaling-stroke" />
      </svg>
      <Clock />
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
