import type { Clip, FitMode } from "./engine";
import { renderFrame } from "./engine";

const MIME_CANDIDATES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];

export function pickMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const m of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch {
      /* wala */
    }
  }
  return null;
}

export function canExport(): boolean {
  return (
    pickMime() !== null && typeof HTMLCanvasElement.prototype.captureStream === "function"
  );
}

type Options = {
  clips: Clip[];
  width: number;
  height: number;
  perMs: number;
  mode: FitMode;
  onProgress: (percent: number) => void;
  signal?: AbortSignal;
};

export function exportWebM(o: Options): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const mime = pickMime();
    if (!mime || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
      reject(new Error("Hindi suportado ng browser na ito ang pag-export ng WebM."));
      return;
    }
    if (o.clips.length === 0) {
      reject(new Error("Walang larawan na ie-export."));
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = o.width;
    canvas.height = o.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      reject(new Error("Hindi magamit ang canvas sa browser na ito."));
      return;
    }
    const total = o.clips.length * o.perMs;
    renderFrame(ctx, o.width, o.height, o.clips, o.perMs, 0, o.mode);

    const stream = canvas.captureStream(30);
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 3_000_000 });
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      reject(new Error("Hindi masimulan ang recorder sa device na ito."));
      return;
    }

    const chunks: Blob[] = [];
    let aborted = false;
    let failed = "";
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.onerror = () => {
      failed = "May error sa recorder ng device na ito.";
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (aborted) {
        reject(new Error("aborted"));
        return;
      }
      if (failed) {
        reject(new Error(failed));
        return;
      }
      const blob = new Blob(chunks, { type: "video/webm" });
      if (blob.size === 0) {
        reject(new Error("Walang nairekord na video."));
        return;
      }
      resolve(blob);
    };

    recorder.start(250);
    const startAt = performance.now();
    let lastPct = -1;

    const tick = (now: number) => {
      if (o.signal?.aborted) {
        aborted = true;
        if (recorder.state !== "inactive") recorder.stop();
        return;
      }
      const el = now - startAt;
      if (el >= total) {
        renderFrame(ctx, o.width, o.height, o.clips, o.perMs, total - 1, o.mode);
        o.onProgress(100);
        setTimeout(() => {
          if (recorder.state !== "inactive") recorder.stop();
        }, 300);
        return;
      }
      renderFrame(ctx, o.width, o.height, o.clips, o.perMs, el, o.mode);
      const pct = Math.floor((el / total) * 100);
      if (pct !== lastPct) {
        lastPct = pct;
        o.onProgress(pct);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
