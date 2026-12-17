/**
 * Leaving the program: once its process ends, the terminal's screen is cleared, the command that comes back
 * to the session is written there and put on the clipboard, and the shell's prompt comes below it, free.
 * It is done as the process exits, after the host gave the terminal back: OpenCode's TUI and Pi's extension
 * both run in the process that owns it.
 */

import { spawnSync } from "node:child_process"
import { writeSync } from "node:fs"

import { clipboardArgv } from "./system"

export type LeavingApp = "opencode" | "pi" | "gentle-shell"

/** A session's id as the hosts write them: letters, digits, dashes and underscores, nothing a shell reads. */
const SESSION_ID = /^[\w-]+$/

/** What reopens the session `id` of `app` from a shell; empty with no id, or with one that is not an id. */
export function resumeCommand(app: LeavingApp, id: string | undefined): string {
  if (!id || !SESSION_ID.test(id)) return ""
  if (app === "opencode") return `opencode -s ${id}`
  // Gentle Shell takes the session as its Pi does (its own closing line says so).
  return app === "pi" ? `pi --session ${id}` : `gentle-shell --session ${id}`
}

/** A folder as a shell takes it after `cd`: as it is, or in single quotes when it holds what a shell reads. */
function quoted(folder: string, platform: string): string {
  // A POSIX shell reads a bare \\ as an escape; on Windows it parts folders.
  if ((platform === "win32" ? /^[\w.:\\/-]+$/ : /^[\w.:/-]+$/).test(folder)) return folder
  // PowerShell doubles a quote inside single quotes, and reads the typographic ones (‘ ’ ‚ ‛) as quotes too;
  // a POSIX shell closes the quotes around an escaped one.
  if (platform === "win32") return `'${folder.replace(/['\u2018\u2019\u201a\u201b]/g, (quote) => quote + quote)}'`
  return `'${folder.replace(/'/g, "'\\''")}'`
}

/** Whether two paths name one folder: Windows tells no capitals apart, nor `/` from `\`. */
function sameFolder(one: string, other: string, platform: string): boolean {
  const key = (path: string) => {
    const plain = path.replace(/\\/g, "/").replace(/\/+$/, "")
    return platform === "win32" ? plain.toLowerCase() : plain
  }
  return key(one) === key(other)
}

/**
 * `command` as it reopens the session where it works: a session moved to another folder than the one the
 * terminal is in goes there first (`cd <folder>; <command>`, what PowerShell and a POSIX shell both take).
 */
export function fromFolder(command: string, folder: string | undefined, terminal: string, platform: string = process.platform): string {
  if (!command || !folder || sameFolder(folder, terminal, platform)) return command
  // A name that holds what a terminal reads as an order to it is never written there: the command alone.
  if (/[\u0000-\u001f\u007f-\u009f]/.test(folder)) return command
  return `cd ${quoted(platform === "win32" ? folder.replace(/\//g, "\\") : folder, platform)}; ${command}`
}

/** The screen given back and cleared (the shell's history above stays), the pointer's reports off. */
const CLEAR = "\x1b[r\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1049l\x1b[0m\x1b[?25h\x1b[2J\x1b[H"

/** What the terminal is left with: cleared, and how to come back when there is a way (agy's own words). */
export function farewell(command: string): string {
  if (!command) return CLEAR
  return `${CLEAR}\x1b[38;2;134;142;150mPara volver a esta conversación:\x1b[0m\r\n  \x1b[38;2;255;212;59m${command}\x1b[0m\r\n\r\n`
}

export interface LeaveIO {
  write(text: string): void
  copy(text: string): void
}

const SYSTEM: LeaveIO = {
  write: (text) => {
    // Node writes a terminal at once and in its own signs (bytes written straight to it lose the accents on
    // Windows); Bun leaves what its stream holds unwritten as the process ends, so there the bytes go straight.
    if (process.stdout.isTTY && !process.versions.bun) process.stdout.write(text)
    else writeSync(1, text)
  },
  copy: (text) => {
    // The process is ending: nothing asynchronous would be waited for.
    spawnSync(clipboardArgv()[0] as string, clipboardArgv().slice(1), {
      env: { ...process.env, SPEEDY_TEXT: text },
      stdio: "ignore",
      windowsHide: true,
      timeout: 3000,
    })
  },
}

/** The screen alone: for a host that put the command on the clipboard itself before ending. */
export const SCREEN_ONLY: LeaveIO = { write: SYSTEM.write, copy: () => {} }

/** Clears the screen and leaves `command` written and on the clipboard; a step that fails stops no other. */
export function leave(command: string, io: LeaveIO = SYSTEM): void {
  try {
    io.write(farewell(command))
  } catch {
    // A terminal already gone: nothing to write on.
  }
  if (!command) return
  try {
    io.copy(command)
  } catch {
    // No clipboard: the command stays written.
  }
}

/** As this process ends, `leave(command)`: asked for when the person leaves, so once per process. */
export function leaveOnExit(command: string, host: { once(event: "exit", listener: () => void): unknown } = process, io?: LeaveIO): void {
  host.once("exit", () => leave(command, io))
}
