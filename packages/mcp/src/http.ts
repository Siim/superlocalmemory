import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import { createMemoryStore } from "@superlocalmemory/core";
import { executeMemoryTool, type ToolArgs, type ToolContext } from "./tools.js";
import { basename } from "node:path";

export async function runHttpServer(port: number = 3333, projectDir: string = process.cwd()) {
  const store = await createMemoryStore({
    dataPath: process.env.SUPERLOCALMEMORY_DATA_PATH,
  });

  const projectName = basename(projectDir) || "default";
  const username = process.env.USER || process.env.USERNAME || "user";

  const toolCtx: ToolContext = {
    store,
    getUserTag: () => `superlocal:user:${username}`,
    getProjectTag: () => `superlocal:project:${projectName}`,
  };

  const app = new Hono();

  app.use("*", cors({ origin: "*" }));

  app.get("/", (c) =>
    c.json({
      name: "superlocalmemory",
      version: "0.1.0",
      description: "Local AI memory - no cloud required",
      endpoints: {
        health: "GET /health",
        tools: "GET /mcp/tools",
        execute: "POST /mcp/tools/memory",
      },
    })
  );

  app.get("/health", (c) => c.json({ status: "ok" }));

  app.get("/mcp/tools", (c) =>
    c.json({
      tools: [
        {
          name: "memory",
          description: "Local AI memory system",
          inputSchema: {
            type: "object",
            properties: {
              mode: { type: "string", enum: ["add", "search", "list", "delete", "profile", "help"] },
              content: { type: "string" },
              query: { type: "string" },
              type: { type: "string" },
              scope: { type: "string", enum: ["user", "project"] },
              memoryId: { type: "string" },
              limit: { type: "number" },
            },
          },
        },
      ],
    })
  );

  app.post("/mcp/tools/memory", async (c) => {
    const args = (await c.req.json()) as ToolArgs;
    const result = await executeMemoryTool(args, toolCtx);
    return c.json(JSON.parse(result));
  });

  process.on("SIGINT", async () => {
    await store.close();
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    await store.close();
    process.exit(0);
  });

  console.log(`[superlocalmemory] HTTP server running on http://localhost:${port}`);
  serve({ fetch: app.fetch, port });
}
