/**
 * Simple JSON file persistence for Orama database
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

const DEFAULT_DATA_DIR = join(homedir(), ".superlocalmemory");
const DEFAULT_DB_FILE = "memories.json";

export interface PersistenceConfig {
  dataPath?: string;
  filename?: string;
}

export interface PersistedData {
  version: number;
  memories: Record<string, any>;
  createdAt: number;
  updatedAt: number;
}

function getDataPath(config?: PersistenceConfig): string {
  const dir = config?.dataPath || DEFAULT_DATA_DIR;
  const filename = config?.filename || DEFAULT_DB_FILE;
  return join(dir, filename);
}

/**
 * Ensure data directory exists
 */
export async function ensureDataDir(config?: PersistenceConfig): Promise<void> {
  const dataPath = getDataPath(config);
  const dir = dirname(dataPath);

  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true });
  }
}

/**
 * Save data to JSON file
 */
export async function saveData(
  data: PersistedData,
  config?: PersistenceConfig
): Promise<void> {
  await ensureDataDir(config);
  const dataPath = getDataPath(config);
  const json = JSON.stringify(data, null, 2);
  await writeFile(dataPath, json, "utf-8");
}

/**
 * Load data from JSON file
 */
export async function loadData(
  config?: PersistenceConfig
): Promise<PersistedData | null> {
  const dataPath = getDataPath(config);

  if (!existsSync(dataPath)) {
    return null;
  }

  try {
    const json = await readFile(dataPath, "utf-8");
    return JSON.parse(json) as PersistedData;
  } catch {
    return null;
  }
}

/**
 * Create empty persisted data structure
 */
export function createEmptyData(): PersistedData {
  return {
    version: 1,
    memories: {},
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/**
 * Check if data file exists
 */
export function dataExists(config?: PersistenceConfig): boolean {
  const dataPath = getDataPath(config);
  return existsSync(dataPath);
}

export { DEFAULT_DATA_DIR, DEFAULT_DB_FILE, getDataPath };
