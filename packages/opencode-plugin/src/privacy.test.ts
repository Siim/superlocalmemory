import { describe, it, expect } from "vitest";
import { containsPrivateTag, stripPrivateContent, isFullyPrivate } from "./privacy.js";

describe("Privacy", () => {
  describe("containsPrivateTag", () => {
    it("should detect private tags", () => {
      expect(containsPrivateTag("My key is <private>sk-123</private>")).toBe(true);
      expect(containsPrivateTag("No secrets here")).toBe(false);
    });

    it("should be case insensitive", () => {
      expect(containsPrivateTag("<PRIVATE>secret</PRIVATE>")).toBe(true);
      expect(containsPrivateTag("<Private>secret</Private>")).toBe(true);
    });

    it("should handle multiline content", () => {
      expect(containsPrivateTag("<private>\nline1\nline2\n</private>")).toBe(true);
    });
  });

  describe("stripPrivateContent", () => {
    it("should replace private content with [REDACTED]", () => {
      expect(stripPrivateContent("Key: <private>sk-abc123</private>")).toBe("Key: [REDACTED]");
    });

    it("should handle multiple private tags", () => {
      const input = "User: <private>john</private>, Pass: <private>secret</private>";
      expect(stripPrivateContent(input)).toBe("User: [REDACTED], Pass: [REDACTED]");
    });

    it("should preserve non-private content", () => {
      expect(stripPrivateContent("Public info stays")).toBe("Public info stays");
    });

    it("should handle nested content", () => {
      expect(stripPrivateContent("<private>API_KEY=sk-12345\nSECRET=abc</private>")).toBe("[REDACTED]");
    });
  });

  describe("isFullyPrivate", () => {
    it("should return true when content is only private", () => {
      expect(isFullyPrivate("<private>all secret</private>")).toBe(true);
    });

    it("should return true when stripped content is empty", () => {
      expect(isFullyPrivate("<private>secret</private>   ")).toBe(true);
    });

    it("should return false when there is non-private content", () => {
      expect(isFullyPrivate("Public <private>secret</private>")).toBe(false);
    });

    it("should return false for normal content", () => {
      expect(isFullyPrivate("Just normal text")).toBe(false);
    });
  });
});
