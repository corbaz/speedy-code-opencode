import { describe, expect, test } from "bun:test"

import { cells } from "../src/footer"
import { MENU_WIDTH, MenuView, type Row } from "../pi/menu"
import { plainOf } from "../pi/paint"

const rows = (picked: string[]): Row[] => [
  { spans: [{ text: "● " }, { text: "Uno", color: "#51cf66", bold: true }], action: () => picked.push("uno") },
  { spans: [{ text: "  lo que hace uno" }] },
  { spans: [{ text: "[a]", action: () => picked.push("a") }, { text: " " }, { text: "[b]", action: () => picked.push("b") }] },
  { spans: [{ text: "○ " }, { text: "Dos" }], action: () => picked.push("dos") },
]

describe("a menu of speedy's in Pi", () => {
  test("is framed in its color with its title and ✕, a hundred cells wide at most, a row per line", () => {
    const view = new MenuView({ key: "mode", title: "Modo Foco", color: "#74c0fc", build: () => rows([]) })
    view.layOut(150, 30)
    const lines = view.lines().map(plainOf)
    expect(view.width).toBe(MENU_WIDTH)
    expect(lines.length).toBe(6)
    expect(lines[0]?.startsWith("╭─ Modo Foco ─")).toBe(true)
    expect(lines[0]?.endsWith("✕ ─╮")).toBe(true)
    expect(lines[1]?.startsWith("│ ● Uno")).toBe(true)
    expect(lines.at(-1)).toBe(`╰${"─".repeat(MENU_WIDTH - 2)}╯`)
    for (const line of lines) expect([...line].length).toBe(MENU_WIDTH)
    expect(view.lines()[0]).toContain("\x1b[38;2;116;192;252m")
  })

  test("takes the window's width when it is narrower, or all of it when wide, and no more rows than fit", () => {
    const narrow = new MenuView({ key: "x", title: "X", color: "#ffffff", build: () => rows([]) })
    narrow.layOut(60, 5)
    expect(narrow.width).toBe(60)
    expect(narrow.lines().length).toBe(5)
    const wide = new MenuView({ key: "x", title: "X", color: "#ffffff", build: () => rows([]), wide: true })
    wide.layOut(150, 30)
    expect(wide.width).toBe(150)
  })

  test("a click does what the row or its part does; ✕ closes; the frame and plain rows do nothing", () => {
    const picked: string[] = []
    const view = new MenuView({ key: "x", title: "X", color: "#ffffff", build: () => rows(picked) })
    view.layOut(150, 30)
    expect(view.hit(4, 1)).toEqual({ kind: "row", index: 0 })
    expect(view.hit(4, 2)).toBeUndefined()
    const part = view.hit(7, 3)
    expect(part?.kind).toBe("part")
    if (part?.kind === "part") part.action()
    expect(picked).toEqual(["b"])
    expect(view.hit(view.width - 4, 0)).toEqual({ kind: "close" })
    expect(view.hit(0, 1)).toBeUndefined()
    expect(view.hit(4, 99)).toBeUndefined()
  })

  test("↑ and ↓ mark the rows that do something, round and round, and the marked row is filled", () => {
    const view = new MenuView({ key: "x", title: "X", color: "#ffffff", build: () => rows([]) })
    view.layOut(150, 30)
    expect(view.selected).toBeUndefined()
    view.move(1)
    expect(view.selected).toBe(0)
    view.move(1)
    expect(view.selected).toBe(3)
    view.move(1)
    expect(view.selected).toBe(0)
    view.move(-1)
    expect(view.selected).toBe(3)
    expect(view.lines()[4]).toContain("\x1b[48;2;52;58;64m")
  })

  test("in a window narrower than a menu's least width, no line is wider than the window", () => {
    const view = new MenuView({ key: "k", title: "Uno", color: "#51cf66", build: () => rows([]) })
    for (const columns of [8, 12, 19, 20]) {
      view.layOut(columns, 10)
      for (const line of view.lines()) expect(cells(plainOf(line))).toBeLessThanOrEqual(columns)
    }
  })

  test("a menu's rows are never built for less room than its least width, however narrow the window", () => {
    const rooms: number[] = []
    const view = new MenuView({ key: "k", title: "Uno", color: "#51cf66", build: (room) => (rooms.push(room), rows([])) })
    for (const columns of [1, 3, 8, 19, 20, 60]) view.layOut(columns, 10)
    expect(Math.min(...rooms)).toBe(16)
    expect(rooms.at(-1)).toBe(56)
  })
})
