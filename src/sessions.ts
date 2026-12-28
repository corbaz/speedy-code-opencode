/**
 * The sessions OpenCode keeps, as the footer's menu lists them.
 *
 * The host answers `session.list` with the newest sessions of every folder, a page at a time; this
 * module keeps the ones a person opened in the project the session works in, newest first, with what a
 * row shows.
 */

/** One session in the menu: its id, its title, its folder's name and when it last changed (ms since 1970). */
export interface SessionRow {
  readonly id: string
  readonly title: string
  readonly folder: string
  readonly updated: number
}

/** How many sessions the menu lists. */
export const SESSIONS_LENGTH = 60

/** The title of a session the host gave none. */
export const UNTITLED = "(sin título)"

/**
 * The rows of the host's answer to `session.list`: the sessions with an id,
 * the ones an agent opened under another left out, and those of a folder that is not `isMine`, newest first.
 */
export function sessionRowsOf(answer: unknown, isMine: (folder: string) => boolean = () => true): SessionRow[] {
  const list = (answer as { data?: unknown } | undefined)?.data
  if (!Array.isArray(list)) return []
  const rows: SessionRow[] = []
  for (const one of list as Array<Record<string, unknown>>) {
    if (!one || typeof one.id !== "string" || one.parentID) continue
    const time = (one.time ?? {}) as { created?: unknown; updated?: unknown }
    const updated = typeof time.updated === "number" ? time.updated : typeof time.created === "number" ? time.created : 0
    const directory = (one.location as { directory?: unknown } | undefined)?.directory
    if (!isMine(typeof directory === "string" ? directory : "")) continue
    const folder = typeof directory === "string" ? (directory.split(/[\\/]/).filter(Boolean).pop() ?? "") : ""
    const title = typeof one.title === "string" && one.title.trim() ? one.title.trim() : UNTITLED
    rows.push({ id: one.id, title, folder, updated })
  }
  return rows.sort((a, b) => b.updated - a.updated).slice(0, SESSIONS_LENGTH)
}

/** How many sessions a page of the host's holds, and how many pages are read at most. */
const PAGE_LENGTH = 200
const PAGES_MOST = 25

/**
 * The sessions of the project the session works in (`isMine`), newest first: the host's list, page after page, as
 * it gives the newest of every folder, until there are as many as the menu lists. A page that fails ends it, with
 * what was read; the first one that fails is thrown.
 */
export async function projectSessions(list: (input: { limit: number; cursor?: string }) => Promise<unknown>, isMine: (folder: string) => boolean): Promise<SessionRow[]> {
  const rows: SessionRow[] = []
  let cursor: string | undefined
  for (let page = 0; page < PAGES_MOST && rows.length < SESSIONS_LENGTH; page++) {
    const answer = await list({ limit: PAGE_LENGTH, ...(cursor === undefined ? {} : { cursor }) }).catch((error: unknown) => {
      if (page === 0) throw error
      return undefined
    })
    rows.push(...sessionRowsOf(answer, isMine).filter((row) => !rows.some((one) => one.id === row.id)))
    const next = (answer as { cursor?: { next?: unknown } } | undefined)?.cursor?.next
    if (typeof next !== "string" || !next || next === cursor) break
    cursor = next
  }
  return rows.sort((a, b) => b.updated - a.updated).slice(0, SESSIONS_LENGTH)
}

/** When a session last changed, as the menu writes it: `dd/mm hh:mm`, in this machine's time. */
export function sessionStamp(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return ""
  const at = new Date(ms)
  const two = (value: number) => String(value).padStart(2, "0")
  return `${two(at.getDate())}/${two(at.getMonth() + 1)} ${two(at.getHours())}:${two(at.getMinutes())}`
}
