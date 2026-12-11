import { describe, expect, test } from "bun:test"

import { FOCUS_STATES, cliConfigPath, cyclesTo, focusOf, focusWord, verbosityOf } from "../src/focus"
import { footerControls } from "../src/footer"

describe("the focus view, as OpenCode's transcript verbosity", () => {
  test("verbosityOf: session.verbosity of cli.json; OpenCode's own default, low, when it says none", () => {
    expect(verbosityOf('{"session": {"verbosity": "high", "sidebar": "hide"}}')).toBe("high")
    expect(verbosityOf('{"session": {"verbosity": "medium"}}')).toBe("medium")
    expect(verbosityOf('{"session": {"sidebar": "hide"}}')).toBe("low")
    expect(verbosityOf('{"session": {"verbosity": "loud"}}')).toBe("low")
    expect(verbosityOf("")).toBe("low")
    expect(verbosityOf("{ roto")).toBe("low")
  })

  test("focusOf and focusWord: low is Foco on, high Foco off, medium in between", () => {
    expect([focusOf("low"), focusOf("high"), focusOf("medium")]).toEqual(["on", "off", "medium"])
    expect([focusWord("on"), focusWord("off"), focusWord("medium")]).toEqual(["on", "off", "medio"])
  })

  test("cyclesTo: how many times OpenCode's verbosity cycle (low, medium, high, low) is run to reach a level", () => {
    expect(cyclesTo("low", "high")).toBe(2)
    expect(cyclesTo("high", "low")).toBe(1)
    expect(cyclesTo("medium", "high")).toBe(1)
    expect(cyclesTo("medium", "low")).toBe(2)
    expect(cyclesTo("high", "high")).toBe(0)
  })

  test("FOCUS_STATES: off first, the default, as Claude Code's menu lists them; each with what it shows", () => {
    expect(FOCUS_STATES.map(([id, name]) => [id, name])).toEqual([
      ["off", "Foco desactivado"],
      ["on", "Foco activado"],
    ])
    expect(FOCUS_STATES.every(([, , what]) => what.length > 20)).toBe(true)
  })

  test("cliConfigPath: cli.json under XDG_CONFIG_HOME when set, else ~/.config/opencode", () => {
    expect(cliConfigPath({ XDG_CONFIG_HOME: "/x" }, "/home/a").replace(/\\/g, "/")).toBe("/x/opencode/cli.json")
    expect(cliConfigPath({}, "/home/a").replace(/\\/g, "/")).toBe("/home/a/.config/opencode/cli.json")
  })

  test("the footer has Foco right of Agente: Foco light blue, on green, off red, medio yellow; its menu by a click", () => {
    const base = { narrator: false, speech: "idle", listening: "off" } as const
    const focus = (state?: "on" | "off" | "medium") => footerControls({ ...base, focus: state }).find((one) => one.name === "focus")
    const names = footerControls({ ...base, focus: "off" }).map((one) => one.name)
    expect(names.slice(names.indexOf("agent"), names.indexOf("agent") + 3)).toEqual(["agent", "focus", "sep:narrator"])
    expect(focus("off")?.text).toBe(" Foco: off ▾ ")
    expect(focus("off")?.id).toBe("focus")
    expect(focus("off")?.parts).toEqual([
      { text: " Foco: ", color: "#74c0fc" },
      { text: "off", color: "#ff6b6b" },
      { text: " ▾ ", color: "#74c0fc" },
    ])
    expect(focus("on")?.parts?.[1]).toEqual({ text: "on", color: "#51cf66" })
    expect(focus("medium")?.parts?.[1]).toEqual({ text: "medio", color: "#ffd43b" })
    expect(focus("on")?.tip).toBe("Modo Foco")
    // Before cli.json was read it says nothing it does not know: no control yet.
    expect(focus(undefined)).toBeUndefined()
  })
})
