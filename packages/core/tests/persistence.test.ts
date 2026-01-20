import { describe, it, expect, afterEach } from "vitest";
import {
  saveData,
  loadData,
  dataExists,
  createEmptyData,
  ensureDataDir,
} from "../src/persistence.js";
import { rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const TEST_PATH = join(tmpdir(), "superlocalmemory-persistence-test-" + Date.now());

describe("Persistence", () => {
  afterEach(() => {
    if (existsSync(TEST_PATH)) {
      rmSync(TEST_PATH, { recursive: true, force: true });
    }
  });

  describe("ensureDataDir", () => {
    it("should create directory if not exists", async () => {
      await ensureDataDir({ dataPath: TEST_PATH });
      expect(existsSync(TEST_PATH)).toBe(true);
    });
  });

  describe("createEmptyData", () => {
    it("should create valid empty structure", () => {
      const data = createEmptyData();

      expect(data.version).toBe(1);
      expect(data.memories).toEqual({});
      expect(data.createdAt).toBeGreaterThan(0);
      expect(data.updatedAt).toBeGreaterThan(0);
    });
  });

  describe("saveData and loadData", () => {
    it("should save and load data", async () => {
      const data = createEmptyData();
      data.memories = {
        "mem_123": {
          id: "mem_123",
          content: "Test content",
          containerTag: "test",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      };

      await saveData(data, { dataPath: TEST_PATH });

      const loaded = await loadData({ dataPath: TEST_PATH });
      expect(loaded).not.toBeNull();
      expect(loaded?.memories["mem_123"].content).toBe("Test content");
    });

    it("should return null for non-existent file", async () => {
      const loaded = await loadData({ dataPath: join(TEST_PATH, "nonexistent") });
      expect(loaded).toBeNull();
    });
  });

  describe("dataExists", () => {
    it("should return false for non-existent file", () => {
      expect(dataExists({ dataPath: join(TEST_PATH, "nope") })).toBe(false);
    });

    it("should return true after saving", async () => {
      await saveData(createEmptyData(), { dataPath: TEST_PATH });
      expect(dataExists({ dataPath: TEST_PATH })).toBe(true);
    });
  });
});
