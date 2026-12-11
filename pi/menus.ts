/**
 * The menus of speedy's bar in Pi, each built from what it shows and what a click does: nothing here knows
 * Pi, so each is tested as it is. The frame that draws them is in menu.ts.
 */

import { EFFORT_TONES, cells, labelCase, type SpeechState } from "../src/footer"
import { clipParts, type HistoryClip } from "../src/history"
import { LANGUAGES, type Picks } from "../src/settings"
import { micName, voiceTitle, type Voice } from "../src/voices"
import { MUTED, TEXT, type MenuSpec, type Row } from "./menu"
import { cut } from "./paint"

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

// ---- 🗣 The voices


const FEMALE = "#f783ac"
const MALE = "#74c0fc"
const GREEN = "#51cf66"
const YELLOW = "#ffd43b"
const BLACK = "#000000"
const PICKED_FILL = "#2b8a3e"
/** The voices a column of the menu lists before its pager turns. */
export const VOICES_PER_COLUMN = 8

export type Gender = "Female" | "Male"

export interface VoiceMenuInput {
  /** Every voice the engine offers; undefined while they are asked for. */
  readonly voices: readonly Voice[] | undefined
  readonly picks: Picks
  /** The language tab open, the gender listed and the page of its voices. */
  readonly tab: string
  readonly gender: Gender
  readonly page: number
  /** The voice whose sample sounds now; empty while none does. */
  readonly sampling: string
  readonly on: {
    tab(code: string): void
    gender(kind: Gender): void
    page(to: number): void
    sample(voice: Voice): void
    pick(voice: Voice): void
  }
}

const pad = (text: string, width: number): string => {
  const fitted = cells(text) > width ? cut(text, width) : text
  return fitted + " ".repeat(Math.max(0, width - cells(fitted)))
}

/**
 * 🗣: the language tabs (▶ on the one narrated in), ♀ and ♂ with how many voices each has, the pager, then the
 * tab's voices: ▶ says a voice's sample, its name picks it; the one in use is filled in green.
 */
export function voiceMenu(state: () => VoiceMenuInput): MenuSpec {
  const build = (width: number): Row[] => {
    const input = state()
    const rows: Row[] = []
    let spans: Row["spans"][number][] = []
    let used = 0
    for (const [code, name, , color] of LANGUAGES) {
      const label = ` ${name}${code === input.picks.active ? " ▶" : ""} `
      if (used + cells(label) > width && spans.length > 0) {
        rows.push({ spans })
        spans = []
        used = 0
      }
      const isOpen = code === input.tab
      spans.push({ text: label, color: isOpen ? BLACK : color, bold: true, fill: isOpen ? color : undefined, action: () => input.on.tab(code) })
      used += cells(label)
    }
    rows.push({ spans })
    if (input.voices === undefined) return [...rows, { spans: [{ text: "Cargando voces…", color: MUTED }] }]
    const mine = input.voices.filter((voice) => voice.lang === input.tab)
    const shown = mine.filter((voice) => voice.gender === input.gender)
    const columns = Math.max(1, Math.min(4, Math.floor(width / 30)))
    const perPage = columns * VOICES_PER_COLUMN
    const pages = Math.max(1, Math.ceil(shown.length / perPage))
    const page = Math.min(input.page, pages - 1)
    const switches: Row["spans"][number][] = []
    for (const [kind, sign, color] of [["Female", "♀︎ Mujeres", FEMALE], ["Male", "♂︎ Hombres", MALE]] as const) {
      const isOn = kind === input.gender
      const count = mine.filter((voice) => voice.gender === kind).length
      switches.push({ text: ` ${sign}  ${count} `, color: isOn ? BLACK : color, bold: true, fill: isOn ? color : undefined, action: () => input.on.gender(kind) })
      switches.push({ text: "  " })
    }
    if (pages > 1) {
      switches.push({ text: " ◀ ", color: "#adb5bd", bold: true, action: () => input.on.page((page - 1 + pages) % pages) })
      switches.push({ text: `${page + 1}/${pages}`, color: MUTED })
      switches.push({ text: " ▶ ", color: "#adb5bd", bold: true, action: () => input.on.page((page + 1) % pages) })
    }
    rows.push({ spans: switches }, { spans: [] })
    const picked = input.picks[input.tab] ?? ""
    const cell = Math.floor(width / columns)
    const chunk = shown.slice(page * perPage, (page + 1) * perPage)
    for (let first = 0; first < chunk.length; first += columns) {
      const line: Row["spans"][number][] = []
      for (const voice of chunk.slice(first, first + columns)) {
        const isSounding = input.sampling === voice.value
        const isPicked = voice.value === picked
        line.push({ text: isSounding ? " ⏸︎ " : " ▶ ", color: isSounding ? YELLOW : GREEN, bold: true, action: () => input.on.sample(voice) })
        const text = ` ${isPicked ? "●" : "♪"} ${voice.name}  ${voice.country}${voice.tag ? ` ${voice.tag}` : ""}`
        line.push({ text: pad(text, cell - 4), color: isPicked ? "#ffffff" : TEXT, bold: isPicked, fill: isPicked ? PICKED_FILL : undefined, action: () => input.on.pick(voice) })
        line.push({ text: " " })
      }
      rows.push({ spans: line })
    }
    if (chunk.length === 0) rows.push({ spans: [{ text: "No hay voces de este idioma.", color: MUTED }] })
    return rows
  }
  return {
    key: "voices",
    get title() {
      return voiceTitle(state().picks)
    },
    get color() {
      const active = state().picks.active
      return LANGUAGES.find(([code]) => code === active)?.[3] ?? "#adb5bd"
    },
    build,
  }
}

// ---- 📎 The narrations kept

const CLIPS_COLOR = YELLOW
const CLIP_IDLE = "#63e6be"
const STAMP_WIDTH = 18
/** The rows of 📎 that read what was copied: whole, or told in a few sentences. */
export type ReadRow = "clipboard" | "summary"

export interface HistoryMenuInput {
  readonly clips: readonly HistoryClip[]
  /** What sounds or is being made now: a read row, a narration's file, or nothing. */
  readonly source: string
  readonly speech: SpeechState
  readonly on: {
    read(row: ReadRow): void
    press(clip: HistoryClip): void
    clear(): void
  }
}

/**
 * 📎: the rows that read what was copied, then the narrations kept, newest first; 🗑 forgets them. The row that
 * sounds shows ⏸ in yellow, ⏵ once paused.
 */
export function historyMenu(state: () => HistoryMenuInput): MenuSpec {
  const build = (width: number): Row[] => {
    const input = state()
    const signOf = (source: string, idle: string): { text: string; color: string } => {
      if (input.source !== source || input.speech === "idle") return { text: idle, color: CLIP_IDLE }
      if (input.speech === "paused") return { text: "⏵", color: CLIP_IDLE }
      return { text: "⏸︎", color: CLIPS_COLOR }
    }
    const rows: Row[] = []
    for (const [row, idle, name] of [["clipboard", "▶", "leer portapapeles"], ["summary", "✦", "resumir portapapeles"]] as const) {
      const sign = signOf(row, idle)
      rows.push({ spans: [{ text: ` ${sign.text} `, color: sign.color, bold: true }, { text: ` ${name}`, color: CLIPS_COLOR, bold: true }], action: () => input.on.read(row) })
    }
    if (input.clips.length === 0) {
      rows.push({ spans: [{ text: "  Todavía no hay audios. Se guardan cada vez que se lee una respuesta o el portapapeles.", color: MUTED }] })
    }
    for (const clip of input.clips) {
      const sign = signOf(clip.path, "▶")
      const { description, stamp } = clipParts(clip)
      rows.push({
        spans: [{ text: ` ${sign.text} `, color: sign.color, bold: true }, { text: ` ${pad(description, Math.max(10, width - 5 - STAMP_WIDTH))} ${stamp}`, color: TEXT }],
        action: () => input.on.press(clip),
      })
    }
    rows.push({ spans: [] }, { spans: [{ text: " 🗑️ Borrar Historial ", color: "#ff6b6b", bold: true, action: () => input.on.clear() }] })
    return rows
  }
  return { key: "history", title: labelCase("📎 Historial de Audios"), color: CLIPS_COLOR, build }
}

// ---- ▾ The microphones

const MIC_COLOR = "#ff8787"

/** ▾ beside 🎙: the system's default, then each microphone connected; the one in use marked. */
export function micMenu(state: () => { mics: readonly string[] | undefined; mic: string; systemName: string; pick(name: string): void }): MenuSpec {
  return {
    key: "mic",
    title: "Micrófono",
    color: "#ff6b6b",
    build: () => {
      const input = state()
      if (input.mics === undefined) return [{ spans: [{ text: "Buscando micrófonos…", color: MUTED }] }]
      const chosen = input.mics.includes(input.mic) ? input.mic : ""
      return ["", ...input.mics].map((name): Row => {
        const isChosen = name === chosen
        const label = ` ${isChosen ? "●" : "○"} ${name ? micName(name) : `Predeterminado de ${input.systemName}`} `
        return { spans: [{ text: label, color: isChosen ? BLACK : MIC_COLOR, bold: isChosen, fill: isChosen ? MIC_COLOR : undefined }], action: () => input.pick(name) }
      })
    },
  }
}
