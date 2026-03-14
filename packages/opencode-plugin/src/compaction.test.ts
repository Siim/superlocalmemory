import { describe, it, expect, vi, beforeEach } from "vitest";
import { createCompactionHook, type CompactionContext } from "./compaction.js";
import type { MemoryStore } from "@superlocalmemory/core";

function createMockStore(): MemoryStore {
  return {
    initialize: vi.fn(),
    add: vi.fn().mockResolvedValue({ id: "mem_123", success: true }),
    search: vi.fn().mockResolvedValue([]),
    list: vi.fn().mockResolvedValue([
      { id: "mem_1", content: "Project uses TypeScript", metadata: {} },
      { id: "mem_2", content: "Build with pnpm", metadata: {} },
    ]),
    get: vi.fn().mockResolvedValue(null),
    delete: vi.fn().mockResolvedValue(true),
    getProfile: vi.fn().mockResolvedValue({ facts: [], containerTag: "test" }),
    count: vi.fn().mockResolvedValue(0),
    close: vi.fn(),
  } as unknown as MemoryStore;
}

function createMockContext(): CompactionContext {
  return {
    directory: "/test/project",
    client: {
      session: {
        summarize: vi.fn().mockResolvedValue({}),
        messages: vi.fn().mockResolvedValue({ data: [] }),
        promptAsync: vi.fn().mockResolvedValue({}),
      },
      tui: {
        showToast: vi.fn().mockResolvedValue({}),
      },
    },
  };
}

describe("Compaction Hook", () => {
  let mockStore: MemoryStore;
  let mockCtx: CompactionContext;
  let tags: { user: string; project: string };

  beforeEach(() => {
    mockStore = createMockStore();
    mockCtx = createMockContext();
    tags = { user: "user_abc", project: "project_xyz" };
    vi.clearAllMocks();
  });

  describe("createCompactionHook", () => {
    it("should create hook with event handler", () => {
      const hook = createCompactionHook(mockCtx, tags, mockStore);
      expect(hook).toBeDefined();
      expect(hook.event).toBeDefined();
      expect(typeof hook.event).toBe("function");
    });

    it("should accept custom threshold", () => {
      const hook = createCompactionHook(mockCtx, tags, mockStore, { threshold: 0.5 });
      expect(hook).toBeDefined();
    });

    it("should accept custom getModelLimit", () => {
      const getModelLimit = vi.fn().mockReturnValue(100000);
      const hook = createCompactionHook(mockCtx, tags, mockStore, { getModelLimit });
      expect(hook).toBeDefined();
    });
  });

  describe("event handling", () => {
    it("should handle session.deleted event", async () => {
      const hook = createCompactionHook(mockCtx, tags, mockStore);
      
      await hook.event({
        event: {
          type: "session.deleted",
          properties: { info: { id: "session_123" } },
        },
      });

      expect(mockCtx.client.session.summarize).not.toHaveBeenCalled();
    });

    it("should ignore non-assistant messages", async () => {
      const hook = createCompactionHook(mockCtx, tags, mockStore);
      
      await hook.event({
        event: {
          type: "message.updated",
          properties: {
            info: {
              id: "msg_1",
              role: "user",
              sessionID: "session_123",
              finish: true,
            },
          },
        },
      });

      expect(mockCtx.client.session.summarize).not.toHaveBeenCalled();
    });

    it("should ignore unfinished messages", async () => {
      const hook = createCompactionHook(mockCtx, tags, mockStore);
      
      await hook.event({
        event: {
          type: "message.updated",
          properties: {
            info: {
              id: "msg_1",
              role: "assistant",
              sessionID: "session_123",
              finish: false,
              tokens: { input: 100000, output: 1000, cache: { read: 0, write: 0 } },
            },
          },
        },
      });

      expect(mockCtx.client.session.summarize).not.toHaveBeenCalled();
    });

    it("should ignore messages without tokens", async () => {
      const hook = createCompactionHook(mockCtx, tags, mockStore);
      
      await hook.event({
        event: {
          type: "message.updated",
          properties: {
            info: {
              id: "msg_1",
              role: "assistant",
              sessionID: "session_123",
              finish: true,
            },
          },
        },
      });

      expect(mockCtx.client.session.summarize).not.toHaveBeenCalled();
    });

    it("should ignore messages below minimum token threshold", async () => {
      const hook = createCompactionHook(mockCtx, tags, mockStore);
      
      await hook.event({
        event: {
          type: "message.updated",
          properties: {
            info: {
              id: "msg_1",
              role: "assistant",
              sessionID: "session_123",
              finish: true,
              tokens: { input: 1000, output: 100, cache: { read: 0, write: 0 } },
              providerID: "anthropic",
              modelID: "claude-opus-4-5",
            },
          },
        },
      });

      expect(mockCtx.client.session.summarize).not.toHaveBeenCalled();
    });

    it("should ignore messages below usage threshold", async () => {
      const getModelLimit = vi.fn().mockReturnValue(200000);
      const hook = createCompactionHook(mockCtx, tags, mockStore, { 
        threshold: 0.8,
        getModelLimit,
      });
      
      await hook.event({
        event: {
          type: "message.updated",
          properties: {
            info: {
              id: "msg_1",
              role: "assistant",
              sessionID: "session_123",
              finish: true,
              tokens: { input: 100000, output: 1000, cache: { read: 0, write: 0 } },
              providerID: "anthropic",
              modelID: "claude-opus-4-5",
            },
          },
        },
      });

      expect(mockCtx.client.session.summarize).not.toHaveBeenCalled();
    });

    it("should trigger compaction when above threshold", async () => {
      const getModelLimit = vi.fn().mockReturnValue(200000);
      const hook = createCompactionHook(mockCtx, tags, mockStore, { 
        threshold: 0.8,
        getModelLimit,
      });
      
      await hook.event({
        event: {
          type: "message.updated",
          properties: {
            info: {
              id: "msg_1",
              role: "assistant",
              sessionID: "session_123",
              finish: true,
              tokens: { input: 170000, output: 5000, cache: { read: 0, write: 0 } },
              providerID: "anthropic",
              modelID: "claude-opus-4-5",
            },
          },
        },
      });

      expect(mockCtx.client.tui.showToast).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.objectContaining({
            title: "Preemptive Compaction",
            variant: "warning",
          }),
        })
      );
      expect(mockCtx.client.session.summarize).toHaveBeenCalled();
    });

    it("should include cache tokens in usage calculation", async () => {
      const getModelLimit = vi.fn().mockReturnValue(200000);
      const hook = createCompactionHook(mockCtx, tags, mockStore, { 
        threshold: 0.8,
        getModelLimit,
      });
      
      await hook.event({
        event: {
          type: "message.updated",
          properties: {
            info: {
              id: "msg_1",
              role: "assistant",
              sessionID: "session_123",
              finish: true,
              tokens: { input: 100000, output: 5000, cache: { read: 60000, write: 0 } },
              providerID: "anthropic",
              modelID: "claude-opus-4-5",
            },
          },
        },
      });

      expect(mockCtx.client.session.summarize).toHaveBeenCalled();
    });

    it("should fetch project memories for compaction context", async () => {
      const getModelLimit = vi.fn().mockReturnValue(200000);
      const hook = createCompactionHook(mockCtx, tags, mockStore, { 
        threshold: 0.8,
        getModelLimit,
      });
      
      await hook.event({
        event: {
          type: "message.updated",
          properties: {
            info: {
              id: "msg_1",
              role: "assistant",
              sessionID: "session_123",
              finish: true,
              tokens: { input: 170000, output: 5000, cache: { read: 0, write: 0 } },
              providerID: "anthropic",
              modelID: "claude-opus-4-5",
            },
          },
        },
      });

      expect(mockStore.list).toHaveBeenCalledWith(tags.project, expect.any(Number));
    });

    it("should not trigger duplicate compaction for same session", async () => {
      const getModelLimit = vi.fn().mockReturnValue(200000);
      const hook = createCompactionHook(mockCtx, tags, mockStore, { 
        threshold: 0.8,
        getModelLimit,
      });

      const event = {
        event: {
          type: "message.updated",
          properties: {
            info: {
              id: "msg_1",
              role: "assistant",
              sessionID: "session_123",
              finish: true,
              tokens: { input: 170000, output: 5000, cache: { read: 0, write: 0 } },
              providerID: "anthropic",
              modelID: "claude-opus-4-5",
            },
          },
        },
      };
      
      await hook.event(event);
      await hook.event(event);

      expect(mockCtx.client.session.summarize).toHaveBeenCalledTimes(1);
    });

    it("should skip summary messages", async () => {
      const hook = createCompactionHook(mockCtx, tags, mockStore);
      
      await hook.event({
        event: {
          type: "message.updated",
          properties: {
            info: {
              id: "msg_1",
              role: "assistant",
              sessionID: "session_123",
              finish: true,
              summary: true,
              tokens: { input: 170000, output: 5000, cache: { read: 0, write: 0 } },
              providerID: "anthropic",
              modelID: "claude-opus-4-5",
            },
          },
        },
      });

      expect(mockCtx.client.session.summarize).not.toHaveBeenCalled();
    });

    it("should send auto-continue with prt-prefixed part ids", async () => {
      vi.useFakeTimers();

      try {
        const getModelLimit = vi.fn().mockReturnValue(200000);
        const hook = createCompactionHook(mockCtx, tags, mockStore, {
          threshold: 0.8,
          getModelLimit,
        });

        await hook.event({
          event: {
            type: "message.updated",
            properties: {
              info: {
                id: "msg_1",
                role: "assistant",
                sessionID: "session_123",
                finish: true,
                tokens: { input: 170000, output: 5000, cache: { read: 0, write: 0 } },
                providerID: "anthropic",
                modelID: "claude-opus-4-5",
              },
            },
          },
        });

        await vi.advanceTimersByTimeAsync(500);

        expect(mockCtx.client.session.promptAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            body: expect.objectContaining({
              parts: [
                expect.objectContaining({
                  id: expect.stringMatching(/^prt_/),
                  type: "text",
                  text: "Continue",
                }),
              ],
            }),
          })
        );
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
