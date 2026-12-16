import type { AudioTrack } from "./images";

export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export async function prepareAudio(file: File): Promise<AudioTrack> {
  if (file.type && !file.type.startsWith("audio/")) {
    throw new Error("Hindi audio ang file na ito.");
  }
  if (file.size > MAX_AUDIO_BYTES) {
    throw new Error("Masyadong malaki ang audio file (hanggang 25 MB lang).");
  }
  const url = URL.createObjectURL(file);
  try {
    const duration = await new Promise<number>((resolve, reject) => {
      const a = new Audio();
      a.preload = "metadata";
      a.onloadedmetadata = () => resolve(a.duration);
      a.onerror = () => reject(new Error("Hindi mabasa ang audio file na ito."));
      a.src = url;
    });
    if (!isFinite(duration) || duration <= 0) {
      throw new Error("Hindi malaman ang haba ng audio file na ito.");
    }
    return {
      name: file.name.slice(0, 80),
      blob: file,
      durationSec: Math.round(duration * 10) / 10,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
