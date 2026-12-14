import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { DEFAULT_SETTINGS } from "../src/settings"
import { followMove, loadMoves, loadSettings, recordMove, saveMoves, saveSettings } from "../pi/store"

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

describe("the record of conversations that moved", () => {
  const entry = (from: string, file: string, folder: string) => ({ from, file, folder })
  const exists = () => true

  test("is empty where no file is or it is broken, and is kept whole, read back as saved", () => {
    const file = join(folder(), "deep", "moves.json")
    expect(loadMoves(file)).toEqual([])
    writeFileSync(join(folder(), "x"), "")
    saveMoves([entry("/s/a.jsonl", "/s/b.jsonl", "/w/b")], file)
    expect(loadMoves(file)).toEqual([entry("/s/a.jsonl", "/s/b.jsonl", "/w/b")])
    writeFileSync(file, "{ roto", "utf8")
    expect(loadMoves(file)).toEqual([])
  })

  test("keeps the newest 200, one per original", () => {
    let list: ReturnType<typeof loadMoves> = []
    for (let index = 0; index < 205; index += 1) list = recordMove(list, entry(`/s/${index}`, `/c/${index}`, "/w"))
    expect(list).toHaveLength(200)
    expect(list[0]?.from).toBe("/s/5")
    list = recordMove(list, entry("/s/204", "/c/again", "/w"))
    expect(list.filter((one) => one.from === "/s/204")).toEqual([entry("/s/204", "/c/again", "/w")])
  })

  test("a session with a record goes to its copy; a chain ends in the last copy; one with none stays", () => {
    const list = [entry("/s/a", "/s/b", "/w/b"), entry("/s/b", "/s/c", "/w/c")]
    expect(followMove(list, "/s/a", exists, exists)).toEqual({ file: "/s/c", folder: "/w/c" })
    expect(followMove(list, "/s/b", exists, exists)).toEqual({ file: "/s/c", folder: "/w/c" })
    expect(followMove(list, "/s/c", exists, exists)).toBeUndefined()
    expect(followMove(list, undefined, exists, exists)).toBeUndefined()
  })

  test("a copy or a folder that is gone is ignored; a loop does not hang", () => {
    const list = [entry("/s/a", "/s/b", "/w/b")]
    expect(followMove(list, "/s/a", () => false, exists)).toBeUndefined()
    expect(followMove(list, "/s/a", exists, () => false)).toBeUndefined()
    const loop = [entry("/s/a", "/s/b", "/w/b"), entry("/s/b", "/s/a", "/w/a")]
    expect(followMove(loop, "/s/a", exists, exists)).toBeUndefined()
  })
})

describe("the record's file when writing fails", () => {
  test("this process's own temporary file is not left behind", () => {
    const dir = folder()
    const file = join(dir, "moves.json")
    // A folder where the file goes: the rename fails after the temporary file was written.
    mkdirSync(file)
    expect(() => saveMoves([{ from: "/s/a", file: "/s/b", folder: "/w" }], file)).toThrow()
    expect(readdirSync(dir)).toEqual(["moves.json"])
  })
})

describe("the record's file written by two windows", () => {
  test("goes through a temporary file of this process's own, so another's is never overwritten", () => {
    const dir = folder()
    const file = join(dir, "moves.json")
    // Another window's temporary file, of the name every window used before.
    writeFileSync(`${file}.tmp`, "other window", "utf8")
    saveMoves([{ from: "/s/a", file: "/s/b", folder: "/w" }], file)
    expect(readFileSync(`${file}.tmp`, "utf8")).toBe("other window")
    expect(loadMoves(file)).toHaveLength(1)
    expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual(["moves.json.tmp"])
  })
})
