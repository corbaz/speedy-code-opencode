import { describe, expect, test } from "bun:test"

import { isTyped, systemName } from "../pi/ear"

describe("what is heard, into Pi's prompt", () => {
  test("a piece that starts like a path is typed, so Pi's paste leaves no space before a phrase's period", () => {
    expect(isTyped(". Quiero")).toBe(true)
    expect(isTyped("/tmp")).toBe(true)
    expect(isTyped("~ casa")).toBe(true)
    expect(isTyped(" Quiero")).toBe(false)
    expect(isTyped("Hola")).toBe(false)
  })

  test("the microphone menu names the system", () => {
    expect([systemName("win32"), systemName("darwin"), systemName("linux")]).toEqual(["Windows", "macOS", "Linux"])
  })
})
