/**
 * The explorer in Pi: the tree of src/explorer.ts, drawn by pi/explorer-view.ts in a panel laid over the right
 * of the screen, from the top down to speedy's own rows. Pi has no side panel an extension may open beside the
 * conversation, so the panel stands over its right edge: over Gentle Shell's own rail where that is drawn, and
 * over the end of the conversation's lines where it is not. It takes no keys but its field's, once pressed.
 */

import { createExplorer, slashed, type ExplorerState, type FileToolKind } from "../src/explorer"
import { explorerIO } from "../src/explorer-io"
import { popupPaste } from "../src/viewer"
import { writeClipboard } from "../src/system"
import { aside } from "./aside"
import { pythonPath } from "./env"
import { ExplorerView, type PanelPointer } from "./explorer-view"
import type { PiComponent, PiMouseEvent, PiOverlayHandle } from "./host"
import { createKeys } from "./keys"
import { plainOf } from "./paint"
import type { Shell } from "./shell"
import type { Viewers } from "./viewer"

/** The panel's width where nothing says another: enough for a name and its depth, never over half the screen. */
export const PANEL_WIDTH = 42
/** The narrowest rail of the host's own the panel stands over, cell for cell, instead of beside it. */
const RAIL_LEAST = 30

/**
 * The cells the panel takes: the host's own rail at the right of the bar's columns where it has one wide
 * enough (the conversation stays whole), else its own width, never more than half the screen.
 */
export function panelWidth(columns: number, right: number): number {
  if (right >= RAIL_LEAST) return Math.min(right, Math.floor(columns / 2))
  return Math.max(14, Math.min(PANEL_WIDTH, Math.floor(columns / 2)))
}

/** How far up from speedy's rows Pi's prompt box is looked for: a prompt of many lines scrolls inside its box. */
const PROMPT_REACH = 24
const isRule = (line: string | undefined): boolean => line !== undefined && /^─{8}/.test(plainOf(line))

/**
 * The row Pi's prompt box starts at, read from the screen as it was last drawn: the box is two rules with the
 * prompt's lines between them, the last thing over speedy's rows (a list it offers hangs under its lower
 * rule). The panel ends over it, so nothing written in the prompt is under the panel. With no box found, the
 * rows over speedy's own are all there is to go by.
 */
export function promptTop(lines: readonly string[], over: number): number {
  const least = Math.max(0, over - PROMPT_REACH)
  let lower = over - 1
  while (lower >= least && !isRule(lines[lower])) lower--
  let upper = lower - 1
  while (upper >= least && !isRule(lines[upper])) upper--
  return lower >= least && upper >= least ? upper : over
}

export interface ExplorerPart {
  /** The folder's control in the bar: the panel opens on the session's folder, or closes. */
  toggle(): Promise<void>
  isOpen(): boolean
  /** The cells the panel takes at the screen's right; none while it is closed. */
  width(): number
  /** What is known of a file, in the explorer's dialog: the Info of a viewer's popup. */
  info(path: string): void
  /** A control of the bar was pressed: what 📋 took in the explorer is let go. */
  dropClip(): void
  /** The pointer is at a cell of the screen: off the panel, no row of it is under the pointer any more. */
  pointerAt(x: number, y: number): void
  /** Escape, with a row's menu open: it closes; whether there was one. */
  closeMenu(): boolean
  /** The session is going: the panel goes with its screen; `bind` brings it back in the next one. */
  unbind(): void
  bind(): void
  stop(): void
}

/**
 * The line 📍 copies: go to a folder and open the host there. The folder is taken as it is named: between
 * single quotes nothing in it (`$( )`, a backtick, a quote) is run by the shell it is pasted into. PowerShell
 * ends such a text at a typographic quote too (‘ ’ ‚ ‛), so each of those is doubled as `'` is.
 */
export function workInCommand(platform: NodeJS.Platform, path: string, hostCommand: string): string {
  if (platform === "win32") return `cd '${path.replace(/\//g, "\\").replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'; ${hostCommand}`
  return `cd '${path.replace(/'/g, "'\\''")}' && ${hostCommand}`
}

export function createExplorerPart(shell: Shell, viewers: Viewers, host: { name: string; command: string }): ExplorerPart {
  let state: ExplorerState | undefined
  let handle: PiOverlayHandle | undefined
  let isOpen = false
  let isStopped = false
  /** The screen and the room the panel was laid out for: another one, and it is laid out again. */
  let laid = ""
  let width = 0
  /** The rows the panel was last drawn with. */
  let drawn = 0
  let isChecking = false

  const explorer = createExplorer(
    explorerIO({
      root: shell.engine.root,
      python: pythonPath,
      view: (path, onShown, onViewing, onClosed, among, onInfo) => viewers.view(path, "view_file.ps1", "no pude abrir el archivo", { onShown, onViewing, onClosed, among, onInfo }),
      copyText: (text) => writeClipboard(text),
      draft: () => shell.prompt.text(),
      insert: async (text, separator) => shell.insert(text, separator),
      putApart: async (text) => shell.prompt.paste(popupPaste(text)),
      toast: (message, isError) => shell.say(message, isError ? "error" : "info"),
      tellPlace: () => viewers.tellPlace(),
    }),
    shell.engine.platform,
    (next) => {
      state = next
      shell.redraw()
    },
  )

  const failed = (message: string): void => shell.say(message, "error")

  /** 📍 on a folder. Pi works in the folder it was opened in, for the whole session: it says so, and how to go there. */
  const workIn = async (path: string): Promise<void> => {
    const command = workInCommand(shell.engine.platform, path, host.command)
    const isCopied = await writeClipboard(command)
    shell.say(`${host.name} trabaja en la carpeta donde se abrió. ${isCopied ? "Copié el comando para abrirlo ahí" : "Para abrirlo ahí"}: ${command}`)
  }

  const view = new ExplorerView({
    state: () => state ?? explorer.state(),
    icons: () => shell.settings().icons,
    labels: () => shell.settings().labels,
    platform: shell.engine.platform,
    pickDrive: (drive) => void explorer.pickDrive(drive),
    toggleFolder: (path) => void explorer.toggleFolder(path),
    pressFile: (path) => explorer.pressFile(path),
    tool: (kind: FileToolKind, path) => {
      // 📂 opens the file in the viewer, as a double click on its name does.
      if (kind === "open") explorer.pressFile(path)
      else if (kind === "copy") aside(explorer.copyFile(path), failed)
      else if (kind === "path") aside(explorer.copyPath(path), failed)
      else if (kind === "rename") aside(explorer.rename(path), failed)
      else if (kind === "info") aside(explorer.info(path), failed)
      else if (kind === "paste") aside(explorer.paste(path), failed)
      else if (kind === "mkdir") aside(explorer.newFolder(path), failed)
      else if (kind === "work") {
        explorer.dropClip()
        explorer.flash(`work:${path}`)
        aside(workIn(path), failed)
      } else aside(explorer.trash(path), failed)
    },
    collapse: () => explorer.collapse(),
    goTo: (path) => void explorer.goTo(path),
    submit: (text) => void explorer.submit(text),
    search: (text) => {
      explorer.flash("search:")
      aside(explorer.submit(text), failed)
    },
    flash: (key) => explorer.flash(key),
    pick: (path) => explorer.pick(path),
    clearFilter: () => explorer.clearFilter(),
    pauseFilter: () => explorer.pauseFilter(),
    openSystem: () => void explorer.openSystem(),
    close: () => close(),
    // The field takes the keys once pressed, and gives them back to the prompt.
    typing: (isOn) => {
      if (isOn) handle?.focus()
      else if (handle?.isFocused()) handle.unfocus()
    },
  })

  const toPanel = (event: PiMouseEvent): PanelPointer => ({ type: event.type, button: event.button, x: event.x, y: event.y, ctrl: event.ctrl, wheelDelta: event.wheelDelta })

  // The panel's keys, one by one: a pasted text that comes in pieces is held until it is whole.
  const keysOf = createKeys()
  const component: PiComponent = {
    render(cells) {
      // The screen changed its width, or the host's rail came or went: the panel is laid out again for it.
      if (laid !== layoutOf() && !isStopped) setTimeout(show, 0)
      // Another overlay took the keys from the field (a menu opened): the field has let them go.
      if (view.isTyping && handle && !handle.isFocused()) view.blur()
      drawn = height()
      // The prompt's box is read from the frame before this one: once this one is drawn, a box that grew or
      // shrank in it is seen, and the panel is drawn once more for it.
      if (!isChecking) {
        isChecking = true
        setTimeout(() => {
          isChecking = false
          if (handle && height() !== drawn) shell.redraw()
        }, 0)
      }
      return view.render(cells, drawn)
    },
    handleInput(data) {
      for (const key of keysOf(data)) view.key(key)
      shell.redraw()
    },
    handleMouse(event) {
      const isChanged = view.pointer(toPanel(event))
      // Every press on the panel is the panel's: none starts a selection of Pi's under it.
      return { handled: true, render: isChanged }
    },
    invalidate() {},
  }

  const layoutOf = (): string => {
    const room = shell.room()
    return `${room.columns}|${room.right}`
  }
  /** The panel's rows: over the host's rail, down to speedy's own; over the conversation, down to the prompt's box. */
  const height = (): number => {
    const room = shell.room()
    return Math.max(3, room.right >= RAIL_LEAST ? room.over : room.clear)
  }
  const hide = (): void => {
    view.hide()
    handle?.hide()
    handle = undefined
    width = 0
  }
  /** Lays the panel over the screen's right, from the top down to speedy's own rows. */
  const show = (): void => {
    if (!isOpen || isStopped) return
    hide()
    const room = shell.room()
    laid = layoutOf()
    width = panelWidth(room.columns, room.right)
    handle = shell.layer(component, { anchor: "top-right", width, margin: 0, nonCapturing: true })
    if (!handle) width = 0
    shell.redraw()
  }
  const close = (): void => {
    if (!isOpen) return
    // Closed, a filter's search ends with it.
    explorer.clearFilter()
    isOpen = false
    hide()
    shell.redraw()
  }

  return {
    async toggle() {
      if (isOpen) return close()
      explorer.clearFilter()
      await explorer.open(slashed(shell.cwd()))
      if (isStopped) return
      isOpen = true
      show()
    },
    isOpen: () => isOpen,
    width: () => (isOpen ? width : 0),
    info: (path) => aside(explorer.info(slashed(path), true), failed),
    dropClip: () => explorer.dropClip(),
    pointerAt(x, y) {
      const bounds = handle?.getBounds()
      if (!bounds) return
      const isOn = y >= bounds.row && y < bounds.row + bounds.height && x >= bounds.col && x < bounds.col + bounds.width
      if (!isOn && view.leave()) shell.redraw()
    },
    closeMenu() {
      // Off the screen there is no menu to close: Escape is Pi's.
      if (!handle) return false
      const had = view.closeMenu()
      if (had) shell.redraw()
      return had
    },
    unbind: hide,
    bind() {
      if (!isOpen) return
      // The folder the next session works in may be another: the tree is read for it.
      aside(explorer.open(slashed(shell.cwd())).then(show), failed)
    },
    stop() {
      isStopped = true
      explorer.clearFilter()
      hide()
    },
  }
}
