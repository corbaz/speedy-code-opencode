import { describe, expect, test } from "bun:test"
import { join } from "node:path"

import { checkOf, setupCommand, setupLine } from "../pi/config"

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
})
