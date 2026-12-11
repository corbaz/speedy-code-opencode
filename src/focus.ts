// The focus view, as Claude Code's /focus has it, on OpenCode's transcript verbosity (`session.verbosity` in
// cli.json): low shows the prompt, a summary and the answer (Foco on), high every tool call and thought (Foco off),
// medium groups them in between. OpenCode's own command cycles it, low, medium, high, and writes cli.json.
import { join } from "node:path"

export type Verbosity = "low" | "medium" | "high"
export type Focus = "on" | "off" | "medium"

/** The order OpenCode's `session.verbosity.cycle` goes through them. */
export const VERBOSITIES: readonly Verbosity[] = ["low", "medium", "high"]

/** The level each choice of the menu asks for. */
export const FOCUS_TARGET: Readonly<Record<"on" | "off", Verbosity>> = { on: "low", off: "high" }

/**
 * The focus view's menu, as Claude Code's lists it: the id, the name, and what it shows. Off first: the default,
 * so every step is seen while the agent works.
 */
export const FOCUS_STATES: ReadonlyArray<readonly ["off" | "on", string, string]> = [
  ["off", "Foco desactivado", "Ves todo mientras trabaja: cada paso, cada herramienta y su resultado (verbosity high)."],
  ["on", "Foco activado", "Solo ves tu prompt, un resumen y la respuesta final: los pasos quedan plegados (verbosity low)."],
]

export const FOCUS_COLOR = "#74c0fc"
/** On green, off red, medio yellow: the word after Foco, and the menu's titles. */
export const FOCUS_ON_COLOR = "#51cf66"
export const FOCUS_OFF_COLOR = "#ff6b6b"
export const FOCUS_MEDIUM_COLOR = "#ffd43b"

/** `session.verbosity` as cli.json holds it; OpenCode's own default, low, when it holds none or one it does not know. */
export function verbosityOf(json: string): Verbosity {
  try {
    const said = (JSON.parse(json) as { session?: { verbosity?: unknown } }).session?.verbosity
    return VERBOSITIES.includes(said as Verbosity) ? (said as Verbosity) : "low"
  } catch {
    return "low"
  }
}

export function focusOf(verbosity: Verbosity): Focus {
  return verbosity === "low" ? "on" : verbosity === "high" ? "off" : "medium"
}

/** The word the footer shows after Foco. */
export function focusWord(focus: Focus): string {
  return focus === "medium" ? "medio" : focus
}

export function focusColor(focus: Focus): string {
  return focus === "on" ? FOCUS_ON_COLOR : focus === "off" ? FOCUS_OFF_COLOR : FOCUS_MEDIUM_COLOR
}

/** How many runs of the verbosity cycle take `from` to `to`. */
export function cyclesTo(from: Verbosity, to: Verbosity): number {
  return (VERBOSITIES.indexOf(to) - VERBOSITIES.indexOf(from) + VERBOSITIES.length) % VERBOSITIES.length
}

/** OpenCode's cli.json: under XDG_CONFIG_HOME when it is set, else ~/.config/opencode. */
export function cliConfigPath(env: Readonly<Record<string, string | undefined>>, home: string): string {
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "opencode", "cli.json")
}
