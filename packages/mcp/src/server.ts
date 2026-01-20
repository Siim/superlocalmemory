import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { createMemoryStore, type MemoryStore } from "@superlocalmemory/core";
import { executeMemoryTool, type ToolArgs } from "./tools.js";
import { homedir } from "node:os";
import { basename } from "node:path";

const TOOL_NAME = "memory";

function createToolContext(store: MemoryStore, projectDir: string) {
  const projectName = basename(projectDir) || "default";
  const username = process.env.USER || process.env.USERNAME || "user";

  return {
    store,
    getUserTag: () => `superlocal:user:${username}`,
    getProjectTag: () => `superlocal:project:${projectName}`,
  };
}

export async function createMcpServer(projectDir: string = process.cwd()) {
  const store = await createMemoryStore({
    dataPath: process.env.SUPERLOCALMEMORY_DATA_PATH,
  });

  const toolCtx = createToolContext(store, projectDir);

  const server = new Server(
    { name: "superlocalmemory", version: "0.1.0" },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: TOOL_NAME,
        description:
          "Local AI memory system. Store, search, and manage persistent memories across sessions. Use 'add' to save knowledge, 'search' to find relevant memories, 'list' to see recent memories, 'delete' to remove, 'profile' for user facts.",
        inputSchema: {
          type: "object",
          properties: {
            mode: {
              type: "string",
              enum: ["add", "search", "list", "delete", "profile", "help"],
              description: "Operation mode",
            },
            content: {
              type: "string",
              description: "Content to store (for add mode)",
            },
            query: {
              type: "string",
              description: "Search query (for search mode)",
            },
            type: {
              type: "string",
              enum: ["preference", "project-config", "architecture", "error-solution", "learned-pattern", "conversation"],
              description: "Memory type classification",
            },
            scope: {
              type: "string",
              enum: ["user", "project"],
              description: "user = cross-project, project = current project only",
            },
            memoryId: {
              type: "string",
              description: "Memory ID (for delete mode)",
            },
            limit: {
              type: "number",
              description: "Max results to return",
            },
          },
        },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    if (request.params.name !== TOOL_NAME) {
      throw new Error(`Unknown tool: ${request.params.name}`);
    }

    const args = (request.params.arguments || {}) as ToolArgs;
    const result = await executeMemoryTool(args, toolCtx);

    return {
      content: [{ type: "text", text: result }],
    };
  });

  return { server, store };
}

export async function runStdioServer(projectDir?: string) {
  const { server, store } = await createMcpServer(projectDir);
  const transport = new StdioServerTransport();

  process.on("SIGINT", async () => {
    await store.close();
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    await store.close();
    process.exit(0);
  });

  await server.connect(transport);
  console.error("[superlocalmemory] MCP server running on stdio");
}
