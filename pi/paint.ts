/**
 * Colors as Pi's renderer takes them: a line is a string with ANSI escapes in it. Pi resets the style at the end
 * of every line, so each stretch carries its own.
 */

import { cells } from "../src/footer"

export const RESET = "\x1b[0m"
export const BOLD = "\x1b[1m"

/** The escape that sets `#rrggbb` as the text's color, or as its background. */
export function ansi(color: string, isFill = false): string {
  const found = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
  if (!found) return ""
  const [red, green, blue] = found.slice(1).map((pair) => Number.parseInt(pair, 16))
  return `\x1b[${isFill ? 48 : 38};2;${red};${green};${blue}m`
}

/** `text` in `color`, bold and over `fill` when asked; the style ends with it. */
export function tint(text: string, color?: string, isBold = false, fill?: string): string {
  if (!text) return ""
  return `${fill ? ansi(fill, true) : ""}${isBold ? BOLD : ""}${color ? ansi(color) : ""}${text}${RESET}`
}

/** A painted line as its text alone. */
export function plainOf(line: string): string {
  // eslint-disable-next-line no-control-regex
  return line.replace(/\x1b\[[0-9;]*[mG]/g, "")
}

/** `text` cut to `width` cells, a … for what it lost. */
export function cut(text: string, width: number): string {
  if (width <= 0) return ""
  if (cells(text) <= width) return text
  let kept = ""
  for (const point of text) {
    if (cells(kept + point) > width - 1) break
    kept += point
  }
  return `${kept}…`
}
