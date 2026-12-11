import { describe, expect, test } from "bun:test"

import { linkCommand } from "../src/system"

describe("a link opened in the system's browser", () => {
  test("on Windows nothing of the link is cmd's to read: its signs go as their codes, & behind a caret", () => {
    expect(linkCommand("win32", "https://example.com/a?b=1&c=2")).toEqual(["cmd", "/c", "start", "", "https://example.com/a?b=1^&c=2"])
    const risky = linkCommand("win32", 'https://example.com/u|calc & echo "x" > y^z (w)')
    expect(risky?.slice(0, 4)).toEqual(["cmd", "/c", "start", ""])
    expect(risky?.[4]).not.toMatch(/[|<>"\s()]|\^[^&]|[^^]&/)
    expect(risky?.[4]).toContain("%7Ccalc")
  })

  test("elsewhere the link is handed over as it is, whole", () => {
    expect(linkCommand("darwin", "https://example.com/a?b=1&c=2")).toEqual(["open", "https://example.com/a?b=1&c=2"])
    expect(linkCommand("linux", "https://example.com/")).toEqual(["xdg-open", "https://example.com/"])
  })

  test("what is not a web link is not opened", () => {
    for (const one of ["calc.exe", "file:///C:/Windows/System32/calc.exe", "javascript:alert(1)", "-a Calculator", ""]) {
      expect(linkCommand("win32", one)).toBeUndefined()
      expect(linkCommand("darwin", one)).toBeUndefined()
    }
  })
})
