import type { Clip, FitMode } from "./engine";

export type ExportAudio = {
  voice?: { blob: Blob; volume: number };
  music?: { blob: Blob; volume: number };
};

export type ExportOptions = {
  clips: Clip[];
  width: number;
  height: number;
  perMs: number;
  mode: FitMode;
  audio?: ExportAudio;
  onProgress: (percent: number) => void;
  signal?: AbortSignal;
};
