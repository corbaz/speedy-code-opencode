/**
 * The commits of the working folder, for the 📎 menu's row that reads them: the last ones, newest first, each
 * with what a row shows (subject, short hash, date) and the whole message a ▶ reads. OpenCode's TUI and Pi's
 * extension both use it.
 */

import { LANGUAGES, commitLanguage, voiceFor, type SpeedySettings } from "./settings"
import { run } from "./system"

/** How many of the newest commits the history lists. */
export const COMMIT_COUNT = 20

/** What the menu says when the folder is not a repository, and when it has no commits yet. */
export const NOT_A_REPOSITORY = "  Esta carpeta no es un repositorio git."
export const NO_COMMITS = "  Esta carpeta no tiene commits."
/** What the menu says when git could not answer (it failed, or took too long): not an empty repository. */
export const NOT_READ = "  No se pudieron leer los commits de esta carpeta."

/** How long each git call is given. */
const GIT_WAIT_MS = 3000

/** One commit. */
export interface Commit {
  /** The short hash, 7 characters. */
  readonly hash: string
  /** The first line of the message. */
  readonly subject: string
  /** The whole message: the subject, then the body. */
  readonly message: string
  /** When it was committed, in milliseconds. */
  readonly at: number
}

export type CommitList =
  | { readonly kind: "commits"; readonly commits: Commit[] }
  | { readonly kind: "not-repo" }
  | { readonly kind: "empty" }
  | { readonly kind: "failed" }

/** Runs one command and gives its exit code and what it printed; the default is the system's. */
export type Exec = (argv: readonly string[], timeoutMs?: number, withStderr?: boolean) => Promise<{ code: number; stdout: string }>

const FIELD = "\u001f"
const RECORD = "\u001e"

/** The newest commits of the repository `dir` is in, or why there are none. */
export async function readCommits(dir: string, exec: Exec = (argv, timeoutMs, withStderr) => run(argv, { GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" }, timeoutMs, withStderr)): Promise<CommitList> {
  const inside = await exec(["git", "-C", dir, "rev-parse", "--is-inside-work-tree"], GIT_WAIT_MS)
  // -1: git did not run or did not answer in time. Anything else that is not "true": not a work tree.
  if (inside.code === -1) return { kind: "failed" }
  if (inside.code !== 0 || inside.stdout.trim() !== "true") return { kind: "not-repo" }
  const log = await exec(
    ["git", "-C", dir, "log", `-n${COMMIT_COUNT}`, "--abbrev=7", `--format=%h${FIELD}%ct${FIELD}%B${RECORD}`],
    GIT_WAIT_MS,
  )
  if (log.code !== 0) {
    // Only git's own words (in English: LC_ALL=C) tell an empty repository from an unreadable one; asked apart, they never mix into the commits.
    const why = await exec(["git", "-C", dir, "log", "-n1"], GIT_WAIT_MS, true)
    return /does not have any commits/.test(why.stdout) ? { kind: "empty" } : { kind: "failed" }
  }
  const commits = log.stdout
    .split(RECORD)
    .map((record) => record.replace(/^\s+/, ""))
    .filter(Boolean)
    .map((record): Commit => {
      const [hash = "", seconds = "0", ...rest] = record.split(FIELD)
      const message = rest.join(FIELD).trim()
      return { hash, subject: message.split(/\r?\n/)[0] ?? "", message, at: Number(seconds) * 1000 }
    })
  return commits.length > 0 ? { kind: "commits", commits } : { kind: "empty" }
}

/** A commit as a row shows it, split for the aligned columns: the subject, and the committer's date as the audios' rows stamp theirs. */
export function commitParts(commit: Commit): { description: string; stamp: string } {
  const at = new Date(commit.at)
  const two = (value: number) => String(value).padStart(2, "0")
  const stamp = `${two(at.getFullYear() % 100)}-${two(at.getMonth() + 1)}-${two(at.getDate())}_${two(at.getHours())}-${two(at.getMinutes())}-${two(at.getSeconds())}`
  return { description: commit.subject, stamp }
}

/** What a ▶ reads: the subject, then the body. */
export function commitMessage(commit: Commit): string {
  return commit.message
}

/** The commit `by` places after (1) or before (-1) the one with `hash` in the list shown, round past the ends; none if it is not there. */
export function stepCommit(commits: readonly Commit[], hash: string, by: 1 | -1): Commit | undefined {
  const at = commits.findIndex((one) => one.hash === hash)
  if (at < 0) return undefined
  return commits[(at + by + commits.length) % commits.length]
}

/** The language a commit is read in, the voice the narrator would have in it, and the language's English name for the model. */
export function commitReading(settings: Pick<SpeedySettings, "commits" | "picks">): { lang: string; voice: string; target: string } {
  const lang = commitLanguage(settings)
  return { lang, voice: voiceFor(settings.picks, lang), target: LANGUAGES.find(([code]) => code === lang)?.[2] ?? "Spanish" }
}

/**
 * What an arrow of a commit's popup does: the commit after or before `from` in the list shown is read, with the
 * popup that asked (`waiting`, left up) handed on as the one its popup replaces; with no such commit, that popup closes.
 */
export function takeStep<W>(
  list: CommitList | undefined,
  from: Commit,
  by: 1 | -1,
  waiting: W,
  deps: { read(next: Commit, waiting: W): void; end(waiting: W): void },
): void {
  const next = list?.kind === "commits" ? stepCommit(list.commits, from.hash, by) : undefined
  if (next) deps.read(next, waiting)
  else deps.end(waiting)
}

/** The audios made for commits in this session, by the commit's hash and the language it was read in. */
export class CommitAudios {
  readonly #files = new Map<string, string>()

  /** The file kept for a commit in a language, if it is still there; one that is gone is forgotten. */
  find(hash: string, lang: string, exists: (path: string) => boolean): string | undefined {
    const key = `${hash}\u0000${lang}`
    const file = this.#files.get(key)
    if (file && exists(file)) return file
    this.#files.delete(key)
    return undefined
  }

  keep(hash: string, lang: string, file: string): void {
    this.#files.set(`${hash}\u0000${lang}`, file)
  }
}

/**
 * Reads a commit: its kept audio plays again at once when there is one (nothing is asked of the model, nothing
 * is made, no second file is kept); otherwise it is made (`make` gives its file) and kept for the next time.
 */
export async function readCommitKept(
  audios: CommitAudios,
  commit: Commit,
  lang: string,
  io: {
    /** The reading begins: its text is the reply, for a replay as for a made reading. */
    begin?(message: string): void
    exists(path: string): boolean
    play(path: string): Promise<boolean>
    make(commit: Commit, lang: string): Promise<string | undefined>
  },
): Promise<void> {
  io.begin?.(commit.message)
  const file = audios.find(commit.hash, lang, io.exists)
  if (file && (await io.play(file))) return
  const made = await io.make(commit, lang)
  if (made) audios.keep(commit.hash, lang, made)
}

/** The popup that asked for the next commit and waits for it: when it ends, and how it is ended. */
export interface Waiting {
  onEnd(listener: () => void): void
  end(): void
}

/** A popup's process as the one that waits: `end` is how it is ended. */
export function waitingFrom(
  child: { exitCode?: number | null; signalCode?: string | null; once(event: "exit", listener: () => void): unknown },
  end: () => void,
): Waiting {
  return {
    onEnd: (listener) => {
      // Ended by a signal, a process has no exit code but a signal code: its `exit` was already said.
      const hasEnded = (child.exitCode !== null && child.exitCode !== undefined) || (child.signalCode !== null && child.signalCode !== undefined)
      if (hasEnded) queueMicrotask(listener)
      else child.once("exit", listener)
    },
    end,
  }
}

/** The way the waiting popup and the reading that replaces it watch each other. */
export interface Relay {
  /** The next popup was started: the viewer closes the waiting one when it is up, or when it never is. */
  opened(): void
  /** The next popup said it is up. */
  up(): void
  /** The next popup never came up: the viewer ended the waiting one itself, which is no cancel. */
  never(): void
  /** The reading ended; with no popup started, the waiting one closes (once). */
  abandon(): void
}

/**
 * Watches the popup that waits: ended by the person before the next one is up, the reading is cancelled
 * (`cancel` is told whether the next popup had been started, for it to close too). Ended by us, or once the
 * next is up, its end is no cancel.
 */
export function createRelay(
  waiting: Waiting | undefined,
  cancel: (wasOpened: boolean) => void,
  isCurrent: () => boolean = () => true,
): Relay {
  let phase: "waiting" | "opened" | "up" | "done" = "waiting"
  waiting?.onEnd(() => {
    if (phase !== "waiting" && phase !== "opened") return
    const wasOpened = phase === "opened"
    phase = "done"
    // A reading a newer one superseded is no one's to cancel.
    if (isCurrent()) cancel(wasOpened)
  })
  return {
    opened() {
      if (phase === "waiting") phase = "opened"
    },
    up() {
      if (phase === "opened" || phase === "waiting") phase = "up"
    },
    never() {
      if (phase === "opened" || phase === "waiting") phase = "done"
    },
    abandon() {
      if (phase !== "waiting") return
      phase = "done"
      waiting?.end()
    },
  }
}

/**
 * Runs a commit's reading with the popup that waits for it watched: a failure anywhere in `work` closes that
 * popup and is told, never thrown; a reading that ends with no popup started closes it too.
 */
export async function readRelayed(input: {
  waiting?: Waiting
  cancel(wasOpened: boolean): void
  /** Whether this reading is still the current one; a superseded one's cancel does nothing. */
  isCurrent?(): boolean
  fail(message: string): void
  work(relay: Relay): Promise<void>
}): Promise<void> {
  const relay = createRelay(input.waiting, input.cancel, input.isCurrent)
  try {
    await input.work(relay)
  } catch (error) {
    relay.abandon()
    input.fail(error instanceof Error ? error.message : String(error))
    return
  }
  relay.abandon()
}

/** A commit's popup title: its short hash, two spaces, its subject. */
export function commitTitle(commit: Commit): string {
  return `${commit.hash}  ${commit.subject}`
}

/**
 * The row marked as sounding when a 📎 row's narration plays in the viewer's popup: the audio's own row, but a
 * commit's row stays the one marked (its audio is in the history all the same). None when the narration is
 * no row's.
 */
export function shownFrom(isRow: boolean, file: string, now: string): string {
  if (!isRow) return ""
  return now.startsWith("commit:") ? now : file
}

/** What marks a commit's row as the one sounding, where an audio's row has its path. */
export function commitKey(commit: Commit): string {
  return `commit:${commit.hash}`
}
