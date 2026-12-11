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
