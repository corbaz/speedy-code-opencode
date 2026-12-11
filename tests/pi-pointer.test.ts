import { describe, expect, test } from "bun:test"

import { pointersOf } from "../pi/pointer"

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
})
