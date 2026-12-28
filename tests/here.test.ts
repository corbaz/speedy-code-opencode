import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"

import { Here } from "../src/here"

const root = mkdtempSync(join(tmpdir(), "speedy-here-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe("whether the person is in this terminal", () => {
  test("the file says here from the start, away as the focus goes, here as it comes back", () => {
    const here = new Here(join(root, "one"))
    const said = () => readFileSync(here.file, "utf8")
    expect(said()).toBe("here")
    expect(here.isAway).toBe(false)
    here.tell(false)
    expect(said()).toBe("away")
    expect(here.isAway).toBe(true)
    here.tell(true)
    expect(said()).toBe("here")
    expect(here.isAway).toBe(false)
  })

  test("in a popup of this session's the person has not left; the terminal's focus says it is no longer in front", () => {
    const here = new Here(join(root, "two"))
    here.tell(false)
    writeFileSync(`${here.file}.front`, String(process.pid))
    expect(here.isAway).toBe(false)
    here.tell(true)
    expect(readFileSync(`${here.file}.front`, "utf8")).toBe("")
    here.tell(false)
    expect(here.isAway).toBe(true)
  })

  test("a popup that ended in front, its process left in the file, is no longer where the person is", () => {
    const here = new Here(join(root, "ended"))
    here.tell(false)
    writeFileSync(`${here.file}.front`, String(Bun.spawnSync([process.execPath, "--version"]).pid))
    expect(here.isAway).toBe(true)
  })

  test("a file that cannot be written for a moment gets what was said last; none is written once the session is over", async () => {
    const [here, over] = [new Here(join(root, "taken")), new Here(join(root, "over"))]
    const files = [here.file, over.file]
    for (const file of files) {
      rmSync(file)
      mkdirSync(file)
    }
    here.tell(false)
    over.tell(false)
    over.end()
    for (const file of files) rmSync(file, { recursive: true, force: true })
    for (let tries = 0; tries < 100 && !readdirSync(join(root, "taken")).includes(basename(here.file)); tries += 1) await Bun.sleep(10)
    expect(readFileSync(here.file, "utf8")).toBe("away")
    await Bun.sleep(150)
    expect(readdirSync(join(root, "over"))).toEqual([])
  })

  test("a terminal that tells nothing of its window: its popups do, while they are up", () => {
    const here = new Here(join(root, "unseen"))
    const [first, second] = [{}, {}]
    here.seen(first, true)
    here.seen(second, true)
    expect([here.isAway, readFileSync(here.file, "utf8")]).toEqual([true, "here"])
    // One of them over, the other still says so; what any of them sees last holds for all.
    here.seen(first)
    expect(here.isAway).toBe(true)
    here.seen(first, true)
    here.seen(second, false)
    expect(here.isAway).toBe(false)
    here.seen(second, true)
    here.seen(second)
    expect(here.isAway).toBe(false)
    // What was left of its words, read once it is over, holds no one out.
    here.seen(second, true)
    expect(here.isAway).toBe(false)
    here.end()
  })

  test("two sessions have a file each, and the one that ends takes its own along", () => {
    const folder = join(root, "three")
    const [first, second] = [new Here(folder), new Here(folder)]
    expect(first.file).not.toBe(second.file)
    first.end()
    expect(readdirSync(folder).map((name) => join(folder, name)).sort()).toEqual([second.file, `${second.file}.front`].sort())
    second.end()
    expect(readdirSync(folder)).toEqual([])
  })

  test("a folder that cannot be written leaves the person here, with nothing thrown", () => {
    const file = join(root, "a-file")
    writeFileSync(file, "")
    const here = new Here(file)
    expect(here.isAway).toBe(false)
    here.tell(false)
    expect(here.isAway).toBe(false)
    here.end()
  })
})
