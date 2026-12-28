/**
 * What each part of speedy in Pi (the narrator, the dictation, the histories, the explorer) asks of the app
 * that holds them: Pi itself, the settings, the notices, the menus and the prompt.
 */

import type { SpeedySettings } from "../src/settings"
import type { PiComponent, PiOverlayHandle, PiOverlayOptions } from "./host"
import type { MenuSpec } from "./menu"

export interface Shell {
  /** The session's folder. */
  readonly cwd: () => string
  /** Pi's prompt: its text read, set whole, or a text pasted at its cursor. Nothing happens between sessions. */
  readonly prompt: { text(): string; set(text: string): void; paste(text: string): void }
  /** A widget of its own above the prompt: its lines, or none to take it away. */
  readonly widget: (key: string, lines: string[] | undefined) => void
  /** What runs the engine's scripts: the system, the plugin's folder and its Python (another one once the setup made it). */
  readonly engine: { readonly platform: NodeJS.Platform; readonly root: string; python: string }
  readonly settings: () => SpeedySettings
  /** Keeps a change of the settings, and draws the bar again. */
  readonly update: (change: (draft: SpeedySettings) => void) => void
  readonly say: (message: string, kind?: "info" | "warning" | "error") => void
  /** Opens a menu over the bar; opened again, it closes. */
  readonly openMenu: (spec: MenuSpec) => void
  readonly closeMenu: () => void
  /** The key of the menu open now; empty with none. */
  readonly menuOpen: () => string
  /** Draws the bar and the menu open again: their rows are read anew. */
  readonly redraw: () => void
  /** The git branch of the session's folder; empty outside a repository. */
  readonly branch: () => string
  /** Whether the person is out of this session: in another terminal, or in another program. */
  readonly isAway: () => boolean
  /** What a popup sees of the terminal's window: whether the person is out of it; nothing once it is over. */
  readonly seen: (popup: object, isOut?: boolean) => void
  /** Keys to Pi, as typed. */
  readonly type: (keys: string) => void
  /** Puts a text into the prompt at its cursor, after `separator` when something is written before it. */
  readonly insert: (text: string, separator: " " | "\n") => void
  /**
   * The screen: its cells and its rows, the rows over speedy's own (the status line and the bar), how many of
   * those are over Pi's prompt too, and the cells at the right of the bar's own columns: the host's side rail,
   * where it draws one.
   */
  readonly room: () => { readonly columns: number; readonly rows: number; readonly over: number; readonly clear: number; readonly right: number }
  /** Lays a component over the screen until its handle hides it; nothing between sessions. */
  readonly layer: (component: PiComponent, options: PiOverlayOptions) => PiOverlayHandle | undefined
}
