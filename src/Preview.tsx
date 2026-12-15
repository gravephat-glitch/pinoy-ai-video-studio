import { useEffect, useRef, useState } from "react";
import type { ProjectImage } from "./images";
import type { Clip } from "./engine";
import { EFFECTS, formatSize, renderFrame } from "./engine";

type Props = {
  images: ProjectImage[];
  format: string;
  onClose: () => void;
};

export default function Preview({ images, format, onClose }: Props) {
  const size = formatSize(format);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const clipsRef = useRef<Clip[]>([]);
  const elapsedRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [secPer, setSecPer] = useState(4);
  const perMs = secPer * 1000;
  const total = images.length * perMs;

  function draw(t: number) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderFrame(ctx, size.width, size.height, clipsRef.current, perMs, t);
    if (barRef.current) {
      barRef.current.style.width = `${Math.min(100, (t / total) * 100)}%`;
    }
  }

  useEffect(() => {
    let cancelled = false;
    const made: ImageBitmap[] = [];
    setReady(false);
    setError("");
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
  }, [images]);

  useEffect(() => {
    if (ready) draw(elapsedRef.current);
  }, [ready, secPer]);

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
  }, [playing, ready, perMs]);

  function toggle() {
    if (!ready) return;
    if (!playing && elapsedRef.current >= total - 1) elapsedRef.current = 0;
    setPlaying(!playing);
  }

  function restart() {
    if (!ready) return;
    elapsedRef.current = 0;
    setPlaying(true);
  }

  function changeSeconds(value: number) {
    elapsedRef.current = 0;
    setPlaying(false);
    setSecPer(value);
  }

  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #16284f" }}>
      <canvas
        ref={canvasRef}
        width={size.width}
        height={size.height}
        style={{
          width: "100%",
          maxWidth: format === "16:9" ? 560 : 360,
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
          maxWidth: format === "16:9" ? 560 : 360,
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
          ? "Photo animation preview (hindi AI video). Wala pang tunog at text."
          : "Inihahanda ang mga larawan..."}
      </p>
      <div className="row" style={{ justifyContent: "center", flexWrap: "wrap" }}>
        <button className="ghost small" onClick={toggle} disabled={!ready}>
          {playing ? "⏸ Pause" : "▶ Play"}
        </button>
        <button className="ghost small" onClick={restart} disabled={!ready}>
          ↺ Ulitin
        </button>
        <select
          value={secPer}
          onChange={(e) => changeSeconds(Number(e.target.value))}
          aria-label="Segundo bawat larawan"
          style={{
            background: "#050b18",
            color: "#e8efff",
            border: "1px solid #1d3466",
            borderRadius: 10,
            padding: "6px 8px",
          }}
        >
          <option value={3}>3s bawat larawan</option>
          <option value={4}>4s bawat larawan</option>
          <option value={5}>5s bawat larawan</option>
        </select>
        <button className="ghost small" onClick={onClose}>
          ✕ Isara
        </button>
      </div>
    </div>
  );
}
