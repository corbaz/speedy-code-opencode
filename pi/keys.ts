/**
 * A key as the terminal sends it, read for a field of speedy's own (the explorer's): the plain form, the Kitty
 * protocol's (`CSI code ; modifiers u`), xterm's modifyOtherKeys (`CSI 27 ; modifiers ; code ~`) and a pasted
 * text between its brackets. Pi asks the terminal for the richer forms where it has them.
 */

export type Key =
  | { readonly kind: "confirm" | "cancel" | "erase" | "none" }
  | { readonly kind: "text"; readonly text: string }

const NONE: Key = { kind: "none" }
const ENTER = 13
const ESCAPE = 27
const ERASERS = [8, 127]
/** Shift, and the locks, change which letter a key writes; any other modifier makes it a command, not a text. */
const WRITES = 1 | 64 | 128

/** A key by its code and its modifiers (as sent: one more than their bits). */
function keyOf(code: number, modifiers: number, text?: string): Key {
  if (code === ENTER) return { kind: "confirm" }
  if (code === ESCAPE) return { kind: "cancel" }
  if (ERASERS.includes(code)) return { kind: "erase" }
  if (((modifiers - 1) & ~WRITES) !== 0) return NONE
  if (text) return { kind: "text", text }
  // Under 32 a control, from 57344 a key with no sign of its own (an arrow, F5).
  if (code < 32 || (code >= 57344 && code <= 63743)) return NONE
  return { kind: "text", text: String.fromCodePoint(code) }
}

const fromCodes = (codes: string | undefined): string | undefined =>
  codes
    ? codes
        .split(":")
        .filter((one) => one !== "")
        .map((one) => String.fromCodePoint(Number(one)))
        .join("")
    : undefined

/** What a chunk the terminal sent means to a field: Enter, Escape, the eraser, a text to write, or nothing. */
export function readKey(data: string): Key {
  if (data === "\r" || data === "\n") return { kind: "confirm" }
  if (data === "\x1b") return { kind: "cancel" }
  if (data === "\x7f" || data === "\b") return { kind: "erase" }
  const pasted = /^\x1b\[200~([\s\S]*?)\x1b\[201~$/.exec(data)
  if (pasted) return { kind: "text", text: (pasted[1] as string).replace(/[\r\n]+/g, " ").replace(/[\x00-\x1f\x7f]/g, "") }
  // Kitty: code[:shifted[:base]] ; modifiers[:event] ; text u. A key let go (event 3) writes nothing.
  const kitty = /^\x1b\[(\d+)(?::(\d*))?(?::\d*)?(?:;(\d*)(?::(\d+))?)?(?:;([\d:]*))?u$/.exec(data)
  if (kitty) {
    if (kitty[4] === "3") return NONE
    const modifiers = Number(kitty[3] || 1)
    const isShifted = ((modifiers - 1) & 1) !== 0
    return keyOf(Number(isShifted && kitty[2] ? kitty[2] : kitty[1]), modifiers, fromCodes(kitty[5]))
  }
  const other = /^\x1b\[27;(\d+);(\d+)~$/.exec(data)
  if (other) return keyOf(Number(other[2]), Number(other[1]))
  if (data.startsWith("\x1b")) return NONE
  const text = data.replace(/[\x00-\x1f\x7f]/g, "")
  return text ? { kind: "text", text } : NONE
}

/** Escape, in whichever form the terminal sends it (plain, Kitty's, modifyOtherKeys'); let go, it is not. */
export function isEscape(data: string): boolean {
  return readKey(data).kind === "cancel"
}

/**
 * A chunk the terminal sent, as the keys in it one by one: a pasted text whole between its brackets, each
 * escape sequence, each control, and each run of plain text. Keys pressed fast, or Enter right after a text,
 * come in one chunk.
 */
export function splitKeys(data: string): string[] {
  return data.match(/\x1b\[200~[\s\S]*?\x1b\[201~|\x1b\[[0-9;:<=>?]*[ -/]*[@-~]|\x1bO[@-~]|\x1b|[\x00-\x1f\x7f]|[^\x00-\x1f\x7f]+/g) ?? []
}
