/**
 * The commits of the working folder, for the 📎 menu's row that reads them: the last ones, newest first, each
 * with what a row shows (subject, short hash, date) and the whole message a ▶ reads. OpenCode's TUI and Pi's
 * extension both use it.
 */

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
