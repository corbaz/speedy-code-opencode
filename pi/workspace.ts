/**
 * The window's work moved to another folder. A session of Pi's keeps the folder it was made in for good, and
 * Pi runs each session in its own folder (`/resume`, `ctx.switchSession`): so the window goes to another folder
 * by going to a session of that folder. One with nothing said is a new chat there; a copy of this conversation
 * made for that folder is this one going on there (the one here stays as it is).
 */

import { mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

/** The command that moves the window, as typed after `/`: Pi gives the call that switches session to a command alone. */
export const MOVE_COMMAND = "speedy-carpeta"

export type MoveKind = "new" | "keep" | "follow"

export interface MoveRequest {
  readonly folder: string
  readonly kind: MoveKind
  /** `follow`: the copy of this conversation that already exists, to go on in. */
  readonly target?: string
}

/** The sessions Pi keeps, as a move needs them: each gives the file of the session it wrote. */
export interface Sessions {
  /** A session of `folder` with nothing said. */
  fresh(folder: string): Promise<string>
  /** The conversation in `from`, copied as a session of `folder`. */
  copy(from: string, folder: string): Promise<string>
}

export interface MoveInput extends MoveRequest {
  /** The file of the session open now; none while nothing was said in it. */
  readonly current: string | undefined
  isFolder(path: string): boolean
  isFile(path: string): boolean
  readonly sessions: Sessions
  /** The window went to the copy of the conversation: the one that keeps the record of moves is told. */
  onCopied?(from: string, copy: string): void
  /** The record of a move could not be kept: said as a warning, the move itself stands. */
  warn?(message: string): void
  switchTo(file: string): Promise<{ cancelled: boolean }>
  remove(file: string): void
}

/** A folder's last part: its name. */
export const folderName = (folder: string): string => folder.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || folder

/** Whether two names are one folder's: either slash, none at the end, and no case where the system has none. */
export function sameFolder(one: string, other: string, platform: NodeJS.Platform): boolean {
  const key = (path: string): string => {
    const plain = path.replace(/\\/g, "/").replace(/\/+$/, "")
    return platform === "win32" || platform === "darwin" ? plain.toLowerCase() : plain
  }
  return key(one) === key(other)
}

/** The move asked for: the one 📍 left waiting, else the folder written after the command (a new chat there). */
export function moveRequest(waiting: MoveRequest | undefined, typed: string): MoveRequest | undefined {
  if (waiting) return waiting
  const folder = typed.trim().replace(/^(["'])(.*)\1$/, "$2").trim()
  return folder ? { folder, kind: "new" } : undefined
}

/**
 * Moves the window's work to a folder. Gives what went wrong, to be said; nothing when it moved. A session
 * written for a switch that was cancelled is removed; after one that failed it is left, since the window may
 * be in it by then.
 */
export async function moveSession(input: MoveInput): Promise<string> {
  const { folder } = input
  if (!input.isFolder(folder)) return `no es una carpeta: ${folder}`
  try {
    const from = input.kind === "keep" && input.current && input.isFile(input.current) ? input.current : undefined
    if (input.kind === "follow" && input.target) {
      // The copy exists: it is switched to as it is, and it is not removed if the switch is cancelled.
      return (await input.switchTo(input.target)).cancelled ? `no pasé a ${folder}: se canceló` : ""
    }
    const written = from ? await input.sessions.copy(from, folder) : await input.sessions.fresh(folder)
    if (!(await input.switchTo(written)).cancelled) {
      // The copy is where the window went: only now is it the conversation's place.
      if (from) {
        try {
          input.onCopied?.(from, written)
        } catch (error) {
          // The move happened: that the record failed is said on its own.
          input.warn?.(`no pude anotar que la conversación sigue en ${folder}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      return ""
    }
    input.remove(written)
    return `no pasé a ${folder}: se canceló`
  } catch (error) {
    return `no pude pasar a ${folder}: ${error instanceof Error ? error.message : String(error)}`
  }
}

/** Pi's keeper of sessions, as its package exports it. */
interface PiSessionManager {
  getSessionFile(): string | undefined
  getSessionDir(): string
  getHeader(): unknown
}
interface PiSessionManagers {
  create(cwd: string, sessionDir?: string): PiSessionManager
  forkFrom(source: string, targetCwd: string, sessionDir?: string): PiSessionManager
}

/** Pi's own package: Pi gives an extension its copy under this name, at run time alone. */
const PI_PACKAGE = "@earendil-works/pi-coding-agent"

/**
 * The sessions as Pi itself names, places and writes them (its `SessionManager`): a session of another folder
 * goes where Pi keeps that folder's, or in the one folder the person keeps all in (`--session-dir`).
 */
export function piSessions(now: { readonly cwd: string; readonly sessionDir: string | undefined }, load: () => Promise<unknown> = () => import(PI_PACKAGE)): Sessions {
  const managers = async (): Promise<PiSessionManagers> => {
    const all = ((await load()) as { SessionManager?: PiSessionManagers }).SessionManager
    if (!all) throw new Error("Pi no dio su gestor de sesiones")
    return all
  }
  const ownDir = (all: PiSessionManagers): string | undefined =>
    now.sessionDir && !sameFolder(now.sessionDir, all.create(now.cwd).getSessionDir(), process.platform) ? now.sessionDir : undefined
  const fileOf = (session: PiSessionManager): string => {
    const file = session.getSessionFile()
    if (!file) throw new Error("Pi no guarda las sesiones")
    return file
  }
  return {
    async fresh(folder) {
      const all = await managers()
      const session = all.create(folder, ownDir(all))
      const file = fileOf(session)
      // Pi writes a session once something is said in it; to be switched to, its first line (which names its folder) must be there.
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, `${JSON.stringify(session.getHeader())}\n`, { flag: "wx" })
      return file
    },
    async copy(from, folder) {
      const all = await managers()
      return fileOf(all.forkFrom(from, folder, ownDir(all)))
    },
  }
}
