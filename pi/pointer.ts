/**
 * The pointer as the terminal reports it (SGR mouse reports), read apart from Pi's own handling: a component of
 * Pi's hears of the pointer only while it is over it, and the bar has to know when it left, or was pressed
 * elsewhere, to take a control's name down and to close a menu.
 */

export interface Pointer {
  readonly kind: "press" | "release" | "move"
  /** Cells from the terminal's corner, the first one 0. */
  readonly x: number
  readonly y: number
}

// eslint-disable-next-line no-control-regex
const REPORT = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g

/** Every pointer report in a chunk of terminal input, in order; the wheel is left out. */
export function pointersOf(data: string): Pointer[] {
  const found: Pointer[] = []
  for (const [, code, column, line, end] of data.matchAll(REPORT)) {
    const button = Number(code)
    if (button & 64) continue
    const kind = button & 32 ? "move" : end === "M" ? "press" : "release"
    found.push({ kind, x: Number(column) - 1, y: Number(line) - 1 })
  }
  return found
}
