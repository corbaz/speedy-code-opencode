/**
 * The status line in Pi: the line OpenCode's port draws over its controls (src/statusline.ts), drawn over
 * speedy's bar from what Pi knows of the session, and from what OpenCode Go tells of its plan's windows.
 * Pi's own footer stays where it is, under both.
 */

import { existsSync, readFileSync, realpathSync } from "node:fs"
import { dirname, join } from "node:path"

import { cells } from "../src/footer"
import type { Run, StatusLimit } from "../src/statusline"
import { BOLD, RESET, ansi } from "./paint"

/** Where a click on Pi's version goes: the notes of that version. */
export const PI_NOTES = "https://github.com/earendil-works/pi/releases/tag/v"
/** Where a click on Gentle Shell's version goes. */
export const GENTLE_NOTES = "https://github.com/Gentleman-Programming/gentle-shell/releases/tag/v"

/** What an assistant's message cost, as the session keeps it. */
export interface Usage {
  readonly input?: number
  readonly output?: number
  readonly cacheRead?: number
  readonly cacheWrite?: number
}

interface EntryShape {
  readonly timestamp?: string
  readonly message?: { readonly role?: string; readonly usage?: Usage }
}

/** What a message cost: an assistant's says it; any other, or none, says nothing. */
export function usageOf(message: unknown): Usage | undefined {
  const shape = message as EntryShape["message"]
  return shape?.role === "assistant" && shape.usage ? shape.usage : undefined
}

/** The usage of the last answer of a session's entries; none before the first answer. */
export function lastUsage(entries: readonly unknown[]): Usage | undefined {
  for (let index = entries.length - 1; index >= 0; index--) {
    const usage = usageOf((entries[index] as EntryShape | undefined)?.message)
    if (usage) return usage
  }
  return undefined
}

/** When a session's first entry was written, in milliseconds; none for a session with nothing in it. */
export function startedAt(entries: readonly unknown[]): number | undefined {
  const stamp = (entries[0] as EntryShape | undefined)?.timestamp
  const at = stamp ? Date.parse(stamp) : Number.NaN
  return Number.isFinite(at) ? at : undefined
}

/** A path with its links followed; as it is where it cannot be. */
function whereItLeads(path: string, real: (path: string) => string): string {
  try {
    return real(path)
  } catch {
    return path
  }
}

/**
 * Pi's version, read from the package the running program is in: the folders above its script are looked in
 * for Pi's own package.json. The script may be a link to it (macOS: ~/.bun/bin/pi), so it is looked for where
 * the link leads. Empty where it is not found (the line then opens without it).
 */
export function piVersion(
  script: string | undefined = process.argv[1],
  read: (path: string) => string | undefined = readIfThere,
  real: (path: string) => string = realpathSync,
): string {
  let folder = script ? dirname(whereItLeads(script, real)) : ""
  for (let up = 0; folder && up < 8; up++) {
    const found = read(join(folder, "package.json"))
    if (found) {
      try {
        const info = JSON.parse(found) as { name?: string; version?: string }
        if (info.name === "@earendil-works/pi-coding-agent" && info.version) return info.version
      } catch {
        // Not a package's file: the search goes on above.
      }
    }
    const above = dirname(folder)
    if (above === folder) break
    folder = above
  }
  return ""
}

function readIfThere(path: string): string | undefined {
  try {
    return existsSync(path) ? readFileSync(path, "utf8") : undefined
  } catch {
    return undefined
  }
}

/** A folder's name as two spellings of it compare: one kind of slash, none at its end, one case. */
const folderKey = (path: string): string => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()

/**
 * Gentle Shell's version. It starts Pi as a program of its own, so the script that runs is Pi's and says
 * nothing of it: the version is the one Gentle Shell wrote down when it set its home up, in `config.json`
 * beside that home (`provisioned[<home>].gentlePi`). Empty where it is not told.
 */
export function gentleVersion(agentHome: string | undefined = process.env.GENTLE_PI_AGENT_HOME, read: (path: string) => string | undefined = readIfThere): string {
  if (!agentHome) return ""
  try {
    // The folder over the home, cut by hand: the home is spelled with the slashes of the machine it was set
    // up on, which a path cut the way of the machine that runs this may not take apart.
    const beside = agentHome.replace(/[\\/]+$/, "").replace(/[^\\/]*$/, "")
    const config = JSON.parse(read(`${beside}config.json`) ?? "") as { provisioned?: Record<string, { gentlePi?: unknown }> }
    const home = Object.entries(config.provisioned ?? {}).find(([folder]) => folderKey(folder) === folderKey(agentHome))
    const version = home?.[1]?.gentlePi
    return typeof version === "string" ? version : ""
  } catch {
    // No file, or not Gentle Shell's: the line opens without a version.
    return ""
  }
}

/** Gentle Shell as the status line names it. */
export const GENTLE_SHELL = "gentle-shell"

/** The program the line opens with: its name before the version, the version, and where its notes are. */
export interface HostLine {
  readonly name: string
  readonly version: string
  readonly notes: string
}

/** Gentle Shell tells its Pi where its home is: there the line is Gentle Shell's; in plain Pi, Pi's. */
export function hostLine(
  env: Record<string, string | undefined> = process.env,
  ofPi: () => string = piVersion,
  ofGentle: (agentHome: string) => string = gentleVersion,
): HostLine {
  const gentleHome = env.GENTLE_PI_AGENT_HOME
  return gentleHome ? { name: GENTLE_SHELL, version: ofGentle(gentleHome), notes: GENTLE_NOTES } : { name: "pi", version: ofPi(), notes: PI_NOTES }
}

/** The provider whose plan has windows: OpenCode Go, as Pi names it. */
export const GO_PROVIDER = "opencode-go"
/** Where OpenCode Go tells how much of its plan is used: what OpenCode itself asks. */
export const GO_USAGE = "https://opencode.ai/zen/go/v1/usage"
/** How long the answer is waited for. */
const GO_USAGE_MOST_MS = 15000

/** The plan's windows, as the status line takes them. */
export interface Limits {
  readonly five_hour?: StatusLimit
  readonly seven_day?: StatusLimit
  readonly monthly?: StatusLimit
}

/** OpenCode Go's answer as the line's windows: its rolling window is the 5-hour one. An answer of another shape has none. */
export function goLimits(answer: unknown): Limits {
  const usage = (answer as { usage?: Record<string, { percent?: unknown; resetsAt?: unknown } | null | undefined> } | null | undefined)?.usage
  const window = (name: string): StatusLimit | undefined => {
    const one = usage && typeof usage === "object" ? usage[name] : undefined
    if (!one || typeof one.percent !== "number") return undefined
    const at = typeof one.resetsAt === "number" ? one.resetsAt : typeof one.resetsAt === "string" ? Date.parse(one.resetsAt) : Number.NaN
    return { percent: one.percent, resetsAt: Number.isFinite(at) ? at : undefined }
  }
  return { five_hour: window("rolling"), seven_day: window("weekly"), monthly: window("monthly") }
}

/**
 * The plan's windows, asked of OpenCode Go with the key the provider is used with: the key goes to that
 * address alone. None when it is refused, does not answer in time or answers something else.
 */
export async function askGoLimits(key: string, ask: (url: string, init?: RequestInit) => Promise<Response> = fetch): Promise<Limits | undefined> {
  try {
    const response = await ask(GO_USAGE, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(GO_USAGE_MOST_MS) })
    return response.ok ? goLimits(await response.json()) : undefined
  } catch {
    return undefined
  }
}

/** A stretch of the line that a click opens: its cells, and where it goes. */
export interface StatusLink {
  readonly from: number
  readonly to: number
  readonly url: string
}

export interface StatusView {
  readonly line: string
  /** The cells left of the line, which is centered. */
  readonly left: number
  readonly links: readonly StatusLink[]
}

/**
 * The runs painted on one line, centered in `width` cells with blanks: no jump to a column, which would move
 * what Pi lays over the line (the name of the control under the pointer).
 */
export function statusView(runs: readonly Run[], width: number): StatusView {
  const size = runs.reduce((sum, run) => sum + cells(run.text), 0)
  const left = Math.max(0, Math.floor((width - size) / 2))
  const links: StatusLink[] = []
  let column = left
  let line = " ".repeat(left)
  for (const run of runs) {
    const span = cells(run.text)
    if (column + span > width) break
    if (run.link) links.push({ from: column, to: column + span, url: run.link })
    line += `${run.bold ? BOLD : ""}${ansi(run.color)}${run.text}${RESET}`
    column += span
  }
  return { line, left, links }
}

/** The link under column `x` of the line; none on the rest. */
export function linkAt(view: StatusView, x: number): string | undefined {
  return view.links.find((link) => x >= link.from && x < link.to)?.url
}
