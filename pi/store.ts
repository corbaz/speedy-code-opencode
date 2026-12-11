/**
 * Where speedy keeps what survives a restart in Pi: one JSON file, the same for `pi` and for Gentle Shell, which
 * is Pi with another home. OpenCode keeps the same value in its own store (src/settings.ts says what it holds).
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

import { settingsFromSaved, type SpeedySettings } from "../src/settings"

/**
 * The folder of speedy's data in Pi: its settings, and what it keeps (audios, images, captures). SPEEDY_PI_HOME
 * names another one: a run that must leave the real one untouched (a test in a real window).
 */
export const DATA_ROOT = process.env.SPEEDY_PI_HOME || join(homedir(), ".pi", "speedy-code")

export const SETTINGS_FILE = join(DATA_ROOT, "settings.json")

/** The settings as the file holds them, made whole; the defaults when there is none or it cannot be read. */
export function loadSettings(file = SETTINGS_FILE): SpeedySettings {
  try {
    return settingsFromSaved(JSON.parse(readFileSync(file, "utf8")))
  } catch {
    return settingsFromSaved(undefined)
  }
}

/** Writes the settings whole to a file beside theirs, then puts it in their place: a reader never sees half. */
export function saveSettings(settings: SpeedySettings, file = SETTINGS_FILE): void {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.tmp`
  writeFileSync(temporary, `${JSON.stringify(settings, null, 2)}\n`, "utf8")
  renameSync(temporary, file)
}

/**
 * Foco as it was last chosen in Pi: `on` folds the tools' output, `off` shows it whole. A file of its own: Pi
 * keeps no such choice across sessions, and the settings are of a shape OpenCode's port reads too.
 */
export const FOCUS_FILE = join(DATA_ROOT, "focus")

/** Off until a choice was made, as in Claude Code, and for a file that says nothing known. */
export function loadFocus(file = FOCUS_FILE): "on" | "off" {
  try {
    return readFileSync(file, "utf8").trim() === "on" ? "on" : "off"
  } catch {
    return "off"
  }
}

/** Written whole beside it, then put in its place, as the settings are: a reader never sees half. */
export function saveFocus(focus: "on" | "off", file = FOCUS_FILE): void {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.tmp`
  writeFileSync(temporary, `${focus}\n`, "utf8")
  renameSync(temporary, file)
}

/** How long after a session starts the tools' view is put back to the choice kept. */
export const FOCUS_HOLD_MS = 3000

/**
 * Whether the tools' view is to be put back to the choice kept: only in the first moments of a session
 * (`startedAt`, 0 once a choice was made in it), while something else shows. Other extensions set that view as
 * a session starts (Gentle Shell's folds it), after speedy or before it; later, ctrl+o is the user's own.
 */
export function isFocusHeld(startedAt: number, now: number, kept: "on" | "off", shown: "on" | "off"): boolean {
  return startedAt > 0 && now - startedAt < FOCUS_HOLD_MS && kept !== shown
}
