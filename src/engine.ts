export type Effect = "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "tilt-up";
export type FitMode = "fill" | "fit";

export const EFFECTS: Effect[] = ["zoom-in", "pan-left", "pan-right", "zoom-out", "tilt-up"];

export type Clip = { bitmap: ImageBitmap; effect: Effect };

export const FADE_MS = 600;
const ZOOM = 1.15;

export function formatSize(format: string): { width: number; height: number } {
  if (format === "16:9") return { width: 960, height: 540 };
  if (format === "1:1") return { width: 720, height: 720 };
  return { width: 540, height: 960 };
}

export function exportSize(format: string): { width: number; height: number } {
  if (format === "16:9") return { width: 1280, height: 720 };
  if (format === "1:1") return { width: 720, height: 720 };
  return { width: 720, height: 1280 };
}

function drawClip(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  clip: Clip,
  progress: number,
  alpha: number,
  mode: FitMode
) {
  const p = Math.min(1, Math.max(0, progress));
  const iw = clip.bitmap.width;
  const ih = clip.bitmap.height;
  if (iw < 1 || ih < 1) return;
  const base = mode === "fit" ? Math.min(W / iw, H / ih) : Math.max(W / iw, H / ih);
  let z = 1;
  let dxF = 0;
  let dyF = 0;
  switch (clip.effect) {
    case "zoom-in":
      z = 1 + (ZOOM - 1) * p;
      break;
    case "zoom-out":
      z = ZOOM - (ZOOM - 1) * p;
      break;
    case "pan-left":
      z = ZOOM;
      dxF = -1 + 2 * p;
      break;
    case "pan-right":
      z = ZOOM;
      dxF = 1 - 2 * p;
      break;
    case "tilt-up":
      z = ZOOM;
      dyF = -1 + 2 * p;
      break;
  }
  const dw = iw * base * z;
  const dh = ih * base * z;
  const maxX = Math.max(0, (dw - W) / 2);
  const maxY = Math.max(0, (dh - H) / 2);
  const x = W / 2 - dw / 2 + dxF * maxX;
  const y = H / 2 - dh / 2 + dyF * maxY;
  ctx.globalAlpha = alpha;
  ctx.drawImage(clip.bitmap, x, y, dw, dh);
  ctx.globalAlpha = 1;
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  clips: Clip[],
  perClipMs: number,
  tMs: number,
  mode: FitMode = "fill"
) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const n = clips.length;
  if (n === 0) return;
  const total = n * perClipMs;
  const t = Math.min(Math.max(tMs, 0), total - 0.001);
  const i = Math.min(n - 1, Math.floor(t / perClipMs));
  const local = t - i * perClipMs;
  const span = perClipMs + FADE_MS;
  const eff = local + (i > 0 ? FADE_MS : 0);
  drawClip(ctx, W, H, clips[i], eff / span, 1, mode);
  const fadeStart = perClipMs - FADE_MS;
  if (i < n - 1 && local > fadeStart) {
    const f = local - fadeStart;
    drawClip(ctx, W, H, clips[i + 1], f / span, f / FADE_MS, mode);
  }
}
