/**
 * The narrations kept on disk, and playing one back.
 *
 * `engine/speak.ps1` and `speak.py` save every narration under the data root's
 * `audio` folder, in one of its project's own; `engine/play.ps1` and `play.py` play one back through the same
 * control-file contract the narration uses. This module lists what was kept and
 * drives the player, so the history menu only chooses a clip.
 */

import { readdirSync, readFileSync, statSync } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import { dirname, join, posix, resolve, win32 } from "node:path"

import type { SpeechState } from "./footer"
import { POWERSHELL } from "./powershell"
import { SpeechSession, type SpeakingProcess } from "./speech"

/** How many of the newest narrations the history lists and plays. */
export const HISTORY_LENGTH = 10

/** How much of a project's path is read in the name of its folder of audios: its end. */
const PROJECT_KEY_LENGTH = 80

/**
 * The name a project's folder of audios has: its path, to be read (`C:\\www\\Mi App` is `c-www-mi-app`), and a sum of
 * it (FNV-1a), as `mi-app` and `mi\\app` read the same. Claude Code's speedy and agy's name it the same.
 */
export function projectKey(folder: string): string {
  const path = folder.normalize("NFC").toLowerCase().replace(/\\/g, "/").replace(/\/+$/, "")
  const name = path.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")
  const end = [...name].slice(-PROJECT_KEY_LENGTH).join("").replace(/^-+/, "")
  let sum = 0x811c9dc5
  for (const char of path) sum = Math.imul(sum ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0
  return `${end || "root"}-${sum.toString(16).padStart(8, "0")}`
}

/** What projectFolder reads of the disk, so a disk that fails is testable. */
export interface GitMarks {
  readonly stat: (path: string) => { isDirectory(): boolean } | undefined
  readonly read: (path: string) => string
  /** A folder's entries: where git keeps a repository's worktrees. */
  readonly list?: (path: string) => string[]
}

const diskMarks: GitMarks = {
  stat: (path) => statSync(path, { throwIfNoEntry: false }),
  read: (path) => readFileSync(path, "utf8"),
  list: (path) => readdirSync(path),
}

/** The repository `folder` is in (a worktree's is the one it came from), else `folder` itself, as when it cannot be told. */
export function projectFolder(folder: string, marks: GitMarks = diskMarks): string {
  try {
    for (let at = resolve(folder); ; at = dirname(at)) {
      const mark = marks.stat(join(at, ".git"))
      if (mark?.isDirectory()) return at
      if (mark) {
        const kept = /^gitdir: (.+)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(marks.read(join(at, ".git")).trim())
        return kept?.[1] ? resolve(at, kept[1]) : at
      }
      if (dirname(at) === at) return folder
    }
  } catch {
    // A folder above that cannot be looked at, a disk of the network gone: the answers are read all the same.
    return folder
  }
}

/** How a folder is told from another: its case and its bars aside, as in projectKey. */
const folderPath = (folder: string) => folder.normalize("NFC").toLowerCase().replace(/\\/g, "/").replace(/\/+$/, "")

/** The folders git's worktrees of a repository are in, as the repository keeps them. */
function worktreesOf(repository: string, marks: GitMarks): string[] {
  try {
    const kept = join(repository, ".git", "worktrees")
    return (marks.list?.(kept) ?? []).flatMap((name) => {
      try {
        // From that folder of git's own, where git writes it relative (`worktree.useRelativePaths`).
        return [dirname(resolve(kept, name, marks.read(join(kept, name, "gitdir")).trim()))]
      } catch {
        return []
      }
    })
  } catch {
    return []
  }
}

/**
 * What tells whether a folder is of the project `folder` is in: of its repository, its worktrees too, but not of
 * a repository inside it; with no repository, that folder alone. Only a folder under them is looked for on the
 * disk: one of a disk of the network that is gone would take seconds.
 */
export function inProject(folder: string, marks: GitMarks = diskMarks): (other: string) => boolean {
  const project = projectFolder(folder, marks)
  const mine = folderPath(project)
  const roots = [mine, ...worktreesOf(project, marks).map(folderPath)]
  const known = new Map<string, boolean>()
  return (other) => {
    if (!other) return false
    const path = folderPath(other)
    if (path === mine) return true
    if (!roots.some((root) => path === root || path.startsWith(`${root}/`))) return false
    const found = known.get(path) ?? folderPath(projectFolder(other, marks)) === mine
    known.set(path, found)
    return found
  }
}

/** Where the narrations of the project `folder` is in are kept, under the data root. */
export function projectAudios(root: string, folder: string): string {
  return join(root, "audio", projectKey(projectFolder(folder)))
}

/** One kept narration. */
export interface HistoryClip {
  readonly path: string
  /** Its file name without the `.mp3`. */
  readonly name: string
}

/** One kept narration as the menu shows it: split for the aligned columns. */
export function clipParts(clip: HistoryClip): { description: string; stamp: string } {
  const match = /-(\d{2}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2})(?:-\d+)?$/.exec(clip.name)
  return match
    ? { description: clip.name.slice(0, match.index), stamp: match[1] ?? "" }
    : { description: clip.name, stamp: "" }
}

/** How the history folder is read, so the listing is testable without a disk. */
export interface Directory {
  /** The narration files in `dir`, as names. */
  readonly read: (dir: string) => Promise<readonly string[]>
  /** When one file was last written, in milliseconds. */
  readonly modified: (path: string) => Promise<number>
  readonly join: (dir: string, name: string) => string
}

/** The real folder. */
export const fileDirectory: Directory = {
  read: async (dir) => (await readdir(dir)).filter((name) => name.toLowerCase().endsWith(".mp3")),
  modified: async (path) => (await stat(path)).mtimeMs,
  join,
}

/**
 * The newest narrations kept in `dir`, newest first. A folder that cannot be
 * read holds nothing, which is what a fresh install looks like.
 */
export async function listClips(
  dir: string,
  limit = HISTORY_LENGTH,
  directory: Directory = fileDirectory,
): Promise<HistoryClip[]> {
  let names: readonly string[]
  try {
    names = await directory.read(dir)
  } catch {
    return []
  }

  const files = await Promise.all(
    names
      .filter((name) => name.toLowerCase().endsWith(".mp3"))
      .map(async (name) => {
      const path = directory.join(dir, name)
      let modified = 0
      try {
        modified = await directory.modified(path)
      } catch {
        modified = 0
      }
      return { path, name: name.replace(/\.mp3$/i, ""), modified }
    }),
  )

  return files
    .sort((left, right) => right.modified - left.modified)
    .slice(0, limit)
    .map(({ path, name }) => ({ path, name }))
}

/** One clip to play, as the engine receives it. */
export interface PlayRequest {
  readonly clip: string
  /** The control file the pause button writes into. */
  readonly controlPath: string
}

export type Play = (request: PlayRequest) => SpeakingProcess

/** The command that plays `clip`: PowerShell on Windows, Python everywhere else. */
export function playCommand(input: {
  readonly platform: NodeJS.Platform
  readonly root: string
  readonly python: string
  readonly clip: string
  readonly control: string
}): { argv: string[]; env: Record<string, string> } {
  const { platform, root, python, clip, control } = input
  const join = platform === "win32" ? win32.join : posix.join

  const argv =
    platform === "win32"
      ? [
          POWERSHELL,
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          join(root, "engine", "play.ps1"),
        ]
      : [python, join(root, "engine", "play.py")]

  return { argv, env: { SPEEDY_CLIP: clip, SPEEDY_CONTROL: control } }
}

export interface ClipPlayerOptions {
  readonly play: Play
  readonly controlPath: () => string
  readonly writeControl: (path: string, asked: "pause" | "play") => Promise<void>
  readonly removeControl?: (path: string) => Promise<void>
  readonly onState: (state: SpeechState) => void
  readonly onError?: (message: string) => void
}

/**
 * Plays one kept narration, pausable and resumable exactly as a fresh narration
 * is: the footer's play control drives both, and both report the same states.
 */
export class ClipPlayer {
  readonly #options: ClipPlayerOptions
  readonly #session: SpeechSession

  constructor(options: ClipPlayerOptions) {
    this.#options = options
    this.#session = new SpeechSession(options)
  }

  get state(): SpeechState {
    return this.#session.state
  }

  async play(clip: HistoryClip): Promise<void> {
    await this.#session.run({
      initial: "playing",
      start: (control) => this.#options.play({ clip: clip.path, controlPath: control }),
    })
  }

  pause(): Promise<void> {
    return this.#session.pause()
  }

  resume(): Promise<void> {
    return this.#session.resume()
  }

  stop(): Promise<void> {
    return this.#session.stop()
  }
}

/**
 * The list of the audios of `folder` with the narrations started there and not yet on the disk on top, newest
 * first: a selection read shows in the history as it starts. One found on the disk is no longer waited for, and
 * leaves `started`.
 */
export function withStarted(list: readonly HistoryClip[], started: Set<string>, folder: string, limit = HISTORY_LENGTH): HistoryClip[] {
  for (const clip of list) started.delete(clip.path)
  const waiting = [...started].reverse().flatMap((path) => {
    const file = path.split(/[\\/]/).pop() ?? path
    return path.slice(0, -file.length - 1) === folder ? [{ path, name: file.replace(/\.mp3$/i, "") }] : []
  })
  return [...waiting, ...list].slice(0, limit)
}
