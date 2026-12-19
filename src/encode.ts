import { renderFrame } from "./engine";
import { WebmWriter } from "./webm";
import type { ExportAudio, ExportOptions } from "./exporttypes";

const FPS = 30;
const SAMPLE_RATE = 48000;
const OPUS_FRAME = 960;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function toBytes(src: AllowSharedBufferSource): Uint8Array<ArrayBuffer> {
  const view = ArrayBuffer.isView(src)
    ? new Uint8Array(src.buffer, src.byteOffset, src.byteLength)
    : new Uint8Array(src);
  const out = new Uint8Array(view.length);
  out.set(view);
  return out;
}

export function canEncode(): boolean {
  return (
    typeof VideoEncoder !== "undefined" &&
    typeof VideoFrame !== "undefined" &&
    typeof OfflineAudioContext !== "undefined"
  );
}

async function mixAudio(audio: ExportAudio, seconds: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
  const add = async (blob: Blob, volume: number, loop: boolean) => {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, 0);
    gain.gain.setValueAtTime(volume, Math.max(0, seconds - 0.8));
    gain.gain.linearRampToValueAtTime(0, seconds);
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0);
  };
  try {
    if (audio.voice) await add(audio.voice.blob, audio.voice.volume, false);
    if (audio.music) await add(audio.music.blob, audio.music.volume, true);
  } catch {
    throw new Error("Hindi ma-decode ang audio file. Subukan ang MP3 o M4A.");
  }
  return await ctx.startRendering();
}

export async function encodeWebM(o: ExportOptions): Promise<Blob> {
  const total = o.clips.length * o.perMs;
  if (o.clips.length === 0) throw new Error("Walang larawan na ie-export.");
  const frames = Math.max(1, Math.round((total / 1000) * FPS));
  const hasAudio = !!(o.audio?.voice || o.audio?.music);
  if (hasAudio && (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined")) {
    throw new Error("Walang audio encoder ang browser na ito.");
  }

  const bitrate = Math.round(o.width * o.height * FPS * 0.1);
  const candidates = [
    { codec: "vp09.00.31.08", id: "V_VP9" },
    { codec: "vp8", id: "V_VP8" },
  ];
  let chosen: { codec: string; id: string } | null = null;
  for (const c of candidates) {
    try {
      const s = await VideoEncoder.isConfigSupported({
        codec: c.codec,
        width: o.width,
        height: o.height,
        bitrate,
        framerate: FPS,
      });
      if (s.supported) {
        chosen = c;
        break;
      }
    } catch {
      /* subukan ang susunod */
    }
  }
  if (!chosen) throw new Error("Hindi suportado ng device na ito ang video encoder.");

  const writer = new WebmWriter(o.width, o.height, chosen.id);
  let fatal: Error | null = null;

  let audioBuf: AudioBuffer | null = null;
  if (hasAudio && o.audio) {
    const s = await AudioEncoder.isConfigSupported({
      codec: "opus",
      sampleRate: SAMPLE_RATE,
      numberOfChannels: 2,
      bitrate: 128000,
    });
    if (!s.supported) throw new Error("Hindi suportado ng device na ito ang audio encoder.");
    audioBuf = await mixAudio(o.audio, total / 1000);
    writer.enableAudio({ sampleRate: SAMPLE_RATE, channels: 2 });
  }

  const venc = new VideoEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      writer.addVideo(chunk.timestamp / 1000, data, chunk.type === "key");
    },
    error: (e) => {
      fatal = new Error(`Video encoder: ${e.message}`);
    },
  });
  let aenc: AudioEncoder | null = null;
  const closeAll = () => {
    try {
      if (venc.state !== "closed") venc.close();
    } catch {
      /* wala */
    }
    try {
      if (aenc && aenc.state !== "closed") aenc.close();
    } catch {
      /* wala */
    }
  };

  try {
    venc.configure({
      codec: chosen.codec,
      width: o.width,
      height: o.height,
      bitrate,
      framerate: FPS,
    });

    if (audioBuf) {
      let gotPrivate = false;
      aenc = new AudioEncoder({
        output: (chunk, meta) => {
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          writer.addAudio(chunk.timestamp / 1000, data);
          const desc = meta?.decoderConfig?.description;
          if (!gotPrivate && desc) {
            gotPrivate = true;
            const bytes = toBytes(desc);
            writer.setAudioPrivate(bytes);
          }
        },
        error: (e) => {
          fatal = new Error(`Audio encoder: ${e.message}`);
        },
      });
      aenc.configure({
        codec: "opus",
        sampleRate: SAMPLE_RATE,
        numberOfChannels: 2,
        bitrate: 128000,
      });
      const L = audioBuf.getChannelData(0);
      const R = audioBuf.getChannelData(1);
      for (let off = 0; off < audioBuf.length; off += OPUS_FRAME) {
        if (fatal) throw fatal;
        if (o.signal?.aborted) throw new Error("aborted");
        const planar = new Float32Array(OPUS_FRAME * 2);
        planar.set(L.subarray(off, Math.min(off + OPUS_FRAME, L.length)), 0);
        planar.set(R.subarray(off, Math.min(off + OPUS_FRAME, R.length)), OPUS_FRAME);
        const ad = new AudioData({
          format: "f32-planar",
          sampleRate: SAMPLE_RATE,
          numberOfFrames: OPUS_FRAME,
          numberOfChannels: 2,
          timestamp: Math.round((off * 1e6) / SAMPLE_RATE),
          data: planar,
        });
        aenc.encode(ad);
        ad.close();
        while (aenc.encodeQueueSize > 40) await sleep(1);
      }
      await aenc.flush();
    }

    const canvas = document.createElement("canvas");
    canvas.width = o.width;
    canvas.height = o.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Hindi magamit ang canvas sa browser na ito.");

    for (let i = 0; i < frames; i++) {
      if (fatal) throw fatal;
      if (o.signal?.aborted) throw new Error("aborted");
      renderFrame(ctx, o.width, o.height, o.clips, o.perMs, (i * 1000) / FPS, o.mode);
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1e6) / FPS),
        duration: Math.round(1e6 / FPS),
      });
      venc.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
      frame.close();
      while (venc.encodeQueueSize > 6) await sleep(1);
      if (i % 4 === 0) {
        o.onProgress(Math.min(99, Math.floor((i / frames) * 100)));
        await sleep(0);
      }
    }
    await venc.flush();
    if (fatal) throw fatal;
    closeAll();
    o.onProgress(100);
    return writer.finish((frames * 1000) / FPS);
  } catch (e) {
    closeAll();
    throw e;
  }
}
