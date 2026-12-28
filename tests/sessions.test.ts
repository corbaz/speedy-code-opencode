import { describe, expect, test } from "bun:test"

import { inProject, type GitMarks } from "../src/history"
import { SESSIONS_LENGTH, UNTITLED, projectSessions, sessionRowsOf, sessionStamp } from "../src/sessions"

describe("sessionRowsOf", () => {
  test("keeps the sessions a person opened, newest first, each with its folder's name", () => {
    const answer = {
      data: [
        { id: "a", title: " Facturas ", time: { created: 1000, updated: 3000 }, location: { directory: "C:\\Users\\ana\\ahorro" } },
        { id: "b", title: "", time: { created: 5000 }, location: { directory: "/Users/ana/proyectos/web/" } },
        { id: "c", title: "de un agente", parentID: "a", time: { updated: 9000 } },
        { title: "sin id", time: { updated: 9500 } },
        { id: "d", title: "sin fecha" },
      ],
    }
    expect(sessionRowsOf(answer)).toEqual([
      { id: "b", title: UNTITLED, folder: "web", updated: 5000 },
      { id: "a", title: "Facturas", folder: "ahorro", updated: 3000 },
      { id: "d", title: "sin fecha", folder: "", updated: 0 },
    ])
  })

  test("an answer that is not a list gives none", () => {
    expect(sessionRowsOf(undefined)).toEqual([])
    expect(sessionRowsOf({ data: "no" })).toEqual([])
  })
})

/** A disk with a repository, a worktree of it apart, a repository inside another, and folders of none. */
const marks: GitMarks = (() => {
  const dirs = ["c:/www/app/.git", "c:/www/app/vendor/otro/.git", "c:/www/web/.git"]
  const files: Record<string, string> = {
    "c:/www/app-copia/.git": "gitdir: C:/www/app/.git/worktrees/copia\n",
    "c:/www/app/.git/worktrees/copia/gitdir": "C:/www/app-copia/.git\n",
    // As git writes them with `worktree.useRelativePaths`.
    "c:/www/app-otra/.git": "gitdir: ../app/.git/worktrees/otra\n",
    "c:/www/app/.git/worktrees/otra/gitdir": "../../../../app-otra/.git\n",
  }
  const plain = (path: string) => path.replace(/\\/g, "/").toLowerCase()
  return {
    stat: (path) => (dirs.includes(plain(path)) ? { isDirectory: () => true } : files[plain(path)] !== undefined ? { isDirectory: () => false } : undefined),
    read: (path) => files[plain(path)] ?? "",
    list: (path) => {
      if (plain(path) !== "c:/www/app/.git/worktrees") throw new Error("ENOENT")
      return ["copia", "otra"]
    },
  }
})()

describe.skipIf(process.platform !== "win32")("inProject: the folders of one project", () => {
  test("a repository's: its own, the ones inside it and its worktrees', whatever the case and the bars; not another's, nor one inside it that is its own", () => {
    const isMine = inProject("C:\\www\\app\\src", marks)
    expect(["C:/www/app", "c:\\WWW\\app\\src\\ui", "C:/www/app/ya-no-esta", "C:/www/app-copia", "C:/www/app-otra"].map(isMine)).toEqual([true, true, true, true, true])
    expect(["C:/www/web", "C:/www", "C:/www/app/vendor/otro", "C:/www/application", ""].map(isMine)).toEqual([false, false, false, false, false])
    // From a worktree, the same project.
    expect(["C:/www/app/src", "C:/www/app-copia"].map(inProject("C:/www/app-copia", marks))).toEqual([true, true])
  })

  test("a folder of no repository is a project alone", () => {
    const isMine = inProject("C:\\www", marks)
    expect(["c:/www/", "C:/www/app", "C:/www/notas"].map(isMine)).toEqual([true, false, false])
  })
})

describe("projectSessions", () => {
  const session = (id: string, directory: string, updated: number) => ({ id, title: id, time: { updated }, location: { directory } })
  const isMine = (folder: string) => folder.startsWith("/srv/app")

  test("lists the sessions of the project alone, page after page of the host's, which gives the newest of every folder", async () => {
    const asked: unknown[] = []
    const pages = [
      { data: [session("a", "/srv/web", 9), session("b", "/srv/app", 8)], cursor: { next: "dos" } },
      { data: [session("c", "/srv/web", 7), session("d", "/srv/app/src", 6)], cursor: {} },
    ]
    const found = await projectSessions(async (input) => (asked.push(input), pages[asked.length - 1]), isMine)
    expect(found.map((row) => row.id)).toEqual(["b", "d"])
    expect(asked).toEqual([{ limit: 200 }, { limit: 200, cursor: "dos" }])
  })

  test("stops at the most the menu lists, and keeps what it read when a page fails or the host gives the same one again", async () => {
    let turn = 0
    const many = await projectSessions(async () => ({ data: Array.from({ length: 40 }, (_, at) => session(`${turn}-${at}`, "/srv/app", 1000 - turn * 40 - at)), cursor: { next: `${++turn}` } }), isMine)
    expect([many.length, turn]).toEqual([SESSIONS_LENGTH, 2])
    const failed = await projectSessions(async (input) => {
      if (input.cursor) throw new Error("InvalidCursorError")
      return { data: [session("a", "/srv/app", 1)], cursor: { next: "x" } }
    }, isMine)
    expect(failed.map((row) => row.id)).toEqual(["a"])
    let asks = 0
    await projectSessions(async () => (asks++, { data: [session("a", "/srv/web", 1)], cursor: { next: "x" } }), isMine)
    expect(asks).toBe(2)
  })
})

describe("sessionStamp", () => {
  test("writes the day, the month and the time of this machine", () => {
    expect(sessionStamp(new Date(2026, 10, 7, 9, 5).getTime())).toBe("07/11 09:05")
  })

  test("nothing of a moment not given", () => {
    expect(sessionStamp(0)).toBe("")
  })
})
