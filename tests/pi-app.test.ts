import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { cells } from "../src/footer"
import type { PiApi, PiComponent, PiContext, PiTui } from "../pi/host"
import { plainOf } from "../pi/paint"

// The app's data in a folder of the test's own: named before the app is loaded, which reads the name as it loads.
const home = mkdtempSync(join(tmpdir(), "speedy-pi-app-"))
const keptHome = process.env.SPEEDY_PI_HOME
process.env.SPEEDY_PI_HOME = home
const { startApp } = await import("../pi/app")
const { DATA_ROOT } = await import("../pi/store")
if (keptHome === undefined) delete process.env.SPEEDY_PI_HOME
else process.env.SPEEDY_PI_HOME = keptHome
// Loaded before by another test, the app keeps its data in the user's own folder: nothing is run against that.
const isOwnHome = DATA_ROOT === home

afterAll(() => rmSync(home, { recursive: true, force: true }))

type Bounds = { row: number; col: number; width: number; height: number }
interface OpenMenu {
  component: PiComponent
  isOpen: boolean
  bounds: Bounds | undefined
}

const KEYS: Record<string, string> = { "tui.select.cancel": "\x1b", "tui.select.up": "\x1b[A", "tui.select.down": "\x1b[B", "tui.select.confirm": "\r" }

/** Pi as the app uses it, a session's worth: what it shows is kept to be looked at. */
function session() {
  const at = {
    said: [] as string[],
    editor: "",
    widget: undefined as ((tui: PiTui, theme: unknown) => PiComponent) | undefined,
    menus: [] as OpenMenu[],
    listeners: new Set<(data: string) => unknown>(),
    level: "high",
  }
  const handle = (bounds: () => Bounds | undefined) => ({ hide() {}, focus() {}, unfocus() {}, isFocused: () => true, getBounds: bounds })
  const tui = {
    terminal: { columns: 200, rows: 40 },
    requestRender() {},
    showOverlay: () => handle(() => undefined),
    inputListeners: at.listeners,
  } as unknown as PiTui
  const ctx = {
    mode: "tui",
    cwd: home,
    model: { id: "model-x", contextWindow: 200000 },
    sessionManager: { getBranch: () => [] },
    isIdle: () => true,
    shutdown() {},
    compact() {},
    ui: {
      notify: (message: string) => void at.said.push(message),
      setWidget: (_key: string, content: unknown) => void (at.widget = content as typeof at.widget),
      custom: (factory: (...args: unknown[]) => PiComponent, options?: { onHandle?: (handle: unknown) => void }) =>
        new Promise<void>((resolve) => {
          const menu: OpenMenu = { component: undefined as unknown as PiComponent, isOpen: true, bounds: undefined }
          menu.component = factory(tui, undefined, { matches: (data: string, action: string) => KEYS[action] === data }, () => {
            menu.isOpen = false
            resolve()
          })
          at.menus.push(menu)
          options?.onHandle?.(handle(() => menu.bounds))
        }),
      getToolsExpanded: () => true,
      setToolsExpanded() {},
      getEditorText: () => at.editor,
      setEditorText: (text: string) => void (at.editor = text),
      pasteToEditor: (text: string) => void (at.editor += text),
      input: async () => undefined,
      confirm: async () => false,
    },
  } as unknown as PiContext
  const pi = { on() {}, getCommands: () => [], getThinkingLevel: () => at.level, setThinkingLevel: (level: string) => void (at.level = level) } as unknown as PiApi
  return { at, tui, ctx, pi }
}

/** The bar as drawn 200 cells wide, and a click on the control whose text holds `label`. */
function bar(one: ReturnType<typeof session>) {
  const widget = one.at.widget?.(one.tui, undefined)
  if (!widget) throw new Error("no bar")
  const lines = widget.render(200)
  const row = lines.length - 1
  const plain = plainOf(lines[row] as string)
  return {
    plain,
    click(label: string): void {
      const x = cells(plain.slice(0, plain.indexOf(label))) + 1
      expect(plain).toContain(label)
      widget.handleMouse?.({ type: "click", button: "left", x, y: row, screenX: x, screenY: 38, ctrl: false })
    },
  }
}

const NO_GIT = async () => ({ code: 1, stdout: "", stderr: "" })
const press = (x: number, y: number): string => `\x1b[<0;${x + 1};${y + 1}M`

describe("speedy's app in Pi, a session after another", () => {
  test.skipIf(!isOwnHome)("the bar is drawn, its menus take the keys that are theirs, and a session that comes takes the bar", async () => {
    const first = session()
    const app = startApp(first.pi, first.ctx, { python: join(home, "no-python"), git: NO_GIT })
    try {
      // The bar: the model and its effort are on it.
      expect(bar(first).plain).toContain("high ▾")

      // A click on the effort opens its menu.
      bar(first).click("high ▾")
      expect(first.at.menus.map((menu) => menu.isOpen)).toEqual([true])
      const menu = first.at.menus[0] as OpenMenu
      expect(plainOf(menu.component.render(60).join("\n"))).toContain("Esfuerzo")

      // A control key is neither the menu's nor a text: nothing is written in the prompt, the menu stays.
      for (const key of ["\x03", "\x7f", "\t"]) menu.component.handleInput?.(key)
      expect(first.at.editor).toBe("")
      expect(menu.isOpen).toBe(true)
      // A letter closes the menu and is typed in the prompt.
      menu.component.handleInput?.("x")
      expect(first.at.editor).toBe("x")
      expect(menu.isOpen).toBe(false)

      // The menu's row confirmed sets the level.
      bar(first).click("high ▾")
      const again = first.at.menus[1] as OpenMenu
      // Pi draws a menu before it gives it a key: its rows are laid out as it is drawn.
      again.component.render(60)
      again.component.handleInput?.("\x1b[B")
      again.component.handleInput?.("\r")
      expect(first.at.level).toBe("off")

      // A press while the menu's place is not known does not close it; one inside it neither; one outside does.
      if (!again.isOpen) bar(first).click("off ▾")
      const open = first.at.menus.at(-1) as OpenMenu
      expect(open.isOpen).toBe(true)
      const hear = (data: string): void => void [...first.at.listeners].forEach((listener) => listener(data))
      hear(press(4, 4))
      expect(open.isOpen).toBe(true)
      open.bounds = { row: 20, col: 10, width: 30, height: 8 }
      hear(press(15, 22))
      expect(open.isOpen).toBe(true)
      hear(press(4, 4))
      expect(open.isOpen).toBe(false)

      // Another session: its menu closed, the bar leaves the one gone and is in the one that came.
      bar(first).click("off ▾")
      const last = first.at.menus.at(-1) as OpenMenu
      expect(last.isOpen).toBe(true)
      const second = session()
      app.bind(second.pi, second.ctx)
      expect(last.isOpen).toBe(false)
      expect(first.at.widget).toBeUndefined()
      expect(bar(second).plain).toContain("high ▾")
      expect(first.at.listeners.size).toBe(0)
      expect(second.at.listeners.size).toBe(1)

      // Stopped: nothing of speedy's is left on the screen, and stopping again does nothing.
      app.stop()
      app.stop()
      expect(second.at.widget).toBeUndefined()
      expect(second.at.listeners.size).toBe(0)
    } finally {
      app.stop()
    }
  })
})
