import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import type { ProjectAudio, ProjectImage } from "./images";
import { DEFAULT_AUDIO } from "./images";
import type { Clip, FitMode } from "./engine";
import { EFFECTS, exportSize, formatSize, renderFrame } from "./engine";
import { canExport, exportAuto } from "./exporter";
import type { ExportMethod } from "./exporter";
import { canEncode } from "./encode";
import { reportExport } from "./sync";
import { prepareAudio } from "./audio";

type Props = {
  images: ProjectImage[];
  format: string;
  audio?: ProjectAudio;
  projectId?: string;
  onClose: () => void;
  onSaveCaptions?: (map: Record<string, string>) => void;
  onSaveAudio?: (a: ProjectAudio) => void;
};

type Result = {
  url: string;
  size: number;
  name: string;
  withAudio: boolean;
  method: ExportMethod;
  seconds: number;
  note?: string;
};
type Kind = "voice" | "music";

const selectStyle = {
  background: "#050b18",
  color: "#e8efff",
  border: "1px solid #1d3466",
  borderRadius: 10,
  padding: "6px 8px",
} as const;

export default function Preview({
  images,
  format,
  audio: initialAudio,
  projectId,
  onClose,
  onSaveCaptions,
  onSaveAudio,
}: Props) {
  const size = formatSize(format);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const clipsRef = useRef<Clip[]>([]);
  const elapsedRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<Result | null>(null);
  const voiceElRef = useRef<HTMLAudioElement | null>(null);
  const musicElRef = useRef<HTMLAudioElement | null>(null);
  const voiceInputRef = useRef<HTMLInputElement>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [secPer, setSecPer] = useState(4);
  const [mode, setMode] = useState<FitMode>("fill");
  const [quality, setQuality] = useState<"720" | "540">("720");
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [exportError, setExportError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const [audio, setAudio] = useState<ProjectAudio>(initialAudio ?? DEFAULT_AUDIO);
  const [audioError, setAudioError] = useState("");
  const perMs = secPer * 1000;
  const total = images.length * perMs;
  const exportOk = canEncode() || canExport();
  const maxW = format === "16:9" ? 560 : 360;
  const imagesKey = images.map((i) => i.id).join(",");
  const voiceBlob = audio.voice?.blob;
  const musicBlob = audio.music?.blob;

  function draw(t: number) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderFrame(ctx, size.width, size.height, clipsRef.current, perMs, t, mode);
    if (barRef.current) {
      barRef.current.style.width = `${Math.min(100, (t / total) * 100)}%`;
    }
  }

  function clearResult() {
    if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    resultRef.current = null;
    setResult(null);
  }

  useEffect(() => {
    let cancelled = false;
    const made: ImageBitmap[] = [];
    setReady(false);
    setError("");
    setCaptions(Object.fromEntries(images.map((i) => [i.id, i.caption ?? ""])));
    (async () => {
      try {
        for (const img of images) {
          made.push(await createImageBitmap(img.blob));
        }
        if (cancelled) {
          made.forEach((b) => b.close());
          return;
        }
        clipsRef.current = made.map((bitmap, i) => ({
          bitmap,
          effect: EFFECTS[i % EFFECTS.length],
          text: images[i].caption ?? "",
        }));
        setReady(true);
      } catch {
        if (!cancelled) setError("Hindi mabuksan ang mga larawan para sa preview.");
      }
    })();
    return () => {
      cancelled = true;
      clipsRef.current = [];
      made.forEach((b) => b.close());
    };
  }, [imagesKey]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    };
  }, []);

  useEffect(() => {
    if (!voiceBlob) {
      voiceElRef.current = null;
      return;
    }
    const url = URL.createObjectURL(voiceBlob);
    const el = new Audio(url);
    el.preload = "auto";
    voiceElRef.current = el;
    return () => {
      el.pause();
      URL.revokeObjectURL(url);
      if (voiceElRef.current === el) voiceElRef.current = null;
    };
  }, [voiceBlob]);

  useEffect(() => {
    if (!musicBlob) {
      musicElRef.current = null;
      return;
    }
    const url = URL.createObjectURL(musicBlob);
    const el = new Audio(url);
    el.preload = "auto";
    el.loop = true;
    musicElRef.current = el;
    return () => {
      el.pause();
      URL.revokeObjectURL(url);
      if (musicElRef.current === el) musicElRef.current = null;
    };
  }, [musicBlob]);

  useEffect(() => {
    if (voiceElRef.current) voiceElRef.current.volume = audio.voiceVol;
    if (musicElRef.current) musicElRef.current.volume = audio.musicVol;
  }, [audio.voiceVol, audio.musicVol, voiceBlob, musicBlob]);

  useEffect(() => {
    if (ready) draw(elapsedRef.current);
  }, [ready, secPer, mode]);

  useEffect(() => {
    if (!playing || !ready) return;
    const startSec = elapsedRef.current / 1000;
    const v = voiceElRef.current;
    const m = musicElRef.current;
    if (v) {
      try {
        v.currentTime = startSec;
      } catch {
        /* wala */
      }
      v.play().catch(() => {});
    }
    if (m) {
      try {
        const d = m.duration;
        m.currentTime = isFinite(d) && d > 0 ? startSec % d : 0;
      } catch {
        /* wala */
      }
      m.play().catch(() => {});
    }
    const startAt = performance.now() - elapsedRef.current;
    let raf = 0;
    const tick = (now: number) => {
      const el = now - startAt;
      if (el >= total) {
        elapsedRef.current = total;
        draw(total - 1);
        setPlaying(false);
        return;
      }
      elapsedRef.current = el;
      draw(el);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      v?.pause();
      m?.pause();
    };
  }, [playing, ready, perMs, mode]);

  function toggle() {
    if (!ready || exporting) return;
    if (!playing && elapsedRef.current >= total - 1) elapsedRef.current = 0;
    setPlaying(!playing);
  }

  function restart() {
    if (!ready || exporting) return;
    elapsedRef.current = 0;
    setPlaying(true);
  }

  function changeSeconds(value: number) {
    elapsedRef.current = 0;
    setPlaying(false);
    setSecPer(value);
    clearResult();
  }

  function changeMode(value: FitMode) {
    elapsedRef.current = 0;
    setPlaying(false);
    setMode(value);
    clearResult();
  }

  function changeCaption(index: number, id: string, value: string) {
    setCaptions((prev) => ({ ...prev, [id]: value }));
    if (clipsRef.current[index]) clipsRef.current[index].text = value;
    clearResult();
    if (!playing) draw(elapsedRef.current);
  }

  async function pickAudio(kind: Kind, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setAudioError("");
    try {
      const track = await prepareAudio(file);
      const next: ProjectAudio =
        kind === "voice" ? { ...audio, voice: track } : { ...audio, music: track };
      setPlaying(false);
      setAudio(next);
      clearResult();
      onSaveAudio?.(next);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : "Hindi nagamit ang audio file.");
    }
  }

  function removeAudio(kind: Kind) {
    const next: ProjectAudio =
      kind === "voice" ? { ...audio, voice: undefined } : { ...audio, music: undefined };
    setPlaying(false);
    setAudio(next);
    clearResult();
    onSaveAudio?.(next);
  }

  function changeVolume(kind: Kind, value: number) {
    setAudio((prev) =>
      kind === "voice" ? { ...prev, voiceVol: value } : { ...prev, musicVol: value }
    );
    clearResult();
  }

  async function doExport() {
    if (!ready || exporting) return;
    setPlaying(false);
    setExportError("");
    clearResult();
    setExporting(true);
    setProgress(0);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const withAudio = !!(audio.voice || audio.music);
    const startedAt = performance.now();
    try {
      const base = exportSize(format);
      const scale = quality === "540" ? 0.75 : 1;
      const width = Math.round((base.width * scale) / 2) * 2;
      const height = Math.round((base.height * scale) / 2) * 2;
      const out = await exportAuto({
        clips: clipsRef.current,
        width,
        height,
        perMs,
        mode,
        audio: {
          voice: audio.voice ? { blob: audio.voice.blob, volume: audio.voiceVol } : undefined,
          music: audio.music ? { blob: audio.music.blob, volume: audio.musicVol } : undefined,
        },
        onProgress: setProgress,
        signal: ctrl.signal,
      });
      const r: Result = {
        url: URL.createObjectURL(out.blob),
        size: out.blob.size,
        name: `pinoy-video-${Date.now()}.webm`,
        withAudio,
        method: out.method,
        seconds: Math.round((performance.now() - startedAt) / 100) / 10,
        note: out.fallbackReason,
      };
      resultRef.current = r;
      setResult(r);
      if (projectId) reportExport(projectId, out.blob.size, withAudio);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      setExportError(
        msg === "aborted"
          ? "Itinigil ang export."
          : msg || "Hindi nagawa ang export sa device na ito."
      );
    }
    abortRef.current = null;
    setExporting(false);
  }

  const voiceTooLong = !!audio.voice && audio.voice.durationSec > total / 1000 + 0.5;

  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #16284f" }}>
      <canvas
        ref={canvasRef}
        width={size.width}
        height={size.height}
        style={{
          width: "100%",
          maxWidth: maxW,
          height: "auto",
          display: "block",
          margin: "0 auto",
          borderRadius: 12,
          background: "#000",
        }}
      />
      <div
        style={{
          height: 4,
          background: "#16284f",
          borderRadius: 2,
          margin: "8px auto 0",
          maxWidth: maxW,
        }}
      >
        <div
          ref={barRef}
          style={{ height: 4, width: "0%", background: "#3b82f6", borderRadius: 2 }}
        />
      </div>
      <p className="muted" style={{ textAlign: "center" }}>
        {error
          ? error
          : ready
          ? `Photo animation preview (hindi AI video). Haba: ${Math.round(total / 1000)}s.`
          : "Inihahanda ang mga larawan..."}
      </p>
      <div className="row" style={{ justifyContent: "center", flexWrap: "wrap" }}>
        <button className="ghost small" onClick={toggle} disabled={!ready || exporting}>
          {playing ? "⏸ Pause" : "▶ Play"}
        </button>
        <button className="ghost small" onClick={restart} disabled={!ready || exporting}>
          ↺ Ulitin
        </button>
        <select
          style={selectStyle}
          value={secPer}
          disabled={exporting}
          onChange={(e) => changeSeconds(Number(e.target.value))}
          aria-label="Segundo bawat larawan"
        >
          <option value={3}>3s bawat larawan</option>
          <option value={4}>4s bawat larawan</option>
          <option value={5}>5s bawat larawan</option>
        </select>
        <select
          style={selectStyle}
          value={mode}
          disabled={exporting}
          onChange={(e) => changeMode(e.target.value as FitMode)}
          aria-label="Paano ilalagay ang larawan"
        >
          <option value="fill">Punuin ang frame</option>
          <option value="fit">Isama ang buong larawan</option>
        </select>
        <button className="ghost small" onClick={onClose} disabled={exporting}>
          ✕ Isara
        </button>
      </div>

      <div style={{ marginTop: 12 }}>
        <p className="muted">Teksto sa bawat larawan (opsyonal)</p>
        {images.map((img, i) => (
          <input
            key={img.id}
            placeholder={`Teksto para sa larawan ${i + 1}`}
            maxLength={100}
            value={captions[img.id] ?? ""}
            disabled={exporting}
            onChange={(e) => changeCaption(i, img.id, e.target.value)}
            onBlur={() => onSaveCaptions?.(captions)}
          />
        ))}
      </div>

      <div style={{ marginTop: 12 }}>
        <p className="muted">Tunog (opsyonal). Mag-upload ng sarili mong audio file.</p>
        {(["voice", "music"] as const).map((kind) => {
          const track = audio[kind];
          const label = kind === "voice" ? "Voiceover" : "Background music";
          const vol = kind === "voice" ? audio.voiceVol : audio.musicVol;
          const inputRef = kind === "voice" ? voiceInputRef : musicInputRef;
          return (
            <div key={kind} style={{ marginBottom: 12 }}>
              <p className="muted" style={{ margin: "4px 0" }}>
                {label}: {track ? `${track.name} (${track.durationSec}s)` : "wala"}
              </p>
              <input
                ref={inputRef}
                type="file"
                accept="audio/*"
                style={{ display: "none" }}
                onChange={(e) => pickAudio(kind, e)}
              />
              <button
                className="ghost small"
                disabled={exporting}
                onClick={() => inputRef.current?.click()}
                style={{ marginRight: 8 }}
              >
                {track ? "Palitan" : "+ Pumili ng audio"}
              </button>
              {track && (
                <button
                  className="ghost small"
                  disabled={exporting}
                  onClick={() => removeAudio(kind)}
                >
                  ✕ Alisin
                </button>
              )}
              {track && (
                <div style={{ marginTop: 6 }}>
                  <label className="muted">Lakas: {Math.round(vol * 100)}%</label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={vol}
                    disabled={exporting}
                    onChange={(e) => changeVolume(kind, Number(e.target.value))}
                    onPointerUp={() => onSaveAudio?.(audio)}
                    onKeyUp={() => onSaveAudio?.(audio)}
                    style={{ padding: 0, border: "none", background: "transparent" }}
                  />
                </div>
              )}
            </div>
          );
        })}
        {voiceTooLong && (
          <p className="muted">
            Mas mahaba ang voiceover ({audio.voice?.durationSec}s) kaysa sa video (
            {Math.round(total / 1000)}s). Puputulin ito sa dulo. Dagdagan ang segundo bawat
            larawan o magdagdag ng larawan.
          </p>
        )}
        {audio.music && (
          <p className="muted">
            Uulit-ulitin ang music hanggang matapos ang video, at hihina ito sa dulo.
          </p>
        )}
        {audioError && <div className="error">{audioError}</div>}
      </div>

      <div style={{ marginTop: 12, textAlign: "center" }}>
        {exportOk ? (
          exporting ? (
            <>
              <p className="muted">
                Ginagawa ang video... {progress}%. Huwag i-lock ang screen o magpalit ng app.
              </p>
              <button className="ghost small" onClick={() => abortRef.current?.abort()}>
                Itigil
              </button>
            </>
          ) : (
            <>
              <div style={{ marginBottom: 8 }}>
                <select
                  style={selectStyle}
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as "720" | "540")}
                  aria-label="Kalidad ng video"
                >
                  <option value="720">720p (mas malinaw)</option>
                  <option value="540">540p (mas mabilis)</option>
                </select>
              </div>
              <button className="primary" onClick={doExport} disabled={!ready}>
                ⬇ I-export (WebM, {quality}p)
              </button>
            </>
          )
        ) : (
          <p className="muted">
            Hindi suportado ng browser na ito ang pag-export ng WebM. Subukan ang Chrome.
          </p>
        )}
        {exportError && <div className="error">{exportError}</div>}
      </div>

      {result && (
        <div style={{ marginTop: 12 }}>
          <video
            src={result.url}
            controls
            playsInline
            style={{
              width: "100%",
              maxWidth: maxW,
              display: "block",
              margin: "0 auto",
              borderRadius: 12,
              background: "#000",
            }}
          />
          <p className="muted" style={{ textAlign: "center" }}>
            WebM · {(result.size / 1048576).toFixed(1)} MB ·{" "}
            {result.withAudio ? "may tunog" : "walang tunog"} ·{" "}
            {result.method === "smooth" ? "makinis, 30 fps" : "real-time (mas mababa ang fps)"} ·
            tumagal ng {result.seconds}s
          </p>
          {result.note && (
            <p className="muted" style={{ textAlign: "center" }}>
              Hindi nagamit ang makinis na paraan: {result.note}
            </p>
          )}
          <div style={{ textAlign: "center" }}>
            <a
              href={result.url}
              download={result.name}
              style={{
                display: "inline-block",
                border: "1px solid #1d3466",
                borderRadius: 12,
                padding: "8px 14px",
                color: "#e8efff",
                textDecoration: "none",
                fontSize: "0.9rem",
              }}
            >
              ⬇ I-download
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
