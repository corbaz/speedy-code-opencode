import { describe, expect, test } from "bun:test"

import { isEscape, readKey, splitKeys } from "../pi/keys"

describe("a key read for a field of speedy's own", () => {
  test("the plain forms: Enter, Escape, the eraser, a text", () => {
    expect(readKey("\r")).toEqual({ kind: "confirm" })
    expect(readKey("\x1b")).toEqual({ kind: "cancel" })
    expect(readKey("\x7f")).toEqual({ kind: "erase" })
    expect(readKey("\b")).toEqual({ kind: "erase" })
    expect(readKey("ñ")).toEqual({ kind: "text", text: "ñ" })
    expect(readKey("*.pdf")).toEqual({ kind: "text", text: "*.pdf" })
  })

  test("what is no text writes nothing: an arrow, a control, a function key", () => {
    expect(readKey("\x1b[A")).toEqual({ kind: "none" })
    expect(readKey("\x03")).toEqual({ kind: "none" })
    expect(readKey("\x1bOP")).toEqual({ kind: "none" })
    expect(readKey("\x1b[57350u")).toEqual({ kind: "none" })
  })

  test("the Kitty protocol's forms: the same keys by their codes, a letter with Shift, the text the terminal says", () => {
    expect(readKey("\x1b[13u")).toEqual({ kind: "confirm" })
    expect(readKey("\x1b[27u")).toEqual({ kind: "cancel" })
    expect(readKey("\x1b[127u")).toEqual({ kind: "erase" })
    expect(readKey("\x1b[97u")).toEqual({ kind: "text", text: "a" })
    expect(readKey("\x1b[97:65;2u")).toEqual({ kind: "text", text: "A" })
    expect(readKey("\x1b[97;1:1u")).toEqual({ kind: "text", text: "a" })
    expect(readKey("\x1b[241;1;241u")).toEqual({ kind: "text", text: "ñ" })
    // A key let go, and a key with Ctrl or Alt, write nothing.
    expect(readKey("\x1b[97;1:3u")).toEqual({ kind: "none" })
    expect(readKey("\x1b[97;5u")).toEqual({ kind: "none" })
    expect(readKey("\x1b[97;3u")).toEqual({ kind: "none" })
    // Caps Lock on is still a text.
    expect(readKey("\x1b[97:65;65u")).toEqual({ kind: "text", text: "a" })
  })

  test("xterm's modifyOtherKeys form, and a pasted text on one line", () => {
    expect(readKey("\x1b[27;2;65~")).toEqual({ kind: "text", text: "A" })
    expect(readKey("\x1b[27;5;97~")).toEqual({ kind: "none" })
    expect(readKey("\x1b[27;1;13~")).toEqual({ kind: "confirm" })
    expect(readKey("\x1b[200~C:\\Users\\ana\r\n\x1b[201~")).toEqual({ kind: "text", text: "C:\\Users\\ana " })
  })
})

describe("a chunk of the terminal's, key by key", () => {
  test("a text and the Enter after it are two keys; so are two escape sequences one after the other", () => {
    expect(splitKeys("*.pdf\r")).toEqual(["*.pdf", "\r"])
    expect(splitKeys("\x1b[97u\x1b[13u")).toEqual(["\x1b[97u", "\x1b[13u"])
    expect(splitKeys("a\x7f\x1b[A")).toEqual(["a", "\x7f", "\x1b[A"])
    expect(splitKeys("\x1b")).toEqual(["\x1b"])
    expect(splitKeys("")).toEqual([])
  })

  test("a pasted text stays whole, its line ends too", () => {
    expect(splitKeys("\x1b[200~uno\r\ndos\x1b[201~")).toEqual(["\x1b[200~uno\r\ndos\x1b[201~"])
  })

  test("Escape is known in each form a terminal sends it; let go, or another key, it is not", () => {
    expect(["\x1b", "\x1b[27u", "\x1b[27;1u", "\x1b[27;1:1u", "\x1b[27;1;27~"].map(isEscape)).toEqual([true, true, true, true, true])
    expect(["\x1b[27;1:3u", "\x1b[A", "a", "\x1b[<0;10;5M", "\x1b\x1b"].map(isEscape)).toEqual([false, false, false, false, false])
  })
})
