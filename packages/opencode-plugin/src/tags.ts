import { basename } from "node:path";
import { createHash } from "node:crypto";

export interface Tags {
  user: string;
  project: string;
}

function hashPath(path: string): string {
  return createHash("md5").update(path).digest("hex").slice(0, 8);
}

export function getTags(directory: string): Tags {
  const projectName = basename(directory) || "default";
  const projectHash = hashPath(directory);
  const username = process.env.USER || process.env.USERNAME || "user";

  return {
    user: `superlocal:user:${username}`,
    project: `superlocal:project:${projectName}:${projectHash}`,
  };
}
