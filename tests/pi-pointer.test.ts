import { describe, expect, test } from "bun:test"

import { isOutside, pointersOf } from "../pi/pointer"

describe("the pointer, as the terminal reports it", () => {
  test("a press, its release and a move are read with their cell, counted from 0", () => {
    expect(pointersOf("\x1b[<0;13;38M\x1b[<0;13;38m")).toEqual([
      { kind: "press", x: 12, y: 37 },
      { kind: "release", x: 12, y: 37 },
    ])
    expect(pointersOf("\x1b[<35;1;2M")).toEqual([{ kind: "move", x: 0, y: 1 }])
    // A drag is a move with a button held.
    expect(pointersOf("\x1b[<32;5;6M")).toEqual([{ kind: "move", x: 4, y: 5 }])
  })

  test("the wheel and what is not a report are left out", () => {
    expect(pointersOf("\x1b[<64;5;6M\x1b[<65;5;6M")).toEqual([])
    expect(pointersOf("hola\x1b[A")).toEqual([])
  })

  test("a press is outside a menu only when the menu's place is known and the press is not in it", () => {
    const bounds = { row: 10, col: 5, width: 20, height: 4 }
    expect(isOutside(bounds, { x: 5, y: 10 })).toBe(false)
    expect(isOutside(bounds, { x: 24, y: 13 })).toBe(false)
    expect(isOutside(bounds, { x: 25, y: 13 })).toBe(true)
    expect(isOutside(bounds, { x: 5, y: 14 })).toBe(true)
    // Not laid out yet: nothing says the press was outside, so the menu is not closed for it.
    expect(isOutside(undefined, { x: 0, y: 0 })).toBe(false)
  })
})
