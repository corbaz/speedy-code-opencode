import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { focusMenu } from "../pi/menus"
import { loadFocus, saveFocus } from "../pi/store"

const textOf = (row: { spans: readonly { text: string }[] }) => row.spans.map((span) => span.text).join("")

describe("Foco in Pi", () => {
  test("the menu lists off and on, each with what it shows, the one in use marked", () => {
    const picked: string[] = []
    const rows = focusMenu({ current: "off", pick: (focus) => picked.push(focus) }).build(70)
    const lines = rows.map(textOf)
    expect(lines[0]).toBe("● Foco desactivado (off)  (en uso)")
    const on = lines.findIndex((line) => line.startsWith("○ Foco activado (on)"))
    expect(on).toBeGreaterThan(1)
    expect(lines.slice(1, on).join(" ")).toContain("la salida completa de cada herramienta")
    expect(lines.slice(on + 1).join(" ")).toContain("plegada")
    rows[on]?.action?.()
    rows[0]?.action?.()
    expect(picked).toEqual(["on", "off"])
    // What each shows is pressed as its title is.
    rows[on + 1]?.action?.()
    expect(picked).toEqual(["on", "off", "on"])
  })

  test("no line of the menu is wider than the room it was given", () => {
    for (const width of [30, 44, 70]) {
      for (const row of focusMenu({ current: "on", pick: () => {} }).build(width)) expect(textOf(row).length).toBeLessThanOrEqual(width)
    }
  })

  test("the choice is kept in a file of its own: off until one is made, and off for a file that says nothing known", () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-focus-"))
    try {
      const file = join(folder, "deep", "focus")
      expect(loadFocus(file)).toBe("off")
      saveFocus("on", file)
      expect(loadFocus(file)).toBe("on")
      saveFocus("off", file)
      expect(loadFocus(file)).toBe("off")
      writeFileSync(file, "medio\n")
      expect(loadFocus(file)).toBe("off")
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
})
