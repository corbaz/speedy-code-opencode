/**
 * A menu of speedy's in Pi: a frame in the menu's color with its title on it and ✕ to close it, a row per line,
 * as Claude Code's, OpenCode's and agy's menus are. This file lays the rows out, paints them, and says what a
 * cell does; the overlay that shows it and takes the keys is in app.ts (`openMenu`).
 */

import { cells } from "../src/footer"
import { iconText, type IconSet } from "../src/icons"
import { cut, tint } from "./paint"

/** The most cells a menu takes, unless it is `wide`. */
export const MENU_WIDTH = 100
/** The least a menu is drawn in, where the window has that much. */
const MENU_LEAST = 20
/** The least cells a frame with a title and ✕ takes: `╭─ t  ✕ ─╮`. */
const TITLED_LEAST = 11
export const CLOSE_COLOR = "#ff6b6b"
/** What fills the row ↑ ↓ marked. */
export const SELECTED_FILL = "#343a40"
export const MUTED = "#868e96"
export const TEXT = "#e9ecef"

/** A stretch of a row: its text, its color, and what a click on it alone does. */
export interface Span {
  readonly text: string
  readonly color?: string
  readonly bold?: boolean
  /** Its own background, over the row's. */
  readonly fill?: string
  readonly action?: () => void
}

/** A row: its stretches, and what a click anywhere else on it does. */
export interface Row {
  readonly spans: readonly Span[]
  readonly action?: () => void
}

export interface MenuSpec {
  readonly key: string
  readonly title: string
  readonly color: string
  /** The rows for an inner width, read anew each time the menu is drawn. */
  readonly build: (width: number) => Row[]
  /** As wide as the window, as the settings are. */
  readonly wide?: boolean
}

/** What a cell of the menu does. */
export type MenuHit =
  | { readonly kind: "row"; readonly index: number }
  | { readonly kind: "part"; readonly action: () => void }
  | { readonly kind: "close" }

export class MenuView {
  width = 0
  rows: Row[] = []
  selected: number | undefined
  private icons: IconSet = "emoji"

  constructor(readonly spec: MenuSpec) {}

  /** Builds the rows again for a window `columns` wide that leaves the menu `most` lines. */
  layOut(columns: number, most: number, icons: IconSet = "emoji"): void {
    this.icons = icons
    // Never wider than the window: Pi refuses a line longer than the room it gave.
    this.width = Math.max(1, Math.min(columns, Math.max(MENU_LEAST, this.spec.wide ? columns : MENU_WIDTH)))
    // Rows are built for the least width at least: narrower, they are cut as they are drawn.
    this.rows = this.spec.build(Math.max(MENU_LEAST, this.width) - 4).slice(0, Math.max(1, most - 2))
    if (this.selected !== undefined && this.rows[this.selected]?.action === undefined) this.selected = undefined
  }

  /** The menu's lines, each exactly `width` cells. */
  lines(): string[] {
    const frame = this.spec.color
    const inner = this.width - 2
    // A window too narrow for a frame's sides and a cell between them draws no menu.
    if (inner < 2) return []
    const title = ` ${cut(iconText(this.spec.title, this.icons), Math.max(1, inner - 8))} `
    // The title and ✕ need their cells: in less, the frame alone.
    const top =
      this.width < TITLED_LEAST
        ? tint(`╭${"─".repeat(inner)}╮`, frame)
        : tint(`╭─${title}${"─".repeat(Math.max(0, inner - 5 - cells(title)))} `, frame) + tint("✕", CLOSE_COLOR, true) + tint(" ─╮", frame)
    const body = this.rows.map((row, index) => {
      const fill = index === this.selected ? SELECTED_FILL : undefined
      let used = 0
      let painted = ""
      for (const span of row.spans) {
        const text = cut(iconText(span.text, this.icons), inner - 1 - used)
        if (!text) break
        painted += tint(text, span.color ?? TEXT, span.bold, span.fill ?? fill)
        used += cells(text)
      }
      const rest = " ".repeat(Math.max(0, inner - 1 - used))
      return tint("│", frame) + tint(" ", undefined, false, fill) + painted + tint(rest, undefined, false, fill) + tint("│", frame)
    })
    return [top, ...body, tint(`╰${"─".repeat(inner)}╯`, frame)]
  }

  /** What the cell at column `x` of line `y` does, both counted from the menu's corner; nothing on the rest. */
  hit(x: number, y: number): MenuHit | undefined {
    if (x < 0 || x >= this.width || y < 0 || y > this.rows.length + 1) return undefined
    if (y === 0) return x >= this.width - 5 && x <= this.width - 2 ? { kind: "close" } : undefined
    const row = this.rows[y - 1]
    if (!row || x < 2 || x >= this.width - 1) return undefined
    let column = 2
    for (const span of row.spans) {
      const size = cells(iconText(span.text, this.icons))
      if (span.action && x >= column && x < column + size) return { kind: "part", action: span.action }
      column += size
    }
    return row.action ? { kind: "row", index: y - 1 } : undefined
  }

  /** The row ↑ or ↓ marks: the next one that does something. */
  move(step: 1 | -1): void {
    const doing = this.rows.flatMap((row, index) => (row.action ? [index] : []))
    if (doing.length === 0) return
    const at = this.selected === undefined ? -1 : doing.indexOf(this.selected)
    if (at < 0) this.selected = step > 0 ? doing[0] : doing.at(-1)
    else this.selected = doing[(at + step + doing.length) % doing.length]
  }
}
