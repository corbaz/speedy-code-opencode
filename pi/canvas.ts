/**
 * A grid of cells drawn into, then written as lines for Pi: each line exactly as wide as the grid, so what is
 * laid over the screen (the explorer's panel) covers what is under it and nothing more.
 */

import { cells } from "../src/footer"
import { piText } from "./bar"
import { RESET, ansi } from "./paint"

export interface Style {
  readonly fg?: string
  readonly bg?: string
  readonly bold?: boolean
  readonly dim?: boolean
  readonly italic?: boolean
  readonly underline?: boolean
  /** Colors swapped: the cursor of a field. */
  readonly inverse?: boolean
}

interface Cell {
  /** What is drawn from this cell; empty for the second cell of a sign two cells wide. */
  text: string
  style: Style
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const codes = (style: Style): string =>
  `${style.bold ? "\x1b[1m" : ""}${style.dim ? "\x1b[2m" : ""}${style.italic ? "\x1b[3m" : ""}${style.underline ? "\x1b[4m" : ""}${style.inverse ? "\x1b[7m" : ""}${style.fg ? ansi(style.fg) : ""}${style.bg ? ansi(style.bg, true) : ""}`
const sameStyle = (one: Style, other: Style): boolean =>
  one.fg === other.fg && one.bg === other.bg && !one.bold === !other.bold && !one.dim === !other.dim && !one.italic === !other.italic && !one.underline === !other.underline && !one.inverse === !other.inverse

// eslint-disable-next-line no-control-regex
const CONTROLS = /[\x00-\x1f\x7f-\x9f]/g

export class Canvas {
  private readonly rows: Cell[][]

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.rows = Array.from({ length: height }, () => Array.from({ length: width }, (): Cell => ({ text: " ", style: {} })))
  }

  /**
   * Writes `text` from cell `x` of row `y`, over what was there, and says the cell after it. What falls off the
   * grid is left out; a sign two cells wide that would be cut in half is a blank.
   */
  put(x: number, y: number, text: string, style: Style = {}): number {
    const row = this.rows[y]
    let at = x
    // A name is drawn, never obeyed: what it holds of control bytes (an escape, a bell, a line end) is left out.
    for (const { segment } of graphemes.segment(piText(text).replace(CONTROLS, ""))) {
      const size = cells(segment)
      if (size === 0) {
        // A mark that joins the sign before it.
        const before = row?.[at - 1]
        if (before && before.text !== "") before.text += segment
        continue
      }
      if (row && at >= 0 && at + size <= this.width) {
        // A wide sign half covered is a blank where it is left.
        if (row[at]?.text === "" && at > 0) (row[at - 1] as Cell).text = " "
        const after = row[at + size]
        if (after?.text === "") after.text = " "
        row[at] = { text: segment, style }
        for (let extra = 1; extra < size; extra++) row[at + extra] = { text: "", style }
      } else if (row && at >= 0 && at < this.width) {
        row[at] = { text: " ", style }
      }
      at += size
    }
    return at
  }

  /** Row `y` as plain text, for a test to read. */
  text(y: number): string {
    return (this.rows[y] ?? []).map((cell) => cell.text).join("")
  }

  /** The style of cell `x` of row `y`. */
  styleAt(x: number, y: number): Style {
    return this.rows[y]?.[x]?.style ?? {}
  }

  /** The grid as lines for the terminal: each cell in its style, every line closed. */
  lines(): string[] {
    return this.rows.map((row) => {
      let line = ""
      let open: Style | undefined
      for (const cell of row) {
        if (cell.text === "") continue
        if (!open || !sameStyle(open, cell.style)) {
          line += `${open ? RESET : ""}${codes(cell.style)}`
          open = cell.style
        }
        line += cell.text
      }
      return `${line}${RESET}`
    })
  }
}
