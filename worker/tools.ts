import { generateStoryboard } from "../src/planner";
import type { Scene } from "../src/planner";

export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  list(options: { prefix?: string; limit?: number }): Promise<{ keys: { name: string }[] }>;
}

export const MOODS = ["Masaya", "Dramatiko", "Cinematic", "Informative"] as const;
export const FORMATS = ["9:16", "16:9", "1:1"] as const;
export const TEMPLATES = [
  { id: "vlog-30", name: "Vlog 30 segundo", durationSec: 30, format: "9:16" },
  { id: "promo-15", name: "Promo 15 segundo", durationSec: 15, format: "9:16" },
  { id: "story-60", name: "Kwento 60 segundo", durationSec: 60, format: "16:9" },
];

export type ProjectStatus = "waiting_for_app" | "received_by_app" | "exported";

export type Manifest = {
  id: string;
  title: string;
  idea: string;
  durationSec: number;
  mood: string;
  format: string;
  kind: "template_storyboard";
  status: ProjectStatus;
  createdAt: number;
  updatedAt?: number;
  scenes: Scene[];
  exportedAt?: number;
  exportSizeBytes?: number;
  exportWithAudio?: boolean;
};

type Job = {
  id: string;
  projectId: string;
  kind: "photo_animation";
  createdAt: number;
};

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const THIRTY_DAYS = 60 * 60 * 24 * 30;
const projectKey = (id: string) => `project:${id}`;
const jobKey = (id: string) => `job:${id}`;

function fail<T>(error: string): Result<T> {
  return { ok: false, error };
}

async function loadProject(kv: KvLike, id: string): Promise<Manifest | null> {
  const raw = await kv.get(projectKey(id));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Manifest;
  } catch {
    return null;
  }
}

async function saveProject(kv: KvLike, m: Manifest): Promise<void> {
  await kv.put(projectKey(m.id), JSON.stringify(m), { expirationTtl: THIRTY_DAYS });
}

export async function createProject(
  kv: KvLike,
  input: { title: string; idea: string; durationSec: number; mood: string; format: string }
) {
  const id = crypto.randomUUID();
  const now = Date.now();
  const manifest: Manifest = {
    id,
    title: input.title,
    idea: input.idea,
    durationSec: input.durationSec,
    mood: input.mood,
    format: input.format,
    kind: "template_storyboard",
    status: "waiting_for_app",
    createdAt: now,
    updatedAt: now,
    scenes: generateStoryboard({
      idea: input.idea,
      durationSec: input.durationSec,
      mood: input.mood,
    }),
  };
  await saveProject(kv, manifest);
  return { id, title: manifest.title, status: manifest.status, sceneCount: manifest.scenes.length };
}

export type SceneInput = {
  title: string;
  description: string;
  camera: string;
  overlay?: string;
  transition: string;
  seconds?: number;
};

export async function updateProject(
  kv: KvLike,
  input: { id: string; title?: string; scenes?: SceneInput[] }
): Promise<Result<{ id: string; title: string; status: ProjectStatus; sceneCount: number }>> {
  const m = await loadProject(kv, input.id);
  if (!m) return fail("Hindi nahanap ang project na ito (baka lumipas na ang 30 araw).");
  if (input.title !== undefined) m.title = input.title;
  if (input.scenes !== undefined) {
    const fallback = m.scenes.length ? m.durationSec / m.scenes.length : 5;
    m.scenes = input.scenes.map((s, i) => ({
      number: i + 1,
      title: s.title,
      seconds: s.seconds ?? Math.round(fallback * 10) / 10,
      description: s.description,
      camera: s.camera,
      overlay: s.overlay ?? "",
      transition: s.transition,
    }));
  }
  m.status = "waiting_for_app";
  m.updatedAt = Date.now();
  await saveProject(kv, m);
  return { ok: true, data: { id: m.id, title: m.title, status: m.status, sceneCount: m.scenes.length } };
}

export async function listProjects(kv: KvLike) {
  const listed = await kv.list({ prefix: "project:", limit: 20 });
  const items = await Promise.all(
    listed.keys.map(async (k) => {
      const raw = await kv.get(k.name);
      if (!raw) return null;
      try {
        const m = JSON.parse(raw) as Manifest;
        return {
          id: m.id,
          title: m.title,
          status: m.status,
          createdAt: m.createdAt,
          updatedAt: m.updatedAt ?? m.createdAt,
        };
      } catch {
        return null;
      }
    })
  );
  return { projects: items.filter(Boolean) };
}

export async function listManifests(kv: KvLike): Promise<Manifest[]> {
  const listed = await kv.list({ prefix: "project:", limit: 20 });
  const rows = await Promise.all(
    listed.keys.map(async (k) => {
      const raw = await kv.get(k.name);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as Manifest;
      } catch {
        return null;
      }
    })
  );
  return rows.filter((r): r is Manifest => r !== null);
}

export async function submitJob(
  kv: KvLike,
  input: { projectId: string; kind: "photo_animation" | "ai_video" }
): Promise<Result<Record<string, unknown>>> {
  if (input.kind === "ai_video") {
    return fail(
      "Hindi available ang totoong AI video: walang GPU provider na naka-configure. Walang video na gagawin at walang job na ginawa."
    );
  }
  const m = await loadProject(kv, input.projectId);
  if (!m) return fail("Hindi nahanap ang project na ito.");
  const job: Job = {
    id: crypto.randomUUID(),
    projectId: m.id,
    kind: "photo_animation",
    createdAt: Date.now(),
  };
  await kv.put(jobKey(job.id), JSON.stringify(job), { expirationTtl: THIRTY_DAYS });
  return {
    ok: true,
    data: {
      jobId: job.id,
      projectId: m.id,
      kind: "photo_animation",
      status: m.status,
      note: "Walang video na ginagawa sa server. Kailangang i-sync ng user ang project sa app, magdagdag ng larawan, at i-export sa sarili niyang phone.",
    },
  };
}

export async function jobStatus(
  kv: KvLike,
  jobId: string
): Promise<Result<Record<string, unknown>>> {
  const raw = await kv.get(jobKey(jobId));
  if (!raw) return fail("Hindi nahanap ang job na ito.");
  let job: Job;
  try {
    job = JSON.parse(raw) as Job;
  } catch {
    return fail("Sira ang record ng job na ito.");
  }
  const m = await loadProject(kv, job.projectId);
  return {
    ok: true,
    data: {
      jobId: job.id,
      projectId: job.projectId,
      kind: job.kind,
      status: m ? m.status : "project_not_found",
      updatedAt: m?.updatedAt ?? m?.createdAt ?? null,
    },
  };
}

export async function exportStatus(
  kv: KvLike,
  projectId: string
): Promise<Result<Record<string, unknown>>> {
  const m = await loadProject(kv, projectId);
  if (!m) return fail("Hindi nahanap ang project na ito.");
  return {
    ok: true,
    data: {
      projectId: m.id,
      title: m.title,
      status: m.status,
      exported: m.status === "exported",
      exportedAt: m.exportedAt ?? null,
      exportSizeBytes: m.exportSizeBytes ?? null,
      exportWithAudio: m.exportWithAudio ?? null,
      note:
        m.status === "exported"
          ? "Na-export ng app ang video sa phone ng user. Wala sa server ang video file."
          : m.status === "received_by_app"
          ? "Nakuha na ng app ang project pero wala pang na-export na video."
          : "Hindi pa nakukuha ng app ang project (kailangan ng Sync).",
    },
  };
}

export async function applyStatusReport(
  kv: KvLike,
  input: { id: string; status: "received_by_app" | "exported"; sizeBytes?: number; withAudio?: boolean }
): Promise<Result<{ id: string; status: ProjectStatus }>> {
  const m = await loadProject(kv, input.id);
  if (!m) return fail("not_found");
  if (input.status === "exported") {
    m.status = "exported";
    m.exportedAt = Date.now();
    if (input.sizeBytes !== undefined) m.exportSizeBytes = input.sizeBytes;
    if (input.withAudio !== undefined) m.exportWithAudio = input.withAudio;
  } else if (m.status === "waiting_for_app") {
    m.status = "received_by_app";
  }
  m.updatedAt = Date.now();
  await saveProject(kv, m);
  return { ok: true, data: { id: m.id, status: m.status } };
}

export function scriptTemplate(input: { idea: string; durationSec: number; mood: string }) {
  const idea = input.idea.trim();
  const scenes = generateStoryboard(input);
  const middle: Record<string, (i: number) => string> = {
    Masaya: () => `Tingnan mo ito: ${idea}!`,
    Dramatiko: () => `Sa likod ng ${idea}, may kwentong hindi mo inaasahan.`,
    Cinematic: () => `Dahan-dahang masdan ang ${idea}.`,
    Informative: () => `Narito ang mahalagang bahagi ng ${idea}.`,
  };
  const pickMiddle = middle[input.mood] ?? middle.Masaya;
  return {
    kind: "template_script",
    lines: scenes.map((s, i) => ({
      scene: s.number,
      title: s.title,
      seconds: s.seconds,
      narration:
        i === 0
          ? `Alam mo ba ang tungkol sa ${idea}?`
          : i === scenes.length - 1
          ? "Sundan, i-like, at i-share kung nagustuhan mo!"
          : pickMiddle(i),
    })),
    note: "Template lang ito, hindi AI na script. Pwedeng isulat ni Claude ang mas magandang bersyon at i-save gamit ang update_video_project.",
  };
}

const CAMERA_EN: Record<string, string> = {
  "Dahan-dahang zoom in": "slow zoom in",
  "Pan pakaliwa": "pan left",
  "Pan pakanan": "pan right",
  "Zoom out": "zoom out",
  "Tilt pataas": "tilt up",
  "Static (walang galaw)": "static shot",
};

const MOOD_EN: Record<string, string> = {
  Masaya: "cheerful, bright colors",
  Dramatiko: "dramatic lighting, strong contrast",
  Cinematic: "cinematic, shallow depth of field, film look",
  Informative: "clean, clear, documentary look",
};

const FORMAT_EN: Record<string, string> = {
  "9:16": "vertical 9:16 composition",
  "16:9": "horizontal 16:9 composition",
  "1:1": "square 1:1 composition",
};

export function scenePrompts(input: {
  idea: string;
  durationSec: number;
  mood: string;
  format: string;
}) {
  const idea = input.idea.trim();
  const scenes = generateStoryboard(input);
  return {
    kind: "template_scene_prompts",
    prompts: scenes.map((s, i) => {
      const stage =
        i === 0
          ? "attention-grabbing opening shot"
          : i === scenes.length - 1
          ? "closing shot with a friendly call to action"
          : `scene ${s.number} of the story`;
      return {
        scene: s.number,
        title: s.title,
        prompt: `${idea}, ${stage}, ${MOOD_EN[input.mood] ?? MOOD_EN.Masaya}, ${
          FORMAT_EN[input.format] ?? FORMAT_EN["9:16"]
        }, intended camera movement: ${CAMERA_EN[s.camera] ?? "slow zoom in"}, high quality photo`,
      };
    }),
    note: "Para ito sa image generator na pipiliin mo. Hindi ito gumagawa ng larawan o video.",
  };
}
