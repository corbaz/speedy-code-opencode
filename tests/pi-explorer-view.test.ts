import { describe, expect, test } from "bun:test"

import { listingOf, pathKey, treeRows, type ExplorerFilter, type ExplorerState, type FileToolKind } from "../src/explorer"
import { cells } from "../src/footer"
import { ExplorerView, type PanelApi, type PanelPointer } from "../pi/explorer-view"
import { plainOf } from "../pi/paint"

const key = (path: string) => pathKey(path, false)
const STATE: ExplorerState = {
  drives: ["/", "mac:/"],
  drive: "/",
  open: [key("/"), key("/home")],
  listed: {
    [key("/")]: listingOf([{ name: "home", kind: "dir", isLink: false }, { name: "notas.txt", kind: "file", isLink: false }]),
    [key("/home")]: listingOf([{ name: "ana", kind: "dir", isLink: false }, { name: "foto.png", kind: "file", isLink: false }]),
  },
  here: "/home/ana",
  caseless: false,
  top: 0,
}

function panel(state: ExplorerState = STATE, labels = true) {
  const said: string[] = []
  const box = { state, time: 1000 }
  const api: PanelApi = {
    state: () => box.state,
    icons: () => "emoji",
    labels: () => labels,
    platform: "win32",
    pickDrive: (drive) => said.push(`drive ${drive}`),
    toggleFolder: (path) => said.push(`toggle ${path}`),
    pressFile: (path) => said.push(`view ${path}`),
    tool: (kind: FileToolKind, path) => said.push(`tool ${kind} ${path}`),
    collapse: () => said.push("collapse"),
    goTo: (path) => said.push(`go ${path}`),
    submit: (text) => said.push(`submit ${text}`),
    search: (text) => said.push(`search ${text}`),
    flash: (id) => said.push(`flash ${id}`),
    pick: (path) => said.push(`pick ${path ?? "-"}`),
    clearFilter: () => said.push("clear"),
    pauseFilter: () => said.push("pause"),
    openSystem: () => said.push("system"),
    close: () => said.push("close"),
    typing: (isOn) => said.push(`typing ${isOn}`),
  }
  const view = new ExplorerView(api, () => box.time)
  const draw = (width = 40, height = 16) => view.render(width, height).map(plainOf)
  /** The row and the cell a text is drawn at. */
  const find = (text: string, lines = draw()): { x: number; y: number } => {
    const y = lines.findIndex((line) => line.includes(text))
    if (y < 0) throw new Error(`not drawn: ${text}\n${lines.join("\n")}`)
    const line = lines[y] as string
    return { x: cells(line.slice(0, line.indexOf(text))), y }
  }
  const at = (text: string, over: Partial<PanelPointer> = {}, dx = 0): PanelPointer => ({ type: "press", button: "left", ...find(text), ...over, x: find(text).x + dx })
  return { view, said, box, draw, find, at }
}

describe("the explorer's panel in Pi", () => {
  test("every line is the panel's width, whatever it holds, wide or narrow", () => {
    for (const width of [14, 24, 40, 60]) {
      const { view } = panel()
      for (const line of view.render(width, 12)) expect(cells(plainOf(line))).toBe(width)
      expect(view.render(width, 12).length).toBe(12)
    }
  })

  test("is drawn as the panel is: ×, the disks with ⊟ ↗, the path, the field, the rule, the tree", () => {
    const { draw } = panel()
    const lines = draw()
    expect(lines[0]).toMatch(/^│\s+× {3}$/)
    expect(lines[1]).toMatch(/^│ \/  mac +⊟ {3}↗ {3}$/)
    expect(lines[2]).toContain("home › ana")
    // ⏎ && || stand right after the hint where it fits, and over its end where it does not.
    expect(draw(60, 16)[3]).toContain("🔎filtrar *.pdf o pegar una ruta  ⏎ && ||")
    expect(lines[3]).toContain("🔎filtrar *.pdf o pegar una ⏎ && ||")
    expect(lines[4]).toMatch(/^│─+ {2}$/)
    expect(lines.slice(5, 5 + treeRows(STATE).length).map((line) => line.slice(1).trimEnd())).toEqual(["▾ /", "  ▾ home", "    ▸ ana ●", "      foto.png", "    notas.txt"])
  })

  test("the header's presses ask the explorer for what each control does", () => {
    const { view, said, at } = panel()
    view.pointer(at(" × "))
    view.pointer(at("mac"))
    view.pointer(at("⊟"))
    view.pointer(at("↗"))
    view.pointer(at("home ›"))
    expect(said).toEqual(["close", "drive mac:/", "collapse", "system", "go /home"])
  })

  test("a click selects a row (⋯ at its end), a second one in time opens it, a later one does not", () => {
    const { view, said, at, draw, box } = panel()
    view.pointer(at("foto.png"))
    expect(view.selected).toBe("/home/foto.png")
    expect(draw().find((line) => line.includes("foto.png"))).toContain("⋯")
    box.time += 200
    view.pointer(at("foto.png"))
    box.time += 5000
    view.pointer(at("notas.txt"))
    box.time += 5000
    view.pointer(at("notas.txt"))
    expect(said).toEqual(["pick /home/foto.png", "pick /home/foto.png", "view /home/foto.png", "pick /notas.txt", "pick /notas.txt"])
  })

  test("a folder's ▸ opens it with one click; a press on the tree's empty room lets go of the row", () => {
    const { view, said, at } = panel()
    view.pointer(at("▸ ana"))
    view.pointer({ type: "press", button: "left", x: 5, y: 14 })
    expect(said).toEqual(["pick /home/ana", "toggle /home/ana", "pick -"])
    expect(view.selected).toBe("")
  })

  test("the right button, Ctrl with a click, or ⋯ open the row's menu; a tool pressed is done and the menu closes", () => {
    const { view, said, at, draw } = panel()
    view.pointer(at("foto.png", { button: "right" }))
    expect(view.menu?.path).toBe("/home/foto.png")
    const lines = draw()
    expect(lines.some((line) => line.includes("╭"))).toBe(true)
    const tool = lines.findIndex((line) => line.includes("🔗"))
    expect(tool).toBeGreaterThan(lines.findIndex((line) => line.includes("foto.png")))
    view.pointer({ type: "press", button: "left", x: (lines[tool] as string).indexOf("🔗") + 3, y: tool })
    expect(view.menu).toBeUndefined()
    expect(said.at(-1)).toBe("tool path /home/foto.png")
    view.pointer(at("notas.txt", { ctrl: true }))
    expect(view.menu?.path).toBe("/notas.txt")
    // A press outside it closes it and does nothing else.
    view.pointer(at("▾ home"))
    expect(view.menu).toBeUndefined()
    expect(said.at(-1)).toBe("pick /notas.txt")
    view.pointer(at("notas.txt"))
    view.pointer(at("⋯"))
    expect(view.menu?.path).toBe("/notas.txt")
    expect(view.closeMenu()).toBe(true)
    expect(view.closeMenu()).toBe(false)
  })

  test("a folder's menu has its own tools, and the menu stays inside the panel", () => {
    const { view, at, draw } = panel()
    view.pointer(at("▾ home", { button: "right" }))
    const lines = draw(40, 16)
    expect(lines.some((line) => line.includes("📁"))).toBe(true)
    expect(lines.some((line) => line.includes("📂"))).toBe(false)
    for (const line of lines) expect(cells(line)).toBe(40)
  })

  test("the field takes the keys once pressed: a text is written, the eraser corrects, Enter submits and gives them back", () => {
    const { view, said, at, draw } = panel()
    expect(view.key("a")).toBe(false)
    view.pointer(at("filtrar"))
    expect(view.isTyping).toBe(true)
    for (const one of ["*", ".", "p", "d", "x"]) view.key(one)
    view.key("\x7f")
    view.key("\x1b[A")
    expect(draw()[3]).toContain("🔎*.pd")
    view.key("\x1b[200~f \n\x1b[201~")
    expect(view.field).toBe("*.pdf  ")
    view.key("\r")
    expect(view.isTyping).toBe(false)
    expect(said).toEqual(["typing true", "typing false", "submit *.pdf  "])
    view.pointer(at("*.pdf"))
    view.key("\x1b")
    expect(said.slice(3)).toEqual(["typing true", "typing false"])
    expect(view.field).toBe("*.pdf  ")
  })

  test("⏎ searches for what the field holds, && and || join another pattern to it", () => {
    const { view, said, at } = panel()
    view.field = "*.pdf"
    view.pointer(at("&&"))
    expect(view.field).toBe("*.pdf && ")
    expect(view.isTyping).toBe(true)
    view.pointer(at("||"))
    expect(view.field).toBe("*.pdf || ")
    view.pointer(at("⏎"))
    expect(said).toEqual(["flash and:", "typing true", "flash or:", "typing false", "search *.pdf || "])
  })

  test("with a filter on, the rule says what it found and ‖ × stand at the field's right", () => {
    const filter: ExplorerFilter = { pattern: "*.png", paths: ["/home/foto.png"], seen: 12, isBusy: false, isCut: false, closed: [], opened: [] }
    const { view, said, at, draw } = panel({ ...STATE, filter })
    const lines = draw()
    expect(lines[4]).toContain("*.png: 1 archivo")
    expect(lines[3]).toMatch(/‖ {2}× {3}$/)
    view.pointer(at("‖"))
    view.pointer({ type: "press", button: "left", x: cells((lines[3] as string).slice(0, (lines[3] as string).lastIndexOf("×"))), y: 3 })
    expect(said).toEqual(["pause", "clear"])
    // The tree is the filter's own: the file found under its folders.
    expect(lines.some((line) => line.includes("foto.png"))).toBe(true)
    expect(lines.some((line) => line.includes("notas.txt"))).toBe(false)
  })

  test("the wheel moves the tree and closes the menu; the tree never goes past its rows", () => {
    const many = { ...STATE, listed: { ...STATE.listed, [key("/home")]: listingOf(Array.from({ length: 40 }, (_, index) => ({ name: `f${String(index).padStart(2, "0")}.txt`, kind: "file" as const, isLink: false }))) } }
    const { view, draw } = panel(many)
    draw(40, 12)
    view.pointer({ type: "wheel", button: "none", x: 5, y: 8, wheelDelta: 3 })
    expect(view.top).toBe(3)
    expect(draw(40, 12)[5]).toContain("f01.txt")
    view.pointer({ type: "wheel", button: "none", x: 5, y: 8, wheelDelta: 500 })
    draw(40, 12)
    expect(view.top).toBe(treeRows(many).length - 7)
    view.pointer({ type: "wheel", button: "none", x: 5, y: 8, wheelDelta: -500 })
    expect(view.top).toBe(0)
  })

  test("while a dialog of the explorer is up it holds still: no row is selected, the header moves nothing, × and ↗ answer", () => {
    const { view, said, at } = panel({ ...STATE, held: 1 })
    view.pointer(at("foto.png"))
    view.pointer(at("mac"))
    view.pointer({ type: "wheel", button: "none", x: 5, y: 8, wheelDelta: 2 })
    view.pointer(at("↗"))
    view.pointer(at(" × "))
    expect(said).toEqual(["system", "close"])
    expect(view.selected).toBe("")
  })

  test("the row the explorer picked by itself is the one selected, and a field it emptied is empty", () => {
    const { view, box, draw } = panel()
    view.field = "*.pdf"
    box.state = { ...STATE, picked: "/notas.txt", pickTurn: 1, cleared: 1 }
    draw()
    expect(view.selected).toBe("/notas.txt")
    expect(view.field).toBe("")
  })

  test("a header control's name shows while the pointer is on it, with labels on, and goes when it leaves", () => {
    const { view, at, draw } = panel()
    expect(view.pointer(at("⊟", { type: "move", button: "none" }))).toBe(true)
    expect(draw().some((line) => line.includes(" Colapsar "))).toBe(true)
    expect(view.leave()).toBe(true)
    expect(draw().some((line) => line.includes(" Colapsar "))).toBe(false)
    const off = panel(STATE, false)
    off.view.pointer(off.at("⊟", { type: "move", button: "none" }))
    expect(off.draw().some((line) => line.includes(" Colapsar "))).toBe(false)
  })

  test("the row under the pointer is filled, and the fill follows the pointer", () => {
    const { view, at } = panel()
    view.pointer(at("foto.png", { type: "move", button: "none" }))
    expect(view.hovered).toBe("/home/foto.png")
    expect(view.pointer(at("foto.png", { type: "move", button: "none" }))).toBe(false)
    view.pointer(at("notas.txt", { type: "move", button: "none" }))
    expect(view.hovered).toBe("/notas.txt")
  })

  test("a panel hidden with a row's menu open holds none: Escape is not taken for it afterwards", () => {
    const { view, at } = panel()
    view.pointer(at("foto.png", { button: "right" }))
    expect(view.menu?.path).toBe("/home/foto.png")
    view.hide()
    expect(view.menu).toBeUndefined()
    // closeMenu is what Escape asks: with nothing to close, the key goes on to Pi.
    expect(view.closeMenu()).toBe(false)
  })

  test("a text longer than the field shows its end and the cursor: ⏎ && || are never drawn over it", () => {
    const { view, at, draw } = panel()
    view.pointer(at("filtrar"))
    for (const one of `${"x".repeat(50)}FIN`) view.key(one)
    const line = draw(40, 16).find((one) => one.includes("⏎")) as string
    expect(line).toContain("FIN  ⏎ && ||")
    expect(cells(line)).toBe(40)
  })
})
