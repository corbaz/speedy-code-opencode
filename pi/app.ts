/**
 * speedy-code in Pi: the bar under the editor, its menus over the screen, and what each control does. One of
 * these lives per session: Pi starts it on `session_start` and stops it on `session_shutdown`.
 */

import { execFile } from "node:child_process"
import { appendFileSync } from "node:fs"
import { homedir } from "node:os"
import { sep } from "node:path"

import { LABEL_FILL, LABEL_TEXT, cells, folderLabel, footerControls, type FooterControl, type SpeechState } from "../src/footer"
import { iconText } from "../src/icons"
import { LANGUAGES, voiceFor, voiceShortName, type SpeedySettings } from "../src/settings"
import { plain } from "../src/narration"
import { readClipboard, writeClipboard } from "../src/system"
import { answerText } from "./answer"
import { MORE_ID, barView, controlAt, hitAt, piControls, type BarView } from "./bar"
import type { PiApi, PiComponent, PiContext, PiKeybindings, PiOverlayHandle, PiTui } from "./host"
import { MUTED, MenuView, TEXT, type MenuSpec, type Row } from "./menu"
import { effortMenu } from "./menus"
import { BOLD, RESET, ansi } from "./paint"
import { pointersOf } from "./pointer"
import { PLUGIN_ROOT, pythonPath } from "./env"
import type { Shell } from "./shell"
import { loadSettings, saveSettings } from "./store"
import { promptInsertion } from "../src/viewer"
import { createViewers } from "./viewer"
import { createVoice } from "./voice"
import { createEar } from "./ear"

/** How long a control stays green after its click. */
const FLASH_MS = 1000
/** How long a control's name stays up where the pointer cannot be followed off the bar. */
const TIP_MS = 3000
/** The widget's name among Pi's. */
const WIDGET = "speedy-code"
/** The rows Pi keeps under the bar (its own footer) when the bar's row was never told by the pointer. */
const ROWS_UNDER_BAR = 2

/** What happens, written to the file SPEEDY_PI_DEBUG names: nothing is written without it. */
const debug = (what: string): void => {
  const file = process.env.SPEEDY_PI_DEBUG
  if (!file) return
  try {
    appendFileSync(file, `${new Date().toISOString().slice(11, 23)} ${what}\n`)
  } catch {
    // A log that cannot be written is no reason to stop.
  }
}

/**
 * Hears every chunk the terminal sends before Pi's own renderer does: in fullscreen that renderer takes the
 * pointer's reports for itself, ahead of any listener added after it, so this one is put first in its list.
 * The list is the renderer's own, not part of its API: where it is not there, nothing is watched (undefined),
 * and the bar does without (a name comes down by itself, a menu closes with Esc, ✕ or its control).
 */
function watchPointer(host: PiTui, listener: (data: string) => void): (() => void) | undefined {
  const listeners = (host as unknown as { inputListeners?: unknown }).inputListeners
  if (!(listeners instanceof Set)) return undefined
  const mine = (data: string): undefined => {
    try {
      listener(data)
    } catch {
      // A reader that fails takes nothing from Pi.
    }
    return undefined
  }
  const others = [...listeners]
  listeners.clear()
  listeners.add(mine)
  for (const one of others) listeners.add(one)
  return () => listeners.delete(mine)
}

/** The prompt's text kept across a command that starts another session (/new, /resume, /reload): put back there. */
const DRAFT = Symbol.for("speedy-code.pi.draft")
const kept = globalThis as unknown as Record<symbol, string | undefined>

const ENTER = "\r"

export interface App {
  /** The session ends: `reason` is Pi's (quit, reload, new, resume, fork). */
  stop(reason?: string): void
  /** A message ended: the assistant's is the answer 📋 copies and ⏵ reads again. */
  heard(message: unknown): void
  /** The turn is over and Pi will not go on by itself: the narrator reads its last words. */
  settled(): void
  /** The model or the thinking level changed: the bar says the new one. */
  refresh(): void
}

export function startApp(pi: PiApi, ctx: PiContext): App {
  let settings: SpeedySettings = loadSettings()
  let tui: PiTui | undefined
  let view: BarView | undefined
  /** The bar's line on the screen, and the column it starts at, as the pointer last told them. */
  let barRow: number | undefined
  let barColumn = 0
  /** The cells Pi gives the bar: all the window's, or what Gentle Shell's side panel leaves. */
  let barWidth = 0
  let flashed = ""
  let flashTimer: ReturnType<typeof setTimeout> | undefined
  let branch = ""
  let isStopped = false
  /** Ends the watch of the pointer; none while it cannot be watched. */
  let unwatch: (() => void) | undefined

  const redraw = (): void => tui?.requestRender()
  const say = (message: string, kind: "info" | "warning" | "error" = "info"): void =>
    ctx.ui.notify(`speedy: ${message}`, kind)

  /** Keeps a change of the settings: in memory at once, in the file for the next session. */
  const update = (change: (draft: SpeedySettings) => void): void => {
    change(settings)
    try {
      saveSettings(settings)
    } catch (error) {
      say(`no pude guardar los ajustes: ${String(error)}`, "error")
    }
    redraw()
  }

  // The branch beside the folder: asked of git as the session starts.
  try {
    execFile("git", ["-C", ctx.cwd, "rev-parse", "--abbrev-ref", "HEAD"], { windowsHide: true, timeout: 3000 }, (error, stdout) => {
      branch = error ? "" : String(stdout).trim()
      redraw()
    })
  } catch {
    // No git to run: no branch is shown.
  }

  const controlsNow = (): FooterControl[] => {
    const active = settings.picks.active
    return piControls(
      footerControls({
        narrator: settings.narrator,
        speech: voice.state(),
        listening: ear.state(),
        polishing: ear.polishing(),
        model: ctx.model?.name ?? ctx.model?.id,
        effort: pi.getThinkingLevel(),
        voice: voiceShortName(voiceFor(settings.picks, active)),
        voiceColor: LANGUAGES.find(([code]) => code === active)?.[3],
        language: active.toUpperCase(),
        icons: settings.icons,
        folder: folderLabel(ctx.cwd, homedir(), sep === "\\" ? "\\" : "/"),
        branch,
      }),
      settings.icons,
    )
  }

  // ---- A control's name above it, while the pointer is on it (⚙ → Ver labels)

  let tip: { name: string; handle: PiOverlayHandle } | undefined
  let tipTimer: ReturnType<typeof setTimeout> | undefined
  const hideTip = (): void => {
    if (!tip) return
    tip.handle.hide()
    tip = undefined
    redraw()
  }
  const showTip = (name: string, text: string, from: number, to: number): void => {
    if (tip?.name === name || !tui || barRow === undefined || barRow < 1) return
    hideTip()
    const label = ` ${text} `
    const width = cells(label)
    const col = Math.max(0, Math.min(tui.terminal.columns - width, barColumn + from + Math.floor((to - from - width) / 2)))
    const line = `${ansi(LABEL_FILL, true)}${BOLD}${ansi(LABEL_TEXT)}${label}${RESET}`
    const handle = tui.showOverlay({ render: () => [line], invalidate: () => {} }, { row: barRow - 1, col, width, nonCapturing: true })
    tip = { name, handle }
    // Where the pointer cannot be followed off the bar, the name comes down by itself.
    if (tipTimer) clearTimeout(tipTimer)
    tipTimer = unwatch ? undefined : setTimeout(hideTip, TIP_MS)
  }

  // ---- The menus

  let menu: { view: MenuView; close: () => void; handle?: PiOverlayHandle } | undefined
  const closeMenu = (): void => menu?.close()

  /** Opens a menu over the screen, its last line right above the bar; opened again, it closes. */
  const openMenu = (spec: MenuSpec): void => {
    if (menu?.view.spec.key === spec.key) return closeMenu()
    closeMenu()
    hideTip()
    const shown = new MenuView(spec)
    const rowsOver = (): number => (barRow ?? (tui ? tui.terminal.rows - 1 - ROWS_UNDER_BAR : 20))
    // Over the bar's own columns, centered on them (beside Gentle Shell's side panel, not over it), its last line
    // right above the bar however many rows it has: held from below, it grows upward as its rows come.
    const place = () => {
      const columns = barWidth || tui?.terminal.columns || 100
      shown.layOut(columns, Math.max(3, rowsOver()), settings.icons)
      const under = Math.max(0, (tui?.terminal.rows ?? rowsOver()) - rowsOver())
      return { width: shown.width, anchor: "bottom-left" as const, margin: { top: 0, right: 0, bottom: under, left: barColumn + Math.max(0, Math.floor((columns - shown.width) / 2)) } }
    }
    void ctx.ui.custom<void>(
      (_tui, _theme, keybindings: PiKeybindings, done) => {
        let isOpen = true
        const close = (): void => {
          if (!isOpen) return
          isOpen = false
          if (menu?.view === shown) menu = undefined
          done()
          redraw()
        }
        menu = { view: shown, close }
        const act = (action: (() => void) | undefined): void => {
          if (!action) return
          action()
          redraw()
        }
        const component: PiComponent = {
          render(width) {
            shown.layOut(width, Math.max(3, rowsOver()), settings.icons)
            return shown.lines()
          },
          handleInput(data) {
            if (keybindings.matches(data, "tui.select.cancel")) return close()
            if (keybindings.matches(data, "tui.select.up")) shown.move(-1)
            else if (keybindings.matches(data, "tui.select.down")) shown.move(1)
            else if (keybindings.matches(data, "tui.select.confirm")) act(shown.selected === undefined ? undefined : shown.rows[shown.selected]?.action)
            else if (pointersOf(data).length === 0 && !data.startsWith("\x1b")) {
              // A key that is text closes the menu and is typed in the prompt, as if the menu were not there.
              close()
              ctx.ui.pasteToEditor(data)
              return
            }
            redraw()
          },
          handleMouse(event) {
            if (event.type !== "click" || event.button !== "left") return { handled: true }
            const hit = shown.hit(event.x, event.y)
            if (hit?.kind === "close") close()
            else if (hit?.kind === "part") act(hit.action)
            else if (hit?.kind === "row") {
              shown.selected = hit.index
              act(shown.rows[hit.index]?.action)
            }
            return { handled: true, render: true }
          },
          invalidate() {},
        }
        return component
      },
      { overlay: true, overlayOptions: place, onHandle: (handle) => { if (menu?.view === shown) menu.handle = handle } },
    )
  }

  /** ⋯: what did not fit the bar, each with its name; a click runs it. */
  const moreMenu = (): MenuSpec => ({
    key: MORE_ID,
    title: "Más",
    color: "#adb5bd",
    build: () => {
      const hidden = view?.hidden ?? []
      if (hidden.length === 0) return [{ spans: [{ text: "Todos los botones están en la barra.", color: MUTED }] }]
      return hidden.map((one): Row => {
        const label = (one.panel ?? one.text).trim()
        const act = one.id === undefined ? undefined : () => { closeMenu(); run(one.id as string) }
        return { spans: [{ text: ` ${label}`, color: one.color, bold: one.bold }, { text: one.tip && !label.includes(one.tip) ? `  ${one.tip}` : "", color: TEXT }], action: act }
      })
    },
  })

  // ---- Pi's prompt and Pi's own commands

  /** Keys to Pi, as typed: the way to what Pi gives no call for (its Enter, its own slash commands). */
  const press = (keys: string): void => {
    process.stdin.emit("data", keys)
  }

  /**
   * A command of Pi's own (`/model`, `/new`), run as typed: Pi runs them only from its prompt. What was written
   * there is kept and put back: at once when the session stays, in the next session when the command starts one.
   */
  const hostCommand = (text: string, startsSession = false): void => {
    closeMenu()
    const draft = ctx.ui.getEditorText()
    ctx.ui.setEditorText(text)
    if (draft && startsSession) kept[DRAFT] = draft
    press(ENTER)
    if (draft && !startsSession) setTimeout(() => putBack(draft), 50)
  }
  /** The kept text back in the prompt, once Pi's prompt is empty again (its panel, if any, takes the keys meanwhile). */
  const putBack = (draft: string, tries = 40): void => {
    if (isStopped) return
    try {
      if (ctx.ui.getEditorText() === "") ctx.ui.setEditorText(draft)
      else if (tries > 0) setTimeout(() => putBack(draft, tries - 1), 50)
    } catch {
      // The session ended meanwhile: its prompt is gone.
    }
  }
  if (kept[DRAFT]) {
    const draft = kept[DRAFT]
    kept[DRAFT] = undefined
    setTimeout(() => putBack(draft), 100)
  }

  // ---- The answer

  let answer = ""
  /** The last answer: the one heard as it ended, else the last one of the session opened (a resumed one). */
  const lastAnswer = (): string => {
    if (answer) return answer
    try {
      const entries = ctx.sessionManager.getBranch()
      for (let index = entries.length - 1; index >= 0; index--) {
        const text = answerText(entries[index]?.message)
        if (text) return text
      }
    } catch {
      // No session to read: no answer.
    }
    return ""
  }

  const copyAnswer = async (): Promise<void> => {
    const text = plain(lastAnswer()).trim()
    if (!text) return say("no hay respuesta para copiar")
    if (await writeClipboard(text)) say("respuesta copiada")
    else say("no pude copiar al portapapeles", "error")
  }

  const pasteText = async (): Promise<void> => {
    const text = await readClipboard()
    if (!text) return say("no hay texto en el portapapeles")
    ctx.ui.pasteToEditor(text)
  }

  const pickEffort = (level: string): void => {
    closeMenu()
    pi.setThinkingLevel(level)
    const now = pi.getThinkingLevel()
    if (now !== level) say(`este modelo no admite ${level}: quedó en ${now}`, "warning")
    redraw()
  }

  // ---- The parts: the popups and the narrator

  const shell: Shell = {
    pi,
    ctx,
    engine: { platform: process.platform, root: PLUGIN_ROOT, python: pythonPath() },
    settings: () => settings,
    update,
    say,
    openMenu,
    closeMenu,
    menuOpen: () => menu?.view.spec.key ?? "",
    redraw,
    branch: () => branch,
    type: press,
    insert: (text, separator) => ctx.ui.pasteToEditor(promptInsertion(ctx.ui.getEditorText(), text, separator)),
  }
  let onPopupState: (state: SpeechState) => void = () => {}
  const viewers = createViewers(shell, (state) => onPopupState(state))
  const voice = createVoice(shell, viewers, { set: (listener) => void (onPopupState = listener) })
  const ear = createEar(shell, voice)

  // ---- What each control does

  const run = (id: string): void => {
    switch (id) {
      case MORE_ID:
        return openMenu(moreMenu())
      case "copy":
        return void copyAnswer()
      case "paste":
        return void pasteText()
      case "clear":
        return ctx.ui.setEditorText("")
      case "send":
        return press(ENTER)
      case "model":
        return hostCommand("/model")
      case "effort":
        return openMenu(effortMenu({ current: pi.getThinkingLevel(), pick: pickEffort }))
      case "config":
        return hostCommand("/settings")
      case "sessions":
        return hostCommand("/resume", true)
      case "new":
        return hostCommand("/new", true)
      case "reload":
        return hostCommand("/reload", true)
      case "compact":
        return ctx.compact({ onError: (error) => say(`no pude compactar: ${error.message}`, "error") })
      case "narrator":
        return void voice.toggleNarrator()
      case "play":
        return void voice.togglePlay()
      case "voice":
        return voice.openVoices()
      case "history":
        return void voice.openHistory()
      case "mic":
        return void ear.toggle()
      case "mics":
        return ear.openMics()
      case "polish":
        return void ear.polish()
      case "closeall":
        // 🧹: every popup and menu speedy has open goes.
        closeMenu()
        return viewers.closeAll()
      case "exit":
        closeMenu()
        return ctx.shutdown()
    }
    say(`${id}: todavía no está en Pi (rama pi en construcción)`, "warning")
  }

  const flash = (id: string): void => {
    flashed = id
    if (flashTimer) clearTimeout(flashTimer)
    flashTimer = setTimeout(() => {
      flashed = ""
      redraw()
    }, FLASH_MS)
  }

  // The pointer anywhere: off the bar's line a control's name comes down, and a press away from an open menu
  // and from the bar closes the menu. Nothing is taken from Pi.
  const onPointers = (data: string): void => {
    for (const pointer of pointersOf(data)) {
      if (pointer.y !== barRow) hideTip()
      if (pointer.kind !== "press" || !menu || pointer.y === barRow) continue
      const bounds = menu.handle?.getBounds()
      const isInside = bounds !== undefined && pointer.y >= bounds.row && pointer.y < bounds.row + bounds.height && pointer.x >= bounds.col && pointer.x < bounds.col + bounds.width
      if (!isInside) closeMenu()
    }
  }
  // ---- The bar: a widget under the editor

  ctx.ui.setWidget(
    WIDGET,
    (host) => {
      tui = host
      unwatch?.()
      unwatch = watchPointer(host, onPointers)
      debug(`widget up, pointer watched: ${unwatch !== undefined}`)
      return {
        render(width) {
          barWidth = width
          view = barView(controlsNow(), width, { icons: settings.icons, flashed, origin: barColumn })
          return [view.line]
        },
        handleMouse(event) {
          barRow = event.screenY - event.y
          barColumn = event.screenX - event.x
          if (!view) return undefined
          if (event.type === "move") {
            const under = controlAt(view, event.x)
            if (settings.labels && under?.control.tip && !menu) showTip(under.control.name, iconText(under.control.tip, settings.icons), under.from, under.to)
            else hideTip()
            return undefined
          }
          if (event.button !== "left") return undefined
          const control = hitAt(view, event.x)
          if (event.type === "click" && control?.id) {
            hideTip()
            flash(control.id)
            run(control.id)
          }
          // A press on the bar is the bar's: it starts no selection of Pi's.
          return { handled: true, render: true }
        },
        invalidate() {},
      }
    },
    { placement: "belowEditor" },
  )

  return {
    stop(reason = "quit") {
      if (isStopped) return
      isStopped = true
      void voice.stop()
      void ear.stop()
      // Pi itself ends: its popups go with it. Another session leaves them up (a narration sounding there goes on).
      if (reason === "quit") viewers.closeAll()
      if (flashTimer) clearTimeout(flashTimer)
      if (tipTimer) clearTimeout(tipTimer)
      unwatch?.()
      hideTip()
      closeMenu()
      ctx.ui.setWidget(WIDGET, undefined)
    },
    refresh: redraw,
    heard(message) {
      const text = answerText(message)
      if (!text) return
      answer = text
      voice.heard(text)
    },
    settled: () => voice.settled(),
  }
}
