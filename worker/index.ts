import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import * as T from "./tools";
import { generateStoryboard } from "../src/planner";

interface Env {
  MCP_TOKEN?: string;
  APP_TOKEN?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
  JOBS: T.KvLike;
}

const idSchema = z.string().min(1).max(64);
const moodSchema = z.enum(T.MOODS);
const formatSchema = z.enum(T.FORMATS);
const ideaSchema = z.string().min(1).max(500);
const durationSchema = z.number().int().min(10).max(120);

const sceneSchema = z.object({
  title: z.string().min(1).max(100),
  description: z.string().min(1).max(600),
  camera: z.string().min(1).max(100),
  overlay: z.string().max(200).optional(),
  transition: z.string().min(1).max(100),
  seconds: z.number().min(1).max(60).optional(),
});

const statusBody = z.object({
  id: idSchema,
  status: z.enum(["received_by_app", "exported"]),
  sizeBytes: z.number().int().min(0).max(2_000_000_000).optional(),
  withAudio: z.boolean().optional(),
});

function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

function err(message: string) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
    isError: true,
  };
}

function fromResult(r: T.Result<unknown>) {
  return r.ok ? ok(r.data) : err(r.error);
}

function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function bearerOk(request: Request, expected: string): boolean {
  const auth = request.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  return safeEqual(token, expected);
}

function createServer(env: Env) {
  const server = new McpServer({ name: "pinoy-ai-video-studio", version: "0.4.0" });

  server.registerTool(
    "list_video_templates",
    { description: "Ilista ang mga available na video template (libreng template, hindi AI)." },
    async () => ok({ templates: T.TEMPLATES })
  );

  server.registerTool(
    "generate_video_script",
    {
      description:
        "Gumawa ng template na script (narration bawat eksena) mula sa ideya. Template lang ito, hindi AI. Pwedeng isulat ni Claude ang mas magandang bersyon at i-save gamit ang update_video_project.",
      inputSchema: { idea: ideaSchema, durationSec: durationSchema, mood: moodSchema },
    },
    async (a) => ok(T.scriptTemplate(a))
  );

  server.registerTool(
    "create_storyboard",
    {
      description: "Gumawa ng template storyboard mula sa ideya. Hindi ito AI-generated na video.",
      inputSchema: { idea: ideaSchema, durationSec: durationSchema, mood: moodSchema },
    },
    async ({ idea, durationSec, mood }) =>
      ok({ kind: "template_storyboard", scenes: generateStoryboard({ idea, durationSec, mood }) })
  );

  server.registerTool(
    "create_scene_prompts",
    {
      description:
        "Gumawa ng template na prompt ng larawan bawat eksena para sa image generator na pipiliin ng user. Hindi ito gumagawa ng larawan o video.",
      inputSchema: {
        idea: ideaSchema,
        durationSec: durationSchema,
        mood: moodSchema,
        format: formatSchema,
      },
    },
    async (a) => ok(T.scenePrompts(a))
  );

  server.registerTool(
    "create_video_project",
    {
      description:
        "Mag-save ng video project (job manifest) na may template storyboard. Walang video na ginagawa, hinihintay lang itong kunin ng app.",
      inputSchema: {
        title: z.string().min(1).max(100),
        idea: ideaSchema,
        durationSec: durationSchema,
        mood: moodSchema,
        format: formatSchema,
      },
    },
    async (a) => ok(await T.createProject(env.JOBS, a))
  );

  server.registerTool(
    "update_video_project",
    {
      description:
        "Palitan ang pamagat at/o mga eksena ng na-save na project (halimbawa ang mas magandang storyboard na isinulat ni Claude). Ibabalik ang status sa waiting_for_app para ma-sync ulit ng app.",
      inputSchema: {
        id: idSchema,
        title: z.string().min(1).max(100).optional(),
        scenes: z.array(sceneSchema).min(1).max(12).optional(),
      },
    },
    async (a) => fromResult(await T.updateProject(env.JOBS, a))
  );

  server.registerTool(
    "list_video_projects",
    { description: "Ilista ang mga na-save na video project (hanggang 20) at ang status nila." },
    async () => ok(await T.listProjects(env.JOBS))
  );

  server.registerTool(
    "submit_video_job",
    {
      description:
        "Mag-submit ng job para sa isang project. Ang photo_animation ay ginagawa ng app sa phone ng user (walang video na ginagawa sa server). Ang ai_video ay hindi available dahil walang GPU provider.",
      inputSchema: {
        projectId: idSchema,
        kind: z.enum(["photo_animation", "ai_video"]),
      },
    },
    async (a) => fromResult(await T.submitJob(env.JOBS, a))
  );

  server.registerTool(
    "check_video_job_status",
    {
      description: "Tingnan ang status ng isang job (waiting_for_app, received_by_app o exported).",
      inputSchema: { jobId: idSchema },
    },
    async ({ jobId }) => fromResult(await T.jobStatus(env.JOBS, jobId))
  );

  server.registerTool(
    "get_video_export_status",
    {
      description:
        "Tingnan kung na-export na ng app ang video ng isang project. Hindi ibinabalik ang video file dahil nasa phone lang ng user ito.",
      inputSchema: { projectId: idSchema },
    },
    async ({ projectId }) => fromResult(await T.exportStatus(env.JOBS, projectId))
  );

  return server;
}

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

function withSecurity(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
    if (!env.MCP_TOKEN) {
      return json({ error: "Hindi pa naka-set up ang server." }, 503);
    }
    if (!bearerOk(request, env.MCP_TOKEN)) {
      return json({ error: "Unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
    }
    return createMcpHandler(() => createServer(env))(request, env, ctx);
  }

  if (url.pathname === "/api/projects" || url.pathname === "/api/projects/status") {
    const isStatus = url.pathname === "/api/projects/status";
    const method = isStatus ? "POST" : "GET";
    if (request.method !== method) {
      return json({ error: "Method not allowed" }, 405, { Allow: method });
    }
    if (!env.APP_TOKEN) {
      return json({ error: "Hindi pa naka-set up ang server." }, 503);
    }
    if (!bearerOk(request, env.APP_TOKEN)) {
      return json({ error: "Unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
    }
    if (!isStatus) {
      const projects = await T.listManifests(env.JOBS);
      return json({ projects }, 200, { "Cache-Control": "no-store" });
    }
    const text = await request.text();
    if (text.length > 2048) return json({ error: "Masyadong malaki ang request." }, 413);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return json({ error: "Hindi valid na JSON." }, 400);
    }
    const parsed = statusBody.safeParse(body);
    if (!parsed.success) return json({ error: "Maling laman ng request." }, 400);
    const r = await T.applyStatusReport(env.JOBS, parsed.data);
    if (!r.ok) return json({ error: "Hindi nahanap ang project." }, 404);
    return json({ ok: true, status: r.data.status });
  }

  if (url.pathname.startsWith("/api/")) {
    return json({ error: "Not found" }, 404);
  }

  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const path = new URL(request.url).pathname;
    const isMcp = path === "/mcp" || path.startsWith("/mcp/");
    try {
      const res = await route(request, env, ctx);
      return isMcp ? res : withSecurity(res);
    } catch {
      const res = json({ error: "May error sa server. Subukan ulit mamaya." }, 500);
      return isMcp ? res : withSecurity(res);
    }
  },
};
