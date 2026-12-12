import { describe, expect, test } from "bun:test"

import { GENTLE_STATE, quietGentleBar } from "../pi/gentle"

type Part = { render(width: number): string[]; digest?(): string; handleMouse?(event: unknown): unknown }
const header = (): Part => ({ render: (width) => [`bar ${width}`], digest: () => "d1", handleMouse: () => ({ handled: true }) })
const terminalWith = (parts: Map<string, Part>) => ({ [GENTLE_STATE]: { active: false, parts } }) as Record<symbol, { parts: Map<string, Part> }>

describe("Gentle Shell's own bar while speedy's status line is drawn", () => {
  test("its header part draws no row and takes no click; its digest changes, so Gentle Shell lays the screen out again", () => {
    const part = header()
    const parts = new Map([["header", part], ["footer", header()]])
    let isQuiet = true
    const restore = quietGentleBar(terminalWith(parts), () => isQuiet)
    expect(parts.get("header")).toBe(part)
    expect(part.render(80)).toEqual([])
    expect(part.handleMouse?.({})).toBeUndefined()
    expect(part.digest?.()).toBe("quiet|d1")
    // Another part of Gentle Shell's is not touched.
    expect(parts.get("footer")?.render(80)).toEqual(["bar 80"])

    // speedy's line switched off: Gentle Shell's bar is back, as it draws it.
    isQuiet = false
    expect(part.render(80)).toEqual(["bar 80"])
    expect(part.handleMouse?.({})).toEqual({ handled: true })
    expect(part.digest?.()).toBe("d1")
    restore?.()
  })

  test("the header Gentle Shell registers for the next session is quiet too, and the same part twice is wrapped once", () => {
    const parts = new Map<string, Part>()
    const restore = quietGentleBar(terminalWith(parts), () => true)
    const next = header()
    parts.set("header", next)
    parts.set("header", next)
    expect(next.render(80)).toEqual([])
    expect(next.digest?.()).toBe("quiet|d1")
    const other = header()
    parts.set("statusbar", other)
    expect(other.render(80)).toEqual(["bar 80"])
    restore?.()
  })

  test("stopped, everything is as Gentle Shell made it: the part's own calls and the map's own set", () => {
    const part = header()
    const own = { render: part.render, digest: part.digest, handleMouse: part.handleMouse }
    const parts = new Map([["header", part]])
    const restore = quietGentleBar(terminalWith(parts), () => true)
    restore?.()
    expect(part.render).toBe(own.render)
    expect(part.digest).toBe(own.digest)
    expect(part.handleMouse).toBe(own.handleMouse)
    expect(Object.prototype.hasOwnProperty.call(parts, "set")).toBe(false)
    const later = header()
    parts.set("header", later)
    expect(later.render(80)).toEqual(["bar 80"])
    restore?.()
  })

  test("with no terminal, or one whose state is not Gentle Shell's, nothing is done and nothing thrown", () => {
    expect(quietGentleBar(undefined, () => true)).toBeUndefined()
    expect(quietGentleBar({ [GENTLE_STATE]: { parts: "no" } }, () => true)).toBeUndefined()
    const frozen = Object.freeze(header())
    const parts = new Map<string, Part>([["header", frozen]])
    const restore = quietGentleBar(terminalWith(parts), () => true)
    // A part that cannot be changed is drawn as Gentle Shell draws it.
    expect(frozen.render(80)).toEqual(["bar 80"])
    restore?.()
  })

  test("where Gentle Shell's state is not there (plain Pi, or Gentle Shell not up yet) none is made: asked again once it is, its header is quiet", () => {
    const terminal: Record<symbol, { active: boolean; parts: Map<string, Part> } | undefined> = {}
    expect(quietGentleBar(terminal, () => true)).toBeUndefined()
    expect(terminal[GENTLE_STATE]).toBeUndefined()

    const part = header()
    terminal[GENTLE_STATE] = { active: false, parts: new Map([["header", part]]) }
    const restore = quietGentleBar(terminal, () => true)
    expect(part.render(80)).toEqual([])
    restore?.()
    expect(part.render(80)).toEqual(["bar 80"])
  })
})
