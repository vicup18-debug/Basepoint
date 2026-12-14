import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Minimal .env loader for scripts (Node's --env-file needs Node 20.6+ and fails if the file is missing). */
export function loadEnv(path = join(__dirname, "../.env")) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/);
    if (match && process.env[match[1]!] === undefined) process.env[match[1]!] = match[2];
  }
}
