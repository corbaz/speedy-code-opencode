import { describe, expect, test } from "bun:test"

import { PANEL_WIDTH, panelWidth, promptTop, workInCommand } from "../pi/explorer"

const RULE = "\x1b[38;5;240m" + "─".repeat(60) + "\x1b[0m"

describe("where the explorer's panel stands in Pi", () => {
  test("over the host's own rail it takes the rail's cells; with none, its own width, never over half the screen", () => {
    expect(panelWidth(250, 53)).toBe(53)
    expect(panelWidth(170, 0)).toBe(PANEL_WIDTH)
    expect(panelWidth(60, 0)).toBe(30)
    expect(panelWidth(20, 0)).toBe(14)
    // A stretch at the bar's right too narrow to be a rail is not stood over.
    expect(panelWidth(170, 4)).toBe(PANEL_WIDTH)
    expect(panelWidth(90, 53)).toBe(45)
  })

  test("the panel ends over the prompt's box: its upper rule, however many lines the prompt has", () => {
    const one = ["hola", "", RULE, " escribo", RULE, "status", "bar"]
    expect(promptTop(one, 5)).toBe(2)
    const three = ["hola", RULE, " uno", " dos", " tres", RULE, "status", "bar"]
    expect(promptTop(three, 6)).toBe(1)
  })

  test("a list the prompt offers hangs under its lower rule: the box is still found", () => {
    const offered = ["hola", RULE, " /mo", RULE, " /model", " /mode", "status", "bar"]
    expect(promptTop(offered, 6)).toBe(1)
  })

  test("with no box on the screen, or a screen never read, the rows over speedy's own are all there is", () => {
    expect(promptTop(["hola", "que tal", "status"], 2)).toBe(2)
    expect(promptTop([], 30)).toBe(30)
    expect(promptTop(["x", RULE, "y", "status"], 3)).toBe(3)
  })

  test("a rule far up in the conversation is not the prompt's", () => {
    const lines = [RULE, ...Array.from({ length: 30 }, () => "texto"), RULE, " escribo", RULE, "status"]
    expect(promptTop(lines, 34)).toBe(31)
    const lone = [RULE, ...Array.from({ length: 30 }, () => "texto"), RULE, "status"]
    expect(promptTop(lone, 32)).toBe(32)
  })

  test("the command 📍 copies takes the folder as it is named: nothing in its name is run by the shell", () => {
    expect(workInCommand("darwin", "/Users/ana/mis docs", "pi")).toBe("cd '/Users/ana/mis docs' && pi")
    expect(workInCommand("linux", "/tmp/it's $(touch x) `y` \"z\"", "pi")).toBe("cd '/tmp/it'\\''s $(touch x) `y` \"z\"' && pi")
    expect(workInCommand("win32", "C:/Users/ana/mis docs", "gentle-shell")).toBe("cd 'C:\\Users\\ana\\mis docs'; gentle-shell")
    expect(workInCommand("win32", "C:/a/it's $(x)", "pi")).toBe("cd 'C:\\a\\it''s $(x)'; pi")
    // PowerShell ends a single-quoted text at a typographic quote too (‘ ’ ‚ ‛): each is doubled, as ' is.
    expect(workInCommand("win32", "C:/a/d’; calc; ‘b ‚c ‛d", "pi")).toBe("cd 'C:\\a\\d’’; calc; ‘‘b ‚‚c ‛‛d'; pi")
    expect(workInCommand("darwin", "/a/d’; calc; ‘b", "pi")).toBe("cd '/a/d’; calc; ‘b' && pi")
  })
})
