/**
 * speedy-code in Pi: the status line and the bar under the editor, the menus over the screen, and what each
 * control does. One of these lives as long as Pi does: each session that starts takes it over.
 */

import { execFile } from "node:child_process"
import { appendFileSync, rmSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve, sep } from "node:path"

import { watchModels } from "../src/models"
import { LABEL_FILL, LABEL_TEXT, cells, folderLabel, footerControls, type FooterControl, type SpeechState } from "../src/footer"
import { Here } from "../src/here"
import { iconText } from "../src/icons"
import { LANGUAGES, voiceFor, voiceShortName, type SpeedySettings } from "../src/settings"
import { plain } from "../src/narration"
import { SOCIALS, accountLabel, accountUrl, accountsOf } from "../src/socials"
import { statusLine } from "../src/statusline"
import { createRepoOpener } from "../src/repo-page"
import { openLink, readClipboard, writeClipboard } from "../src/system"
import { answerText } from "./answer"
import { aside } from "./aside"
import type { Git } from "../src/update"
import { MODE_COMMAND, MODE_ID, MORE_ID, PLAIN_COLOR, asksModes, barView, controlAt, hitAt, hasModes, piControls, type BarView } from "./bar"
import type { PiApi, PiCommandContext, PiComponent, PiContext, PiKeybindings, PiOverlayHandle, PiTui } from "./host"
import { MUTED, MenuView, TEXT, type MenuSpec, type Row } from "./menu"
import { effortMenu, focusMenu, workMenu } from "./menus"
import { BOLD, RESET, ansi } from "./paint"
import { isEscape, typedText } from "./keys"
import { isOutside, pointersOf } from "./pointer"
import { PLUGIN_ROOT, appName, pythonPath } from "./env"
import type { Shell } from "./shell"
import { quietGentleBar } from "./gentle"
import { DATA_ROOT, followMove, isFocusHeld, loadFocus, loadMoves, loadSettings, modelNamesFile, recordMove, saveFocus, saveMoves, saveSettings } from "./store"
import { promptInsertion } from "../src/viewer"
import { createViewers } from "./viewer"
import { createVoice } from "./voice"
import { createEar } from "./ear"
import { createCopies } from "./copies"
import { createConfig, reloader } from "./config"
import { createDrafts, createKeptNotice, type Notice } from "./draft"
import { createExplorerPart, promptTop } from "./explorer"
import { MOVE_COMMAND, folderName, moveRequest, moveSession, piSessions, sameFolder, type MoveRequest, type Sessions } from "./workspace"
import { GO_PROVIDER, askGoLimits, hostLine, lastUsage, linkAt, startedAt, statusView, usageOf, type HostLine, type Limits, type StatusView, type Usage } from "./status"

/** How long a control stays green after its click. */
const FLASH_MS = 1000
/** How long a control's name stays up where the pointer cannot be followed off the bar. */
const TIP_MS = 3000
/** How long a folder picked with 📍 waits for the command that moves the window there. */
const MOVE_WAIT_MS = 10000
const isKind = (path: string, kind: "isDirectory" | "isFile"): boolean => {
  try {
    return statSync(path)[kind]()
  } catch {
    return false
  }
}
const isDirectory = (path: string): boolean => isKind(path, "isDirectory")
const isFile = (path: string): boolean => isKind(path, "isFile")
/** The widget's name among Pi's. */
const WIDGET = "speedy-code"
/** The rows Pi keeps under the bar (its own footer) when the bar's row was never told by the pointer. */
const ROWS_UNDER_BAR = 2
/** The program speedy runs in, as the status line opens: Pi with its version, or Gentle Shell with its own. */
const HOST = hostLine()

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
function watchPointer(host: PiTui, listener: (data: string) => boolean): (() => void) | undefined {
  const listeners = (host as unknown as { inputListeners?: unknown }).inputListeners
  if (!(listeners instanceof Set)) return undefined
  // What the listener says it took (a key that closed something of speedy's) never reaches Pi.
  const mine = (data: string): { consume: true } | undefined => {
    try {
      return listener(data) ? { consume: true } : undefined
    } catch {
      // A reader that fails takes nothing from Pi.
      return undefined
    }
  }
  const others = [...listeners]
  listeners.clear()
  listeners.add(mine)
  for (const one of others) listeners.add(one)
  return () => listeners.delete(mine)
}

/** The prompt's text kept across a command that starts another session (/new, /resume, /reload): put back there. */
const DRAFT = Symbol.for("speedy-code.pi.draft")
/** What an update left to say, kept across the reload that clears Pi's notices: said once the bar is back. */
const NOTICE = Symbol.for("speedy-code.pi.notice")
const keptNotice = globalThis as unknown as Record<symbol, Notice | undefined>
const kept = globalThis as unknown as Record<symbol, string | undefined>

const ENTER = "\r"
/** What the terminal says as it gets the focus and as it loses it. */
const FOCUS_IN = "\x1b[I"
const FOCUS_OUT = "\x1b[O"
/** The bar's row and the window's columns where Pi has not said them yet: a small screen's. */
const ROWS_UNKNOWN = 20
const COLUMNS_UNKNOWN = 100

export interface App {
  /** Another session took the place of the one before: the bar goes to it, and what sounds goes on. */
  bind(pi: PiApi, ctx: PiContext): void
  /** The session is going, another coming: the bar, its menu and the dictation go; popups and sound stay. */
  unbind(): void
  /** Pi ends, or loads its extensions again: everything speedy started goes. */
  stop(): void
  /** A message ended: the assistant's is the answer 📋 copies and ⏵ reads again. */
  heard(message: unknown): void
  /** The agent is at work on a prompt: the session went on. */
  started(): void
  /** The turn is over and Pi will not go on by itself: the narrator reads its last words. */
  settled(): void
  /** The model or the thinking level changed: the bar says the new one. */
  refresh(): void
  /** The command that moves the window's work: to the folder 📍 left waiting, else to the one written after it. */
  move(typed: string, command: PiCommandContext): Promise<void>
}

/**
 * How long after a session comes, a model is picked or an answer ends Pi's models are looked at: by then Pi has
 * drawn its own start, which clears what was said before it.
 */
export const MODELS_AFTER_MS = 4000

/** What the app takes from the machine, where a run must not: a test starts no engine and asks no network. */
export interface AppDeps {
  /** The engine's Python; speedy's own unless given. */
  readonly python?: string
  /** git in speedy's clone, as the update asks it; the machine's unless given. */
  readonly git?: Git
  /** Opens a link in the browser; the system's way unless given. */
  readonly openLink?: (link: string) => boolean
  /** The plan's windows, asked with the provider's key; OpenCode Go's own address unless given. */
  readonly limits?: (key: string) => Promise<Limits | undefined>
  /** Where the names of the models seen so far are kept; this program's own file unless given. */
  readonly modelNames?: string
  /** How long after its cause the models are looked at; MODELS_AFTER_MS unless given. */
  readonly modelsAfterMs?: number
  /** The sessions a move to another folder writes; Pi's own keeper of them unless given. */
  readonly sessions?: Sessions
  /** The program speedy runs in, as the status line names it; the one found running unless given. */
  readonly host?: HostLine
}

/**
 * One of these lives as long as Pi does: a session that starts (`+`, `☰`) takes it over with `bind`, so a
 * narration sounding and a popup open are still its own after the session that started them is gone.
 */
export function startApp(firstPi: PiApi, firstCtx: PiContext, deps: AppDeps = {}): App {
  // Pi as the session now running gives it: the ones of a session gone throw when used.
  let pi = firstPi
  let ctx = firstCtx
  const host = deps.host ?? HOST
  /** False between a session going and the next one coming: nothing of Pi's is touched then. */
  let isBound = true
  /** Runs what touches Pi's session; with none, or one just gone, gives `otherwise`. */
  const withPi = <T>(action: () => T, otherwise: T): T => {
    if (!isBound) return otherwise
    try {
      return action()
    } catch {
      return otherwise
    }
  }
  const prompt = {
    text: (): string => withPi(() => ctx.ui.getEditorText(), ""),
    set: (text: string): void => withPi(() => ctx.ui.setEditorText(text), undefined),
    paste: (text: string): void => withPi(() => ctx.ui.pasteToEditor(text), undefined),
  }
  let settings: SpeedySettings = loadSettings()
  let tui: PiTui | undefined
  let view: BarView | undefined
  /** The status line over the controls, as last drawn; none while ⚙ has it off. */
  let status: StatusView | undefined
  /** What the session's last answer cost and when the session started: read as an answer ends, not at every draw. */
  let usage: Usage | undefined
  let startedMs = Date.now()
  /** The plan's windows, as last answered; none for a model of another provider. */
  let limits: Limits = {}
  /** The bar's line on the screen, and the column it starts at, as the pointer last told them. */
  let barRow: number | undefined
  /** The screen's rows when the pointer told the bar's row. */
  let barRows = 0
  let barColumn = 0
  /** The cells Pi gives the bar: all the window's, or what Gentle Shell's side panel leaves. */
  let barWidth = 0
  let flashed = ""
  let flashTimer: ReturnType<typeof setTimeout> | undefined
  let branch = ""
  let isStopped = false
  /** Ends the watch of the pointer; none while it cannot be watched. */
  let unwatch: (() => void) | undefined
  /** Puts Gentle Shell's own bar back, while it is kept from drawing. */
  let loudBar: (() => void) | undefined

  const redraw = (): void => tui?.requestRender()
  const say = (message: string, kind: "info" | "warning" | "error" = "info"): void =>
    withPi(() => ctx.ui.notify(`speedy: ${message}`, kind), undefined)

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

  /** The branch beside the folder: asked of git as a session starts. */
  const askBranch = (): void => {
    const folder = ctx.cwd
    try {
      execFile("git", ["-C", folder, "rev-parse", "--abbrev-ref", "HEAD"], { windowsHide: true, timeout: 3000 }, (error, stdout) => {
        // Answered late: the app stopped, or another session came, meanwhile.
        if (isStopped || withPi(() => ctx.cwd, "") !== folder) return
        branch = error ? "" : String(stdout).trim()
        redraw()
      })
    } catch {
      // No git to run: no branch is shown.
    }
  }

  /** What the session tells the status line, read again: as it starts and as each answer ends. */
  const readSession = (): void => {
    const entries = withPi(() => ctx.sessionManager.getBranch(), [])
    usage = lastUsage(entries)
    startedMs = startedAt(entries) ?? startedMs
  }

  /**
   * The plan's windows (5 hours, the week, the month). Pi tells none: OpenCode Go does, asked with the key Pi
   * uses it with, so they are asked while the session's model is of that provider, and gone with another.
   */
  const askLimits = (): void => {
    const session = ctx
    if (withPi(() => session.model?.provider, undefined) !== GO_PROVIDER) {
      limits = {}
      return
    }
    const answer = async (): Promise<void> => {
      const key = await session.modelRegistry?.getApiKeyForProvider(GO_PROVIDER)
      const asked = key ? await (deps.limits ?? askGoLimits)(key) : undefined
      // Answered late: the app stopped, another session came, or the model is another's, meanwhile.
      if (!asked || isStopped || ctx !== session || withPi(() => ctx.model?.provider, undefined) !== GO_PROVIDER) return
      limits = asked
      redraw()
    }
    // No key, or no answer: the line is drawn without the windows.
    void answer().catch(() => undefined)
  }

  /**
   * A model `/model` offers that it did not offer before is told, once: the menu is Pi's own and has it already.
   * Looked at when a session comes, a model is picked and an answer ends, and a moment after each: Pi clears
   * what its extensions say while it starts, and a model told then would be kept as told and never read.
   */
  const lookAtModels = watchModels(deps.modelNames ?? modelNamesFile(appName()))
  let isModelsLookDue = false
  const followModels = (): void => {
    if (isModelsLookDue) return
    isModelsLookDue = true
    const due = setTimeout(() => {
      isModelsLookDue = false
      // Stopped, or between two sessions: the app that starts, or the session that comes, looks again.
      if (isStopped || !isBound) return
      const listed = withPi(() => ctx.modelRegistry?.getAvailable?.() ?? [], [])
      const note = withPi(() => lookAtModels(listed.map((one) => one.name || one.id)), "")
      if (note) say(note)
    }, deps.modelsAfterMs ?? MODELS_AFTER_MS)
    // Pi leaving does not wait for it.
    ;(due as { unref?: () => void }).unref?.()
  }

  /** The status line: OpenCode's, of Pi's session. */
  const statusRuns = (columns: number) =>
    statusLine(
      {
        cwd: withPi(() => ctx.cwd, process.cwd()),
        home: homedir(),
        branch,
        version: host.version,
        host: { name: host.name, notes: host.notes },
        limits,
        app: config.version(),
        update: config.behind() > 0,
        durationMs: Date.now() - startedMs,
        inputTokens: usage?.input,
        outputTokens: usage?.output,
        cacheReadTokens: usage?.cacheRead,
        cacheWriteTokens: usage?.cacheWrite,
        contextSize: withPi(() => ctx.model?.contextWindow, undefined),
        now: Date.now(),
        icons: settings.icons,
      },
      columns,
      settings.barLevels,
      settings.barOrder,
    )

  // ---- Foco: how much of each tool's output Pi shows. Off (whole) until the user picks on, as in Claude Code.

  /** Foco as the conversation is drawn now: ctrl+o changes it too. */
  const focusNow = (): "on" | "off" => withPi(() => (ctx.ui.getToolsExpanded() ? "off" : "on"), "off")
  const setFocus = (focus: "on" | "off"): void => withPi(() => ctx.ui.setToolsExpanded(focus === "off"), undefined)
  /** The choice kept, which a session starts with, and when this one started: see isFocusHeld. */
  let keptFocus: "on" | "off" = "off"
  let focusSince = 0
  /** Puts the tools' view back to the choice kept, where another extension set it as the session started. */
  const holdFocus = (): void => {
    if (!isFocusHeld(focusSince, Date.now(), keptFocus, focusNow())) return
    // Not while Pi draws: setting it draws again.
    setTimeout(() => {
      if (isBound && isFocusHeld(focusSince, Date.now(), keptFocus, focusNow())) setFocus(keptFocus)
    }, 0)
  }
  const pickFocus = (focus: "on" | "off"): void => {
    closeMenu()
    keptFocus = focus
    focusSince = 0
    setFocus(focus)
    try {
      saveFocus(focus)
    } catch {
      say("no pude guardar el Foco: vale para esta sesión", "warning")
    }
    redraw()
  }

  /** Whether the host has permission modes to pick (Gentle's); not known in this session while undefined. */
  let modes: boolean | undefined
  let modesFrom = Date.now()
  const modesNow = (): boolean => {
    // A lookup that failed is not an answer: it is asked again, not kept as "none".
    if (asksModes(modes, Date.now() - modesFrom)) modes = withPi(() => hasModes(pi.getCommands()), undefined)
    return modes ?? false
  }
  const controlsNow = (): FooterControl[] => {
    const active = settings.picks.active
    // A badge's worth per account with a user name that builds a link: with one or more, Redes ▾ is in the bar.
    const linked = SOCIALS.flatMap((social) =>
      accountsOf(settings.socials, social.id)
        .filter((key) => accountUrl(key, settings.socials[key] ?? ""))
        .map((key) => ({ id: key, badge: accountLabel(social.badge, key), color: social.color })),
    )
    return piControls(
      footerControls({
        narrator: settings.narrator,
        speech: voice.state(),
        listening: ear.state(),
        polishing: ear.polishing(),
        shooting: copies.shooting(),
        model: ctx.model?.name ?? ctx.model?.id,
        effort: pi.getThinkingLevel(),
        voice: voiceShortName(voiceFor(settings.picks, active)),
        voiceColor: LANGUAGES.find(([code]) => code === active)?.[3],
        language: active.toUpperCase(),
        socials: linked,
        icons: settings.icons,
        folder: folderLabel(ctx.cwd, homedir(), sep === "\\" ? "\\" : "/"),
        branch,
        exploring: explorer.isOpen(),
        focus: focusNow(),
      }),
      settings.icons,
      modesNow(),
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

  // The rows over speedy's own: the status line, where it is drawn, is the first of them. The bar keeps its
  // place from the screen's last row, so a screen that changed size since the pointer told the bar's row moves it too.
  const rowsOver = (): number => {
    const rows = tui?.terminal.rows
    const bar = barRow === undefined ? (rows === undefined ? ROWS_UNKNOWN : rows - 1 - ROWS_UNDER_BAR) : barRow + (rows === undefined ? 0 : rows - barRows)
    return bar - (status ? 1 : 0)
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
    // Over the bar's own columns, centered on them (beside Gentle Shell's side panel, not over it), its last line
    // right above the bar however many rows it has: held from below, it grows upward as its rows come.
    const place = () => {
      const columns = barWidth || tui?.terminal.columns || COLUMNS_UNKNOWN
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
            else {
              // A key that writes closes the menu and is typed in the prompt, as if the menu were not there. One
              // that writes nothing (a control, an arrow that is not the menu's) is not the prompt's either.
              const typed = typedText(data)
              if (typed === undefined) return
              close()
              prompt.paste(typed)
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
    color: PLAIN_COLOR,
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
   * there is kept and put back: at once while the session stays (a command that starts none too: `/resume`
   * left with Escape), and in the next session when the command starts one.
   */
  const drafts = createDrafts({
    prompt,
    slot: { get: () => kept[DRAFT], set: (draft) => void (kept[DRAFT] = draft) },
    isLive: () => !isStopped && isBound,
    later: (work, ms) => void setTimeout(work, ms),
  })
  const hostCommand = (text: string, startsSession = false): void => {
    closeMenu()
    const draft = prompt.text()
    prompt.set(text)
    drafts.keep(draft, startsSession)
    press(ENTER)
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
    prompt.paste(text)
    await copies.keepPasted()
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
    cwd: () => withPi(() => ctx.cwd, process.cwd()),
    prompt,
    widget: (key, lines) => withPi(() => ctx.ui.setWidget(key, lines), undefined),
    engine: { platform: process.platform, root: PLUGIN_ROOT, python: deps.python ?? pythonPath() },
    settings: () => settings,
    update,
    say,
    openMenu,
    closeMenu,
    menuOpen: () => menu?.view.spec.key ?? "",
    redraw,
    branch: () => branch,
    isAway: () => here.isAway,
    seen: (popup, isOut) => here.seen(popup, isOut),
    type: press,
    insert: (text, separator) => prompt.paste(promptInsertion(prompt.text(), text, separator)),
    room: () => {
      const columns = tui?.terminal.columns ?? 100
      const over = Math.max(0, rowsOver())
      return { columns, rows: tui?.terminal.rows ?? over, over, clear: promptTop(tui?.getScreenLines?.() ?? [], over), right: barWidth ? Math.max(0, columns - barColumn - barWidth) : 0 }
    },
    layer: (component, options) => tui?.showOverlay(component, options),
  }
  // Every popup started from here is told whether the person is in this terminal, by its file.
  const here = new Here(join(DATA_ROOT, "control"))
  process.env.SPEEDY_HERE = here.file
  let onPopupState: (state: SpeechState) => void = () => {}
  const viewers = createViewers(shell, (state) => onPopupState(state))
  const voice = createVoice(shell, viewers, { set: (listener) => void (onPopupState = listener) })
  const ear = createEar(shell, voice)
  /** The folder 📍 was pressed on and what was picked for it, until the command that moves the window takes it. */
  let waitingMove: (MoveRequest & { at: number }) | undefined
  /**
   * A session whose conversation "Seguir esta" copied to another folder goes on in the copy: by the command 📍
   * runs (Pi lets only a command switch session), which says so in the session that comes.
   */
  /** What a follow kept to say, until the move happened or failed. */
  let followNotice = ""
  const followCopy = (): void => {
    const target = withPi(() => followMove(loadMoves(), ctx.sessionManager.getSessionFile?.(), isFile, isDirectory), undefined)
    if (!target) return
    waitingMove = { folder: target.folder, kind: "follow", target: target.file, at: Date.now() }
    followNotice = `esta conversación sigue en ${target.folder}`
    notices.keep(followNotice, "info")
    hostCommand(`/${MOVE_COMMAND}`, true)
  }
  /** 📍 on a folder of the explorer: the window's work goes there, unless the session already works there. */
  const workIn = (path: string): void => {
    const folder = process.platform === "win32" ? path.replace(/\//g, "\\") : path
    if (sameFolder(folder, withPi(() => ctx.cwd, ""), process.platform)) return say(`la sesión ya trabaja en ${folderName(folder)}.`)
    openMenu(
      workMenu({
        folder,
        pick: (kind) => {
          waitingMove = { folder, kind, at: Date.now() }
          // Pi gives the call that puts another session in the window to a command alone: it is run as typed.
          hostCommand(`/${MOVE_COMMAND}`, true)
        },
      }),
    )
  }
  const explorer = createExplorerPart(shell, viewers, workIn)
  // What is known of a file, in a dialog over the popups: the explorer's own.
  const copies = createCopies(shell, viewers, (path) => explorer.info(path))
  const config = createConfig(shell, {
    name: appName(),
    settings: () => hostCommand("/settings"),
    ask: (title, placeholder) => withPi(() => ctx.ui.input(title, placeholder), Promise.resolve(undefined)),
    git: deps.git,
  })

  /** 🔄: Pi loads its extensions again; with a newer speedy waiting on GitHub, that one is taken first. */
  const reload = reloader({
    behind: () => config.behind(),
    takeUpdate: () => config.takeUpdate(),
    reload: (problem) => {
      notices.keep(problem)
      hostCommand("/reload", true)
    },
  })
  /** A control's work that is not waited for: what it throws is said. */
  const left = (work: Promise<unknown> | void): void => aside(work, (message) => say(message, "error"))

  // ---- What each control does

  const openRepo = createRepoOpener({ open: deps.openLink })

  const run = (id: string): void => {
    // 📋 and 📥 of the explorer go one right after the other: a control of the bar lets go of what 📋 took.
    explorer.dropClip()
    switch (id) {
      case "place":
        return left(explorer.toggle())
      case "branch":
        return left(openRepo(ctx.cwd, branch).then((problem) => problem ? say(problem, "warning") : undefined))
      case MORE_ID:
        return openMenu(moreMenu())
      case "copy":
        return left(copyAnswer())
      case "paste":
        return left(pasteText())
      case "clear":
        return prompt.set("")
      case "send":
        // With a menu of speedy's open the key would be the menu's, and confirm its row.
        closeMenu()
        return press(ENTER)
      case "model":
        return hostCommand("/model")
      case "effort":
        return openMenu(effortMenu({ current: pi.getThinkingLevel(), pick: pickEffort }))
      case "focus":
        return openMenu(focusMenu({ current: focusNow(), pick: pickFocus }))
      case MODE_ID:
        // Gentle Shell's own picker of the session's permissions: it names the one in force.
        return hostCommand(`/${MODE_COMMAND}`)
      case "config":
        return hostCommand("/settings")
      case "sessions":
        return hostCommand("/resume", true)
      case "new":
        return hostCommand("/new", true)
      case "reload":
        return left(reload())
      case "settings":
        return config.open()
      case "socials":
        return config.openSocials()
      case "compact":
        return ctx.compact({ onError: (error) => say(`no pude compactar: ${error.message}`, "error") })
      case "narrator":
        return left(voice.toggleNarrator())
      case "play":
        return left(voice.togglePlay())
      case "voice":
        return voice.openVoices()
      case "history":
        return left(voice.openHistory())
      case "image":
        return left(copies.pasteImage())
      case "texts":
        return left(copies.openTexts())
      case "copied":
        return left(copies.openImages())
      case "shot":
        return left(copies.takeShot())
      case "mic":
        return left(ear.toggle())
      case "mics":
        return ear.openMics()
      case "polish":
        return left(ear.polish())
      case "closeall":
        // 🧹: every popup and menu speedy has open goes.
        closeMenu()
        copies.closePopup()
        left(voice.silence())
        return viewers.closeAll()
      case "exit":
        closeMenu()
        return ctx.shutdown()
    }
    say(`${id}: ese botón no hace nada en Pi`, "warning")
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
  const onPointers = (data: string): boolean => {
    // Pi's fullscreen asks the terminal to tell its focus, for its own use: these are Pi's too.
    if (data === FOCUS_IN || data === FOCUS_OUT) here.tell(data === FOCUS_IN)
    // Escape with a row's menu of the explorer open closes it, and is not Pi's: it would stop the agent.
    if (isEscape(data) && explorer.closeMenu()) return true
    for (const pointer of pointersOf(data)) {
      explorer.pointerAt(pointer.x, pointer.y)
      if (pointer.y !== barRow) hideTip()
      if (pointer.kind !== "press" || !menu || pointer.y === barRow) continue
      // A menu not laid out yet has no outside: a press is not taken for one away from it.
      if (isOutside(menu.handle?.getBounds(), pointer)) closeMenu()
    }
    return false
  }
  // ---- The bar: a widget under the editor

  const mountBar = (): void => void ctx.ui.setWidget(
    WIDGET,
    (screen) => {
      tui = screen
      unwatch?.()
      unwatch = watchPointer(screen, onPointers)
      loudBar?.()
      loudBar = undefined
      // The session's screen is up: the explorer opens on it, once per session.
      if (isExplorerDue) {
        isExplorerDue = false
        explorer.bind()
      }
      if (isFollowDue) {
        isFollowDue = false
        followCopy()
      }
      debug(`widget up, pointer watched: ${unwatch !== undefined}`)
      return {
        render(width) {
          // Gentle's own bar, where its package is loaded, says what speedy's status line says: one of the two
          // is drawn. Gentle may come up after this bar does, so it is looked for until it is there.
          loudBar ??= quietGentleBar(screen.terminal, () => settings.statusBar)
          holdFocus()
          barWidth = width
          view = barView(controlsNow(), width, { icons: settings.icons, flashed, origin: barColumn })
          status = settings.statusBar ? statusView(statusRuns(width), width) : undefined
          return status ? [status.line, view.line] : [view.line]
        },
        handleMouse(event) {
          // The status line, where it is drawn, is the widget's first row: the controls are the one under it.
          const controlsY = status ? 1 : 0
          barRow = event.screenY - event.y + controlsY
          barRows = screen.terminal.rows
          barColumn = event.screenX - event.x
          if (!view) return undefined
          if (event.y !== controlsY) {
            hideTip()
            if (event.type !== "click" || event.button !== "left" || !status) return undefined
            // A click on a stretch that is a link (Pi's version) opens it; the rest of the line does nothing.
            const link = linkAt(status, event.x)
            if (!link) return undefined
            if (!openLink(link)) say(`no pude abrir ${link}`, "warning")
            return { handled: true }
          }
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

  /** What is the session's own goes: the bar, its menu, a name shown, the watch of the pointer, the dictation. */
  const unbind = (): void => {
    if (!isBound) return
    void ear.stop()
    if (flashTimer) clearTimeout(flashTimer)
    if (tipTimer) clearTimeout(tipTimer)
    flashed = ""
    unwatch?.()
    unwatch = undefined
    loudBar?.()
    loudBar = undefined
    hideTip()
    closeMenu()
    explorer.unbind()
    withPi(() => ctx.ui.setWidget(WIDGET, undefined), undefined)
    isBound = false
    tui = undefined
    view = undefined
    status = undefined
  }
  /** What an update left to say before the reload that started this app: Pi cleared it, so it is said again. */
  const notices = createKeptNotice({
    slot: { get: () => keptNotice[NOTICE], set: (notice) => void (keptNotice[NOTICE] = notice) },
    isLive: () => !isStopped && isBound,
    later: (work, ms) => void setTimeout(work, ms),
    say: (notice, kind) => {
      debug(`said again after the reload: ${notice}`)
      say(notice, kind)
    },
    now: Date.now,
  })
  /** A session started and its explorer is not up yet: it opens with the session's screen. */
  let isExplorerDue = false
  /** A session started and has not yet been looked at for a copy it moved to. */
  let isFollowDue = false
  const start = (): void => {
    isExplorerDue = true
    isFollowDue = true
    // The conversation is drawn as Foco was last chosen: Pi itself starts every session with the tools folded.
    modes = undefined
    modesFrom = Date.now()
    keptFocus = loadFocus()
    focusSince = Date.now()
    setFocus(keptFocus)
    startedMs = Date.now()
    readSession()
    askBranch()
    askLimits()
    drafts.restore()
    mountBar()
    notices.sayKept()
    followModels()
  }
  start()

  return {
    bind(nextPi, nextCtx) {
      unbind()
      pi = nextPi
      ctx = nextCtx
      isBound = true
      barRow = undefined
      barColumn = 0
      barWidth = 0
      branch = ""
      answer = ""
      start()
    },
    unbind,
    stop() {
      if (isStopped) return
      unbind()
      isStopped = true
      void voice.stop()
      copies.stop()
      explorer.stop()
      config.stop()
      viewers.closeAll()
      here.end()
      if (process.env.SPEEDY_HERE === here.file) delete process.env.SPEEDY_HERE
    },
    refresh() {
      // The model may be another provider's now: its plan's windows come, or go.
      askLimits()
      followModels()
      redraw()
    },
    started: () => drafts.drop(),
    heard(message) {
      // An answer that ends tells its cost itself: Pi writes it to the session only after saying it ended.
      usage = usageOf(message) ?? usage
      redraw()
      const text = answerText(message)
      if (!text) return
      answer = text
      voice.heard(text)
    },
    settled() {
      readSession()
      askLimits()
      followModels()
      redraw()
      voice.settled()
    },
    async move(typed, command) {
      const waiting = waitingMove && Date.now() - waitingMove.at <= MOVE_WAIT_MS ? waitingMove : undefined
      waitingMove = undefined
      const asked = moveRequest(waiting, typed)
      // What the start of a followed conversation kept to say stays only if the window really goes to the copy.
      const unsaid = (): void => {
        if (!followNotice) return
        followNotice = ""
        notices.keep("")
      }
      if (!asked) {
        unsaid()
        return say(`decime la carpeta: /${MOVE_COMMAND} <carpeta>`, "warning")
      }
      const folder = resolve(command.cwd, asked.folder)
      // A copy that was moved back to the folder the original lives in is still another session: it is switched to.
      if (asked.kind !== "follow" && sameFolder(folder, command.cwd, process.platform)) {
        unsaid()
        return say(`la sesión ya trabaja en ${folderName(folder)}.`)
      }
      const problem = await moveSession({
        folder,
        kind: asked.kind,
        target: asked.target,
        onCopied: (from, copy) => saveMoves(recordMove(loadMoves(), { from, file: copy, folder })),
        warn: (message) => say(message, "warning"),
        current: command.sessionManager.getSessionFile?.(),
        isFolder: isDirectory,
        isFile,
        sessions: deps.sessions ?? piSessions({ cwd: command.cwd, sessionDir: command.sessionManager.getSessionDir?.() }),
        switchTo: (file) => command.switchSession(file),
        remove: (file) => rmSync(file, { force: true }),
      })
      // Moved, the session that comes says so itself (its folder is on the bar); what went wrong is said here.
      if (problem) {
        unsaid()
        say(problem, "error")
      } else followNotice = ""
    },
  }
}
