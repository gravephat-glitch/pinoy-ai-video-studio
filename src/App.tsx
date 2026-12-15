import { useEffect, useState } from "react";
import { listProjects, addProject, deleteProject } from "./db";
import { generateStoryboard } from "./planner";
import type { SyncedProject } from "./sync";
import { fetchProjects } from "./sync";

const TOKEN_KEY = "pinoy_app_token";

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

function readToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export default function App() {
  const [projects, setProjects] = useState<SyncedProject[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [durationSec, setDurationSec] = useState(30);
  const [mood, setMood] = useState("Masaya");
  const [format, setFormat] = useState("9:16");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [showSync, setShowSync] = useState(false);
  const [token, setToken] = useState(readToken);
  const [tokenInput, setTokenInput] = useState("");
  const [syncing, setSyncing] = useState(false);

  async function refresh() {
    try {
      setProjects((await listProjects()) as SyncedProject[]);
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
      const project: SyncedProject = {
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
      setInfo("");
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

  async function doSync() {
    const t = token || tokenInput.trim();
    if (!t) {
      setError("Ilagay muna ang password ng app.");
      return;
    }
    setSyncing(true);
    setError("");
    setInfo("");
    const result = await fetchProjects(t);
    if (!result.ok) {
      setError(result.message);
      setSyncing(false);
      return;
    }
    try {
      for (const p of result.projects) {
        await addProject(p);
      }
    } catch {
      setError("Hindi na-save ang mga project sa phone.");
      setSyncing(false);
      return;
    }
    if (!token) {
      try {
        localStorage.setItem(TOKEN_KEY, t);
        setToken(t);
      } catch {
        setInfo("Hindi na-save ang password sa browser na ito. I-type ulit sa susunod.");
      }
      setTokenInput("");
    }
    setInfo(`Na-sync ang ${result.projects.length} project mula kay Claude.`);
    setSyncing(false);
    refresh();
  }

  function forgetToken() {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* wala */
    }
    setToken("");
    setTokenInput("");
    setInfo("Nabura na ang password sa phone na ito.");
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

      <button
        className="ghost"
        style={{ width: "100%", marginTop: 10 }}
        onClick={() => setShowSync(!showSync)}
      >
        Sync mula kay Claude
      </button>

      {error && <div className="error">{error}</div>}
      {info && (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            {info}
          </p>
        </div>
      )}

      {showSync && (
        <div className="card">
          <h2>Sync mula kay Claude</h2>
          {token ? (
            <p className="muted">Naka-save na ang password sa phone na ito.</p>
          ) : (
            <>
              <p className="muted">
                I-type ang APP_TOKEN. Isang beses lang ito, at sa phone mo lang ito mase-save.
              </p>
              <input
                type="password"
                autoComplete="off"
                placeholder="APP_TOKEN"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
              />
            </>
          )}
          <div className="row">
            <button className="primary" onClick={doSync} disabled={syncing}>
              {syncing ? "Sini-sync..." : token ? "Sync ngayon" : "I-save at Sync"}
            </button>
            {token && (
              <button className="ghost" onClick={forgetToken}>
                Burahin ang password
              </button>
            )}
          </div>
        </div>
      )}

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
              {p.source === "claude" && (
                <p className="muted">Galing kay Claude (template, hindi AI)</p>
              )}
              {p.description && <p className="muted">{p.description}</p>}
              {p.scenes && p.scenes.length > 0 && (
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
