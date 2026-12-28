import { describe, expect, test } from "bun:test"
import { join } from "node:path"

import { clipboardDir, copiedMeta, copiedNumber, copiesCommand, copiesOf, copiesSaid, keptImage, lineCount, takeOutMark, textLine, thumbRows, virtualMarks, wakeText } from "../src/clipboard-history"
import { cells } from "../src/footer"

/** A history as clipboard.py writes it: two texts and two images, newest first. */
const HISTORY = JSON.stringify({
  next: 9,
  texts: [
    { id: 8, text: "git status\ngit log", at: "2026-12-04 10:31" },
    { id: 6, text: "Hola, ¿qué tal?", at: "2026-12-04 09:05" },
  ],
  images: [
    { id: 7, file: "images/7.png", at: "2026-12-04 10:20", width: 40, height: 20, hash: "a", thumb: { width: 2, height: 2, pixels: ["ff0000", "0000ff", "00ff00", "ffffff"] } },
    { id: 5, file: "images/5.png", at: "2026-12-04 08:00", width: 10, height: 10, hash: "b", thumb: { width: 3, height: 2, pixels: ["000000", "000000", "ffffff", "111111", "111111", "111111"] } },
  ],
})

test("the copies are one history for every project: their folder depends on the person alone", () => {
  const plain = (path: string) => path.replace(/\\/g, "/")
  expect(plain(clipboardDir("win32", "C:/Users/ana", "C:/Users/ana/AppData/Local"))).toBe("C:/Users/ana/AppData/Local/speedy-code/clipboard")
  expect(plain(clipboardDir("darwin", "/Users/ana"))).toBe("/Users/ana/Library/Application Support/speedy-code/clipboard")
})

describe("the clipboard's history", () => {
  test("lives where Claude Code's mod keeps it, on each system", () => {
    expect(clipboardDir("win32", "C:/Users/ana", "C:/Users/ana/AppData/Local")).toBe(join("C:/Users/ana/AppData/Local", "speedy-code", "clipboard"))
    expect(clipboardDir("win32", "C:/Users/ana")).toBe(join("C:/Users/ana", "AppData", "Local", "speedy-code", "clipboard"))
    expect(clipboardDir("darwin", "/Users/ana")).toBe(join("/Users/ana", "Library", "Application Support", "speedy-code", "clipboard"))
  })

  test("copiesOf reads clipboard.py's file, newest first, the images with their whole path", () => {
    const copies = copiesOf(HISTORY, "/data")
    expect(copies.texts.map((one) => one.id)).toEqual([8, 6])
    expect(copies.images.map((one) => one.path)).toEqual([join("/data", "images/7.png"), join("/data", "images/5.png")])
    expect(copiesOf("not json", "/data")).toEqual({ texts: [], images: [] })
    expect(copiesOf(JSON.stringify({ texts: [{ id: "x" }], images: [{ id: 1 }] }), "/data")).toEqual({ texts: [], images: [] })
  })

  test("textLine puts a text in one line, lineCount says how many it has", () => {
    expect(textLine("  uno\r\ndos\t\ttres  ", 40)).toBe("uno ⏎ dos tres")
    expect(textLine("una línea muy larga que no entra", 10)).toBe("una línea…")
    // A sign every terminal draws two cells wide is counted so, whatever it was written with: its row keeps its
    // columns. What takes no cell (joiners, zero-width spaces, skin tones) goes.
    expect(textLine("listo ✅ y 漢 ok", 40)).toBe("listo ✅️ y 漢️ ok")
    expect(textLine("a​b 👍🏽 c 🗑 d ✈︎ e", 40)).toBe("ab 👍️ c 🗑️ d ✈ e")
    expect(cells(textLine("✅✅✅✅✅✅", 7))).toBeLessThanOrEqual(7)
    expect(lineCount("git status\ngit log")).toBe(2)
  })

  test("a row's number has two digits, so they stand in one column; before the text, when and its lines", () => {
    expect([copiedNumber(0), copiedNumber(14)]).toEqual(["01", "15"])
    expect(copiedMeta("uno\ndos\ntres", "2026-12-04 16:24")).toBe("16:24 · 3 líneas")
    expect(copiedMeta("uno", "2026-12-04 16:24")).toBe("16:24")
  })

  test("thumbRows: two pixels a cell, the top one over the bottom one, a stretch for each pair of colors", () => {
    expect(thumbRows({ width: 2, height: 2, pixels: ["ff0000", "0000ff", "00ff00", "ffffff"] })).toEqual([
      [
        { cells: 1, top: "#ff0000", bottom: "#00ff00" },
        { cells: 1, top: "#0000ff", bottom: "#ffffff" },
      ],
    ])
    expect(thumbRows({ width: 3, height: 2, pixels: ["000000", "000000", "ffffff", "111111", "111111", "111111"] })).toEqual([
      [
        { cells: 2, top: "#000000", bottom: "#111111" },
        { cells: 1, top: "#ffffff", bottom: "#111111" },
      ],
    ])
  })

  test("▾ beside 🖼️ opens copies.ps1 on Windows and copies.py on macOS, on the history's folder", () => {
    const windows = copiesCommand("win32", "C:/plugin", "C:/py.exe", "C:/ps.exe", "C:/data/clipboard")
    expect(windows.argv[0]).toBe("C:/ps.exe")
    expect(windows.argv.at(-1)?.replace(/\\/g, "/")).toBe("C:/plugin/engine/copies.ps1")
    expect(windows.env.SPEEDY_COPIES).toBe("C:/data/clipboard")
    const mac = copiesCommand("darwin", "/plugin", "/py", "", "/data/clipboard")
    expect(mac.argv.map((arg) => arg.replace(/\\/g, "/"))).toEqual(["/py", "/plugin/engine/copies.py"])
    expect(mac.env.SPEEDY_COPIES).toBe("/data/clipboard")
    // Standing by: it waits, unseen, for its wake file.
    expect(copiesCommand("win32", "C:/plugin", "C:/py.exe", "C:/ps.exe", "C:/data/clipboard", "C:/tmp/a.wake").env.SPEEDY_STANDBY).toBe("C:/tmp/a.wake")
    expect(mac.env.SPEEDY_STANDBY).toBeUndefined()
  })

  test("a wake file says the ids already in the prompt and the popup's signature, a line each", () => {
    expect(wakeText([7, 5], "~/proyectos", "main")).toBe("checked 7,5\nplace ~/proyectos\nbranch main\n")
    expect(wakeText([], "", "")).toBe("checked \nplace \nbranch \n")
  })

  test("the popup of copies says it is up, the image picked, or that its history was cleared", () => {
    expect(copiesSaid("shown\r")).toEqual({ kind: "shown" })
    expect(copiesSaid("pick 12")).toEqual({ kind: "pick", id: 12 })
    expect(copiesSaid("clear")).toEqual({ kind: "clear" })
    expect(copiesSaid(".")).toBeUndefined()
    expect(copiesSaid("pick x")).toBeUndefined()
    // A card checked, the popup still up; a card's 🗑️.
    expect(copiesSaid("paste 7\r")).toEqual({ kind: "paste", id: 7 })
    expect(copiesSaid("delete 3")).toEqual({ kind: "delete", id: 3 })
    expect(copiesSaid("unpaste 5")).toEqual({ kind: "unpaste", id: 5 })
    // A card's ⓘ: that image's info, the popup still up.
    expect(copiesSaid("info 4\r")).toEqual({ kind: "info", id: 4 })
    expect(copiesSaid("info")).toBeUndefined()
  })

  /** A field as the prompt's: its text, the cursor, and marks; a backspace right after a virtual mark takes it whole. */
  function field(text: string, marks: Array<{ id: number; start: number; end: number; virtual: boolean }>) {
    const shape = {
      text,
      cursorOffset: text.length,
      marks,
      deleteCharBackward() {
        const at = shape.cursorOffset
        const whole = shape.marks.find((mark) => mark.virtual && mark.end === at)
        const from = whole ? whole.start : at - 1
        if (from < 0) return false
        shape.text = shape.text.slice(0, from) + shape.text.slice(at)
        const gone = at - from
        shape.marks = shape.marks
          .filter((mark) => mark !== whole && !(mark.start >= from && mark.end <= at))
          .map((mark) => (mark.start >= at ? { ...mark, start: mark.start - gone, end: mark.end - gone } : mark))
        shape.cursorOffset = from
        return true
      },
      extmarks: {
        get: (id: number) => shape.marks.find((mark) => mark.id === id) ?? null,
        getVirtual: () => shape.marks.filter((mark) => mark.virtual),
      },
    }
    return shape
  }

  test("the image the engine says it kept is the history's own: one image, one file, whoever shows it", () => {
    const folder = join("C:", "datos", "clipboard")
    const thumb = { width: 1, height: 2, pixels: ["000000", "ffffff"] }
    const json = JSON.stringify({ next: 9, texts: [], images: [{ id: 8, file: "images/8.png", at: "", width: 2, height: 2, thumb }, { id: 5, file: "images/5.png", at: "", width: 2, height: 2, thumb }] })
    const { images } = copiesOf(json, folder)
    expect(keptImage("kept 5\r\n", images)?.path).toBe(join(folder, "images/5.png"))
    expect(keptImage("kept 8", images)?.id).toBe(8)
    // None on the clipboard, one the history no longer holds, or anything else said: no image.
    expect(keptImage("none", images)).toBeUndefined()
    expect(keptImage("kept 7", images)).toBeUndefined()
    expect(keptImage("kept", images)).toBeUndefined()
    expect(keptImage("", images)).toBeUndefined()
  })
  test("takeOutMark takes one image out of the prompt and leaves the rest of it", () => {
    const prompt = field("Mirá [Image 1] y [Image 2] esto", [
      { id: 4, start: 5, end: 14, virtual: true },
      { id: 6, start: 17, end: 26, virtual: true },
    ])
    expect(virtualMarks(prompt)).toEqual(new Set([4, 6]))
    expect(takeOutMark(prompt, 4)).toBe(true)
    expect(prompt.text).toBe("Mirá  y [Image 2] esto")
    expect(virtualMarks(prompt)).toEqual(new Set([6]))
    // One no longer there: nothing else is touched.
    expect(takeOutMark(prompt, 4)).toBe(false)
    expect(prompt.text).toBe("Mirá  y [Image 2] esto")
    expect(virtualMarks(undefined)).toEqual(new Set())
  })
})
