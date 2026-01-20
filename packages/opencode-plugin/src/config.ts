import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const CONFIG_DIR = join(homedir(), ".config", "opencode");
const CONFIG_FILES = [
  join(CONFIG_DIR, "superlocalmemory.jsonc"),
  join(CONFIG_DIR, "superlocalmemory.json"),
];

export interface SuperlocalConfig {
  dataPath?: string;
  embeddingModel?: string;
  similarityThreshold?: number;
  maxMemories?: number;
  maxProjectMemories?: number;
  maxProfileItems?: number;
  injectProfile?: boolean;
  keywordPatterns?: string[];
  compactionThreshold?: number;
  debug?: boolean;
}

const DEFAULTS: Required<SuperlocalConfig> = {
  dataPath: join(homedir(), ".superlocalmemory"),
  embeddingModel: "Xenova/all-MiniLM-L6-v2",
  similarityThreshold: 0.6,
  maxMemories: 5,
  maxProjectMemories: 10,
  maxProfileItems: 5,
  injectProfile: true,
  keywordPatterns: [
    "remember",
    "don't forget",
    "save this",
    "note that",
    "keep in mind",
    "store this",
    "memorize",
  ],
  compactionThreshold: 0.8,
  debug: false,
};

function loadConfigFile(): Partial<SuperlocalConfig> {
  for (const file of CONFIG_FILES) {
    if (existsSync(file)) {
      try {
        const content = readFileSync(file, "utf-8");
        const cleaned = content.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
        return JSON.parse(cleaned);
      } catch {
        continue;
      }
    }
  }
  return {};
}

const fileConfig = loadConfigFile();

export const CONFIG: Required<SuperlocalConfig> = {
  ...DEFAULTS,
  ...fileConfig,
};

export function isConfigured(): boolean {
  return true;
}
