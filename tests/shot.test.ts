import { describe, expect, test } from "bun:test"

import { POWERSHELL } from "../src/powershell"
import { SHOT_WAIT, shotCommand, shotName, shotSaid, shotTold } from "../src/shot"

describe("shotCommand", () => {
  test("on Windows shot.ps1 opens the snipping bar and keeps the capture where the environment says", () => {
    expect(shotCommand("win32", "C:\\plugin", "C:/data/shot.png")).toEqual({
      argv: [POWERSHELL, "-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", "C:/plugin/engine/shot.ps1"],
      env: { SPEEDY_SHOT: "C:\\data\\shot.png", SPEEDY_WAIT: String(SHOT_WAIT) },
    })
  })

  test("on macOS screencapture takes it, and it goes to the clipboard or the run says why not", () => {
    const shot = shotCommand("darwin", "/plugin", "/Users/me/Library/speedy/shot.png")
    expect(shot?.argv.slice(0, 2)).toEqual(["/bin/sh", "-c"])
    expect(shot?.argv[2]).toContain('screencapture -i -x "$SPEEDY_SHOT"')
    expect(shot?.argv[2]).toContain("«class PNGf»")
    expect(shot?.argv[2]).toContain("error no pude copiarla al portapapeles")
    expect(shot?.env).toEqual({ SPEEDY_SHOT: "/Users/me/Library/speedy/shot.png", SPEEDY_WAIT: String(SHOT_WAIT) })
  })

  test("another system has no capture", () => {
    expect(shotCommand("linux", "/plugin", "/tmp/shot.png")).toBeUndefined()
  })
})

describe("shotSaid", () => {
  test("a capture taken, with its size", () => {
    expect(shotSaid("shot 800x600\r\n")).toEqual({ kind: "shot", size: "800x600" })
    // macOS with no size told.
    expect(shotSaid("shot ")).toEqual({ kind: "shot", size: "" })
  })

  test("none taken", () => {
    expect(shotSaid("none\n")).toEqual({ kind: "none" })
  })

  test("an error with its reason; nothing said, or a line it does not know, an error with none", () => {
    expect(shotSaid("error no pude abrir el recorte de Windows: x")).toEqual({ kind: "error", why: "no pude abrir el recorte de Windows: x" })
    expect(shotSaid("")).toEqual({ kind: "error", why: "" })
    expect(shotSaid("screencapture: cannot run")).toEqual({ kind: "error", why: "" })
  })
})

describe("shotTold", () => {
  test("what the person is told of a capture: pasted in the prompt, or only on the clipboard", () => {
    expect(shotTold("800x600", true)).toBe("captura (800x600) copiada al portapapeles y adjunta al prompt")
    expect(shotTold("", true)).toBe("captura copiada al portapapeles y adjunta al prompt")
    // The paste did not go: it does not say it did.
    expect(shotTold("800x600", false)).toBe("captura (800x600) copiada al portapapeles; pegala en el prompt con 🖼️")
  })
})

describe("shotName", () => {
  test("the name a capture is saved under, by its moment", () => {
    expect(shotName(new Date(2026, 10, 29, 8, 5, 9))).toBe("captura_26-11-29_08-05-09.png")
  })
})
