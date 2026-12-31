/** A reel's thumbnail, cut in the browser: the Mac Mini has no ffmpeg. */
export const COVER_W = 1080;
export const COVER_H = 1920;

/** The 9:16 window of a w x h picture; `x` (0-1) is where it sits sideways. A picture narrower than 9:16 loses top and bottom instead. */
export function coverWindow(w: number, h: number, x: number) {
  const sw = Math.min(w, (h * COVER_W) / COVER_H);
  const sh = Math.min(h, (w * COVER_H) / COVER_W);
  return { sx: (w - sw) * x, sy: (h - sh) / 2, sw, sh };
}

const PATIENCE_MS = 8000;
const until = (el: HTMLVideoElement, event: string) =>
  new Promise<void>((res, rej) => {
    const over = new AbortController();
    const end = (how: () => void) => () => {
      clearTimeout(timer);
      over.abort();
      how();
    };
    const lost = end(() => rej(new Error("The picture did not load. Play the reel once, then try again.")));
    const timer = setTimeout(lost, PATIENCE_MS);
    el.addEventListener(event, end(res), { signal: over.signal });
    el.addEventListener("error", lost, { signal: over.signal });
  });

/** The whole picture at `s`, as a canvas of its own: the video may go on. */
export async function grabFrame(el: HTMLVideoElement, s: number): Promise<{ frame: HTMLCanvasElement; s: number }> {
  el.pause();
  if (el.readyState < 1) await until(el, "loadedmetadata");
  const to = Math.min(s, Math.max(0, el.duration - 0.05)); // at the very end some browsers have no picture
  // also when it seems to be there already: a jump may still be under way, or no picture decoded yet
  if (el.seeking || el.readyState < 2 || Math.abs(el.currentTime - to) > 0.02) {
    const there = until(el, "seeked");
    el.currentTime = to;
    await there;
    if (el.readyState < 2) await until(el, "canplay");
    // Safari says "seeked" a moment before the new picture can be drawn
    await new Promise<void>((res) => {
      setTimeout(res, 250);
      el.requestVideoFrameCallback?.(() => res());
    });
  }
  const frame = document.createElement("canvas");
  frame.width = el.videoWidth;
  frame.height = el.videoHeight;
  const ctx = frame.getContext("2d");
  if (!ctx || !frame.width) throw new Error("This browser cannot read the picture of the reel.");
  ctx.drawImage(el, 0, 0);
  return { frame, s: Math.round(el.currentTime * 100) / 100 };
}

export function drawCover(canvas: HTMLCanvasElement, frame: HTMLCanvasElement, x: number) {
  const { sx, sy, sw, sh } = coverWindow(frame.width, frame.height, x);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(frame, sx, sy, sw, sh, 0, 0, COVER_W, COVER_H);
}

export const jpegOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("The picture could not be saved. Try again."))), "image/jpeg", 0.92));
