import { useEffect, useState } from "react";
import type { Project } from "./db";
import { listProjects, addProject, deleteProject } from "./db";

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");

  async function refresh() {
    try {
      setProjects(await listProjects());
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
      await addProject({
        id: crypto.randomUUID(),
        title: title.trim(),
        description: description.trim(),
        createdAt: Date.now(),
      });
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
            placeholder="Ilarawan ang video (opsyonal)"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="row">
            <button className="primary" onClick={save}>
              I-save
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
