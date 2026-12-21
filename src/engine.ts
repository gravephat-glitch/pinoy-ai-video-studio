export type Effect = "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "tilt-up";
export type FitMode = "fill" | "fit";

export const EFFECTS: Effect[] = ["zoom-in", "pan-left", "pan-right", "zoom-out", "tilt-up"];

export type Clip = { bitmap: ImageBitmap; effect: Effect; text?: string; ms?: number };

export const FADE_MS = 600;
const ZOOM = 1.15;

export function totalMs(clips: Clip[], perClipMs: number): number {
  return clips.reduce((sum, c) => sum + (c.ms ?? perClipMs), 0);
}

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

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(test).width > maxWidth) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

function drawCaption(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  text: string,
  alpha: number
) {
  const t = text.trim();
  if (!t) return;
  const size = Math.round(Math.min(W, H) * 0.07);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `700 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = wrapLines(ctx, t, W * 0.86);
  const lh = Math.round(size * 1.25);
  const boxH = lines.length * lh + size * 0.6;
  const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const boxW = Math.min(W * 0.94, widest + size * 1.2);
  const left = (W - boxW) / 2;
  const portrait = H > W * 1.3;
  const top = H * (portrait ? 0.78 : 0.9) - boxH;
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(left, top, boxW, boxH, size * 0.35);
  } else {
    ctx.rect(left, top, boxW, boxH);
  }
  ctx.fill();
  ctx.fillStyle = "#fff";
  lines.forEach((l, i) => {
    ctx.fillText(l, W / 2, top + size * 0.3 + lh * i + lh / 2);
  });
  ctx.restore();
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
  const total = totalMs(clips, perClipMs);
  const t = Math.min(Math.max(tMs, 0), total - 0.001);
  let i = 0;
  let start = 0;
  while (i < n - 1 && t >= start + (clips[i].ms ?? perClipMs)) {
    start += clips[i].ms ?? perClipMs;
    i++;
  }
  const d = clips[i].ms ?? perClipMs;
  const local = t - start;
  const span = d + FADE_MS;
  const eff = local + (i > 0 ? FADE_MS : 0);
  drawClip(ctx, W, H, clips[i], eff / span, 1, mode);
  const fadeStart = d - FADE_MS;
  let nextAlpha = 0;
  if (i < n - 1 && local > fadeStart) {
    const f = local - fadeStart;
    const nextSpan = (clips[i + 1].ms ?? perClipMs) + FADE_MS;
    nextAlpha = f / FADE_MS;
    drawClip(ctx, W, H, clips[i + 1], f / nextSpan, nextAlpha, mode);
  }
  const current = clips[i].text;
  if (current) drawCaption(ctx, W, H, current, 1 - nextAlpha);
  if (i < n - 1 && nextAlpha > 0) {
    const upcoming = clips[i + 1].text;
    if (upcoming) drawCaption(ctx, W, H, upcoming, nextAlpha);
  }
}
