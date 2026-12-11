/**
 * speedy's bar as Pi draws it: one line of a widget under the editor. Which controls it has, their order, their
 * colors and which give way in a narrow window are the footer's own (src/footer.ts), as in OpenCode; this file
 * turns them into a painted line and says which control each cell belongs to.
 */

import { cells, footerFit, footerRoom, hiddenGroups, labelCase, visibleControls, type FooterControl } from "../src/footer"
import { iconText, type IconSet } from "../src/icons"
import { tint } from "./paint"

/** What a click on ⋯ runs. */
export const MORE_ID = "more"

/** What a click on Modo ▾ runs, where the host has permission modes. */
export const MODE_ID = "mode"
/** Gentle's own picker of the session's permissions: the command Modo ▾ runs. */
export const MODE_COMMAND = "gentle:yolo"
const MODE_TEXT = " Modo ▾ "
const MODE_NAME = "modo de permisos"

/** The color a control takes for a moment after its click. */
export const FLASH_COLOR = "#51cf66"
/** What has no color of its own: ⋯, a menu without a state. */
export const PLAIN_COLOR = "#adb5bd"

/** What Pi calls differently from OpenCode: the names above the controls and in ⋯. */
const PI_NAMES: Readonly<Record<string, string>> = {
  // Pi's own selection is copied by Pi as it is made: 📋 takes the answer.
  copy: "copiar la última respuesta",
  config: "configuración de Pi",
  reload: "recargar Pi",
}
const PI_SIGNS: Readonly<Record<string, string>> = { copy: "📋", config: "🔧", reload: "🔄" }

/**
 * The signs Pi counts a different width for than the footer does (`cells`): each takes its emoji form, which
 * both count as two cells. Pi refuses a line wider than it was given, by its own count, so the two must agree.
 */
const EMOJI_FORM = /([\u{1f5e3}\u{1f5d1}\u23f3\u2630])(?!\ufe0f)/gu

/** `text` with every sign in the form Pi and the footer count alike. */
export function piText(text: string): string {
  return text.replace(EMOJI_FORM, "$1\ufe0f")
}

/**
 * Whether the host has permission modes to pick: where Gentle's picker is among its commands. Gentle Shell has
 * it, and so does a Pi that loads Gentle as a package; plain Pi has none.
 */
export function hasModes(commands: readonly { readonly name: string }[]): boolean {
  return commands.some((one) => one.name === MODE_COMMAND)
}

/** How long after a session starts the host is still asked for its modes: an extension may bring them late. */
export const MODES_SETTLE_MS = 5000

/**
 * Whether the host is asked (again) for its permission modes: while nothing is known (never asked, or the
 * asking failed), and, where it had none, for a while after the session started.
 */
export function asksModes(known: boolean | undefined, sinceStartMs: number): boolean {
  if (known === undefined) return true
  return !known && sinceStartMs <= MODES_SETTLE_MS
}

/**
 * The footer's controls as Pi has them: OpenCode's agent picker out (Pi has no agents to pick), Pi named where
 * OpenCode was, and every label in the signs Pi counts as the footer does. Where the host has permission modes
 * of its own (Gentle Shell), Modo ▾ stands where the agent was: right before Foco, as Claude Code's mode is.
 */
export function piControls(controls: readonly FooterControl[], icons: IconSet = "emoji", withModes = false): FooterControl[] {
  return controls
    .flatMap((one) => {
      if (one.name !== "agent") return [one]
      if (!withModes) return []
      // It keeps the agent's name: its rank among the controls that give way in a narrow window is the same.
      const tip = labelCase(MODE_NAME)
      return [{ ...one, id: MODE_ID, text: MODE_TEXT, width: cells(MODE_TEXT), tip, panel: ` ${tip} ` }]
    })
    .map((one) => {
      const name = PI_NAMES[one.name]
      if (name === undefined) return one
      const tip = labelCase(name)
      return { ...one, tip, panel: iconText(` ${PI_SIGNS[one.name]} ${tip} `, icons) }
    })
    .map((one) => {
      const text = piText(one.text)
      const compactText = one.compactText === undefined ? undefined : piText(one.compactText)
      return {
        ...one,
        text,
        width: cells(text),
        ...(compactText === undefined ? {} : { compactText, compactWidth: cells(compactText) }),
        ...(one.panel === undefined ? {} : { panel: piText(one.panel) }),
        ...(one.parts === undefined ? {} : { parts: one.parts.map((part) => ({ ...part, text: piText(part.text) })) }),
      }
    })
}

/** A control on the line: the cells it takes, from `from` up to `to`, not included. */
export interface BarHit {
  readonly from: number
  readonly to: number
  readonly control: FooterControl
}

/** The bar for a width: its painted line, where each control is, and what did not fit. */
export interface BarView {
  readonly line: string
  /** The cells left empty before the first control: the bar is centered. */
  readonly left: number
  readonly hits: readonly BarHit[]
  readonly hidden: readonly FooterControl[]
}

export interface BarOptions {
  readonly icons?: IconSet
  /** The control clicked a moment ago: drawn green and bold. */
  readonly flashed?: string
  /**
   * The terminal column of the line's first cell, counted from 0. Given, each control is sent to its own column
   * (as agy's bar is): a terminal that draws a sign wider or narrower than counted moves nothing after it.
   */
  readonly origin?: number
}

/** The escape that puts the cursor on a column of its row, the first one 0. */
const toColumn = (column: number): string => `\x1b[${column + 1}G`

/** The bar in `width` cells. */
export function barView(controls: readonly FooterControl[], width: number, options: BarOptions = {}): BarView {
  const result = footerFit(controls, footerRoom(width))
  const hidden = hiddenGroups(controls, result) as FooterControl[]
  const kept = visibleControls(controls, result)
  // The bar after the networks goes with them.
  const hasSocials = kept.some((one) => one.name === "socials")
  const shown = kept.filter((one) => one.name !== "divider" || hasSocials)
  if (hidden.length > 0) {
    const text = iconText(" ⋯ ", options.icons ?? "emoji")
    shown.push({ name: MORE_ID, id: MORE_ID, text, color: PLAIN_COLOR, width: cells(text), bold: true, tip: "Más" })
  }

  const total = shown.reduce((sum, one) => sum + cells(one.text), 0)
  const left = Math.max(0, Math.floor((width - total) / 2))
  const hits: BarHit[] = []
  let column = left
  let line = " ".repeat(left)
  for (const one of shown) {
    const size = cells(one.text)
    hits.push({ from: column, to: column + size, control: one })
    if (options.origin !== undefined) line += toColumn(options.origin + column)
    column += size
    const isFlashed = one.id !== undefined && one.id === options.flashed
    line +=
      one.parts && !isFlashed
        ? one.parts.map((part) => tint(part.text, part.color, one.bold)).join("")
        : tint(one.text, isFlashed ? FLASH_COLOR : one.color, one.bold || isFlashed)
  }
  // The cursor where the count says the line ends, whatever the terminal drew: what Pi draws beside it stays put.
  if (options.origin !== undefined) line += toColumn(options.origin + column)
  return { line, left, hits, hidden }
}

/** The control under cell `x` that a click runs; none on a divider, a label or an empty cell. */
export function hitAt(view: BarView, x: number): FooterControl | undefined {
  const found = view.hits.find((hit) => x >= hit.from && x < hit.to)?.control
  return found?.id === undefined ? undefined : found
}

/** The control under cell `x`, clickable or not: the one whose name shows while the pointer is on it. */
export function controlAt(view: BarView, x: number): BarHit | undefined {
  return view.hits.find((hit) => x >= hit.from && x < hit.to)
}
