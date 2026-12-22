"use client";

import { useEffect, useRef } from "react";

/*
 * The flats page's fixed backdrop: a moonlit sea, ray-cast per pixel (original shader, no assets). `uMoon` is 1 on the
 * search and signed-out views (disc and glitter) and 0 behind text-heavy views.
 */
const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uPx;
uniform float uT;
uniform float uMoon; // 1 on the search view, 0 behind results, lists and household (no disc or glitter behind text)
const float CAM = 2.6;
const float HORIZON = 300.0;
uniform vec3 uDisc; // see moonAt
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }
// Sum of directional waves with peaked crests; returns height and slope. Waves finer than a pixel (cut) fade out.
vec3 sea(vec2 p, float cut, int oct) {
  float h = 0.0, amp = 0.17, k = 0.55, ang = 0.4;
  vec2 g = vec2(0.0);
  for (int i = 0; i < 20; i++) {
    if (i >= oct) break;
    float vis = 1.0 - smoothstep(0.35, 1.6, k * cut);
    vec2 d = vec2(sin(ang), cos(ang));
    float ph = dot(d, p) * k + uT * sqrt(k * 2.2) + float(i) * 1.7;
    float e = exp(sin(ph) - 1.0);
    h += amp * vis * e;
    g += amp * vis * e * cos(ph) * k * d;
    p += d * e * cos(ph) * amp * -0.35; // later waves ride on the earlier ones
    ang += 2.399; k *= 1.25; amp *= 0.80;
  }
  return vec3(h, g);
}
vec3 MOON;
vec3 sky(vec3 r) {
  float y = max(r.y, 0.0);
  vec3 c = mix(vec3(0.115, 0.30, 0.56), vec3(0.012, 0.04, 0.15), pow(clamp(y * 2.1, 0.0, 1.0), 0.55));
  float m = max(dot(r, MOON), 0.0);
  return c + vec3(0.30, 0.55, 0.85) * (pow(m, 60.0) * 0.32 + pow(m, 9.0) * 0.16);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * uPx;
  float W = uRes.x * uPx;
  float F = 900.0;
  MOON = normalize(vec3((uDisc.x - W * 0.5) / F, (HORIZON - uDisc.y) / F, 1.0)); // the glitter follows it
  vec3 rd = normalize(vec3((p.x - W * 0.5) / F, (HORIZON - p.y) / F, 1.0));
  vec3 col;
  if (rd.y >= 0.0) {
    col = sky(rd);
    vec2 q = p / 42.0; vec2 id = floor(q);
    float s = hash(id);
    float r = length(fract(q) - 0.2 - 0.6 * vec2(hash(id + 3.0), hash(id + 9.0))) * 42.0;
    col += step(0.72, s) * smoothstep(1.3, 0.2, r) * (0.25 + 0.55 * hash(id + 5.0)) * smoothstep(0.0, 0.10, rd.y) * (0.8 + 0.2 * sin(uT * 0.9 + s * 60.0));
    vec2 mc = (p - uDisc.xy) * 38.0 / uDisc.z; // the face is drawn for a radius of 38
    float md = length(mc);
    float disc = smoothstep(39.0, 37.5, md) * uMoon;
    float mare = smoothstep(0.42, 0.68, fbm(mc / 21.0 + 7.3));
    vec3 face = mix(vec3(0.97, 0.985, 1.0), vec3(0.70, 0.80, 0.92), mare * 0.75) * (1.0 - 0.18 * pow(md / 38.0, 4.0));
    col = mix(col, face, disc);
    // thin cloud bands low over the sea, lit from the moon
    float cl = smoothstep(0.46, 0.80, fbm(vec2(p.x / 330.0 + uT * 0.006, p.y / 46.0))) * smoothstep(0.0, 0.03, rd.y) * smoothstep(0.24, 0.05, rd.y);
    col = mix(col, vec3(0.16, 0.33, 0.58) + vec3(0.35, 0.45, 0.5) * exp(-md / 130.0), cl * 0.42);
  } else {
    float t = CAM / -rd.y;
    vec3 ro = vec3(0.0, CAM, uT * 0.12);
    float px = t / F; // world size of a css pixel
    float cut = px * (1.0 + 0.5 / max(-rd.y, 0.03));
    // two fixed-point steps land the ray on the wave surface
    for (int i = 0; i < 2; i++) t = (CAM - (sea((ro + rd * t).xz, cut, 7).x - 0.28)) / -rd.y;
    vec2 hp = (ro + rd * t).xz;
    vec3 s = sea(hp, cut, 20);
    float far = 1.0 - exp(-t * 0.016);
    // fine wind ripples, near the camera only, in drifting patches
    float nearF = exp(-t * 0.10);
    vec2 rp = hp * 5.5 + vec2(uT * 0.35, uT * 0.22);
    float e = 0.08, r0 = fbm(rp);
    s.yz += vec2(fbm(rp + vec2(e, 0.0)) - r0, fbm(rp + vec2(0.0, e)) - r0) / e * 0.34 * nearF * (0.35 + 0.65 * noise(hp * 0.35 + uT * 0.05));
    vec3 n = normalize(vec3(-s.y, 1.0, -s.z));
    n = normalize(mix(n, vec3(0.0, 1.0, 0.0), far * 0.60));
    float ndv = max(dot(n, -rd), 0.02);
    float fr = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
    vec3 rf = reflect(rd, n); rf.y = abs(rf.y);
    // light from inside the wave: thin crests glow teal, troughs stay deep
    vec3 body = mix(vec3(0.004, 0.030, 0.105), vec3(0.02, 0.19, 0.36), smoothstep(0.12, 0.85, s.x));
    col = mix(body, sky(rf), fr);
    // moon glitter: the lobe widens with distance as unseen ripples spread it
    vec3 hv = normalize(MOON - rd);
    float nh = max(dot(n, hv), 0.0);
    float rough = mix(420.0, 150.0, far);
    float gl = pow(nh, rough) * (0.6 + 2.6 * fr);
    float glow = pow(nh, 45.0) * 0.17;
    col += pow(smoothstep(-4.0, 110.0, p.y - HORIZON), 1.3) * uMoon * vec3(0.80, 0.92, 1.0) * (min(gl * 2.0, 1.25) + glow);
    col = mix(col, sky(normalize(vec3(rd.x, 0.012, rd.z))), 1.0 - smoothstep(0.0, 26.0, p.y - HORIZON));
  }
  // calmer and darker towards the bottom so the page's own content leads
  col *= mix(1.0, 0.62, smoothstep(560.0, 1300.0, p.y));
  col = col / (1.0 + 0.18 * col);
  col = pow(col, vec3(0.86));
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0; // breaks the banding of the dark sky
  gl_FragColor = vec4(col, 1.0);
}
`;
const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

/** The moon's centre and radius in CSS px for a window width: right of the middle; on a phone small, by the edge, clear of the heading. */
export const moonAt = (w: number): [x: number, y: number, r: number] => (w <= 760 ? [w - 50, 138, 28] : [w / 2 + Math.min(w * 0.24, 520), 162, 38]);

const MAX_PIXELS = 2.4e6;
/** Canvas pixels per CSS pixel: the wanted scale, less where the window would need more than 2.4 megapixels. */
export const canvasScale = (w: number, h: number, wanted: number) => Math.min(wanted, Math.sqrt(MAX_PIXELS / Math.max(1, w * h)));
/** The next scale after 30 drawn frames: a quarter less when they averaged over 40 ms, never dropped below 0.4. */
export const nextScale = (scale: number, avgMs: number) => (avgMs > 40.5 && scale > 0.4 ? Math.max(0.4, scale * 0.75) : scale); // 0.5: a 50 Hz screen draws at exactly 40

/** Compiles the scene and runs it; null without WebGL (the CSS gradient under the canvas stays). */
function startSea(cv: HTMLCanvasElement) {
  if (typeof WebGLRenderingContext === "undefined") return null;
  const gl = cv.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const prog = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const [uRes, uPx, uT, uMoon, uDisc] = ["uRes", "uPx", "uT", "uMoon", "uDisc"].map((n) => gl.getUniformLocation(prog, n));
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0, last = 0, t = 20, wanted = 1, scale = 1, frames = 0, spent = 0, moon = false;

  const draw = () => {
    gl.uniform1f(uMoon, moon ? 1 : 0);
    gl.uniform1f(uT, t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const size = () => {
    scale = canvasScale(cv.clientWidth, cv.clientHeight, wanted);
    cv.width = Math.max(1, Math.floor(cv.clientWidth * scale));
    cv.height = Math.max(1, Math.floor(cv.clientHeight * scale));
    gl.viewport(0, 0, cv.width, cv.height);
    gl.uniform2f(uRes, cv.width, cv.height);
    gl.uniform1f(uPx, 1 / scale);
    gl.uniform3f(uDisc, ...moonAt(cv.clientWidth));
    draw();
  };
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    if (now - last < 25) return; // about 30 fps on 60, 75, 120 and 144 Hz screens
    const dt = Math.min(now - last, 100);
    last = now;
    t += dt / 1000;
    spent += dt;
    if (++frames === 30) {
      const next = nextScale(scale, spent / 30);
      frames = spent = 0;
      if (next !== scale) {
        wanted = next;
        size();
        return;
      }
    }
    draw();
  };
  /** Runs the loop only where it is wanted: the moonlit views, motion allowed, tab in front. */
  const run = () => {
    cancelAnimationFrame(raf);
    const loop = moon && !still;
    cv.dataset.motion = loop ? "loop" : "still";
    if (!loop || document.hidden) return;
    frames = spent = 0;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  window.addEventListener("resize", size);
  document.addEventListener("visibilitychange", run);
  return {
    show(m: boolean) {
      moon = m;
      size();
      run();
    },
    stop() {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
      document.removeEventListener("visibilitychange", run);
    },
  };
}

export function Backdrop({ moon }: { moon: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const sea = useRef<ReturnType<typeof startSea>>(null);
  useEffect(() => {
    sea.current = startSea(ref.current!);
    return () => sea.current?.stop();
  }, []);
  useEffect(() => sea.current?.show(moon), [moon]);
  return (
    <div className="p3r-sky" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
