import { describe, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { applyHiddenConsole } from "../src/hidden-console"

const MODULE = join(import.meta.dir, "..", "src", "hidden-console.ts")

/**
 * Runs a console-less Bun process, as OpenCode's service is, that gives itself the hidden console and says
 * what it has then: the mode, how many processes share its console, and whether a console window is visible.
 */
async function consoleLess(): Promise<{ mode: string; sharers: number; visible: boolean; again: string }> {
  const dir = mkdtempSync(join(tmpdir(), "speedy-hidden-console-"))
  try {
    const out = join(dir, "said.json")
    const script = join(dir, "child.ts")
    writeFileSync(
      script,
      [
        `import { dlopen, FFIType, ptr } from "bun:ffi"`,
        `import { writeFileSync } from "node:fs"`,
        `const { applyHiddenConsole } = await import(${JSON.stringify(MODULE)})`,
        `const mode = applyHiddenConsole()`,
        `const again = applyHiddenConsole()`,
        `const k = dlopen("kernel32.dll", { GetConsoleWindow: { args: [], returns: FFIType.ptr }, GetConsoleProcessList: { args: [FFIType.ptr, FFIType.u32], returns: FFIType.u32 } }).symbols`,
        `const u = dlopen("user32.dll", { IsWindowVisible: { args: [FFIType.ptr], returns: FFIType.i32 } }).symbols`,
        `const list = new Uint32Array(8)`,
        `const sharers = k.GetConsoleProcessList(ptr(list), 8)`,
        `const window = k.GetConsoleWindow()`,
        `writeFileSync(${JSON.stringify(out)}, JSON.stringify({ mode, again, sharers, visible: window ? u.IsWindowVisible(window) !== 0 : false }))`,
      ].join("\n"),
    )
    await new Promise<void>((done) => {
      const child = spawn(process.execPath, [script], { detached: true, stdio: "ignore" })
      child.on("exit", () => done())
      child.on("error", () => done())
    })
    return JSON.parse(readFileSync(out, "utf8"))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe("applyHiddenConsole", () => {
  test.if(process.platform !== "win32")("does nothing off Windows", () => {
    expect(applyHiddenConsole()).toBe("none")
  })

  test.if(process.platform === "win32")("keeps the console of a process that has one", () => {
    expect(applyHiddenConsole()).toBe("kept")
  })

  test.if(process.platform === "win32")(
    "gives a console-less process a console no one sees, once",
    async () => {
      const said = await consoleLess()
      expect(["windowless", "attached"]).toContain(said.mode)
      expect(said.again).toBe(said.mode)
      expect(said.sharers).toBeGreaterThan(0)
      expect(said.visible).toBe(false)
    },
    20000,
  )
})
