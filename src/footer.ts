/**
 * The footer layout, ported from the Claude Code plugin unchanged.
 *
 * The engine is pure: it decides which controls fit in a given number of
 * terminal cells and which of them are drawn in their short form. OpenCode
 * hands the footer its own slot and width, so nothing here touches a host API.
 */

import { FOCUS_COLOR, focusColor, focusWord, type Focus } from "./focus"
import { NERD_COLORS, nerdText, type IconSet } from "./icons"
import { POWERSHELL } from "./powershell"

/** The narration states the play control draws. */
export type SpeechState = "idle" | "thinking" | "playing" | "paused"

/** One footer control group: its name, its full width and its short width. */
export interface FooterGroup {
  readonly name: string
  readonly width: number
  readonly compactWidth?: number
}

/** What `footerFit` decided: the groups drawn, and those drawn in their short form. */
export interface FooterFit {
  readonly shown: Set<string>
  readonly compact: Set<string>
}

/**
 * A footer group's rank when the width is short: 0 is always drawn; then 1
 * first, 2 next, and so on. The tools, the model, the voice and the close
 * control always stay; the networks go first.
 */
export const FOOTER_RANKS: Readonly<Record<string, number>> = {
  play: 0,
  copy: 0,
  paste: 0,
  texts: 0,
  image: 0,
  copied: 0,
  images: 0,
  polish: 0,
  send: 0,
  new: 0,
  sessions: 0,
  bar: 0,
  shot: 0,
  clear: 0,
  model: 0,
  effort: 0,
  voice: 0,
  compact: 0,
  exit: 0,
  divider: 0,
  agent: 1,
  focus: 1,
  settings: 1,
  config: 1,
  closeall: 1,
  reload: 2,
  history: 3,
  mic: 3,
  mics: 3,
  narrator: 4,
  socials: 0,
  place: 1,
  branch: 1,
}

/** The rank a name gets: every network badge is drawn last, as one group; a separator, its control's. */
function rankOf(name: string): number {
  if (name.startsWith(SEPARATOR)) return rankOf(name.slice(SEPARATOR.length))
  return name.startsWith("social:") ? 5 : (FOOTER_RANKS[name] ?? 9)
}

/** A separator's name: `sep:` and the control after it, which it goes with. */
const SEPARATOR = "sep:"

/**
 * The groups always drawn that give way, in this order, when even their short
 * forms do not fit, so the more button and the close control stay on screen.
 */
export const FOOTER_SHED: readonly string[] = ["voice", "compact", "shot", "clear", "image", "copied", "copy", "polish"]

/** The more button's width, drawn when something does not fit. */
export const MORE_WIDTH = 4

/** The right margin the footer keeps free. */
export const FOOTER_MARGIN = 4

/** The play control's glyph and color per speech state. */
export const PLAY_GLYPHS: Readonly<Record<SpeechState, { readonly glyph: string; readonly color: string }>> = {
  idle: { glyph: "⏵", color: "#51cf66" },
  thinking: { glyph: "⧗", color: "#748ffc" },
  playing: { glyph: "⏸︎", color: "#ffd43b" },
  paused: { glyph: "⏵", color: "#51cf66" },
}

/** The microphone's glyph and color per listening state. */
export const MIC_GLYPHS = {
  off: { glyph: "🎙️", color: "#adb5bd" },
  loading: { glyph: "🔵", color: "#748ffc" },
  on: { glyph: "🔴", color: "#ff6b6b" },
} as const

/** The effort beside the model, in its traffic-light color. */
export const EFFORT_TONES: Readonly<Record<string, string>> = {
  none: "#adb5bd",
  minimal: "#69db7c",
  low: "#69db7c",
  medium: "#a9e34b",
  high: "#ffd43b",
  xhigh: "#ffa94d",
  max: "#ff6b6b",
}

/** The most cells the folder takes after the exit: a longer one keeps its end, after a …. */
export const FOLDER_CELLS = 40

/**
 * The folder as the footer shows it: home as ~, with the system's own separator, and its end alone
 * after a … when it is longer than `most` cells.
 */
export function folderLabel(cwd: string, home: string, separator: "\\" | "/", most = FOLDER_CELLS): string {
  if (!cwd) return ""
  const plain = cwd.replace(/\\/g, "/")
  const homePlain = home.replace(/\\/g, "/").replace(/\/$/, "")
  const inHome =
    homePlain !== "" && (plain === homePlain || plain.toLowerCase().startsWith(`${homePlain.toLowerCase()}/`))
  const shown = (inHome ? `~${plain.slice(homePlain.length)}` : plain).replace(/\//g, separator)
  return shown.length > most ? `…${shown.slice(shown.length - most + 1)}` : shown
}

/**
 * What opens `folder` in the system's file manager, and the environment it runs with. On Windows it is
 * open_folder.ps1, which finds the folder's window, or opens one, and puts it in front: `start` only
 * flashes a window the folder already has. The folder goes in by the environment, never in a command.
 */
export function folderCommand(
  platform: string,
  folder: string,
  root: string,
): { argv: string[]; env: Record<string, string> } {
  if (platform === "win32") {
    return {
      argv: [
        POWERSHELL,
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        `${root.replace(/\\/g, "/")}/engine/open_folder.ps1`,
      ],
      env: { SPEEDY_FOLDER: folder.replace(/\//g, "\\") },
    }
  }
  return { argv: [platform === "darwin" ? "open" : "xdg-open", folder], env: {} }
}

/** How long a click on the folder, or on the branch, opens nothing after one that opened it. */
export const FOLDER_PAUSE_MS = 3000

/**
 * Whether a click on the folder opens it: not while the pause since the last one runs. Each opening
 * starts another window, and a dozen of them in a row slow the system down.
 */
export function opensFolder(lastMs: number, nowMs: number): boolean {
  return nowMs - lastMs >= FOLDER_PAUSE_MS
}

/** The colors of the folder and the branch after the exit: the status line's own. */
export const FOLDER_COLOR = "#5fd7ff"
/** A control's name above it: dark on yellow, as the explorer marks the row under the pointer. */
export const LABEL_TEXT = "#1a1a1a"
export const LABEL_FILL = "#ffd43b"
export const BRANCH_COLOR = "#d787ff"

/**
 * The version the footer shows: the moment of the last commit, in Buenos Aires (UTC-3, which has
 * no summer time), as `vyy.mmdd(hhmm)`. It changes with every push, and needs no file kept.
 */
export function versionLabel(epochSeconds: number): string {
  if (!Number.isFinite(epochSeconds) || epochSeconds <= 0) return ""
  const local = new Date((epochSeconds - 3 * 3600) * 1000)
  const two = (value: number) => String(value).padStart(2, "0")
  const day = `${two(local.getUTCFullYear() % 100)}.${two(local.getUTCMonth() + 1)}${two(local.getUTCDate())}`
  return `v${day}(${two(local.getUTCHours())}${two(local.getUTCMinutes())})`
}

/**
 * The newest of the commit moments git gave, in seconds; 0 when none is a number. OpenCode, Claude Code and
 * agy each show the newest commit of both clones (this one and Claude Code's), so the three show one version.
 */
export function newestCommit(stamps: readonly string[]): number {
  return Math.max(0, ...stamps.map((stamp) => Number(stamp.trim())).filter(Number.isFinite))
}

/** What `+` does with the name typed: a session with that title, one the host names, or none. */
export type NewSessionChoice =
  | { readonly kind: "named"; readonly title: string }
  | { readonly kind: "plain" }
  | { readonly kind: "none" }

/** Reads the answer to `+`'s dialog: closed starts nothing, empty leaves the name to the host. */
export function newSessionChoice(typed: string | undefined): NewSessionChoice {
  if (typed === undefined) return { kind: "none" }
  const title = typed.trim()
  return title ? { kind: "named", title } : { kind: "plain" }
}

/** The agents' control and menu: the color of who does the work. */
export const AGENT_COLOR = "#ffa94d"

/** The sessions' control and menu: the color of what was said before. */
export const SESSIONS_COLOR = "#63e6be"

/** The networks' control, in the color of their settings tab. */
export const SOCIALS_COLOR = "#f783ac"

/** A control that does nothing right now. */
export const DISABLED_COLOR = "#495057"

/** The cells a label takes on a terminal: an emoji two, a selector or joiner none, the rest one. */
export function cells(text: string): number {
  const points = [...text]
  return points.reduce((total, point, index) => {
    const code = point.codePointAt(0) ?? 0
    if (code === 0xfe0e || code === 0xfe0f || code === 0x200d) return total
    return total + (code >= 0x1f000 || points[index + 1] === "\ufe0f" ? 2 : 1)
  }, 0)
}

/** Cuts `text` to `width`, with an ellipsis, and pads it to it. */
export function fit(text: string, width: number): string {
  if (width <= 0) return ""
  return text.length > width ? `${text.slice(0, width - 1)}…` : text.padEnd(width)
}

/** The room the footer has: the width, less the mode label and the right margin. */
export function footerRoom(columns: number, modesWidth = 0): number {
  return columns - (modesWidth > 0 ? modesWidth + 3 : 0) - FOOTER_MARGIN
}

/**
 * The footer groups drawn in `room` cells: all of them, whole, when they fit.
 * If not, those ranked 0 and the more button, the model and then the voice in
 * their short form while that is still too wide, then the rest in rank order
 * until one does not fit: a lower rank never takes a higher one's place.
 */
export function footerFit(groups: readonly FooterGroup[], room: number): FooterFit {
  const rank = rankOf
  const compact = new Set<string>()
  if (groups.reduce((sum, group) => sum + group.width, 0) <= room) {
    return { shown: new Set(groups.map((group) => group.name)), compact }
  }

  // A separator goes with the control after it: in, shed and left out with it.
  const separatorOf = (name: string) => groups.find((one) => one.name === `${SEPARATOR}${name}`)
  const always = groups.filter((group) => rank(group.name) === 0)
  const shown = new Set(always.map((group) => group.name))
  let used = always.reduce((sum, group) => sum + group.width, MORE_WIDTH)

  for (const name of ["socials", "model", "voice"]) {
    const group = always.find((one) => one.name === name)
    if (used > room && group?.compactWidth !== undefined) {
      used -= group.width - group.compactWidth
      compact.add(name)
    }
  }

  for (const name of FOOTER_SHED) {
    const group = always.find((one) => one.name === name)
    if (used > room && group) {
      used -= compact.has(name) && group.compactWidth !== undefined ? group.compactWidth : group.width
      shown.delete(name)
      compact.delete(name)
      const separator = separatorOf(name)
      if (separator && shown.delete(separator.name)) used -= separator.width
    }
  }

  const rest = groups
    .filter((one) => !shown.has(one.name) && !one.name.startsWith(SEPARATOR))
    .sort((x, y) => rank(x.name) - rank(y.name))
  for (const group of rest) {
    const separator = separatorOf(group.name)
    const width = group.width + (separator?.width ?? 0)
    if (used + width > room) break
    shown.add(group.name)
    if (separator) shown.add(separator.name)
    used += width
  }

  return { shown, compact }
}

/** The groups the footer left out for want of room: the more panel draws them. */
export function hiddenGroups(groups: readonly FooterGroup[], result: FooterFit): FooterGroup[] {
  return groups.filter((group) => !result.shown.has(group.name) && !group.name.startsWith(SEPARATOR))
}

/** The microphone states the footer draws. */
export type ListeningState = "off" | "loading" | "on"

/** One control the footer draws: its label, its color, its short label and what it runs. */
export interface FooterControl extends FooterGroup {
  readonly text: string
  readonly color: string
  readonly compactText?: string
  /** What clicking it runs; absent on a control that is only decoration. */
  readonly id?: string
  /** Its label in the more menu, where it has room for its name. */
  readonly panel?: string
  /** Drawn bold, as the original draws the networks, the model and the effort. */
  readonly bold?: boolean
  /** What it does, shown above it while the pointer is on it (⚙ → Ver labels). */
  readonly tip?: string
  /** The text in pieces of their own colors (Foco light blue, on green, off red); `text` is then their whole. */
  readonly parts?: ReadonlyArray<{ readonly text: string; readonly color: string }>
}

/** One network drawn as a badge, like the original footer draws the linked ones. */
export interface FooterSocial {
  readonly id: string
  readonly badge: string
  readonly color: string
}

/** What the footer needs to decide what to draw. */
export interface FooterInput {
  readonly narrator: boolean
  readonly speech: SpeechState
  readonly listening: ListeningState
  readonly model?: string
  /** The variant in force, shown beside the model as the original shows effort. */
  readonly effort?: string
  readonly voice?: string
  /** The color of the language narrated in: the voice is drawn in it. */
  readonly voiceColor?: string
  /** The language's short code, as the original writes it (`ES`). */
  readonly language?: string
  /** True while the wand is working, so its glyph says so. */
  readonly polishing?: boolean
  /** Whether 📸 is waiting for a capture to be taken on the screen. */
  readonly shooting?: boolean
  /** The networks with a handle set, in the original's order. */
  readonly socials?: readonly FooterSocial[]
  /** The icons the controls are drawn with: emojis unless Nerd Fonts glyphs are asked for. */
  readonly icons?: IconSet
  /** The focus view as cli.json says it (verbosity low, medium or high); absent until it was read. */
  readonly focus?: Focus
  /** The folder drawn after the exit, home as ~; none draws nothing. */
  readonly folder?: string
  /** Its git branch, beside it. */
  readonly branch?: string
  /** Whether the explorer is open: a click on the folder closes it then. */
  readonly exploring?: boolean
}

/** The family of a model id, for the short footer label. */
export function modelFamily(model: string): string {
  const parts = model.split(/[-/]/)
  return parts.length > 1 ? (parts[1] as string) : model
}

/** 🧹's color, with Nerd Fonts glyphs and with emojis. */
export const CLOSE_ALL_COLOR = "#ffa94d"

/** What each control is called in the more menu. */
export const PANEL_LABELS: Readonly<Record<string, string>> = {
  copy: " 📋 Copiar Selección ",
  paste: " 📥 Pegar Del Portapapeles ",
  texts: " ▾ Historial De Textos ",
  image: " 🖼️ imagen ",
  copied: " ▾ Historial De Imágenes ",
  shot: " 📸 captura ",
  clear: " 🗑️ borrar ",
  compact: " 🗜️ Compactar Chat ",
  narrator: " 🔊 narrador ",
  play: " ⏵ Repetir Audio ",
  history: " 📎 Historial de Audios ",
  mic: " 🎙️ dictar ",
  mics: " ▾ micrófono ",
  polish: " 🖋️ Corregir Prompt ",
  send: " ⏎ Enviar prompt ",
  new: " + Nuevo Chat ",
  sessions: " ☰ Historial de Chats ",
  reload: " 🔄 Recargar Plugins ",
  settings: " ⚙️ configuración ",
  config: " 🔧 Configuración De OpenCode ",
  closeall: " 🧹 cerrar ventanas ",
  socials: " Redes Sociales ",
}

/** What each control does, as its name above it says it; the ones whose state changes what they do are named in `tipOf`. */
const TIPS: Readonly<Record<string, string>> = {
  socials: "redes sociales",
  copy: "Copiar Selección",
  paste: "Pegar Del Portapapeles",
  texts: "Historial De Textos",
  image: "pegar imagen",
  copied: "Historial De Imágenes",
  clear: "borrar el prompt",
  model: "modelo",
  effort: "esfuerzo",
  voice: "voz del narrador",
  agent: "agente",
  focus: "Modo Foco",
  compact: "Compactar Chat",
  history: "Historial de Audios",
  mics: "micrófono",
  send: "Enviar prompt",
  new: "Nuevo Chat",
  sessions: "Historial de Chats",
  reload: "Recargar Plugins",
  settings: "configuración",
  config: "configuración de OpenCode",
  closeall: "cerrar ventanas",
  exit: "salir",
  branch: "abrir repo",
}

/** The small words a label keeps in small letters, past its first word: articles, and what joins words. */
const LABEL_SMALL = new Set(["de", "del", "el", "la", "las", "los", "lo", "y", "o", "en", "con", "a", "al", "por", "para"])

/**
 * A label as they are all written: every word starting with a capital, but for the small words after the first
 * (`Historial de Textos`, `Borrar el Prompt`).
 */
export function labelCase(text: string): string {
  let isFirst = true
  return text.replace(/\p{L}+/gu, (word) => {
    const isSmall = !isFirst && LABEL_SMALL.has(word.toLowerCase())
    isFirst = false
    return isSmall ? word.toLowerCase() : (word[0] ?? "").toUpperCase() + word.slice(1)
  })
}

/** A control's name above it, by what it would do now. */
function tipOf(name: string, input: FooterInput): string | undefined {
  const tip = tipText(name, input)
  return tip === undefined ? undefined : labelCase(tip)
}

/** A control's name, as it is written before it is given its capitals. */
function tipText(name: string, input: FooterInput): string | undefined {
  if (name === "narrator") return input.narrator ? "apagar el narrador" : "encender el narrador"
  if (name === "play") return input.speech === "playing" ? "pausar" : "Repetir Audio"
  if (name === "mic") return input.listening === "off" ? "dictar" : "dejar de dictar"
  if (name === "place") return input.exploring ? "cerrar explorador" : "abrir explorador"
  if (name === "polish") return input.polishing ? "corrigiendo…" : "Corregir Prompt"
  // None while the capture is marked: the pointer stays on 📸 and its name would be taken in the capture.
  if (name === "shot") return input.shooting ? undefined : "captura de pantalla"
  return TIPS[name]
}

/** One control, sized from the label it draws. */
function control(id: string, name: string, text: string, color: string, compactText?: string): FooterControl {
  const panel = PANEL_LABELS[name]
  const full = { name, id, text, color, width: cells(text), panel: panel === undefined ? undefined : labelCase(panel) }
  return compactText === undefined
    ? full
    : { ...full, compactText, compactWidth: cells(compactText) }
}

/**
 * The footer controls, in the order the original draws them and with the same
 * glyphs: the linked networks, the tools, the model with its variant, the voice
 * with its language, compact, the narrator with play and the kept audios, the
 * microphone, the pen, send and new, reload, the settings and exit.
 */
export function footerControls(input: FooterInput): FooterControl[] {
  const play = PLAY_GLYPHS[input.speech]
  const mic = MIC_GLYPHS[input.listening]
  const controls: FooterControl[] = []

  // The networks are one control that opens their menu: a badge each took half the row.
  if ((input.socials?.length ?? 0) > 0) {
    controls.push({ ...control("socials", "socials", " Redes ▾ ", SOCIALS_COLOR), bold: true })
    controls.push({ name: "divider", text: "│", color: DISABLED_COLOR, width: cells("│") })
  }

  // A ▾ of its own sits right after its icon, as Windows Terminal draws + ▾: the icon gives up the cell after
  // it. With Nerd Fonts it is the thin chevron; without, the small triangle every font has.
  const dropArrow = input.icons === "nerd" ? "\ueab4 " : "▾ "
  // First of the tools, at the left of copy: the hourglass while a capture is waited for.
  controls.push(control("shot", "shot", input.shooting ? " ⏳ " : " 📸 ", "#adb5bd"))
  controls.push(control("copy", "copy", " 📋 ", "#adb5bd"))
  controls.push(control("paste", "paste", " 📥", "#adb5bd"))
  // Beside each paste, as beside the microphone: the last copies, to paste one of them.
  controls.push(control("texts", "texts", dropArrow, "#adb5bd"))
  controls.push(control("image", "image", " 🖼️", "#adb5bd"))
  controls.push(control("copied", "copied", dropArrow, "#adb5bd"))
  controls.push(control("clear", "clear", " 🗑️ ", "#adb5bd"))

  if (input.model) {
    controls.push({ name: "bar", text: "│", color: DISABLED_COLOR, width: cells("│") })
    const full = input.effort ? ` ${input.model} ` : ` ${input.model} ▾ `
    const short = ` ${modelFamily(input.model)} ▾ `
    controls.push({ ...control("model", "model", full, "#ffa94d", short), bold: true })
  }
  if (input.effort) {
    controls.push({
      ...control("effort", "effort", `· ${input.effort} ▾ `, EFFORT_TONES[input.effort] ?? "#adb5bd"),
      bold: true,
    })
  }

  const language = input.language ? ` · ${input.language}` : ""
  const voice = ` 🗣  ${input.voice ?? "Español"}${language} ▾`
  const voiceShort = input.language ? ` 🗣  ${input.language} ▾` : undefined
  controls.push(control("voice", "voice", voice, input.voiceColor ?? "#adb5bd", voiceShort))

  // The agent decides what runs without asking: the host tells no plugin which one is picked, so none is named.
  controls.push(control("agent", "agent", " Agente ▾ ", AGENT_COLOR))
  // The focus view right of the agent, as Claude Code's Foco is right of the mode: Foco light blue, the state in its color.
  if (input.focus !== undefined) {
    const word = focusWord(input.focus)
    controls.push({
      ...control("focus", "focus", ` Foco: ${word} ▾ `, FOCUS_COLOR),
      bold: true,
      panel: ` Foco: ${word} `,
      parts: [
        { text: " Foco: ", color: FOCUS_COLOR },
        { text: word, color: focusColor(input.focus) },
        { text: " ▾ ", color: FOCUS_COLOR },
      ],
    })
  }

  // A dim bar between the footer's parts, as the one before the model: each goes with the control after it.
  const separator = (next: string): FooterControl => ({ name: `${SEPARATOR}${next}`, text: "│", color: DISABLED_COLOR, width: cells("│") })
  controls.push(separator("narrator"))
  const narrator = input.narrator ? " 🔊 " : " 🔇 "
  controls.push(control("narrator", "narrator", narrator, input.narrator ? "#51cf66" : "#868e96"))
  controls.push(control("play", "play", ` ${play.glyph} `, play.color))
  // Lit whatever the narrator: off only keeps the replies from being read on their own.
  controls.push(control("history", "history", " 📎 ", "#ffd43b"))

  controls.push(control("mic", "mic", ` ${mic.glyph}`, mic.color))
  controls.push(control("mics", "mics", dropArrow, MIC_GLYPHS.off.color))
  controls.push(separator("polish"))
  controls.push(control("polish", "polish", input.polishing ? " ⏳ " : " 🖋️ ", "#da77f2"))
  // Send, the chats kept, /compact and a new chat, in that order.
  controls.push(control("send", "send", " ⏎ ", "#51cf66"))
  controls.push(control("sessions", "sessions", " ☰ ", SESSIONS_COLOR))
  controls.push(control("compact", "compact", " 🗜️ ", "#ff6b6b"))
  controls.push(control("new", "new", " + ", "#51cf66"))
  controls.push(separator("reload"))
  controls.push(control("reload", "reload", " 🔄 ", "#adb5bd"))
  controls.push(control("settings", "settings", " ⚙️ ", "#adb5bd"))
  // Beside speedy's ⚙️, OpenCode's own settings (/settings), as 🔧 opens /config in Claude Code and agy.
  controls.push(control("config", "config", " 🔧 ", "#adb5bd"))
  // 🧹 closes every popup and panel the mod has open but the explorer: right before ×, as in Claude Code.
  controls.push(control("closeall", "closeall", " 🧹 ", CLOSE_ALL_COLOR))
  // `×` is in every font, in one color and one cell: `✕` came from a fallback font.
  controls.push(control("exit", "exit", " × ", "#ff6b6b"))
  if (input.folder) {
    const text = ` ${input.folder}${input.branch ? "" : " "}`
    controls.push(separator("place"))
    // A click opens the explorer, and one on the branch the repository's page.
    controls.push({ name: "place", id: "place", text, color: FOLDER_COLOR, width: cells(text), panel: text, bold: true })
    if (input.branch) {
      const branch = ` ⎇ ${input.branch} `
      controls.push({ name: "branch", id: "branch", text: branch, color: BRANCH_COLOR, width: cells(branch), panel: branch })
    }
  }

  const named = controls.map((one) => {
    const tip = tipOf(one.name, input)
    return tip === undefined ? one : { ...one, tip }
  })
  return input.icons === "nerd" ? named.map(nerdControl) : named
}

/** A control drawn with Nerd Fonts glyphs: as wide as its glyphs make it, in the color a glyph can take. */
function nerdControl(control: FooterControl): FooterControl {
  return {
    ...control,
    text: nerdText(control.text),
    width: cells(nerdText(control.text)),
    ...(control.compactText === undefined
      ? {}
      : { compactText: nerdText(control.compactText), compactWidth: cells(nerdText(control.compactText)) }),
    ...(control.panel === undefined ? {} : { panel: nerdText(control.panel) }),
    color: NERD_COLORS[control.name] ?? control.color,
  }
}

/**
 * The controls the fit kept, in order, each carrying the text it is drawn with:
 * its short form when the fit chose it. The renderer uses this instead of
 * repeating the filter and compact logic, so what is drawn is what is tested.
 */
export function visibleControls(controls: readonly FooterControl[], result: FooterFit): FooterControl[] {
  return controls
    .filter((control) => result.shown.has(control.name))
    .map((control) =>
      result.compact.has(control.name) && control.compactText !== undefined
        ? { ...control, text: control.compactText }
        : control,
    )
}
