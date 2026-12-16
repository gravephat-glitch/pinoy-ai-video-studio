import { useEffect, useRef, useState } from "react";
import type { ProjectImage } from "./images";
import type { Clip, FitMode } from "./engine";
import { EFFECTS, exportSize, formatSize, renderFrame } from "./engine";
import { canExport, exportWebM } from "./exporter";

type Props = {
  images: ProjectImage[];
  format: string;
  onClose: () => void;
  onSaveCaptions?: (map: Record<string, string>) => void;
};

type Result = { url: string; size: number; name: string };

const selectStyle = {
  background: "#050b18",
  color: "#e8efff",
  border: "1px solid #1d3466",
  borderRadius: 10,
  padding: "6px 8px",
} as const;

export default function Preview({ images, format, onClose, onSaveCaptions }: Props) {
  const size = formatSize(format);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const clipsRef = useRef<Clip[]>([]);
  const elapsedRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<Result | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [secPer, setSecPer] = useState(4);
  const [mode, setMode] = useState<FitMode>("fill");
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [exportError, setExportError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const perMs = secPer * 1000;
  const total = images.length * perMs;
  const exportOk = canExport();
  const maxW = format === "16:9" ? 560 : 360;
  const imagesKey = images.map((i) => i.id).join(",");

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
    if (ready) draw(elapsedRef.current);
  }, [ready, secPer, mode]);

  useEffect(() => {
    if (!playing || !ready) return;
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
    return () => cancelAnimationFrame(raf);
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

  async function doExport() {
    if (!ready || exporting) return;
    setPlaying(false);
    setExportError("");
    clearResult();
    setExporting(true);
    setProgress(0);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const dim = exportSize(format);
      const blob = await exportWebM({
        clips: clipsRef.current,
        width: dim.width,
        height: dim.height,
        perMs,
        mode,
        onProgress: setProgress,
        signal: ctrl.signal,
      });
      const r: Result = {
        url: URL.createObjectURL(blob),
        size: blob.size,
        name: `pinoy-video-${Date.now()}.webm`,
      };
      resultRef.current = r;
      setResult(r);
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
          ? "Photo animation preview (hindi AI video). Wala pang tunog."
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

      <div style={{ marginTop: 12, textAlign: "center" }}>
        {exportOk ? (
          exporting ? (
            <>
              <p className="muted">
                Nire-record... {progress}%. Huwag i-lock ang screen o magpalit ng app.
              </p>
              <button className="ghost small" onClick={() => abortRef.current?.abort()}>
                Itigil
              </button>
            </>
          ) : (
            <button className="primary" onClick={doExport} disabled={!ready}>
              ⬇ I-export (WebM, 720p)
            </button>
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
            WebM · {(result.size / 1048576).toFixed(1)} MB · walang tunog pa
          </p>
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
