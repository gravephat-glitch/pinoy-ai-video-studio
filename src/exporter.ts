import { renderFrame } from "./engine";
import { canEncode, encodeWebM } from "./encode";
import { fixWebmDuration } from "./webm";
import type { ExportOptions } from "./exporttypes";

const VIDEO_ONLY = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
const WITH_AUDIO = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm;codecs=opus"];

function pick(list: string[]): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const m of list) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch {
      /* wala */
    }
  }
  return null;
}

export function pickMime(withAudio = false): string | null {
  return pick(withAudio ? WITH_AUDIO : VIDEO_ONLY);
}

export function canExport(): boolean {
  return (
    pickMime() !== null && typeof HTMLCanvasElement.prototype.captureStream === "function"
  );
}

async function decode(ctx: AudioContext, blob: Blob): Promise<AudioBuffer> {
  const data = await blob.arrayBuffer();
  return await ctx.decodeAudioData(data);
}

export async function exportWebM(o: ExportOptions): Promise<Blob> {
  const hasAudio = !!(o.audio?.voice || o.audio?.music);
  const mime = pickMime(hasAudio);
  if (!mime || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
    throw new Error(
      hasAudio
        ? "Hindi suportado ng browser na ito ang pag-export ng WebM na may tunog."
        : "Hindi suportado ng browser na ito ang pag-export ng WebM."
    );
  }
  if (o.clips.length === 0) throw new Error("Walang larawan na ie-export.");

  const total = o.clips.length * o.perMs;
  let audioCtx: AudioContext | null = null;
  let dest: MediaStreamAudioDestinationNode | null = null;
  let voiceBuf: AudioBuffer | null = null;
  let musicBuf: AudioBuffer | null = null;

  if (hasAudio) {
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctor) throw new Error("Walang audio engine ang browser na ito.");
    audioCtx = new Ctor();
    try {
      await audioCtx.resume();
      if (o.audio?.voice) voiceBuf = await decode(audioCtx, o.audio.voice.blob);
      if (o.audio?.music) musicBuf = await decode(audioCtx, o.audio.music.blob);
      dest = audioCtx.createMediaStreamDestination();
    } catch {
      await audioCtx.close().catch(() => {});
      throw new Error("Hindi ma-decode ang audio file. Subukan ang MP3 o M4A.");
    }
  }

  return new Promise<Blob>((resolve, reject) => {
    const closeAudio = () => {
      if (audioCtx) audioCtx.close().catch(() => {});
    };
    const canvas = document.createElement("canvas");
    canvas.width = o.width;
    canvas.height = o.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      closeAudio();
      reject(new Error("Hindi magamit ang canvas sa browser na ito."));
      return;
    }
    renderFrame(ctx, o.width, o.height, o.clips, o.perMs, 0, o.mode);

    const videoStream = canvas.captureStream(30);
    const stream = dest
      ? new MediaStream([...videoStream.getVideoTracks(), ...dest.stream.getAudioTracks()])
      : videoStream;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: 3_000_000,
        audioBitsPerSecond: 128_000,
      });
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      closeAudio();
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
      videoStream.getTracks().forEach((t) => t.stop());
      closeAudio();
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
      const elapsed = Math.min(performance.now() - startAt, total + 400);
      fixWebmDuration(blob, elapsed).then(resolve, () => resolve(blob));
    };

    recorder.start(250);
    const startAt = performance.now();

    if (audioCtx && dest) {
      const ac = audioCtx;
      const out = dest;
      const t0 = ac.currentTime + 0.05;
      const endT = t0 + total / 1000;
      const add = (buf: AudioBuffer | null, volume: number, loop: boolean) => {
        if (!buf) return;
        const src = ac.createBufferSource();
        src.buffer = buf;
        src.loop = loop;
        const gain = ac.createGain();
        gain.gain.setValueAtTime(volume, t0);
        gain.gain.setValueAtTime(volume, Math.max(t0, endT - 0.8));
        gain.gain.linearRampToValueAtTime(0, endT);
        src.connect(gain);
        gain.connect(out);
        src.start(t0);
        src.stop(endT + 0.1);
      };
      add(voiceBuf, o.audio?.voice?.volume ?? 1, false);
      add(musicBuf, o.audio?.music?.volume ?? 0.35, true);
    }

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
        }, 400);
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

export type ExportMethod = "smooth" | "realtime";

export async function exportAuto(
  o: ExportOptions
): Promise<{ blob: Blob; method: ExportMethod; fallbackReason?: string }> {
  let fallbackReason: string | undefined;
  if (canEncode()) {
    try {
      const blob = await encodeWebM(o);
      return { blob, method: "smooth" };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg === "aborted") throw e;
      fallbackReason = msg || "Hindi gumana ang makinis na paraan.";
    }
  } else {
    fallbackReason = "Walang WebCodecs ang browser na ito.";
  }
  o.onProgress(0);
  const blob = await exportWebM(o);
  return { blob, method: "realtime", fallbackReason };
}
