import type { MemoryStore } from "@superlocalmemory/core";
import { CONFIG } from "./config.js";
import { generatePartId } from "./ids.js";
import { log } from "./logger.js";

const DEFAULT_THRESHOLD = 0.80;
const MIN_TOKENS_FOR_COMPACTION = 50_000;
const COMPACTION_COOLDOWN_MS = 30_000;
const DEFAULT_CONTEXT_LIMIT = 200_000;

interface StoredModel {
  providerID: string;
  modelID: string;
}

interface CompactionState {
  lastCompactionTime: Map<string, number>;
  compactionInProgress: Set<string>;
  summarizedSessions: Set<string>;
  pendingContexts: Map<string, string>;
  lastModels: Map<string, StoredModel>;
}

interface TokenInfo {
  input?: number;
  output?: number;
  cache?: { read?: number; write?: number };
}

interface MessageInfo {
  id: string;
  role: string;
  sessionID: string;
  providerID?: string;
  modelID?: string;
  tokens?: TokenInfo;
  summary?: boolean;
  finish?: boolean;
}

interface CompactionHookInput {
  sessionID?: string;
  path?: { id?: string };
}

interface CompactionHookOutput {
  context?: string[];
  prompt?: string;
}

export interface CompactionOptions {
  threshold?: number;
  getModelLimit?: (providerID: string, modelID: string) => number | undefined;
}

function createCompactionPrompt(projectMemories: string[]): string {
  const memoriesSection = projectMemories.length > 0
    ? `
## Project Knowledge (from superlocalmemory)
The following project-specific knowledge should be preserved and referenced in the summary:
${projectMemories.map((memory) => `- ${memory}`).join("\n")}
`
    : "";

  return `[COMPACTION CONTEXT INJECTION]

When summarizing this session, you MUST include the following sections in your summary:

## 1. User Requests (As-Is)
- List all original user requests exactly as they were stated
- Preserve the user's exact wording and intent

## 2. Final Goal
- What the user ultimately wanted to achieve
- The end result or deliverable expected

## 3. Work Completed
- What has been done so far
- Files created/modified
- Features implemented
- Problems solved

## 4. Remaining Tasks
- What still needs to be done
- Pending items from the original request
- Follow-up tasks identified during the work

## 5. MUST NOT Do (Critical Constraints)
- Things that were explicitly forbidden
- Approaches that failed and should not be retried
- User's explicit restrictions or preferences
- Anti-patterns identified during the session
${memoriesSection}
This context is critical for maintaining continuity after compaction.
`;
}

function resolveContextLimit(limit: number | undefined): number {
  if (typeof limit === "number" && Number.isFinite(limit) && limit > 0) {
    return limit;
  }

  return DEFAULT_CONTEXT_LIMIT;
}

function resolveSessionID(input: CompactionHookInput): string | undefined {
  return input.sessionID ?? input.path?.id;
}

export interface CompactionContext {
  directory: string;
  client: {
    session: {
      summarize: (params: { path: { id: string }; body: { providerID: string; modelID: string }; query: { directory: string } }) => Promise<unknown>;
      messages: (params: { path: { id: string }; query: { directory: string } }) => Promise<{ data?: Array<{ info: MessageInfo; parts?: Array<{ type: string; text?: string }> }> }>;
      promptAsync: (params: { path: { id: string }; body: { agent?: string; parts: Array<{ id: string; type: string; text: string }> }; query: { directory: string } }) => Promise<unknown>;
    };
    tui: {
      showToast: (params: { body: { title: string; message: string; variant: string; duration: number } }) => Promise<unknown>;
    };
  };
}

export function createCompactionHook(
  ctx: CompactionContext,
  tags: { user: string; project: string },
  store: MemoryStore,
  options?: CompactionOptions
) {
  const state: CompactionState = {
    lastCompactionTime: new Map(),
    compactionInProgress: new Set(),
    summarizedSessions: new Set(),
    pendingContexts: new Map(),
    lastModels: new Map(),
  };

  const threshold = options?.threshold ?? DEFAULT_THRESHOLD;
  const getModelLimit = options?.getModelLimit;

  function rememberModel(sessionID: string, providerID?: string, modelID?: string): void {
    if (!providerID || !modelID) return;
    state.lastModels.set(sessionID, { providerID, modelID });
  }

  async function fetchProjectMemoriesForCompaction(): Promise<string[]> {
    try {
      const memories = await store.list(tags.project, CONFIG.maxProjectMemories);
      return memories.map((memory) => memory.content).filter(Boolean);
    } catch {
      return [];
    }
  }

  async function prepareCompactionContext(sessionID: string): Promise<void> {
    const projectMemories = await fetchProjectMemoriesForCompaction();
    state.pendingContexts.set(sessionID, createCompactionPrompt(projectMemories));
  }

  async function saveSummaryAsMemory(sessionID: string, summaryContent: string): Promise<void> {
    if (!summaryContent || summaryContent.length < 100) {
      return;
    }

    try {
      await store.add(`[Session Summary]\n${summaryContent}`, tags.project, { type: "conversation" });
      log("compaction: summary saved as memory", { sessionID });
    } catch (err) {
      log("compaction: failed to save summary", { sessionID, error: String(err) });
    }
  }

  async function checkAndTriggerCompaction(sessionID: string, lastAssistant: MessageInfo): Promise<void> {
    if (state.compactionInProgress.has(sessionID)) return;

    const lastCompaction = state.lastCompactionTime.get(sessionID) ?? 0;
    if (Date.now() - lastCompaction < COMPACTION_COOLDOWN_MS) return;
    if (lastAssistant.summary === true) return;

    rememberModel(sessionID, lastAssistant.providerID, lastAssistant.modelID);

    const tokens = lastAssistant.tokens;
    if (!tokens) return;

    const knownModel = state.lastModels.get(sessionID);
    const providerID = lastAssistant.providerID ?? knownModel?.providerID ?? "";
    const modelID = lastAssistant.modelID ?? knownModel?.modelID ?? "";

    const contextLimit = resolveContextLimit(
      providerID && modelID ? getModelLimit?.(providerID, modelID) : undefined
    );

    const totalUsed = (tokens.input ?? 0) + (tokens.cache?.read ?? 0) + (tokens.output ?? 0);
    if (totalUsed < MIN_TOKENS_FOR_COMPACTION) return;

    const usageRatio = totalUsed / contextLimit;
    if (!Number.isFinite(usageRatio) || usageRatio < threshold) return;

    state.compactionInProgress.add(sessionID);
    state.lastCompactionTime.set(sessionID, Date.now());

    if (!providerID || !modelID) {
      state.compactionInProgress.delete(sessionID);
      return;
    }

    await ctx.client.tui.showToast({
      body: {
        title: "Preemptive Compaction",
        message: `Context at ${(usageRatio * 100).toFixed(0)}% - compacting with memory context...`,
        variant: "warning",
        duration: 3000,
      },
    }).catch(() => {});

    try {
      await prepareCompactionContext(sessionID);
      state.summarizedSessions.add(sessionID);

      await ctx.client.session.summarize({
        path: { id: sessionID },
        body: { providerID, modelID },
        query: { directory: ctx.directory },
      });

      await ctx.client.tui.showToast({
        body: {
          title: "Compaction Complete",
          message: "Session compacted with memory context. Resuming...",
          variant: "success",
          duration: 2000,
        },
      }).catch(() => {});

      state.compactionInProgress.delete(sessionID);

      setTimeout(async () => {
        try {
          await ctx.client.session.promptAsync({
            path: { id: sessionID },
            body: {
              parts: [{ id: generatePartId("compaction-continue"), type: "text", text: "Continue" }],
            },
            query: { directory: ctx.directory },
          });
          log("compaction: auto-continue sent", { sessionID });
        } catch (err) {
          log("compaction: auto-continue failed", { sessionID, error: String(err) });
        }
      }, 500);
    } catch (err) {
      state.pendingContexts.delete(sessionID);
      state.summarizedSessions.delete(sessionID);
      state.compactionInProgress.delete(sessionID);
      log("compaction: compaction failed", { sessionID, error: String(err) });
    }
  }

  async function handleSummaryMessage(sessionID: string): Promise<void> {
    if (!state.summarizedSessions.has(sessionID)) return;

    state.summarizedSessions.delete(sessionID);
    state.pendingContexts.delete(sessionID);

    try {
      const resp = await ctx.client.session.messages({
        path: { id: sessionID },
        query: { directory: ctx.directory },
      });

      const messages = (resp.data ?? resp) as Array<{ info: MessageInfo; parts?: Array<{ type: string; text?: string }> }>;

      const summaryMessage = messages.find(
        (message) => message.info.role === "assistant" && message.info.summary === true
      );

      if (!summaryMessage?.parts) return;

      const summaryContent = summaryMessage.parts
        .filter((part) => part.type === "text" && part.text)
        .map((part) => part.text)
        .join("\n");

      if (summaryContent) {
        await saveSummaryAsMemory(sessionID, summaryContent);
      }
    } catch {
      return;
    }
  }

  return {
    async compacting(input: CompactionHookInput, output: CompactionHookOutput) {
      const sessionID = resolveSessionID(input);
      if (!sessionID) return;

      const prompt = state.pendingContexts.get(sessionID);
      if (!prompt) return;

      if (typeof output.prompt === "string" && output.prompt.trim()) {
        output.prompt = `${output.prompt}\n\n${prompt}`;
      } else {
        output.context ??= [];
        output.context.push(prompt);
      }

      state.pendingContexts.delete(sessionID);
    },

    async event({ event }: { event: { type: string; properties?: unknown } }) {
      const props = event.properties as Record<string, unknown> | undefined;

      if (event.type === "session.deleted") {
        const sessionInfo = props?.info as { id?: string } | undefined;
        if (sessionInfo?.id) {
          state.lastCompactionTime.delete(sessionInfo.id);
          state.compactionInProgress.delete(sessionInfo.id);
          state.summarizedSessions.delete(sessionInfo.id);
          state.pendingContexts.delete(sessionInfo.id);
          state.lastModels.delete(sessionInfo.id);
        }
        return;
      }

      if (event.type === "message.updated") {
        const info = props?.info as MessageInfo | undefined;
        if (!info?.sessionID) return;

        rememberModel(info.sessionID, info.providerID, info.modelID);

        if (info.role === "assistant" && info.summary === true && info.finish) {
          await handleSummaryMessage(info.sessionID);
          return;
        }

        if (info.role !== "assistant" || !info.finish) return;

        await checkAndTriggerCompaction(info.sessionID, info);
        return;
      }

      if (event.type === "session.idle") {
        const sessionID = props?.sessionID as string | undefined;
        if (!sessionID) return;

        try {
          const resp = await ctx.client.session.messages({
            path: { id: sessionID },
            query: { directory: ctx.directory },
          });

          const messages = (resp.data ?? resp) as Array<{ info: MessageInfo }>;
          const assistants = messages
            .filter((message) => message.info.role === "assistant")
            .map((message) => message.info);

          if (assistants.length === 0) return;

          const lastAssistant = assistants[assistants.length - 1]!;
          rememberModel(sessionID, lastAssistant.providerID, lastAssistant.modelID);
          await checkAndTriggerCompaction(sessionID, lastAssistant);
        } catch {
          return;
        }
      }
    },
  };
}
