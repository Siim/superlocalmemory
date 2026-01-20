import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { CONFIG } from "./config.js";

const LOG_FILE = join(homedir(), ".superlocalmemory.log");

export function log(message: string, data?: Record<string, unknown>): void {
  if (!CONFIG.debug) return;

  const timestamp = new Date().toISOString();
  const dataStr = data ? ` ${JSON.stringify(data)}` : "";
  const line = `[${timestamp}] ${message}${dataStr}\n`;

  try {
    appendFileSync(LOG_FILE, line);
  } catch {}
}
