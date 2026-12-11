import { describe, expect, test } from "bun:test"

import { cells, footerControls } from "../src/footer"
import { MODES_SETTLE_MS, asksModes, barView, hasModes, hitAt, MODE_COMMAND, MORE_ID, piControls, piText } from "../pi/bar"
import { plainOf } from "../pi/paint"

const INPUT = { narrator: true, speech: "idle", listening: "off", model: "glm-5.3", effort: "high", voice: "Victor", language: "ES" } as const

describe("the bar Pi draws under its editor", () => {
  test("has Claude Code's controls in their order, without OpenCode's agent, and Pi's own settings named", () => {
    const controls = piControls(footerControls(INPUT))
    const names = controls.map((one) => one.name)
    expect(names).not.toContain("agent")
    expect(names.indexOf("shot")).toBeLessThan(names.indexOf("copy"))
    expect(names.indexOf("model")).toBeLessThan(names.indexOf("voice"))
    expect(names.at(-1)).toBe("exit")
    const config = controls.find((one) => one.name === "config")
    expect(config?.tip).toBe("Configuración de Pi")
    expect(config?.panel).toBe(" 🔧 Configuración de Pi ")
    expect(controls.find((one) => one.name === "reload")?.tip).toBe("Recargar Pi")
    expect(controls.find((one) => one.name === "copy")?.tip).toBe("Copiar la Última Respuesta")
  })

  test("is one line centered in the width, each control clickable on its own cells", () => {
    const controls = piControls(footerControls(INPUT))
    const view = barView(controls, 200)
    const plain = plainOf(view.line)
    expect(view.hidden).toEqual([])
    expect(plain.startsWith(" ".repeat(view.left))).toBe(true)
    expect(plain.trimStart().startsWith("📸")).toBe(true)
    const model = view.hits.find((hit) => hit.control.name === "model")
    expect(model).toBeDefined()
    expect(hitAt(view, (model?.from ?? 0) + 1)?.id).toBe("model")
    expect(hitAt(view, 0)).toBeUndefined()
    // A divider is drawn and does nothing.
    const bar = view.hits.find((hit) => hit.control.name === "bar" || hit.control.name === "divider")
    expect(bar).toBeDefined()
    expect(hitAt(view, bar?.from ?? -1)?.id).toBeUndefined()
    // Control after control, no gap and no overlap.
    for (let index = 1; index < view.hits.length; index++) expect(view.hits[index]?.from).toBe(view.hits[index - 1]?.to)
  })

  test("writes the signs Pi counts otherwise in their emoji form, so Pi and the footer count the line alike", () => {
    const controls = piControls(footerControls({ ...INPUT, shooting: true }))
    const text = controls.map((one) => one.text).join("")
    expect(text).toContain("🗣\ufe0f")
    expect(text).toContain("⏳\ufe0f")
    expect(text).toContain("☰\ufe0f")
    expect(text).not.toMatch(/[\u{1f5e3}\u23f3\u2630](?!\ufe0f)/u)
    const voice = controls.find((one) => one.name === "voice")
    expect(voice?.width).toBe(cells(voice?.text ?? ""))
    expect(piText("🗣\ufe0f ☰")).toBe("🗣\ufe0f ☰\ufe0f")
  })

  test("sends each control to its own column when told where the line starts, and the cursor to its end", () => {
    const controls = piControls(footerControls(INPUT))
    const view = barView(controls, 200, { origin: 3 })
    for (const hit of view.hits) expect(view.line).toContain(`\x1b[${3 + hit.from + 1}G`)
    expect(view.line.endsWith(`\x1b[${3 + (view.hits.at(-1)?.to ?? 0) + 1}G`)).toBe(true)
    expect(plainOf(view.line)).toBe(plainOf(barView(controls, 200).line))
    // No column is named without an origin (the escape, not a letter G some label may hold).
    expect(barView(controls, 200).line).not.toMatch(/\x1b\[\d+G/)
  })

  test("in a narrow window what does not fit goes to ⋯, drawn last and clickable", () => {
    const controls = piControls(footerControls({ ...INPUT, folder: "~/proyecto", branch: "main" }))
    const view = barView(controls, 70)
    expect(view.hidden.length).toBeGreaterThan(0)
    const last = view.hits.at(-1)
    expect(last?.control.id).toBe(MORE_ID)
    expect(plainOf(view.line).trimEnd().endsWith("⋯")).toBe(true)
    expect(view.hits.some((hit) => hit.control.name === "exit")).toBe(true)
    expect(view.left + view.hits.reduce((sum, hit) => sum + hit.to - hit.from, 0)).toBeLessThanOrEqual(70)
  })

  test("paints each control in its color, Foco in its three, and the one just clicked in green", () => {
    const controls = piControls(footerControls({ ...INPUT, focus: "off" }))
    const view = barView(controls, 220, { flashed: "copy" })
    expect(view.line).toContain("\x1b[38;2;116;192;252m Foco: ")
    expect(view.line).toContain("\x1b[38;2;255;107;107moff")
    expect(view.line).toContain("\x1b[1m\x1b[38;2;81;207;102m 📋 ")
    expect(barView(controls, 220).line).toContain("\x1b[38;2;173;181;189m 📋 ")
  })

  test("Pi has no modes to pick: nothing stands where OpenCode has its agent", () => {
    const controls = piControls(footerControls(INPUT))
    expect(controls.some((one) => one.name === "agent" || one.id === "mode")).toBe(false)
  })

  test("Gentle Shell has its permission modes: Modo ▾ stands there, with its own name and id", () => {
    const controls = piControls(footerControls({ ...INPUT, focus: "off" }), "emoji", true)
    const mode = controls.find((one) => one.id === "mode")
    expect(mode?.text).toBe(" Modo ▾ ")
    expect(mode?.tip).toBe("Modo de Permisos")
    expect(mode?.width).toBe(8)
    // Right before Foco, as Claude Code's mode is.
    expect(controls.findIndex((one) => one.id === "mode") + 1).toBe(controls.findIndex((one) => one.id === "focus"))
    expect(controls.some((one) => one.text.includes("Agente"))).toBe(false)
  })

  test("the host has modes where Gentle's picker is among its commands: Gentle Shell, or Pi with Gentle as a package", () => {
    expect(hasModes([{ name: "model" }, { name: "gentle:yolo" }, { name: "gentle:mode" }])).toBe(true)
    expect(hasModes([{ name: "model" }, { name: "settings" }])).toBe(false)
    expect(hasModes([])).toBe(false)
    expect(MODE_COMMAND).toBe("gentle:yolo")
  })

  test("the host is asked for its modes until it has them, or the session's start is well past", () => {
    expect(asksModes(undefined, 0)).toBe(true)
    // Not there yet: the extension that brings them may register after this one.
    expect(asksModes(false, 500)).toBe(true)
    expect(asksModes(false, MODES_SETTLE_MS + 1)).toBe(false)
    expect(asksModes(true, 500)).toBe(false)
    // Never known (the call failed) is asked again, however late.
    expect(asksModes(undefined, MODES_SETTLE_MS + 1)).toBe(true)
  })
})
