import type { Profile, SearchResult, Memory } from "@superlocalmemory/core";
import { CONFIG } from "./config.js";

export function formatContextForPrompt(
  profile: Profile | null,
  userMemories: { results: SearchResult[] },
  projectMemories: { memories: Memory[] }
): string | null {
  const sections: string[] = [];

  if (CONFIG.injectProfile && profile && profile.facts.length > 0) {
    const facts = profile.facts.slice(0, CONFIG.maxProfileItems);
    sections.push(`## User Profile\n${facts.map((f) => `- ${f}`).join("\n")}`);
  }

  if (userMemories.results.length > 0) {
    const memories = userMemories.results.slice(0, CONFIG.maxMemories);
    const formatted = memories.map((m) => `- ${m.content}`).join("\n");
    sections.push(`## Relevant User Memories\n${formatted}`);
  }

  if (projectMemories.memories.length > 0) {
    const memories = projectMemories.memories.slice(0, CONFIG.maxProjectMemories);
    const formatted = memories.map((m) => `- ${m.content}`).join("\n");
    sections.push(`## Project Context\n${formatted}`);
  }

  if (sections.length === 0) return null;

  return `[SUPERLOCALMEMORY CONTEXT]\n${sections.join("\n\n")}\n[/SUPERLOCALMEMORY CONTEXT]`;
}
