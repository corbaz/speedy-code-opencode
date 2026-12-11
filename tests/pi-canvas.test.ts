import { describe, expect, test } from "bun:test"

import { cells } from "../src/footer"
import { Canvas } from "../pi/canvas"
import { plainOf } from "../pi/paint"

describe("the grid the explorer's panel is drawn into", () => {
  test("every line is as wide as the grid, whatever is written", () => {
    const grid = new Canvas(10, 3)
    grid.put(0, 0, "hola")
    grid.put(7, 1, "📁 carpeta larga")
    for (const line of grid.lines()) expect(cells(plainOf(line))).toBe(10)
    expect(grid.text(0)).toBe("hola      ")
  })

  test("a sign two cells wide takes two, and says the cell after it; cut in half at the edge it is a blank", () => {
    const grid = new Canvas(6, 1)
    expect(grid.put(0, 0, "📁a")).toBe(3)
    expect(grid.text(0)).toBe("📁a   ")
    expect(grid.put(5, 0, "📁")).toBe(7)
    expect(grid.text(0)).toBe("📁a   ")
  })

  test("what is written over half of a wide sign leaves a blank where the other half was", () => {
    const grid = new Canvas(6, 1)
    grid.put(0, 0, "a📁b")
    grid.put(2, 0, "x")
    expect(grid.text(0)).toBe("a xb  ")
    expect(cells(plainOf(grid.lines()[0] as string))).toBe(6)
  })

  test("a cell keeps the style it was written in, and the line closes it", () => {
    const grid = new Canvas(4, 1)
    grid.put(1, 0, "ab", { fg: "#ffd43b", bg: "#000000", bold: true })
    expect(grid.styleAt(1, 0)).toEqual({ fg: "#ffd43b", bg: "#000000", bold: true })
    expect(grid.styleAt(0, 0)).toEqual({})
    const line = grid.lines()[0] as string
    expect(line).toContain("\x1b[1m")
    expect(line.endsWith("\x1b[0m")).toBe(true)
    expect(plainOf(line)).toBe(" ab ")
  })

  test("nothing is written off the grid", () => {
    const grid = new Canvas(3, 1)
    grid.put(-2, 0, "abcd")
    grid.put(0, 5, "zz")
    expect(grid.text(0)).toBe("cd ")
  })

  test("a name that holds control bytes draws none of them: no escape of its own reaches the terminal", () => {
    const grid = new Canvas(20, 1)
    grid.put(0, 0, "a\x1b[31mb\x07c\r\nd\x9b2Je")
    expect(grid.text(0)).toBe("a[31mbcd2Je         ")
    expect(grid.lines()[0]).not.toMatch(/\x1b\[31m|\x07|\r|\n|\x9b/)
  })
})
