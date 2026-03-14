import { describe, expect, it } from "vitest";
import { generateMessageId, generatePartId } from "./ids.js";

describe("ID generation", () => {
  it("generates message ids with the msg prefix", () => {
    expect(generateMessageId()).toMatch(/^msg_/);
  });

  it("generates part ids with the prt prefix", () => {
    expect(generatePartId()).toMatch(/^prt_/);
  });

  it("normalizes labels inside part ids", () => {
    expect(generatePartId("Memory Context")).toMatch(/^prt_memory_context_/);
  });
});
