import type { SyncedProject } from "./sync";

export type ProjectImage = {
  id: string;
  name: string;
  blob: Blob;
  width: number;
  height: number;
  caption?: string;
  seconds?: number;
  effect?: string;
};

export type AudioTrack = {
  name: string;
  blob: Blob;
  durationSec: number;
};

export type ProjectAudio = {
  voice?: AudioTrack;
  music?: AudioTrack;
  voiceVol: number;
  musicVol: number;
};

export const DEFAULT_AUDIO: ProjectAudio = { voiceVol: 1, musicVol: 0.35 };

export type StudioProject = SyncedProject & {
  images?: ProjectImage[];
  audio?: ProjectAudio;
  exportFormat?: string;
};

export const MAX_IMAGES = 20;
const MAX_SIDE = 1280;

type Loaded = {
  width: number;
  height: number;
  source: CanvasImageSource;
  close: () => void;
};

async function load(file: File): Promise<Loaded> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { width: bmp.width, height: bmp.height, source: bmp, close: () => bmp.close() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Hindi mabasa ang larawan."));
        el.src = url;
      });
      return {
        width: img.naturalWidth,
        height: img.naturalHeight,
        source: img,
        close: () => {},
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export async function prepareImage(file: File): Promise<ProjectImage> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Hindi larawan ang file na ito.");
  }
  const loaded = await load(file);
  try {
    if (loaded.width < 1 || loaded.height < 1) throw new Error("Walang laman ang larawan.");
    const scale = Math.min(1, MAX_SIDE / Math.max(loaded.width, loaded.height));
    const width = Math.max(1, Math.round(loaded.width * scale));
    const height = Math.max(1, Math.round(loaded.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Hindi magamit ang canvas sa browser na ito.");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(loaded.source, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.88)
    );
    if (!blob) throw new Error("Hindi nagawang i-save ang larawan.");
    return { id: crypto.randomUUID(), name: file.name.slice(0, 80), blob, width, height };
  } finally {
    loaded.close();
  }
}
