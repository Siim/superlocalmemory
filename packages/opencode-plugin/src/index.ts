import type { Plugin, PluginInput } from "@opencode-ai/plugin";
import { tool } from "@opencode-ai/plugin";
import type { Part } from "@opencode-ai/sdk";

import { createMemoryStore, type MemoryStore, type MemoryType, type MemoryScope } from "@superlocalmemory/core";
import { formatContextForPrompt } from "./context.js";
import { getTags } from "./tags.js";
import { CONFIG, isConfigured } from "./config.js";
import { stripPrivateContent, isFullyPrivate } from "./privacy.js";
import { createCompactionHook, type CompactionContext } from "./compaction.js";

const CODE_BLOCK_PATTERN = /```[\s\S]*?```/g;
const INLINE_CODE_PATTERN = /`[^`]+`/g;
const MEMORY_KEYWORD_PATTERN = new RegExp(`\\b(${CONFIG.keywordPatterns.join("|")})\\b`, "i");

const MEMORY_NUDGE = `[MEMORY TRIGGER DETECTED]
The user wants you to remember something. Use the \`memory\` tool with \`mode: "add"\` to save this.
- Use \`scope: "project"\` for project-specific info
- Use \`scope: "user"\` for cross-project preferences`;

function removeCodeBlocks(text: string): string {
  return text.replace(CODE_BLOCK_PATTERN, "").replace(INLINE_CODE_PATTERN, "");
}

function detectMemoryKeyword(text: string): boolean {
  return MEMORY_KEYWORD_PATTERN.test(removeCodeBlocks(text));
}

export const SuperlocalmemoryPlugin: Plugin = async (ctx: PluginInput) => {
  const { directory, client } = ctx;
  const tags = getTags(directory);
  const injectedSessions = new Set<string>();

  let store: MemoryStore | null = null;

  async function getStore(): Promise<MemoryStore> {
    if (!store) {
      store = await createMemoryStore({ dataPath: CONFIG.dataPath });
    }
    return store;
  }

  const modelLimits = new Map<string, number>();

  (async () => {
    try {
      const response = await client.provider.list();
      if (response.data?.all) {
        for (const provider of response.data.all) {
          if (provider.models) {
            for (const [modelId, model] of Object.entries(provider.models)) {
              if (model.limit?.context) {
                modelLimits.set(`${provider.id}/${modelId}`, model.limit.context);
              }
            }
          }
        }
      }
    } catch {}
  })();

  const getModelLimit = (providerID: string, modelID: string): number | undefined => {
    return modelLimits.get(`${providerID}/${modelID}`);
  };

  const memoryStore = await getStore();
  const compactionHook = isConfigured() && client
    ? createCompactionHook(ctx as CompactionContext, tags, memoryStore, {
        threshold: CONFIG.compactionThreshold,
        getModelLimit,
      })
    : null;

  return {
    "chat.message": async (input, output) => {
      if (!isConfigured()) return;

      const textParts = output.parts.filter(
        (p): p is Part & { type: "text"; text: string } => p.type === "text"
      );

      if (textParts.length === 0) return;

      const userMessage = textParts.map((p) => p.text).join("\n");
      if (!userMessage.trim()) return;

      if (detectMemoryKeyword(userMessage)) {
        const nudgePart: Part = {
          id: `memory-nudge-${Date.now()}`,
          sessionID: input.sessionID,
          messageID: output.message.id,
          type: "text",
          text: MEMORY_NUDGE,
          synthetic: true,
        };
        output.parts.push(nudgePart);
      }

      const isFirstMessage = !injectedSessions.has(input.sessionID);

      if (isFirstMessage) {
        injectedSessions.add(input.sessionID);

        const [profile, userMemories, projectMemories] = await Promise.all([
          memoryStore.getProfile(tags.user, userMessage),
          memoryStore.search(userMessage, tags.user, { limit: CONFIG.maxMemories }),
          memoryStore.list(tags.project, CONFIG.maxProjectMemories),
        ]);

        const memoryContext = formatContextForPrompt(
          profile,
          { results: userMemories },
          { memories: projectMemories }
        );

        if (memoryContext) {
          const contextPart: Part = {
            id: `memory-context-${Date.now()}`,
            sessionID: input.sessionID,
            messageID: output.message.id,
            type: "text",
            text: memoryContext,
            synthetic: true,
          };
          output.parts.unshift(contextPart);
        }
      }
    },

    tool: {
      memory: tool({
        description:
          "Local AI memory. Store, search, and manage persistent memories. Modes: add, search, list, delete, profile, help.",
        args: {
          mode: tool.schema.enum(["add", "search", "list", "delete", "profile", "help"]).optional(),
          content: tool.schema.string().optional(),
          query: tool.schema.string().optional(),
          type: tool.schema.enum(["preference", "project-config", "architecture", "error-solution", "learned-pattern", "conversation"]).optional(),
          scope: tool.schema.enum(["user", "project"]).optional(),
          memoryId: tool.schema.string().optional(),
          limit: tool.schema.number().optional(),
        },
        async execute(args: {
          mode?: string;
          content?: string;
          query?: string;
          type?: MemoryType;
          scope?: MemoryScope;
          memoryId?: string;
          limit?: number;
        }) {
          const mode = args.mode || "help";

          switch (mode) {
            case "help":
              return JSON.stringify({
                success: true,
                message: "Superlocalmemory - Local AI Memory",
                commands: [
                  { command: "add", args: ["content", "type?", "scope?"] },
                  { command: "search", args: ["query", "scope?", "limit?"] },
                  { command: "list", args: ["scope?", "limit?"] },
                  { command: "delete", args: ["memoryId"] },
                  { command: "profile" },
                ],
              });

            case "add": {
              if (!args.content) {
                return JSON.stringify({ success: false, error: "content required" });
              }

              if (isFullyPrivate(args.content)) {
                return JSON.stringify({ success: false, error: "Cannot store fully private content" });
              }

              const sanitizedContent = stripPrivateContent(args.content);
              const scope = args.scope || "project";
              const containerTag = scope === "user" ? tags.user : tags.project;
              const result = await memoryStore.add(sanitizedContent, containerTag, {
                type: args.type,
                scope,
              });
              return JSON.stringify({ success: true, id: result.id, scope });
            }

            case "search": {
              if (!args.query) {
                return JSON.stringify({ success: false, error: "query required" });
              }
              const scope = args.scope;
              const limit = args.limit || 5;

              if (scope) {
                const containerTag = scope === "user" ? tags.user : tags.project;
                const results = await memoryStore.search(args.query, containerTag, { limit });
                return JSON.stringify({
                  success: true,
                  query: args.query,
                  scope,
                  results: results.map((r) => ({
                    id: r.id,
                    content: r.content,
                    similarity: Math.round(r.similarity * 100),
                  })),
                });
              }

              const [userResults, projectResults] = await Promise.all([
                memoryStore.search(args.query, tags.user, { limit }),
                memoryStore.search(args.query, tags.project, { limit }),
              ]);

              const combined = [
                ...userResults.map((r) => ({ ...r, scope: "user" })),
                ...projectResults.map((r) => ({ ...r, scope: "project" })),
              ].sort((a, b) => b.similarity - a.similarity);

              return JSON.stringify({
                success: true,
                query: args.query,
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
              const containerTag = scope === "user" ? tags.user : tags.project;
              const memories = await memoryStore.list(containerTag, args.limit || 20);
              return JSON.stringify({
                success: true,
                scope,
                memories: memories.map((m) => ({
                  id: m.id,
                  content: m.content.slice(0, 200),
                  type: m.metadata?.type,
                })),
              });
            }

            case "delete": {
              if (!args.memoryId) {
                return JSON.stringify({ success: false, error: "memoryId required" });
              }
              const deleted = await memoryStore.delete(args.memoryId);
              return JSON.stringify({ success: deleted });
            }

            case "profile": {
              const profile = await memoryStore.getProfile(tags.user, args.query);
              return JSON.stringify({ success: true, profile: { facts: profile.facts } });
            }

            default:
              return JSON.stringify({ success: false, error: `Unknown mode: ${mode}` });
          }
        },
      }),
    },

    event: async (input: { event: { type: string; properties?: unknown } }) => {
      if (compactionHook) {
        await compactionHook.event(input);
      }
    },
  };
};

export default SuperlocalmemoryPlugin;
