import { describe, expect, test } from "bun:test"
import { join } from "node:path"

import { checkOf, installPackages, reloader, setupCommand, setupLine } from "../pi/config"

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
