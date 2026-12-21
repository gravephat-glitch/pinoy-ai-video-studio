import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import type { ProjectAudio, ProjectImage, StudioProject } from "./images";
import { MAX_IMAGES, prepareImage } from "./images";
import Preview from "./Preview";

type Props = {
  project: StudioProject;
  onSave: (p: StudioProject) => Promise<void>;
  onRemove: (id: string) => void;
  onError: (msg: string) => void;
};

export default function ProjectCard({ project, onSave, onRemove, onError }: Props) {
  const images = project.images ?? [];
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const made: Record<string, string> = {};
    for (const img of project.images ?? []) {
      made[img.id] = URL.createObjectURL(img.blob);
    }
    setUrls(made);
    return () => {
      Object.values(made).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [project.images]);

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    const room = MAX_IMAGES - images.length;
    if (room <= 0) {
      onError(`Hanggang ${MAX_IMAGES} larawan lang kada project.`);
      return;
    }
    setBusy(true);
    const added: ProjectImage[] = [];
    let skipped = Math.max(0, files.length - room);
    for (const f of files.slice(0, room)) {
      try {
        added.push(await prepareImage(f));
      } catch {
        skipped++;
      }
    }
    try {
      if (added.length > 0) {
        await onSave({ ...project, images: [...images, ...added] });
      }
      if (skipped > 0) onError(`${skipped} larawan ang hindi nadagdag.`);
    } catch {
      onError("Hindi na-save ang mga larawan sa phone.");
    }
    setBusy(false);
  }

  async function removeImage(id: string) {
    try {
      await onSave({ ...project, images: images.filter((i) => i.id !== id) });
    } catch {
      onError("Hindi nabura ang larawan.");
    }
  }

  async function saveCaptions(map: Record<string, string>) {
    try {
      await onSave({
        ...project,
        images: images.map((i) => ({ ...i, caption: (map[i.id] ?? i.caption ?? "").trim() })),
      });
    } catch {
      onError("Hindi na-save ang teksto.");
    }
  }

  async function saveImages(next: ProjectImage[]) {
    try {
      await onSave({ ...project, images: next });
    } catch {
      onError("Hindi na-save ang mga pagbabago sa timeline.");
    }
  }

  async function changeFormat(f: string) {
    try {
      await onSave({ ...project, exportFormat: f });
    } catch {
      onError("Hindi na-save ang platform.");
    }
  }

  async function saveAudio(a: ProjectAudio) {
    try {
      await onSave({ ...project, audio: a });
    } catch {
      onError("Hindi na-save ang audio sa phone.");
    }
  }

  return (
    <div className="card">
      <strong>{project.title}</strong>
      {project.source === "claude" && (
        <p className="muted">Galing kay Claude (template, hindi AI)</p>
      )}
      {project.description && <p className="muted">{project.description}</p>}

      {project.scenes && project.scenes.length > 0 && (
        <>
          <p className="muted">
            {project.format} · {project.durationSec}s · {project.mood} ·{" "}
            {project.scenes.length} eksena
          </p>
          <details>
            <summary>Tingnan ang storyboard (template, hindi AI)</summary>
            {project.scenes.map((s) => (
              <div key={s.number} style={{ marginTop: 10 }}>
                <strong>
                  {s.number}. {s.title} ({s.seconds}s)
                </strong>
                <p className="muted">{s.description}</p>
                <p className="muted">Camera: {s.camera}</p>
                <p className="muted">Transition: {s.transition}</p>
                {s.overlay && <p className="muted">Text: {s.overlay}</p>}
              </div>
            ))}
          </details>
        </>
      )}

      <p className="muted" style={{ marginTop: 14 }}>
        Mga Larawan ({images.length}/{MAX_IMAGES})
      </p>
      {images.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 8,
            marginBottom: 8,
          }}
        >
          {images.map((img) => (
            <div key={img.id} style={{ position: "relative" }}>
              {urls[img.id] && (
                <img
                  src={urls[img.id]}
                  alt={img.name}
                  style={{
                    width: "100%",
                    aspectRatio: "1",
                    objectFit: "cover",
                    borderRadius: 8,
                    display: "block",
                  }}
                />
              )}
              <button
                onClick={() => removeImage(img.id)}
                aria-label="Burahin ang larawan"
                style={{
                  position: "absolute",
                  top: 4,
                  right: 4,
                  padding: "2px 8px",
                  borderRadius: 8,
                  background: "rgba(5,11,24,0.8)",
                  color: "#e8efff",
                  fontSize: "0.9rem",
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {showPreview && images.length > 0 && (
        <Preview
          images={images}
          format={project.exportFormat ?? project.format ?? "9:16"}
          audio={project.audio}
          projectId={project.id}
          onClose={() => setShowPreview(false)}
          onSaveCaptions={saveCaptions}
          onSaveAudio={saveAudio}
          onSaveImages={saveImages}
          onChangeFormat={changeFormat}
        />
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={onPick}
        style={{ display: "none" }}
      />
      <div style={{ marginTop: 8 }}>
        <button
          className="ghost small"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          style={{ marginRight: 8 }}
        >
          {busy ? "Inihahanda..." : "+ Magdagdag ng larawan"}
        </button>
        <button
          className="ghost small"
          onClick={() => setShowPreview(true)}
          disabled={images.length === 0}
          style={{ marginRight: 8 }}
        >
          ▶ I-preview
        </button>
        <button className="ghost small" onClick={() => onRemove(project.id)}>
          Burahin
        </button>
      </div>
    </div>
  );
}
