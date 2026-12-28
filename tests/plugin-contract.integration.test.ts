import { CliRenderEvents } from "@opentui/core"
import { expect, test } from "bun:test"
import { EventEmitter } from "node:events"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { followTerminalFocus } from "../src/here"

/**
 * OpenCode's program: on the PATH, else where its installer and Bun put it. A shell that reads no profile
 * (ssh running one command) has neither on its PATH.
 */
const OPENCODE =
  Bun.which("opencode") ??
  [join(homedir(), ".opencode", "bin"), join(homedir(), ".bun", "bin")]
    .map((folder) => join(folder, process.platform === "win32" ? "opencode.exe" : "opencode"))
    .find((path) => existsSync(path)) ??
  null

test("pins the OpenCode 2.3.0 development contract", async () => {
  const pkg = await Bun.file("package.json").json()
  const tsconfig = await Bun.file("tsconfig.json").json()

  expect(pkg.dependencies["@opencode/plugin"]).toBe("2.3.0")
  expect(pkg.devDependencies["@opencode/theme"]).toBe("2.3.0")
  expect(pkg.devDependencies["@opentui/core"]).toBe("0.8.4")
  expect(pkg.devDependencies["@opentui/solid"]).toBe("0.8.4")
  expect(tsconfig.compilerOptions.strict).toBe(true)
})

test("documents the composer boundary from the public TUI contract", async () => {
  const entrypoint = fileURLToPath(import.meta.resolve("@opencode/plugin/tui"))
  const declarations = await Bun.file(join(dirname(entrypoint), "context.d.ts")).text()
  const ui = declarations.slice(
    declarations.indexOf("export interface UI"),
    declarations.indexOf("export interface Context"),
  )

  expect(declarations).toContain('"session.composer.top"')
  expect(ui).not.toContain("readonly composer")
  expect(ui).not.toContain("draft")
})

test("the terminal's focus and the command that gives the keys back are told by the names the plugin uses", async () => {
  const entrypoint = fileURLToPath(import.meta.resolve("@opencode/plugin/tui"))
  const declarations = await Bun.file(join(dirname(entrypoint), "context.d.ts")).text()
  const screen = new EventEmitter()
  const told: boolean[] = []
  const leave = followTerminalFocus(screen, (isFocused) => void told.push(isFocused))

  screen.emit(CliRenderEvents.BLUR)
  screen.emit(CliRenderEvents.FOCUS)
  expect(told).toEqual([false, true])
  leave()
  screen.emit(CliRenderEvents.BLUR)
  screen.emit(CliRenderEvents.FOCUS)
  expect(told).toEqual([false, true])
  // A host that tells of no focus is left as it is.
  followTerminalFocus(undefined, () => {})()
  expect(declarations).toMatch(/\bdispatch\(/)
  // The plugin follows it with the host's own renderer.
  expect(await Bun.file("src/tui.tsx").text()).toContain("followTerminalFocus(context.renderer,")
})

test(
  "global discovery finds the plugin package in an isolated OpenCode home",
  async () => {
    expect(OPENCODE).not.toBeNull()

    const home = await mkdtemp(join(tmpdir(), "speedy-code-discovery-"))
    const parent = join(home, ".config", "opencode", "plugins")
    const plugin = join(parent, "speedy-code")
    const temp = join(home, "tmp")

    try {
      await mkdir(parent, { recursive: true })
      await mkdir(temp)
      await symlink(process.cwd(), plugin, process.platform === "win32" ? "junction" : "dir")

      const child = Bun.spawn([OPENCODE ?? "opencode", "--standalone", "plugin", "list"], {
        cwd: home,
        env: {
          ...process.env,
          HOME: home,
          USERPROFILE: home,
          XDG_CONFIG_HOME: join(home, ".config"),
          TMPDIR: temp,
          TEMP: temp,
          TMP: temp,
          NO_COLOR: "1",
        },
        stdout: "pipe",
        stderr: "pipe",
      })

      const [exitCode, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ])

      expect(exitCode, stderr).toBe(0)
      expect(stdout.replaceAll("\\", "/")).toContain(plugin.replaceAll("\\", "/"))
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  },
  60_000,
)
