import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { generateStoryboard } from "../src/planner";

interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  list(options: { prefix?: string; limit?: number }): Promise<{ keys: { name: string }[] }>;
}

interface Env {
  MCP_TOKEN?: string;
  APP_TOKEN?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
  JOBS: KvLike;
}

const TEMPLATES = [
  { id: "vlog-30", name: "Vlog 30 segundo", durationSec: 30, format: "9:16" },
  { id: "promo-15", name: "Promo 15 segundo", durationSec: 15, format: "9:16" },
  { id: "story-60", name: "Kwento 60 segundo", durationSec: 60, format: "16:9" },
];

const MOODS = ["Masaya", "Dramatiko", "Cinematic", "Informative"] as const;
const THIRTY_DAYS = 60 * 60 * 24 * 30;

function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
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
  const server = new McpServer({ name: "pinoy-ai-video-studio", version: "0.3.0" });

  server.registerTool(
    "list_video_templates",
    { description: "Ilista ang mga available na video template (libreng template, hindi AI)." },
    async () => ok({ templates: TEMPLATES })
  );

  server.registerTool(
    "create_storyboard",
    {
      description: "Gumawa ng template storyboard mula sa ideya. Hindi ito AI-generated na video.",
      inputSchema: {
        idea: z.string().min(1).max(500),
        durationSec: z.number().int().min(10).max(120),
        mood: z.enum(MOODS),
      },
    },
    async ({ idea, durationSec, mood }) =>
      ok({ kind: "template_storyboard", scenes: generateStoryboard({ idea, durationSec, mood }) })
  );

  server.registerTool(
    "create_video_project",
    {
      description:
        "Mag-save ng video project (job manifest) na may template storyboard. Walang video na ginagawa, hinihintay lang itong kunin ng app.",
      inputSchema: {
        title: z.string().min(1).max(100),
        idea: z.string().min(1).max(500),
        durationSec: z.number().int().min(10).max(120),
        mood: z.enum(MOODS),
        format: z.enum(["9:16", "16:9", "1:1"]),
      },
    },
    async ({ title, idea, durationSec, mood, format }) => {
      const id = crypto.randomUUID();
      const manifest = {
        id,
        title,
        idea,
        durationSec,
        mood,
        format,
        kind: "template_storyboard",
        status: "waiting_for_app",
        createdAt: Date.now(),
        scenes: generateStoryboard({ idea, durationSec, mood }),
      };
      await env.JOBS.put(`project:${id}`, JSON.stringify(manifest), {
        expirationTtl: THIRTY_DAYS,
      });
      return ok({ id, title, status: manifest.status, sceneCount: manifest.scenes.length });
    }
  );

  server.registerTool(
    "list_video_projects",
    { description: "Ilista ang mga na-save na video project (hanggang 20)." },
    async () => {
      const listed = await env.JOBS.list({ prefix: "project:", limit: 20 });
      const items = await Promise.all(
        listed.keys.map(async (k) => {
          const raw = await env.JOBS.get(k.name);
          if (!raw) return null;
          const m = JSON.parse(raw);
          return { id: m.id, title: m.title, status: m.status, createdAt: m.createdAt };
        })
      );
      return ok({ projects: items.filter(Boolean) });
    }
  );

  return server;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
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

    if (url.pathname === "/api/projects") {
      if (request.method !== "GET") {
        return json({ error: "Method not allowed" }, 405, { Allow: "GET" });
      }
      if (!env.APP_TOKEN) {
        return json({ error: "Hindi pa naka-set up ang server." }, 503);
      }
      if (!bearerOk(request, env.APP_TOKEN)) {
        return json({ error: "Unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
      }
      const listed = await env.JOBS.list({ prefix: "project:", limit: 20 });
      const rows = await Promise.all(
        listed.keys.map(async (k) => {
          const raw = await env.JOBS.get(k.name);
          if (!raw) return null;
          try {
            return JSON.parse(raw);
          } catch {
            return null;
          }
        })
      );
      return json({ projects: rows.filter(Boolean) }, 200, { "Cache-Control": "no-store" });
    }

    if (url.pathname.startsWith("/api/")) {
      return json({ error: "Not found" }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
