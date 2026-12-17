import type { Scene } from "./planner";
import type { Project } from "./db";

export type SyncedProject = Project & {
  durationSec?: number;
  mood?: string;
  format?: string;
  scenes?: Scene[];
  source?: string;
};

const TOKEN_KEY = "pinoy_app_token";

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && isFinite(v) ? v : fallback;
}

function toScene(raw: any, i: number): Scene {
  return {
    number: num(raw?.number, i + 1),
    title: str(raw?.title, 100),
    seconds: num(raw?.seconds, 0),
    description: str(raw?.description, 600),
    camera: str(raw?.camera, 100),
    overlay: str(raw?.overlay, 200),
    transition: str(raw?.transition, 100),
  };
}

export function toProject(raw: any): SyncedProject | null {
  if (!raw || typeof raw.id !== "string" || raw.id.length === 0 || raw.id.length > 64) {
    return null;
  }
  const title = str(raw.title, 100);
  if (!title) return null;
  const scenes = Array.isArray(raw.scenes) ? raw.scenes.slice(0, 20).map(toScene) : [];
  return {
    id: raw.id,
    title,
    description: str(raw.idea, 500),
    createdAt: num(raw.createdAt, Date.now()),
    durationSec: num(raw.durationSec, 30),
    mood: str(raw.mood, 30),
    format: str(raw.format, 10),
    scenes,
    source: "claude",
  };
}

export async function reportStatus(
  token: string,
  id: string,
  status: "received_by_app" | "exported",
  extra?: { sizeBytes?: number; withAudio?: boolean }
): Promise<void> {
  try {
    await fetch("/api/projects/status", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ id, status, ...extra }),
    });
  } catch {
    /* hindi mahalaga kung hindi naiulat */
  }
}

export function reportExport(id: string, sizeBytes: number, withAudio: boolean): void {
  let token = "";
  try {
    token = localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    token = "";
  }
  if (!token) return;
  void reportStatus(token, id, "exported", { sizeBytes: Math.round(sizeBytes), withAudio });
}

export async function fetchProjects(
  token: string
): Promise<{ ok: true; projects: SyncedProject[] } | { ok: false; message: string }> {
  try {
    const res = await fetch("/api/projects", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.status === 401) return { ok: false, message: "Mali ang password (APP_TOKEN)." };
    if (res.status === 503) return { ok: false, message: "Hindi pa naka-set up ang server." };
    if (!res.ok) return { ok: false, message: `May error sa server (${res.status}).` };
    const data = await res.json();
    const list = Array.isArray(data?.projects) ? data.projects : [];
    const projects = list
      .map(toProject)
      .filter((p: SyncedProject | null): p is SyncedProject => p !== null);
    for (const raw of list) {
      if (raw && raw.status === "waiting_for_app" && typeof raw.id === "string") {
        void reportStatus(token, raw.id, "received_by_app");
      }
    }
    return { ok: true, projects };
  } catch {
    return { ok: false, message: "Walang koneksyon o hindi naabot ang server." };
  }
}
