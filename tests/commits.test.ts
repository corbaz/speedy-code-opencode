import { afterAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { COMMIT_COUNT, NO_COMMITS, NOT_A_REPOSITORY, NOT_READ, commitMessage, commitParts, readCommits, shownFrom } from "../src/commits"
import { narrationRequest } from "../src/voices"

const scratch = mkdtempSync(join(tmpdir(), "speedy-commits-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

function git(dir: string, args: string[], date?: Date) {
  const stamp = date ? { GIT_AUTHOR_DATE: date.toISOString(), GIT_COMMITTER_DATE: date.toISOString() } : {}
  return execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    cwd: dir,
    env: { ...process.env, ...stamp },
    encoding: "utf8",
  })
}

function repository(name: string): string {
  const dir = join(scratch, name)
  mkdirSync(dir)
  git(dir, ["init", "-q"])
  return dir
}

describe("the commits of a folder", () => {
  test("newest first, the last 20, each with its short hash, subject, whole message and date", async () => {
    const dir = repository("many")
    for (let index = 1; index <= 22; index += 1) {
      const body = index === 22 ? ["-m", "Second paragraph, with the why."] : []
      git(dir, ["commit", "-q", "--allow-empty", "-m", `fix: change ${index}`, ...body], new Date(2026, 11, 14, 9, 4, index))
    }
    const list = await readCommits(dir)
    expect(list.kind).toBe("commits")
    if (list.kind !== "commits") return
    expect(list.commits).toHaveLength(COMMIT_COUNT)
    expect(list.commits.map((commit) => commit.subject).slice(0, 3)).toEqual(["fix: change 22", "fix: change 21", "fix: change 20"])
    expect(list.commits.at(-1)?.subject).toBe("fix: change 3")
    const newest = list.commits[0]!
    expect(newest.hash).toBe(git(dir, ["rev-parse", "--short=7", "HEAD"]).trim())
    expect(newest.hash).toHaveLength(7)
    expect(commitParts(newest)).toEqual({ description: "fix: change 22", stamp: "26-12-14_09-04-22" })
    expect(commitMessage(newest)).toBe("fix: change 22\n\nSecond paragraph, with the why.")
    expect(commitMessage(list.commits[1]!)).toBe("fix: change 21")
  })

  test("a folder that is not a repository, and a repository with no commits, say so", async () => {
    const plain = join(scratch, "plain")
    mkdirSync(plain)
    // Under the scratch folder, which is outside any repository.
    expect(await readCommits(plain)).toEqual({ kind: "not-repo" })
    expect(await readCommits(repository("empty"))).toEqual({ kind: "empty" })
    expect(NOT_A_REPOSITORY).toBe("  Esta carpeta no es un repositorio git.")
    expect(NO_COMMITS).toBe("  Esta carpeta no tiene commits.")
  })

  test("an English message is translated for a Spanish narrator, short subjects included", () => {
    const short = narrationRequest("fix: retry the upload", "es", "Spanish", "commit")
    expect(short?.text).toContain("Translate this reply into Spanish")
    expect(narrationRequest("Fix the login so that it is not lost when the page is reloaded", "es", "Spanish", "commit")).toBeDefined()
    // Already in the narrator's language: read as it is.
    expect(narrationRequest("Arregla el inicio de sesión para que no se pierda en la recarga de la página", "es", "Spanish", "commit")).toBeUndefined()
    // Another text of the same kind as before is read as it was: a short unknown phrase stays as it is.
    expect(narrationRequest("fix: retry the upload", "es", "Spanish", "whole")).toBeUndefined()
  })
})

describe("the row marked while a row's narration plays in the popup", () => {
  test("a commit's row stays the one marked; another row's narration is marked by its file; a narration of no row by none", () => {
    expect(shownFrom(true, "/a/x.mp3", "commit:abc1234")).toBe("commit:abc1234")
    expect(shownFrom(true, "/a/x.mp3", "clipboard")).toBe("/a/x.mp3")
    expect(shownFrom(true, "/a/x.mp3", "")).toBe("/a/x.mp3")
    expect(shownFrom(false, "/a/x.mp3", "commit:abc1234")).toBe("")
  })
})

describe("when git cannot be read", () => {
  const answers = (table: Record<string, { code: number; stdout?: string }>) => {
    const asked: Array<{ argv: readonly string[]; timeout: number | undefined }> = []
    const exec = async (argv: readonly string[], timeoutMs?: number) => {
      asked.push({ argv, timeout: timeoutMs })
      const line = argv.slice(3).join(" ")
      const found = Object.entries(table).find(([key]) => line.startsWith(key))?.[1]
      return { code: found?.code ?? 0, stdout: found?.stdout ?? "" }
    }
    return { exec, asked }
  }

  test("a git that fails or times out is not an empty repository: it says so", async () => {
    const inside = { code: 0, stdout: "true\n" }
    expect(NOT_READ).toBe("  No se pudieron leer los commits de esta carpeta.")
    // The log fails and HEAD is there: a real failure.
    const broken = answers({ "rev-parse --is-inside-work-tree": inside, "rev-parse --verify --quiet HEAD": { code: 0, stdout: "abc\n" }, log: { code: 128 } })
    expect(await readCommits("/x", broken.exec)).toEqual({ kind: "failed" })
    // A git that did not answer (timeout, cannot start): code -1, at either call.
    const slow = answers({ "rev-parse --is-inside-work-tree": { code: -1 } })
    expect(await readCommits("/x", slow.exec)).toEqual({ kind: "failed" })
    // No HEAD yet (exit 1, nothing printed): an empty repository.
    const fresh = answers({ "rev-parse --is-inside-work-tree": inside, "rev-parse --verify --quiet HEAD": { code: 1 } })
    expect(await readCommits("/x", fresh.exec)).toEqual({ kind: "empty" })
    // Not inside a work tree: git says so with 128.
    const outside = answers({ "rev-parse --is-inside-work-tree": { code: 128 } })
    expect(await readCommits("/x", outside.exec)).toEqual({ kind: "not-repo" })
  })

  test("each git call is given 3 seconds", async () => {
    const inside = { code: 0, stdout: "true\n" }
    const ok = answers({ "rev-parse --is-inside-work-tree": inside, "rev-parse --verify --quiet HEAD": { code: 0 }, log: { code: 0, stdout: `abc1234\u001f1\u001ffix\u001e` } })
    await readCommits("/x", ok.exec)
    expect(ok.asked.length).toBeGreaterThanOrEqual(2)
    expect(ok.asked.every((one) => one.timeout === 3000)).toBe(true)
  })

  test("the stamp is the committer's date, not the author's", async () => {
    const dir = repository("dates")
    const author = new Date(2020, 0, 2, 3, 4, 5)
    const committer = new Date(2026, 11, 14, 9, 4, 7)
    execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "x"], {
      cwd: dir,
      env: { ...process.env, GIT_AUTHOR_DATE: author.toISOString(), GIT_COMMITTER_DATE: committer.toISOString() },
    })
    const list = await readCommits(dir)
    if (list.kind !== "commits") throw new Error(list.kind)
    expect(commitParts(list.commits[0]!).stamp).toBe("26-12-14_09-04-07")
  })
})
