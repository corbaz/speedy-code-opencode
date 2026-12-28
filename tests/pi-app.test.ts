import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"

import { cells } from "../src/footer"
import { loadModels, saveModels } from "../src/models"
import type { PiApi, PiCommandContext, PiComponent, PiContext, PiOverlayOptions, PiTui } from "../pi/host"
import { plainOf } from "../pi/paint"
import { startApp } from "../pi/app"
import { GENTLE_STATE } from "../pi/gentle"
import { DATA_ROOT, saveMoves } from "../pi/store"

// The app's data is the test run's own folder (tests/setup.ts names it before anything loads). Run without
// that setup, the app would keep its data in the person's folder: nothing is run against that.
const home = DATA_ROOT
const isOwnHome = home === process.env.SPEEDY_PI_HOME && home.startsWith(tmpdir())

type Bounds = { row: number; col: number; width: number; height: number }
interface OpenMenu {
  component: PiComponent
  isOpen: boolean
  bounds: Bounds | undefined
}

const KEYS: Record<string, string> = { "tui.select.cancel": "\x1b", "tui.select.up": "\x1b[A", "tui.select.down": "\x1b[B", "tui.select.confirm": "\r" }

/** Pi as the app uses it, a session's worth: what it shows is kept to be looked at. */
function session(model: { id: string; provider?: string; contextWindow?: number } = { id: "model-x", contextWindow: 200000 }) {
  const at = {
    said: [] as string[],
    /** What was laid over the screen: a menu's name shown, the explorer's panel. */
    layers: [] as PiOverlayOptions[],
    /** The last thing laid over it, as it is drawn. */
    over: undefined as PiComponent | undefined,
    model,
    keysAsked: [] as string[],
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
    showOverlay: (component: PiComponent, options: PiOverlayOptions = {}) => {
      at.layers.push(options)
      at.over = component
      return handle(() => undefined)
    },
    inputListeners: at.listeners,
  } as unknown as PiTui
  const ctx = {
    mode: "tui",
    cwd: home,
    get model() {
      return at.model
    },
    modelRegistry: { getApiKeyForProvider: async (provider: string) => (at.keysAsked.push(provider), "the-key") },
    sessionManager: { getBranch: () => [], getSessionFile: () => undefined, getSessionDir: () => join(home, "sessions") },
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
  const point = (type: "click" | "move", label: string): void => {
    const x = cells(plain.slice(0, plain.indexOf(label))) + 1
    expect(plain).toContain(label)
    widget.handleMouse?.({ type, button: "left", x, y: row, screenX: x, screenY: 38, ctrl: false })
  }
  return {
    plain,
    /** The status line over the controls. */
    status: lines.length > 1 ? plainOf(lines[0] as string) : "",
    click: (label: string) => point("click", label),
    /** The name shown over a control with the pointer on it. */
    name(label: string): string {
      point("move", label)
      return plainOf(one.at.over?.render(200)[0] ?? "")
    },
  }
}

const NO_GIT = async () => ({ code: 1, stdout: "", stderr: "" })
/** What is not waited for (a folder read, an answer asked) has come. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 80))
/** Waits for what takes the machine a while (a folder read): until it is so, or two seconds went by. */
async function until(isSo: () => boolean): Promise<void> {
  for (let waited = 0; !isSo() && waited < 2000; waited += 20) await new Promise((done) => setTimeout(done, 20))
}
const press = (x: number, y: number): string => `\x1b[<0;${x + 1};${y + 1}M`

describe("speedy's app in Pi, a session after another", () => {
  test.skipIf(!isOwnHome)("a click on the branch opens the repository's page, once for a double click; with no page it says so", async () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-repo-"))
    const git = (...args: string[]) => expect(Bun.spawnSync(["git", "-C", folder, ...args]).exitCode).toBe(0)
    git("init", "-q", "-b", "arreglo")
    git("-c", "user.name=a", "-c", "user.email=a@b.c", "commit", "-q", "--allow-empty", "-m", "uno")
    git("remote", "add", "origin", "git@github.com:ana/fotos.git")
    const one = session()
    Object.defineProperty(one.ctx, "cwd", { value: folder })
    const opened: string[] = []
    const app = startApp(one.pi, one.ctx, { python: join(home, "no-python"), git: NO_GIT, openLink: (link) => opened.push(link) > 0 })
    try {
      await until(() => bar(one).plain.includes("⎇ arreglo"))
      // Each one's name over it, by what a click would do: the explorer is open from the start.
      const place = basename(folder)
      const before = bar(one).name(place)
      bar(one).click(place)
      await settle()
      const after = bar(one).name(place)
      expect([before, after]).toEqual([" Cerrar Explorador ", " Abrir Explorador "])
      expect(bar(one).name("⎇ arreglo")).toBe(" Abrir Repo ")
      bar(one).click("⎇ arreglo")
      bar(one).click("⎇ arreglo")
      await until(() => opened.length > 0)
      await settle()
      expect([opened, one.at.said]).toEqual([["https://github.com/ana/fotos"], []])
    } finally {
      app.stop()
    }
    git("remote", "remove", "origin")
    const bare = session()
    Object.defineProperty(bare.ctx, "cwd", { value: folder })
    const again = startApp(bare.pi, bare.ctx, { python: join(home, "no-python"), git: NO_GIT, openLink: (link) => opened.push(link) > 0 })
    try {
      await until(() => bar(bare).plain.includes("⎇ arreglo"))
      bar(bare).click("⎇ arreglo")
      await until(() => bare.at.said.length > 0)
      expect([opened.length, bare.at.said]).toEqual([1, ["speedy: este repo no tiene una página web"]])
    } finally {
      again.stop()
      rmSync(folder, { recursive: true, force: true })
    }
  })

  test("the run's data folder is the tests' own: without it the app's test would be skipped, and say nothing", () => {
    expect(isOwnHome).toBe(true)
  })

  test.skipIf(!isOwnHome)("the popups are told whether the person is in this terminal, by the focus it says; Pi hears of it as before", () => {
    const one = session()
    const app = startApp(one.pi, one.ctx, { python: join(home, "no-python"), git: NO_GIT })
    const file = process.env.SPEEDY_HERE as string
    const said = () => readFileSync(file, "utf8")
    try {
      bar(one)
      const tell = (data: string) => [...one.at.listeners].map((listener) => listener(data))
      expect(said()).toBe("here")
      expect(tell("\x1b[O")).toEqual([undefined])
      expect(said()).toBe("away")
      expect(tell("\x1b[I")).toEqual([undefined])
      expect(said()).toBe("here")
      expect(readFileSync(`${file}.front`, "utf8")).toBe("")
    } finally {
      app.stop()
    }
    // The session over, nothing of it is left.
    expect([existsSync(file), existsSync(`${file}.front`), process.env.SPEEDY_HERE]).toEqual([false, false, undefined])
  })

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

  test.skipIf(!isOwnHome)("the plan's windows are on the line while the model is OpenCode Go's, asked with Pi's key for it; with another provider's they go", async () => {
    const one = session({ id: "glm", provider: "opencode-go", contextWindow: 1000000 })
    const keys: string[] = []
    const app = startApp(one.pi, one.ctx, {
      python: join(home, "no-python"),
      git: NO_GIT,
      limits: async (key) => (keys.push(key), { five_hour: { percent: 6 }, seven_day: { percent: 4 }, monthly: { percent: 2 } }),
    })
    try {
      await settle()
      expect(one.at.keysAsked).toEqual(["opencode-go"])
      expect(keys).toEqual(["the-key"])
      const line = bar(one).status
      for (const window of ["5hs", "semana"]) expect(line).toContain(window)
      expect(line).toContain("6%")

      // The model is another provider's now: no key is asked, and the windows are gone.
      one.at.model = { id: "claude", provider: "anthropic", contextWindow: 200000 }
      app.refresh()
      await settle()
      expect(keys.length).toBe(1)
      expect(bar(one).status).not.toContain("5hs")
    } finally {
      app.stop()
    }
  })

  test.skipIf(!isOwnHome)("with a model of another provider no key is asked and nothing is asked of the network", async () => {
    const one = session()
    const asked: string[] = []
    const app = startApp(one.pi, one.ctx, { python: join(home, "no-python"), git: NO_GIT, limits: async (key) => (asked.push(key), undefined) })
    try {
      await settle()
      expect(one.at.keysAsked).toEqual([])
      expect(asked).toEqual([])
      expect(bar(one).status).not.toContain("5hs")
    } finally {
      app.stop()
    }
  })

  test.skipIf(!isOwnHome)("a model Pi offers that it did not offer before is told once; the first list is remembered in silence", async () => {
    const told = (one: ReturnType<typeof session>): string[] => one.at.said.filter((text) => text.includes("modelo"))
    // A Pi whose registry lists no models (an older one) is asked nothing and keeps nothing.
    const older = session()
    const unused = join(home, `model-names-older-${Date.now()}.json`)
    const before = startApp(older.pi, older.ctx, { python: join(home, "no-python"), git: NO_GIT, modelNames: unused, modelsAfterMs: 0 })
    try {
      await settle()
      expect(told(older)).toEqual([])
      expect(loadModels(unused)).toBeUndefined()
    } finally {
      before.stop()
    }
    const one = session()
    const offered: Array<{ id: string; name?: string }> = [{ id: "claude-opus-5-5", name: "Claude Opus 5.5" }, { id: "kimi-k3" }]
    ;(one.ctx as { modelRegistry?: unknown }).modelRegistry = { getApiKeyForProvider: async () => undefined, getAvailable: () => offered }
    const names = join(home, `model-names-${Date.now()}.json`)
    const app = startApp(one.pi, one.ctx, { python: join(home, "no-python"), git: NO_GIT, modelNames: names, modelsAfterMs: 0 })
    try {
      await settle()
      // Nothing to compare with yet: remembered, a model with no name by its id.
      expect(told(one)).toEqual([])
      expect(loadModels(names)).toEqual(["Claude Opus 5.5", "kimi-k3"])
      offered.push({ id: "claude-opus-5-6", name: "Claude Opus 5.6" })
      app.refresh()
      await settle()
      expect(told(one)).toEqual(["speedy: hay un modelo nuevo: Claude Opus 5.6. Está en el menú del modelo."])
      app.refresh()
      app.settled()
      await settle()
      expect(told(one).length).toBe(1)
      expect(loadModels(names)).toEqual(["Claude Opus 5.5", "kimi-k3", "Claude Opus 5.6"])
    } finally {
      app.stop()
    }
  })

  test.skipIf(!isOwnHome)("a model new at the very start is told once Pi has finished loading: what is said before, Pi clears", async () => {
    const one = session()
    ;(one.ctx as { modelRegistry?: unknown }).modelRegistry = {
      getApiKeyForProvider: async () => undefined,
      getAvailable: () => [{ id: "claude-opus-5-5", name: "Claude Opus 5.5" }, { id: "claude-opus-5-6", name: "Claude Opus 5.6" }],
    }
    const names = join(home, `model-names-start-${Date.now()}.json`)
    saveModels(["Claude Opus 5.5"], names)
    const app = startApp(one.pi, one.ctx, { python: join(home, "no-python"), git: NO_GIT, modelNames: names, modelsAfterMs: 20 })
    try {
      // Pi shows its own start, and with it clears what its extensions said while they loaded.
      one.at.said.length = 0
      expect(loadModels(names)).toEqual(["Claude Opus 5.5"])
      await settle()
      expect(one.at.said.filter((text) => text.includes("modelo"))).toEqual(["speedy: hay un modelo nuevo: Claude Opus 5.6. Está en el menú del modelo."])
      expect(loadModels(names)).toEqual(["Claude Opus 5.5", "Claude Opus 5.6"])
    } finally {
      app.stop()
    }
    // An app stopped before its look tells nothing and keeps nothing: the next one has it all to tell.
    const gone = session()
    ;(gone.ctx as { modelRegistry?: unknown }).modelRegistry = { getApiKeyForProvider: async () => undefined, getAvailable: () => [{ id: "kimi-k3", name: "Kimi K3" }] }
    const stopped = startApp(gone.pi, gone.ctx, { python: join(home, "no-python"), git: NO_GIT, modelNames: names, modelsAfterMs: 20 })
    stopped.stop()
    await settle()
    expect(gone.at.said.filter((text) => text.includes("modelo"))).toEqual([])
    expect(loadModels(names)).toEqual(["Claude Opus 5.5", "Claude Opus 5.6"])
  })

  test.skipIf(!isOwnHome)("the explorer is open with each session's screen, once per session", async () => {
    const first = session()
    const app = startApp(first.pi, first.ctx, { python: join(home, "no-python"), git: NO_GIT })
    const panels = (one: ReturnType<typeof session>): number => one.at.layers.filter((layer) => layer.anchor === "top-right").length
    try {
      // Pi draws the bar: the session's screen is up.
      bar(first)
      await until(() => panels(first) > 0)
      expect(panels(first)).toBe(1)
      // Drawn again, the bar opens no second panel.
      bar(first)
      await settle()
      await settle()
      expect(panels(first)).toBe(1)

      const second = session()
      app.bind(second.pi, second.ctx)
      bar(second)
      await until(() => panels(second) > 0)
      expect(panels(second)).toBe(1)
    } finally {
      app.stop()
    }
  })

  test.skipIf(!isOwnHome)("the command that moves the window: a session of the folder written after it takes the window; no folder, or the one worked in, is said", async () => {
    const one = session()
    const did: string[] = []
    const other = join(home, "otra carpeta")
    mkdirSync(other, { recursive: true })
    const app = startApp(one.pi, one.ctx, {
      python: join(home, "no-python"),
      git: NO_GIT,
      sessions: { fresh: async (folder) => (did.push(`fresh ${folder}`), join(home, "fresh.jsonl")), copy: async (from, folder) => (did.push(`copy ${from} ${folder}`), join(home, "copy.jsonl")) },
    })
    const command = Object.assign(Object.create(one.ctx as object), { switchSession: async (file: string) => (did.push(`switch ${file}`), { cancelled: false }) }) as PiCommandContext
    try {
      await app.move("", command)
      expect(one.at.said.at(-1)).toBe("speedy: decime la carpeta: /speedy-carpeta <carpeta>")
      await app.move(home, command)
      expect(one.at.said.at(-1)).toMatch(/^speedy: la sesión ya trabaja en /)
      expect(did).toEqual([])

      await app.move(`"${other}"`, command)
      expect(did).toEqual([`fresh ${other}`, `switch ${join(home, "fresh.jsonl")}`])

      // What is not a folder is said, and nothing is switched.
      await app.move(join(home, "no-such-folder"), command)
      expect(one.at.said.at(-1)).toContain("no es una carpeta")
      expect(did.length).toBe(2)
    } finally {
      app.stop()
    }
  })

  test.skipIf(!isOwnHome)("a conversation that moved is followed to its last copy even when that copy's folder is the one worked in; the notice is kept only for a switch that happened", async () => {
    const NOTICE = Symbol.for("speedy-code.pi.notice")
    const slot = globalThis as unknown as Record<symbol, { text: string } | undefined>
    const original = join(home, "original.jsonl")
    const copy = join(home, "copy-back.jsonl")
    writeFileSync(original, "{}\n")
    writeFileSync(copy, "{}\n")
    const run = async (cancelled: boolean) => {
      slot[NOTICE] = undefined
      saveMoves([{ from: original, file: copy, folder: home }])
      const one = session()
      ;(one.ctx.sessionManager as { getSessionFile?: () => string }).getSessionFile = () => original
      const did: string[] = []
      const app = startApp(one.pi, one.ctx, { python: join(home, "no-python"), git: NO_GIT })
      const command = Object.assign(Object.create(one.ctx as object), { switchSession: async (file: string) => (did.push(file), { cancelled }) }) as PiCommandContext
      try {
        // The screen is up: the start asks for the move, as its command does.
        bar(one)
        await app.move("", command)
        return { did, said: one.at.said, notice: (slot[NOTICE] as { text: string } | undefined)?.text }
      } finally {
        app.stop()
        rmSync(join(home, "moves.json"), { force: true })
      }
    }
    const moved = await run(false)
    expect(moved.did).toEqual([copy])
    expect(moved.said.some((line) => line.includes("ya trabaja en"))).toBe(false)
    expect(moved.notice).toBe(`esta conversación sigue en ${home}`)
    const refused = await run(true)
    expect(refused.did).toEqual([copy])
    expect(refused.notice).toBeUndefined()
  })

  test.skipIf(!isOwnHome)("where Gentle's own bar is loaded (Gentle Shell, or a Pi with its package) it is not drawn while speedy's status line is, and is its own again when the app stops", () => {
    for (const name of ["gentle-shell", "pi"]) {
      const one = session()
      const header = { render: (width: number) => [`gentle ${width}`] }
      const terminal = one.tui.terminal as unknown as Record<symbol, unknown>
      terminal[GENTLE_STATE] = { active: false, parts: new Map([["header", header]]) }
      const app = startApp(one.pi, one.ctx, { python: join(home, "no-python"), git: NO_GIT, host: { name, version: "5.3.0", notes: "https://example.test/v" } })
      try {
        expect(bar(one).status).toContain(`${name}:v5.3.0`)
        expect(header.render(80)).toEqual([])
      } finally {
        app.stop()
      }
      expect(header.render(80)).toEqual(["gentle 80"])
    }
  })

  test.skipIf(!isOwnHome)("Gentle's bar that comes after speedy's own is up is quiet from the next time speedy's is drawn; with none, nothing is put on the terminal", () => {
    const one = session()
    const terminal = one.tui.terminal as unknown as Record<symbol, unknown>
    const app = startApp(one.pi, one.ctx, { python: join(home, "no-python"), git: NO_GIT, host: { name: "pi", version: "1.10.0", notes: "https://example.test/v" } })
    try {
      const widget = one.at.widget?.(one.tui, undefined)
      expect(widget?.render(200).length).toBe(2)
      expect(terminal[GENTLE_STATE]).toBeUndefined()

      const header = { render: (width: number) => [`gentle ${width}`] }
      terminal[GENTLE_STATE] = { active: false, parts: new Map([["header", header]]) }
      expect(header.render(80)).toEqual(["gentle 80"])
      widget?.render(200)
      expect(header.render(80)).toEqual([])
    } finally {
      app.stop()
    }
  })
})
