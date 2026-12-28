import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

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
    writeFileSync(`${here.file}.front`, "4321")
    expect(here.isAway).toBe(false)
    here.tell(true)
    expect(readFileSync(`${here.file}.front`, "utf8")).toBe("")
    here.tell(false)
    expect(here.isAway).toBe(true)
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
    here.end()
  })
})
