import { useEffect, useState } from "react";
import type { Project } from "./db";
import { listProjects, addProject, deleteProject } from "./db";
import type { Scene } from "./planner";
import { generateStoryboard } from "./planner";

type FullProject = Project & {
  durationSec?: number;
  mood?: string;
  format?: string;
  scenes?: Scene[];
};

const selectStyle = {
  width: "100%",
  background: "#050b18",
  color: "#e8efff",
  border: "1px solid #1d3466",
  borderRadius: 10,
  padding: 12,
  margin: "8px 0",
  fontSize: "1rem",
} as const;

export default function App() {
  const [projects, setProjects] = useState<FullProject[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [durationSec, setDurationSec] = useState(30);
  const [mood, setMood] = useState("Masaya");
  const [format, setFormat] = useState("9:16");
  const [error, setError] = useState("");

  async function refresh() {
    try {
      setProjects((await listProjects()) as FullProject[]);
    } catch {
      setError("Hindi mabasa ang local storage ng browser na ito.");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function save() {
    if (!title.trim()) {
      setError("Maglagay ng pangalan ng project.");
      return;
    }
    try {
      const project: FullProject = {
        id: crypto.randomUUID(),
        title: title.trim(),
        description: description.trim(),
        createdAt: Date.now(),
        durationSec,
        mood,
        format,
        scenes: generateStoryboard({ idea: description, durationSec, mood }),
      };
      await addProject(project);
      setTitle("");
      setDescription("");
      setError("");
      setShowForm(false);
      refresh();
    } catch {
      setError("Hindi na-save ang project. Subukan ulit.");
    }
  }

  async function remove(id: string) {
    try {
      await deleteProject(id);
      refresh();
    } catch {
      setError("Hindi nabura ang project.");
    }
  }

  return (
    <div className="app">
      <header className="header">
        <h1>
          PINoy <span>AI VIDEO</span> STUDIO
        </h1>
        <p>Gumawa ng sarili mong video, libre at sa phone mo lang.</p>
      </header>

      <button className="primary" onClick={() => setShowForm(true)}>
        + Bagong Project
      </button>

      {error && <div className="error">{error}</div>}

      {showForm && (
        <div className="card">
          <h2>Bagong Project</h2>
          <input
            placeholder="Pangalan ng project"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            placeholder="Ideya ng video (hal. Isang araw sa palengke)"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <label className="muted">Haba ng video</label>
          <select
            style={selectStyle}
            value={durationSec}
            onChange={(e) => setDurationSec(Number(e.target.value))}
          >
            <option value={15}>15 segundo</option>
            <option value={30}>30 segundo</option>
            <option value={45}>45 segundo</option>
            <option value={60}>60 segundo</option>
          </select>
          <label className="muted">Mood</label>
          <select style={selectStyle} value={mood} onChange={(e) => setMood(e.target.value)}>
            <option>Masaya</option>
            <option>Dramatiko</option>
            <option>Cinematic</option>
            <option>Informative</option>
          </select>
          <label className="muted">Format</label>
          <select style={selectStyle} value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="9:16">9:16 (TikTok, Reels)</option>
            <option value="16:9">16:9 (YouTube)</option>
            <option value="1:1">1:1 (Square)</option>
          </select>
          <div className="row">
            <button className="primary" onClick={save}>
              I-save at Gumawa ng Storyboard
            </button>
            <button className="ghost" onClick={() => setShowForm(false)}>
              Kanselahin
            </button>
          </div>
        </div>
      )}

      <section>
        <h2>Mga Project Mo</h2>
        {projects.length === 0 ? (
          <p className="muted">Wala pang project. Pindutin ang "Bagong Project".</p>
        ) : (
          projects.map((p) => (
            <div className="card" key={p.id}>
              <strong>{p.title}</strong>
              {p.description && <p className="muted">{p.description}</p>}
              {p.scenes && (
                <>
                  <p className="muted">
                    {p.format} · {p.durationSec}s · {p.mood} · {p.scenes.length} eksena
                  </p>
                  <details>
                    <summary>Tingnan ang storyboard (template, hindi AI)</summary>
                    {p.scenes.map((s) => (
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
              <button className="ghost small" onClick={() => remove(p.id)}>
                Burahin
              </button>
            </div>
          ))
        )}
      </section>

      <section>
        <h2>Mga Engine</h2>
        <div className="card">
          <strong>Photo Animation (Libre)</strong>
          <p className="muted">Susunod na phase. Hindi pa gumagana.</p>
        </div>
        <div className="card">
          <strong>Totoong AI Video</strong>
          <p className="muted">Hindi available. Walang GPU provider na naka-set up.</p>
        </div>
      </section>
    </div>
  );
}
