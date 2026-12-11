/**
 * What each part of speedy in Pi (the narrator, the dictation, the histories, the explorer) asks of the app
 * that holds them: Pi itself, the settings, the notices, the menus and the prompt.
 */

import type { SpeedySettings } from "../src/settings"
import type { PiApi, PiContext } from "./host"
import type { MenuSpec } from "./menu"

export interface Shell {
  readonly pi: PiApi
  readonly ctx: PiContext
  /** What runs the engine's scripts: the system, the plugin's folder and its Python. */
  readonly engine: { readonly platform: NodeJS.Platform; readonly root: string; readonly python: string }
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
  /** Keys to Pi, as typed. */
  readonly type: (keys: string) => void
  /** Puts a text into the prompt at its cursor, after `separator` when something is written before it. */
  readonly insert: (text: string, separator: " " | "\n") => void
}
