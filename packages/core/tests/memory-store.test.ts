import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { MemoryStore, createMemoryStore } from "../src/memory-store.js";
import { rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const TEST_DATA_PATH = join(tmpdir(), "superlocalmemory-test-" + Date.now());

describe("MemoryStore", () => {
  let store: MemoryStore;

  beforeEach(async () => {
    store = await createMemoryStore({
      dataPath: TEST_DATA_PATH,
      embeddingModel: "none",
    });
  });

  afterEach(async () => {
    await store.close();
    if (existsSync(TEST_DATA_PATH)) {
      rmSync(TEST_DATA_PATH, { recursive: true, force: true });
    }
  });

  describe("add", () => {
    it("should add a memory and return id", async () => {
      const result = await store.add("Test memory content", "test-container");

      expect(result.success).toBe(true);
      expect(result.id).toMatch(/^mem_/);
    });

    it("should add memory with metadata", async () => {
      const result = await store.add("Test content", "test-container", {
        type: "preference",
        scope: "user",
      });

      const memory = await store.get(result.id);
      expect(memory?.metadata?.type).toBe("preference");
      expect(memory?.metadata?.scope).toBe("user");
    });
  });

  describe("get", () => {
    it("should return null for non-existent id", async () => {
      const memory = await store.get("non-existent-id");
      expect(memory).toBeNull();
    });

    it("should return memory by id", async () => {
      const { id } = await store.add("My test content", "container-1");

      const memory = await store.get(id);
      expect(memory?.content).toBe("My test content");
      expect(memory?.containerTag).toBe("container-1");
    });
  });

  describe("list", () => {
    it("should return empty array when no memories", async () => {
      const memories = await store.list("empty-container");
      expect(memories).toEqual([]);
    });

    it("should list memories by container tag", async () => {
      await store.add("Memory 1", "container-a");
      await store.add("Memory 2", "container-a");
      await store.add("Memory 3", "container-b");

      const memoriesA = await store.list("container-a");
      const memoriesB = await store.list("container-b");

      expect(memoriesA).toHaveLength(2);
      expect(memoriesB).toHaveLength(1);
    });

    it("should respect limit parameter", async () => {
      await store.add("Memory 1", "container");
      await store.add("Memory 2", "container");
      await store.add("Memory 3", "container");

      const memories = await store.list("container", 2);
      expect(memories).toHaveLength(2);
    });

    it("should return most recent first", async () => {
      await store.add("First", "container");
      await new Promise((r) => setTimeout(r, 10));
      await store.add("Second", "container");

      const memories = await store.list("container");
      expect(memories[0].content).toBe("Second");
      expect(memories[1].content).toBe("First");
    });
  });

  describe("delete", () => {
    it("should return false for non-existent id", async () => {
      const deleted = await store.delete("non-existent");
      expect(deleted).toBe(false);
    });

    it("should delete memory by id", async () => {
      const { id } = await store.add("To be deleted", "container");

      const deleted = await store.delete(id);
      expect(deleted).toBe(true);

      const memory = await store.get(id);
      expect(memory).toBeNull();
    });
  });

  describe("count", () => {
    it("should return 0 for empty store", async () => {
      const total = await store.count();
      expect(total).toBe(0);
    });

    it("should return total count", async () => {
      await store.add("Memory 1", "container-a");
      await store.add("Memory 2", "container-b");

      const total = await store.count();
      expect(total).toBe(2);
    });

    it("should return count by container tag", async () => {
      await store.add("Memory 1", "container-a");
      await store.add("Memory 2", "container-a");
      await store.add("Memory 3", "container-b");

      const countA = await store.count("container-a");
      const countB = await store.count("container-b");

      expect(countA).toBe(2);
      expect(countB).toBe(1);
    });
  });

  describe("getProfile", () => {
    it("should return empty facts when no preferences", async () => {
      await store.add("Regular memory", "user-tag");

      const profile = await store.getProfile("user-tag");
      expect(profile.facts).toEqual([]);
      expect(profile.containerTag).toBe("user-tag");
    });

    it("should return preference memories as facts", async () => {
      await store.add("Prefers dark mode", "user-tag", { type: "preference" });
      await store.add("Uses vim keybindings", "user-tag", { type: "learned-pattern" });
      await store.add("Regular memory", "user-tag", { type: "general" });

      const profile = await store.getProfile("user-tag");
      expect(profile.facts).toHaveLength(2);
      expect(profile.facts).toContain("Prefers dark mode");
      expect(profile.facts).toContain("Uses vim keybindings");
    });
  });
});

describe("Persistence", () => {
  const PERSIST_PATH = join(tmpdir(), "superlocalmemory-persist-" + Date.now());

  afterEach(() => {
    if (existsSync(PERSIST_PATH)) {
      rmSync(PERSIST_PATH, { recursive: true, force: true });
    }
  });

  it("should persist and reload memories", async () => {
    const store1 = await createMemoryStore({
      dataPath: PERSIST_PATH,
      embeddingModel: "none",
    });

    await store1.add("Persistent memory", "container", { type: "preference" });
    await store1.close();

    const store2 = await createMemoryStore({
      dataPath: PERSIST_PATH,
      embeddingModel: "none",
    });

    const memories = await store2.list("container");
    expect(memories).toHaveLength(1);
    expect(memories[0].content).toBe("Persistent memory");

    await store2.close();
  });
});
