// The clipboard's history the ▾ menus beside 📥 and 🖼️ show: engine/clipboard.py keeps it while a session is
// open, in a folder every session of OpenCode and Claude Code shares; this side reads it and draws its thumbs.
import { join } from "node:path"

import { cells } from "./footer"

/** A text copied: its number, the text and when it was copied (`yyyy-mm-dd hh:mm`). */
export interface CopiedText {
  readonly id: number
  readonly text: string
  readonly at: string
}

/** An image copied: its PNG, whole path, its size and its thumb, `pixels` row by row (`rrggbb`). */
export interface CopiedImage {
  readonly id: number
  readonly path: string
  readonly at: string
  readonly width: number
  readonly height: number
  readonly thumb: { readonly width: number; readonly height: number; readonly pixels: readonly string[] }
}

/** One stretch of a thumb's row: `cells` cells of ▀, the top pixel's color over the bottom one's. */
export interface ThumbRun {
  readonly cells: number
  readonly top: string
  readonly bottom: string
}

/** The folder clipboard.py keeps the copies in: the one Claude Code's mod uses too. */
export function clipboardDir(platform: string, home: string, localAppData = ""): string {
  if (platform === "darwin") return join(home, "Library", "Application Support", "speedy-code", "clipboard")
  if (platform === "win32") return join(localAppData || join(home, "AppData", "Local"), "speedy-code", "clipboard")
  return join(home, ".local", "share", "speedy-code", "clipboard")
}

/** The copies clipboard.py keeps, newest first; none while it has kept none or its file cannot be read. */
export function copiesOf(json: string, folder: string): { texts: CopiedText[]; images: CopiedImage[] } {
  let data: { texts?: unknown; images?: unknown }
  try {
    data = JSON.parse(json) as typeof data
  } catch {
    return { texts: [], images: [] }
  }
  const texts = (Array.isArray(data.texts) ? data.texts : []).flatMap((one) => {
    const text = one as Partial<CopiedText>
    return typeof text.id === "number" && typeof text.text === "string"
      ? [{ id: text.id, text: text.text, at: String(text.at ?? "") }]
      : []
  })
  const images = (Array.isArray(data.images) ? data.images : []).flatMap((one) => {
    const image = one as Partial<CopiedImage> & { file?: unknown }
    const thumb = image.thumb
    if (typeof image.id !== "number" || typeof image.file !== "string" || !thumb || !Array.isArray(thumb.pixels)) return []
    return [
      {
        id: image.id,
        path: join(folder, image.file),
        at: String(image.at ?? ""),
        width: Number(image.width) || 0,
        height: Number(image.height) || 0,
        thumb,
      },
    ]
  })
  return { texts, images }
}

/** What takes no cell of its own: zero-width spaces and joiners, variation selectors, a soft hyphen, skin tones. */
const UNSEEN = /[­​-‏⁠︎️﻿]|[\u{1f3fb}-\u{1f3ff}]/gu
/** Signs drawn two cells wide: pictographs, and the wide letters of Chinese, Japanese and Korean. */
const WIDE =
  /\p{Extended_Pictographic}|[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/gu

/**
 * A copied text in one line of `most` cells: its lines joined by ⏎, its spaces run together, cut with … where
 * it does not fit. Every sign a terminal draws two cells wide is followed by U+FE0F, which `cells` counts as
 * two (a pictograph is drawn so in color, a wide letter is anyway); a pictograph drawn as text (✈, ©) is left
 * one cell. What takes no cell goes. So the row is as wide as counted, and its columns hold.
 */
export function textLine(text: string, most: number): string {
  const plain = text
    .trim()
    .replace(/\r?\n/g, " ⏎ ")
    .replace(/[\t ]+/g, " ")
    .replace(UNSEEN, "")
  const marked = plain.replace(WIDE, (sign) => {
    const code = sign.codePointAt(0) ?? 0
    const isWide = code >= 0x1f000 || /\p{Emoji_Presentation}/u.test(sign) || !/\p{Extended_Pictographic}/u.test(sign)
    return isWide ? `${sign}️` : sign
  })
  if (cells(marked) <= most) return marked
  // Cut between signs, never between a sign and its U+FE0F.
  let out = ""
  for (const unit of marked.match(/.️?/gsu) ?? []) {
    if (cells(out + unit) > most - 1) break
    out += unit
  }
  return `${out}…`
}

/** How many lines a copied text has. */
export function lineCount(text: string): number {
  return text.split("\n").length
}

/** A copy's number in its menu, two digits so they stand in one column: 01 to 15. */
export function copiedNumber(index: number): string {
  return `${index + 1}`.padStart(2, "0")
}

/** What a copied text's row says before it: when it was copied, and how many lines it has when more than one. */
export function copiedMeta(text: string, at: string): string {
  return `${at.slice(11)}${lineCount(text) > 1 ? ` · ${lineCount(text)} líneas` : ""}`
}

/**
 * A thumb as rows of cells, two pixels a cell (▀ in the top one's color over the bottom one's), each row in
 * stretches of one pair of colors: a terminal element draws one color, so the fewer stretches, the fewer
 * elements.
 */
export function thumbRows(thumb: CopiedImage["thumb"]): ThumbRun[][] {
  const rows: ThumbRun[][] = []
  for (let row = 0; row < Math.floor(thumb.height / 2); row++) {
    const runs: ThumbRun[] = []
    for (let column = 0; column < thumb.width; column++) {
      const top = `#${thumb.pixels[row * 2 * thumb.width + column] ?? "000000"}`
      const bottom = `#${thumb.pixels[(row * 2 + 1) * thumb.width + column] ?? "000000"}`
      const last = runs.at(-1)
      if (last && last.top === top && last.bottom === bottom) runs[runs.length - 1] = { ...last, cells: last.cells + 1 }
      else runs.push({ cells: 1, top, bottom })
    }
    rows.push(runs)
  }
  return rows
}

/**
 * The popup of the images copied, as Windows + V shows them (▾ beside 🖼️): engine/copies.ps1 on Windows,
 * engine/copies.py on macOS, reading the history in `folder` (SPEEDY_COPIES).
 */
export function copiesCommand(
  platform: string,
  root: string,
  python: string,
  powershell: string,
  folder: string,
  wake = "",
): { argv: string[]; env: Record<string, string> } {
  // With a wake file it gets ready unseen and comes up once that file is written (SPEEDY_STANDBY).
  const env: Record<string, string> = { SPEEDY_COPIES: folder, PYTHONIOENCODING: "utf-8", ...(wake ? { SPEEDY_STANDBY: wake } : {}) }
  if (platform === "win32") {
    return {
      argv: [powershell, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(root, "engine", "copies.ps1")],
      env,
    }
  }
  return { argv: [python, join(root, "engine", "copies.py")], env }
}

/**
 * What a line of the popup of copies says: up; an image picked, the popup gone (`pick`), or checked, the popup
 * still up (`paste`), each pasted as 🖼️ pastes; unchecked, taken out of the prompt again (`unpaste`); one image
 * forgotten (`delete`); or its history cleared.
 */
/** What a wake file says to the popup standing by: the ids already in the prompt and its signature, a line each. */
export function wakeText(checked: readonly number[], folder: string, branch: string): string {
  return `checked ${checked.join(",")}\nplace ${folder}\nbranch ${branch}\n`
}

export function copiesSaid(
  line: string,
): { kind: "shown" } | { kind: "clear" } | { kind: "pick" | "paste" | "unpaste" | "delete" | "info"; id: number } | undefined {
  const said = line.trim()
  if (said === "shown") return { kind: "shown" }
  if (said === "clear") return { kind: "clear" }
  const told = /^(pick|paste|unpaste|delete|info) (\d+)$/.exec(said)
  return told ? { kind: told[1] as "pick" | "paste" | "unpaste" | "delete" | "info", id: Number(told[2]) } : undefined
}

/**
 * The image of the history the engine says it kept (`kept <id>`, what `keep-image` prints of the clipboard's
 * image): the one file every program with speedy shows and pastes it from. None when it kept none.
 */
export function keptImage(said: string, images: readonly CopiedImage[]): CopiedImage | undefined {
  const told = /^kept (\d+)$/.exec(said.trim())
  return told ? images.find((image) => image.id === Number(told[1])) : undefined
}

/**
 * What of the prompt's field taking an image out of it needs: its marks (an image pasted is a virtual one, its
 * `[Image N]` drawn by the field), the cursor and a backspace.
 */
export interface MarkedField {
  cursorOffset: number
  deleteCharBackward: () => boolean
  readonly extmarks: {
    get(id: number): { readonly start: number; readonly end: number } | null
    getVirtual(): ReadonlyArray<{ readonly id: number }>
  }
}

/** The ids of the field's virtual marks: the images it holds. */
export function virtualMarks(field: Partial<MarkedField> | undefined): Set<number> {
  return new Set((field?.extmarks?.getVirtual() ?? []).map((mark) => mark.id))
}

/**
 * Takes the mark `id` out of the field, as a backspace right after it does: a virtual mark goes whole; a plain
 * one a character at a time, never past its start. Says whether it is gone.
 */
export function takeOutMark(field: MarkedField, id: number): boolean {
  const mark = field.extmarks.get(id)
  if (!mark) return false
  field.cursorOffset = mark.end
  for (let step = 0; step <= mark.end - mark.start && field.extmarks.get(id) && field.cursorOffset > mark.start; step++) {
    field.deleteCharBackward()
  }
  return field.extmarks.get(id) === null
}
