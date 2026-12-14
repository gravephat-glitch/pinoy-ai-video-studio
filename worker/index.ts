import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { generateStoryboard } from "../src/planner";

interface Env {
  MCP_TOKEN?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const TEMPLATES = [
  { id: "vlog-30", name: "Vlog 30 segundo", durationSec: 30, format: "9:16" },
  { id: "promo-15", name: "Promo 15 segundo", durationSec: 15, format: "9:16" },
  { id: "story-60", name: "Kwento 60 segundo", durationSec: 60, format: "16:9" },
];

function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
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

function createServer() {
  const server = new McpServer({ name: "pinoy-ai-video-studio", version: "0.1.0" });

  server.registerTool(
    "list_video_templates",
    { description: "Ilista ang mga available na video template (libreng template, hindi AI)." },
    async () => ({
      content: [{ type: "text", text: JSON.stringify({ templates: TEMPLATES }) }],
    })
  );

  server.registerTool(
    "create_storyboard",
    {
      description: "Gumawa ng template storyboard mula sa ideya. Hindi ito AI-generated na video.",
      inputSchema: {
        idea: z.string().min(1).max(500),
        durationSec: z.number().int().min(10).max(120),
        mood: z.enum(["Masaya", "Dramatiko", "Cinematic", "Informative"]),
      },
    },
    async ({ idea, durationSec, mood }) => ({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            kind: "template_storyboard",
            scenes: generateStoryboard({ idea, durationSec, mood }),
          }),
        },
      ],
    })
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
      const auth = request.headers.get("Authorization") ?? "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (!safeEqual(token, env.MCP_TOKEN)) {
        return json({ error: "Unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
      }
      return createMcpHandler(createServer)(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
};
