import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { DEFAULT_SETTINGS } from "../src/settings"
import { loadSettings, saveSettings } from "../pi/store"

const folders: string[] = []
const folder = () => {
  const made = mkdtempSync(join(tmpdir(), "speedy-pi-"))
  folders.push(made)
  return made
}
afterEach(() => {
  for (const one of folders.splice(0)) rmSync(one, { recursive: true, force: true })
})

describe("speedy's settings in Pi", () => {
  test("are the defaults where no file is, or one that is not JSON", () => {
    const file = join(folder(), "none", "settings.json")
    expect(loadSettings(file)).toEqual(DEFAULT_SETTINGS)
    const broken = join(folder(), "settings.json")
    writeFileSync(broken, "{ roto", "utf8")
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS)
  })

  test("are kept whole in a folder made for them, and read back as saved", () => {
    const file = join(folder(), "deep", "settings.json")
    saveSettings({ ...DEFAULT_SETTINGS, narrator: true, icons: "nerd" }, file)
    expect(JSON.parse(readFileSync(file, "utf8")).narrator).toBe(true)
    const read = loadSettings(file)
    expect(read.narrator).toBe(true)
    expect(read.icons).toBe("nerd")
    expect(read.picks.active).toBe("es")
  })

  test("a file with only some keys is filled in with the rest", () => {
    const file = join(folder(), "settings.json")
    writeFileSync(file, JSON.stringify({ labels: false }), "utf8")
    expect(loadSettings(file)).toEqual({ ...DEFAULT_SETTINGS, labels: false })
  })
})
