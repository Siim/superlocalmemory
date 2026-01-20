import type { MemoryStore } from "@superlocalmemory/core";

export interface ToolContext {
  store: MemoryStore;
  getUserTag: () => string;
  getProjectTag: () => string;
}

export type ToolArgs = {
  mode?: "add" | "search" | "list" | "delete" | "profile" | "help";
  content?: string;
  query?: string;
  type?: string;
  scope?: "user" | "project";
  memoryId?: string;
  limit?: number;
};

export async function executeMemoryTool(
  args: ToolArgs,
  ctx: ToolContext
): Promise<string> {
  const mode = args.mode || "help";

  switch (mode) {
    case "help":
      return JSON.stringify({
        success: true,
        message: "Superlocalmemory - Local AI Memory",
        commands: [
          { command: "add", args: ["content", "type?", "scope?"], description: "Store a memory" },
          { command: "search", args: ["query", "scope?", "limit?"], description: "Search memories" },
          { command: "list", args: ["scope?", "limit?"], description: "List recent memories" },
          { command: "delete", args: ["memoryId"], description: "Delete a memory" },
          { command: "profile", args: ["query?"], description: "View user profile facts" },
        ],
        scopes: { user: "Cross-project preferences", project: "Project-specific knowledge" },
        types: ["preference", "project-config", "architecture", "error-solution", "learned-pattern", "conversation"],
      });

    case "add": {
      if (!args.content) {
        return JSON.stringify({ success: false, error: "content is required" });
      }
      const scope = args.scope || "project";
      const containerTag = scope === "user" ? ctx.getUserTag() : ctx.getProjectTag();
      const result = await ctx.store.add(args.content, containerTag, {
        type: args.type as any,
        scope,
      });
      return JSON.stringify({
        success: true,
        message: `Memory added to ${scope} scope`,
        id: result.id,
      });
    }

    case "search": {
      if (!args.query) {
        return JSON.stringify({ success: false, error: "query is required" });
      }
      const scope = args.scope;
      const limit = args.limit || 5;

      if (scope === "user" || scope === "project") {
        const containerTag = scope === "user" ? ctx.getUserTag() : ctx.getProjectTag();
        const results = await ctx.store.search(args.query, containerTag, { limit });
        return JSON.stringify({
          success: true,
          query: args.query,
          scope,
          count: results.length,
          results: results.map((r) => ({
            id: r.id,
            content: r.content,
            similarity: Math.round(r.similarity * 100),
          })),
        });
      }

      const [userResults, projectResults] = await Promise.all([
        ctx.store.search(args.query, ctx.getUserTag(), { limit }),
        ctx.store.search(args.query, ctx.getProjectTag(), { limit }),
      ]);

      const combined = [
        ...userResults.map((r) => ({ ...r, scope: "user" as const })),
        ...projectResults.map((r) => ({ ...r, scope: "project" as const })),
      ].sort((a, b) => b.similarity - a.similarity);

      return JSON.stringify({
        success: true,
        query: args.query,
        count: combined.length,
        results: combined.slice(0, limit).map((r) => ({
          id: r.id,
          content: r.content,
          similarity: Math.round(r.similarity * 100),
          scope: r.scope,
        })),
      });
    }

    case "list": {
      const scope = args.scope || "project";
      const limit = args.limit || 20;
      const containerTag = scope === "user" ? ctx.getUserTag() : ctx.getProjectTag();
      const memories = await ctx.store.list(containerTag, limit);
      return JSON.stringify({
        success: true,
        scope,
        count: memories.length,
        memories: memories.map((m) => ({
          id: m.id,
          content: m.content.slice(0, 200),
          createdAt: new Date(m.createdAt).toISOString(),
          type: m.metadata?.type,
        })),
      });
    }

    case "delete": {
      if (!args.memoryId) {
        return JSON.stringify({ success: false, error: "memoryId is required" });
      }
      const deleted = await ctx.store.delete(args.memoryId);
      return JSON.stringify({
        success: deleted,
        message: deleted ? `Deleted ${args.memoryId}` : "Memory not found",
      });
    }

    case "profile": {
      const profile = await ctx.store.getProfile(ctx.getUserTag(), args.query);
      return JSON.stringify({
        success: true,
        profile: { facts: profile.facts },
      });
    }

    default:
      return JSON.stringify({ success: false, error: `Unknown mode: ${mode}` });
  }
}
