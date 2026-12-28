/**
 * The menus of speedy's bar in Pi, each built from what it shows and what a click does: nothing here knows
 * Pi, so each is tested as it is. The frame that draws them is in menu.ts.
 */

import { FOCUS_COLOR, FOCUS_OFF_COLOR, FOCUS_ON_COLOR } from "../src/focus"
import { EFFORT_TONES, cells, labelCase, type SpeechState } from "../src/footer"
import { copiedMeta, copiedNumber, textLine, thumbRows, type CopiedImage, type CopiedText } from "../src/clipboard-history"
import { commitKey, commitParts, NO_COMMITS, NOT_A_REPOSITORY, NOT_READ, type Commit, type CommitList } from "../src/commits"
import { clipParts, type HistoryClip } from "../src/history"
import { LANGUAGES, type Picks } from "../src/settings"
import { micName, voiceTitle, type Voice } from "../src/voices"
import { FLASH_COLOR, PLAIN_COLOR } from "./bar"
import { MUTED, TEXT, type MenuSpec, type Row } from "./menu"
import { cut } from "./paint"

const USED = FLASH_COLOR
/** The tone of one of Pi's thinking levels: the footer names `none` what Pi names `off`. */
const effortTone = (level: string): string => EFFORT_TONES[level === "off" ? "none" : level] ?? PLAIN_COLOR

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
    color: effortTone(input.current),
    build: () => [
      ...EFFORT_LEVELS.map((level) => choice(level, effortTone(level), level === input.current, () => input.pick(level))),
      { spans: [{ text: "" }] },
      { spans: [{ text: "Pi lo ajusta a lo que el modelo admite; shift+tab también lo cambia.", color: MUTED }] },
    ],
  }
}

// ---- 📍: a folder to work in

const NEW_CHAT_COLOR = "#51cf66"
const KEEP_COLOR = "#74c0fc"

/** A folder's last part: what the menu is named after. */
const lastPart = (folder: string): string => folder.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || folder

/**
 * 📍 on a folder of the explorer: the window's work goes there, in a new chat or with this conversation, as
 * OpenCode's menu offers. Pi keeps a session in the folder it was made in, so this one goes on there in a copy.
 */
export function workMenu(input: { folder: string; pick: (kind: "new" | "keep") => void }): MenuSpec {
  const said = (text: string, width: number, kind: "new" | "keep"): Row[] =>
    wrapped(text, width - 4).map((line): Row => ({ spans: [{ text: `    ${line}`, color: MUTED }], action: () => input.pick(kind) }))
  return {
    key: "work",
    title: `Trabajar en ${lastPart(input.folder)}`,
    color: NEW_CHAT_COLOR,
    build: (width) => [
      { spans: [{ text: cut(input.folder, width), color: TEXT }] },
      { spans: [{ text: "" }] },
      choice("Nuevo Chat", NEW_CHAT_COLOR, false, () => input.pick("new")),
      ...said("Una sesión nueva en esa carpeta.", width, "new"),
      choice("Seguir esta", KEEP_COLOR, false, () => input.pick("keep")),
      ...said("Esta conversación sigue ahí, en una copia: la de esta carpeta queda como está.", width, "keep"),
    ],
  }
}

// ---- Foco

/**
 * The focus view as Pi has it: how much of each tool's output the conversation shows. Off first, the default,
 * as in Claude Code's menu.
 */
export const PI_FOCUS_STATES: ReadonlyArray<readonly ["off" | "on", string, string]> = [
  ["off", "Foco desactivado", "Ves todo mientras trabaja: la salida completa de cada herramienta."],
  ["on", "Foco activado", "La salida de cada herramienta queda plegada: ves tu prompt, cada paso en pocas líneas y la respuesta."],
]

/** `text` in lines of `width` cells at most, cut between words; a word wider than a line is cut where it ends. */
function wrapped(text: string, width: number): string[] {
  const room = Math.max(1, width)
  const lines: string[] = []
  let line = ""
  for (let word of text.split(" ")) {
    while (cells(word) > room) {
      if (line) lines.push(line)
      line = ""
      // As many of its signs as the line holds, one at least.
      let head = ""
      for (const sign of word) {
        if (head && cells(head + sign) > room) break
        head += sign
      }
      lines.push(head)
      word = word.slice(head.length)
    }
    if (line && cells(line) + 1 + cells(word) > room) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  return line ? [...lines, line] : lines
}

/** Foco ▾: off and on, each in its color with what it shows under it; a click on either sets it. */
export function focusMenu(input: { current: "on" | "off"; pick: (focus: "on" | "off") => void }): MenuSpec {
  return {
    key: "focus",
    title: "Foco",
    color: FOCUS_COLOR,
    build: (width) => [
      ...PI_FOCUS_STATES.flatMap(([id, name, what]): Row[] => [
        choice(`${name} (${id})`, id === "on" ? FOCUS_ON_COLOR : FOCUS_OFF_COLOR, id === input.current, () => input.pick(id)),
        ...wrapped(what, width - 4).map((line): Row => ({ spans: [{ text: `    ${line}`, color: MUTED }], action: () => input.pick(id) })),
      ]),
      { spans: [{ text: "" }] },
      ...wrapped("Pi lo llama expandir las herramientas: ctrl+o también lo cambia.", width).map((line): Row => ({ spans: [{ text: line, color: MUTED }] })),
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
  /** Whether the menu shows the working folder's commits instead of the audios, and what was read of them. */
  readonly commitsOpen: boolean
  readonly commits: CommitList | undefined
  readonly on: {
    read(row: ReadRow): void
    press(clip: HistoryClip): void
    openCommits(): void
    closeCommits(): void
    pressCommit(commit: Commit): void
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
    if (input.commitsOpen) {
      // The commits' view: the way back, then a row each (▶, the subject fitted, the short hash and the date).
      rows.push({ spans: [{ text: " ‹ volver al historial", color: CLIPS_COLOR, bold: true }], action: () => input.on.closeCommits() })
      if (input.commits?.kind === "not-repo") rows.push({ spans: [{ text: NOT_A_REPOSITORY, color: MUTED }] })
      if (input.commits?.kind === "empty") rows.push({ spans: [{ text: NO_COMMITS, color: MUTED }] })
      if (input.commits?.kind === "failed") rows.push({ spans: [{ text: NOT_READ, color: MUTED }] })
      for (const commit of input.commits?.kind === "commits" ? input.commits.commits : []) {
        const sign = signOf(commitKey(commit), "▶")
        const { description, stamp } = commitParts(commit)
        rows.push({
          spans: [{ text: ` ${sign.text} `, color: sign.color, bold: true }, { text: ` ${pad(description, Math.max(10, width - 5 - STAMP_WIDTH - 8))} ${commit.hash} ${stamp}`, color: TEXT }],
          action: () => input.on.pressCommit(commit),
        })
      }
      return rows
    }
    for (const [row, idle, name] of [["clipboard", "▶", "leer portapapeles"], ["summary", "✦", "resumir portapapeles"]] as const) {
      const sign = signOf(row, idle)
      rows.push({ spans: [{ text: ` ${sign.text} `, color: sign.color, bold: true }, { text: ` ${name}`, color: CLIPS_COLOR, bold: true }], action: () => input.on.read(row) })
    }
    rows.push({ spans: [{ text: " ≡ ", color: CLIP_IDLE, bold: true }, { text: " leer los últimos commits", color: CLIPS_COLOR, bold: true }], action: () => input.on.openCommits() })
    if (input.clips.length === 0) {
      rows.push({ spans: [{ text: "  Todavía no hay audios de este proyecto. Se guardan cada vez que se lee una respuesta o el portapapeles.", color: MUTED }] })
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

// ---- ▾ The texts and the images copied

const TEXTS_COLOR = "#63e6be"
const COPIED_COLOR = "#b197fc"
/** The cells a copied image's tile takes: its thumb, the widest one (32), and a gap after it. */
const TILE_COLUMNS = 34
const COPIES_TRASH = " 🗑️ Borrar Historial "
const TRASH_COLOR = "#ff6b6b"

/** ▾ beside 📥: the texts copied, newest first, a row each; a press pastes it as 📥 does. */
export function textsMenu(state: () => { texts: readonly CopiedText[]; systemName: string; paste(one: CopiedText): void; clear(): void }): MenuSpec {
  return {
    key: "texts",
    title: labelCase("📥 Historial de Textos"),
    color: TEXTS_COLOR,
    build: (width) => {
      const input = state()
      if (input.texts.length === 0) {
        const none = input.systemName === "macOS" ? "  Todavía no hay textos copiados: copiá uno con este menú abierto y aparece acá." : "  Todavía no copiaste ningún texto."
        return [{ spans: [{ text: none, color: MUTED }] }]
      }
      // The number, when it was copied and how many lines it has, then the text cut with … to what is left.
      const metas = input.texts.map((one) => copiedMeta(one.text, one.at))
      const metaWidth = Math.max(0, ...metas.map(cells))
      const room = Math.max(10, width - 2 - 3 - metaWidth - 1)
      const rows = input.texts.map((one, index): Row => ({
        spans: [
          { text: copiedNumber(index), color: TEXTS_COLOR, bold: true },
          { text: ` ${(metas[index] ?? "").padEnd(metaWidth)}`, color: MUTED },
          { text: ` ${textLine(one.text, room)}`, color: TEXT },
        ],
        action: () => input.paste(one),
      }))
      return [...rows, { spans: [] }, { spans: [{ text: COPIES_TRASH, color: TRASH_COLOR, bold: true, action: () => input.clear() }] }]
    },
  }
}

/**
 * ▾ beside 🖼️ where the popup of images does not come up: the images copied, newest first, each its picture made
 * small over its number and the time it was copied, as many in a row as fit; a press on one pastes it.
 */
export function copiedMenu(state: () => { images: readonly CopiedImage[]; systemName: string; paste(one: CopiedImage): void; clear(): void }): MenuSpec {
  return {
    key: "copied",
    title: labelCase("🖼️ Historial de Imágenes"),
    color: COPIED_COLOR,
    wide: true,
    build: (width) => {
      const input = state()
      if (input.images.length === 0) {
        const none = input.systemName === "macOS" ? "  Todavía no hay imágenes copiadas: copiá una con este menú abierto y aparece acá." : "  Todavía no copiaste ninguna imagen."
        return [{ spans: [{ text: none, color: MUTED }] }]
      }
      const perRow = Math.max(1, Math.floor(width / TILE_COLUMNS))
      const rows: Row[] = []
      for (let first = 0; first < input.images.length; first += perRow) {
        const tiles = input.images.slice(first, first + perRow).map((image) => ({ image, lines: thumbRows(image.thumb) }))
        const tall = Math.max(...tiles.map((tile) => tile.lines.length))
        // The pictures stand on one line: a shorter one starts lower.
        for (let line = 0; line < tall; line++) {
          const spans: Row["spans"][number][] = []
          for (const tile of tiles) {
            const runs = tile.lines[line - (tall - tile.lines.length)] ?? []
            let used = 0
            for (const run of runs) {
              spans.push({ text: "▀".repeat(run.cells), color: run.top, fill: run.bottom, action: () => input.paste(tile.image) })
              used += run.cells
            }
            spans.push({ text: " ".repeat(Math.max(0, TILE_COLUMNS - used)) })
          }
          rows.push({ spans })
        }
        const captions: Row["spans"][number][] = []
        tiles.forEach((tile, index) => {
          const number = copiedNumber(first + index)
          const when = ` · ${tile.image.at.slice(11)}`
          captions.push({ text: number, color: COPIED_COLOR, bold: true, action: () => input.paste(tile.image) }, { text: when.padEnd(TILE_COLUMNS - cells(number)), color: MUTED })
        })
        rows.push({ spans: captions }, { spans: [] })
      }
      return [...rows, { spans: [{ text: COPIES_TRASH, color: TRASH_COLOR, bold: true, action: () => input.clear() }] }]
    },
  }
}
