#!/usr/bin/env node

import { runStdioServer } from "./server.js";
import { runHttpServer } from "./http.js";

const args = process.argv.slice(2);

function parseArgs() {
  const options = {
    serve: false,
    port: 3333,
    projectDir: process.cwd(),
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--serve" || arg === "-s") {
      options.serve = true;
    } else if (arg === "--port" || arg === "-p") {
      options.port = parseInt(args[++i], 10) || 3333;
    } else if (arg === "--project" || arg === "-d") {
      options.projectDir = args[++i] || process.cwd();
    } else if (arg === "--help" || arg === "-h") {
      console.log(`
superlocalmemory - Local AI Memory MCP Server

Usage:
  superlocalmemory                    Run in stdio mode (for Claude Desktop, Cursor)
  superlocalmemory --serve            Run HTTP server (for Docker, remote access)
  superlocalmemory --serve --port 8080  Custom port

Options:
  -s, --serve         Run as HTTP server instead of stdio
  -p, --port <port>   HTTP server port (default: 3333)
  -d, --project <dir> Project directory for scoping memories
  -h, --help          Show this help

Environment:
  SUPERLOCALMEMORY_DATA_PATH   Custom data directory (default: ~/.superlocalmemory)

Examples:
  # Claude Desktop / Cursor (stdio mode)
  superlocalmemory

  # Docker / Remote (HTTP mode)
  superlocalmemory --serve --port 3333
`);
      process.exit(0);
    }
  }

  return options;
}

async function main() {
  const options = parseArgs();

  if (options.serve) {
    await runHttpServer(options.port, options.projectDir);
  } else {
    await runStdioServer(options.projectDir);
  }
}

main().catch((err) => {
  console.error("[superlocalmemory] Fatal error:", err);
  process.exit(1);
});
