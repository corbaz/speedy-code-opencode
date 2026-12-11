/**
 * Where speedy's own files are when it runs in Pi: the plugin's folder (the engine's scripts beside `pi`), the
 * Python that runs them, and the name the popups sign themselves with.
 */

import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { DATA_ROOT } from "./store"

/** The plugin's own folder: `engine` and `setup` live beside `pi`. */
export const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")

/** Where OpenCode's port and Claude Code's plugin keep the same environment: used when Pi's was never made. */
export const OPENCODE_ROOT = join(homedir(), ".config", "opencode", "speedy-code")
export const CLAUDE_ROOT = join(homedir(), ".claude", "speedy-code")

/**
 * The Python that runs the engine: Pi's own environment, else the one OpenCode's port made, else Claude Code's
 * plugin's, else whatever the PATH finds.
 */
export function pythonPath(
  platform: NodeJS.Platform = process.platform,
  roots: readonly string[] = [DATA_ROOT, OPENCODE_ROOT, CLAUDE_ROOT],
  exists: (path: string) => boolean = existsSync,
): string {
  const inVenv = (root: string) => (platform === "win32" ? join(root, "venv", "Scripts", "python.exe") : join(root, "venv", "bin", "python"))
  for (const root of roots) {
    if (exists(inVenv(root))) return inVenv(root)
  }
  return platform === "win32" ? "python" : "python3"
}

/** The program speedy runs in: Gentle Shell tells its Pi where its home is, plain Pi is told nothing. */
export function appName(env: Record<string, string | undefined> = process.env): string {
  return env.GENTLE_PI_AGENT_HOME ? "Gentle Shell" : "Pi"
}
