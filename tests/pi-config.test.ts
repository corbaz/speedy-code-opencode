import { describe, expect, test } from "bun:test"
import { EventEmitter } from "node:events"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { DEFAULT_SETTINGS, cloneSettings } from "../src/settings"
import type { Git } from "../src/update"
import { checkOf, createConfig, installPackages, installerProblem, modelCheck, readInstaller, reloader, setupCommand, setupLine, voicesCheck } from "../pi/config"
import type { Shell } from "../pi/shell"

describe("the installer as ⚙ reads it", () => {
  test("a step at work, done or failed is that step's state, with what it said", () => {
    expect(setupLine("step uv Buscando uv, el administrador de Python")).toEqual({ kind: "check", name: "uv", check: { state: "working", detail: "Buscando uv, el administrador de Python" } })
    expect(setupLine("ok python Python 3.12.9")).toEqual({ kind: "check", name: "python", check: { state: "ok", detail: "Python 3.12.9" } })
    expect(setupLine("fail mics no hay micrófonos conectados")).toEqual({ kind: "check", name: "mics", check: { state: "fail", detail: "no hay micrófonos conectados" } })
  })

  test("a note goes to the log, and anything else is nothing", () => {
    expect(setupLine("info Instalando uv desde astral.sh")).toEqual({ kind: "info", text: "Instalando uv desde astral.sh" })
    expect(setupLine("info ")).toEqual({ kind: "none" })
    expect(setupLine("")).toEqual({ kind: "none" })
    expect(setupLine("Resolved 12 packages")).toEqual({ kind: "none" })
  })

  test("a check script's answer is ok with what it found, or a failure with why", () => {
    expect(checkOf("ok JetBrainsMono NF")).toEqual({ state: "ok", detail: "JetBrainsMono NF" })
    expect(checkOf("fail falta la fuente")).toEqual({ state: "fail", detail: "falta la fuente" })
    expect(checkOf("")).toEqual({ state: "fail", detail: "sin revisar" })
  })

  test("the setup runs as each system runs it: PowerShell on Windows, bash elsewhere", () => {
    expect(setupCommand("install", "win32", "root")).toEqual(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join("root", "setup", "install.ps1")])
    expect(setupCommand("uninstall", "darwin", "root")).toEqual(["/bin/bash", join("root", "setup", "uninstall.sh")])
  })

  test("the packages put in again after an update: done says nothing, failed says why", async () => {
    type Done = (error: Error | null, stdout: string, stderr: string) => void
    const ends = (error: Error | null, stderr = "") => ((_file: string, _args: string[], _options: object, done: Done) => done(error, "", stderr)) as never
    expect(await installPackages("/clone", ends(null))).toBeUndefined()
    expect(await installPackages("/clone", ends(new Error("Command failed: bun install"), "error: lockfile had changes\nmore"))).toBe("error: lockfile had changes")
    // bun says what it is doing before what went wrong: the reason is its error line, else its last one.
    expect(await installPackages("/clone", ends(new Error("failed"), "Resolving dependencies\nerror: GET https://registry/x - 404\n"))).toBe("error: GET https://registry/x - 404")
    expect(await installPackages("/clone", ends(new Error("failed"), "Resolving dependencies\nno space left on device\n"))).toBe("no space left on device")
    expect(await installPackages("/clone", ends(new Error("spawn bun ENOENT")))).toBe("spawn bun ENOENT")
    expect(await installPackages("/clone", (() => { throw new Error("no bun") }) as never)).toBe("no bun")
  })

  test("🔄 loads again whatever the update did, with what went wrong to say once loaded; pressed twice it runs once", async () => {
    const did: string[] = []
    let finish: (problem: string) => void = () => {}
    const press = reloader({
      behind: () => 2,
      takeUpdate: () => new Promise<string>((done) => { did.push("update"); finish = done }),
      reload: (problem) => did.push(`reload [${problem}]`),
    })
    const first = press()
    const second = press()
    finish("no pude actualizar: sin red")
    await Promise.all([first, second])
    expect(did).toEqual(["update", "reload [no pude actualizar: sin red]"])

    const taken = reloader({ behind: () => 1, takeUpdate: async () => "", reload: (problem) => did.push(`reload [${problem}]`) })
    await taken()
    const upToDate = reloader({ behind: () => 0, takeUpdate: async () => (did.push("never"), ""), reload: (problem) => did.push(`plain reload [${problem}]`) })
    await upToDate()
    expect(did.slice(2)).toEqual(["reload []", "plain reload []"])
  })
})

describe("what ⚙ says of each thing it checks", () => {
  test("the dictation's model: what the engine said; without the packages, that; with no word of it, that it could not be checked", () => {
    expect(modelCheck(true, "ok base, 142 MB")).toEqual({ state: "ok", detail: "base, 142 MB" })
    expect(modelCheck(true, "fail falta el modelo")).toEqual({ state: "fail", detail: "falta el modelo" })
    expect(modelCheck(false, "")).toEqual({ state: "fail", detail: "faltan los paquetes" })
    expect(modelCheck(true, "")).toEqual({ state: "fail", detail: "no pude comprobarlo" })
  })

  test("the voices: how many; without the packages, that; with the packages and none listed, no connection", () => {
    expect(voicesCheck(true, 12)).toEqual({ state: "ok", detail: "12 voces" })
    expect(voicesCheck(false, 0)).toEqual({ state: "fail", detail: "faltan los paquetes" })
    expect(voicesCheck(true, 0)).toEqual({ state: "fail", detail: "sin conexión" })
  })

  test("an installer that ends with an error is said, with its last words; one that ends well says nothing", () => {
    expect(installerProblem(0, "")).toBe("")
    expect(installerProblem(0, "a warning")).toBe("")
    expect(installerProblem(3, "uv: no space left on device")).toBe("el instalador terminó con un error (3): uv: no space left on device")
    expect(installerProblem(1, "")).toBe("el instalador terminó con un error (1)")
    // Ended by a signal: no code.
    expect(installerProblem(null, "")).toBe("el instalador no terminó")
  })
})

describe("the update as ⚙ keeps it", () => {
  test("what GitHub has more is counted; one that cannot be taken says why and stays waiting; one taken waits no more", async () => {
    let canMerge = false
    const said: string[] = []
    const answer = (stdout: string) => ({ code: 0, stdout, stderr: "" })
    const git: Git = async (args) => {
      if (args[0] === "rev-list") return answer("3\n")
      if (args[0] === "merge" && !canMerge) return { code: 1, stdout: "", stderr: "hint: diverging branches\nfatal: Not possible to fast-forward, aborting.\n" }
      return answer("")
    }
    let settings = { ...cloneSettings(DEFAULT_SETTINGS), imported: true }
    const shell = {
      engine: { platform: process.platform, root: join(tmpdir(), "speedy-no-such-clone"), python: "python" },
      settings: () => settings,
      update: (change: (draft: typeof settings) => void) => {
        const draft = cloneSettings(settings) as typeof settings
        change(draft)
        settings = draft
      },
      say: (message: string) => void said.push(message),
      redraw() {},
      openMenu() {},
      closeMenu() {},
      menuOpen: () => "",
    } as unknown as Shell
    const config = createConfig(shell, { name: "Pi", settings() {}, ask: async () => undefined, git })
    try {
      for (let tries = 0; tries < 100 && config.behind() !== 3; tries++) await new Promise((done) => setTimeout(done, 5))
      expect(config.behind()).toBe(3)
      expect(await config.takeUpdate()).toBe("no pude actualizar: fatal: Not possible to fast-forward, aborting.")
      expect(config.behind()).toBe(3)
      canMerge = true
      expect(await config.takeUpdate()).toBe("")
      expect(config.behind()).toBe(0)
      expect(said).toEqual(["actualizando desde GitHub…", "no pude actualizar: fatal: Not possible to fast-forward, aborting.", "actualizando desde GitHub…"])
    } finally {
      config.stop()
    }
  })
})

describe("the installer as it runs", () => {
  const installer = () => {
    const pipe = () => Object.assign(new EventEmitter(), { setEncoding() {} })
    return Object.assign(new EventEmitter(), { stdout: pipe(), stderr: pipe() })
  }

  test("its end is read when all it said has come: what arrives after its exit is still its own", () => {
    const child = installer()
    const steps: string[] = []
    const ends: Array<[number | null, string]> = []
    readInstaller(child as never, (line) => steps.push(line), (code, lastWords) => ends.push([code, lastWords]), () => ends.push([-1, "failed"]))
    child.stdout.emit("data", "paso uno\npaso d")
    child.stderr.emit("data", "warning: lento\n")
    // The process is gone; its pipes still hold what it said last.
    child.emit("exit", 3)
    expect(ends).toEqual([])
    child.stdout.emit("data", "os")
    child.stderr.emit("data", "error: sin espacio en disco")
    child.emit("close", 3)
    expect(steps).toEqual(["paso uno", "paso dos"])
    expect(ends).toEqual([[3, "error: sin espacio en disco"]])
  })

  test("one that cannot be started is told once, as not run: the close that follows its error is not an ending", () => {
    const child = installer()
    const ends: string[] = []
    readInstaller(child as never, () => {}, (code) => ends.push(`ended ${code}`), (error) => ends.push(`failed ${error.message}`))
    child.emit("error", new Error("spawn ENOENT"))
    child.emit("close", -4058)
    expect(ends).toEqual(["failed spawn ENOENT"])
    // And one that ended is not told again by an error after it.
    const other = installer()
    readInstaller(other as never, () => {}, (code) => ends.push(`ended ${code}`), (error) => ends.push(`failed ${error.message}`))
    other.emit("close", 0)
    other.emit("error", new Error("late"))
    expect(ends).toEqual(["failed spawn ENOENT", "ended 0"])
  })
})
