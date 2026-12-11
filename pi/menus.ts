/**
 * The menus of speedy's bar in Pi, each built from what it shows and what a click does: nothing here knows
 * Pi, so each is tested as it is. The frame that draws them is in menu.ts.
 */

import { EFFORT_TONES } from "../src/footer"
import { MUTED, TEXT, type MenuSpec, type Row } from "./menu"

const USED = "#51cf66"

/** A row of a list of choices: ● on the one in use, its name in its color, and `(en uso)` beside it. */
function choice(name: string, color: string, isUsed: boolean, pick: () => void): Row {
  return {
    spans: [
      { text: isUsed ? "● " : "○ ", color: isUsed ? USED : MUTED },
      { text: name, color, bold: true },
      { text: isUsed ? "  (en uso)" : "", color: TEXT },
    ],
    action: pick,
  }
}

/** Pi's thinking levels, from none to the most. */
export const EFFORT_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const

/** The effort beside the model: Pi's thinking levels, the one in use marked; a click sets it. */
export function effortMenu(input: { current: string; pick: (level: string) => void }): MenuSpec {
  return {
    key: "effort",
    title: "Esfuerzo",
    color: EFFORT_TONES[input.current] ?? "#adb5bd",
    build: () => [
      ...EFFORT_LEVELS.map((level) => choice(level, EFFORT_TONES[level === "off" ? "none" : level] ?? "#adb5bd", level === input.current, () => input.pick(level))),
      { spans: [{ text: "" }] },
      { spans: [{ text: "Pi lo ajusta a lo que el modelo admite; shift+tab también lo cambia.", color: MUTED }] },
    ],
  }
}
