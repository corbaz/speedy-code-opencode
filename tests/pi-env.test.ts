import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"

import { PLUGIN_ROOT, appName, pythonPath } from "../pi/env"

describe("speedy's own files in Pi", () => {
  test("the plugin's folder is the one that holds the engine", () => {
    expect(existsSync(join(PLUGIN_ROOT, "engine", "speak.py")) || existsSync(join(PLUGIN_ROOT, "engine"))).toBe(true)
    expect(existsSync(join(PLUGIN_ROOT, "pi", "index.ts"))).toBe(true)
  })

  test("the Python is the first environment found, Pi's own before OpenCode's and Claude Code's", () => {
    const roots = ["/pi", "/opencode", "/claude"]
    const only = (root: string) => (path: string) => path.split("\\").join("/").startsWith(`${root}/`)
    expect(pythonPath("linux", roots, only("/opencode")).split("\\").join("/")).toBe("/opencode/venv/bin/python")
    expect(pythonPath("win32", roots, only("/claude")).split("\\").join("/")).toBe("/claude/venv/Scripts/python.exe")
    expect(pythonPath("linux", roots, () => true).split("\\").join("/")).toBe("/pi/venv/bin/python")
    expect(pythonPath("win32", roots, () => false)).toBe("python")
    expect(pythonPath("darwin", roots, () => false)).toBe("python3")
  })

  test("the program is Gentle Shell where it says where its home is, Pi otherwise", () => {
    expect(appName({ GENTLE_PI_AGENT_HOME: "/home/x/.gentle-shell/agent" })).toBe("Gentle Shell")
    expect(appName({})).toBe("Pi")
  })
})
