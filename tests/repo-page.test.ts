import { describe, expect, test } from "bun:test"

import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createRepoOpener, repoPage, repoPageOf } from "../src/repo-page"

describe("the repository's page on the web, by its remote", () => {
  test("of GitHub or of any other site, by https or by ssh, with no user nor key in it, and nothing a shell reads", () => {
    const pages: ReadonlyArray<readonly [string, string]> = [
      ["https://github.com/ana/fotos.git", "https://github.com/ana/fotos"],
      ["https://ana:clave@github.com/ana/fotos.git", "https://github.com/ana/fotos"],
      ["git@github.com:ana/fotos.git", "https://github.com/ana/fotos"],
      ["ssh://git@ssh.github.com:443/ana/fotos.git", "https://github.com/ana/fotos"],
      ["ssh://git@git.casa.com:2222/ana/fotos.git", "https://git.casa.com/ana/fotos"],
      ["git@gitlab.com:grupo/equipo/fotos.git", "https://gitlab.com/grupo/equipo/fotos"],
      ["http://git.casa.com:8080/ana/fotos/", "http://git.casa.com:8080/ana/fotos"],
      ["git@ssh.dev.azure.com:v3/casa/Mi%20Proyecto/fotos", "https://dev.azure.com/casa/Mi%20Proyecto/_git/fotos"],
      ["https://casa@dev.azure.com/casa/web/_git/fotos", "https://dev.azure.com/casa/web/_git/fotos"],
      ["https://github.com/ana/x'; calc '.git", "https://github.com/ana/x%27%3B%20calc%20%27"],
      ["https://github.com/ana/a’bñ.git", "https://github.com/ana/a%E2%80%99b%C3%B1"],
    ]
    expect(pages.map(([remote]) => repoPage(remote))).toEqual(pages.map(([, page]) => page))
  })

  test("a remote that is a folder, or a name of ssh's own settings, has none", () => {
    for (const remote of ["", "C:\\repos\\fotos.git", "C:/repos/fotos", "\\\\casa\\repos\\fotos", "/srv/fotos.git", "../fotos", "file:///srv/fotos.git", "casa:ana/fotos.git"]) expect(repoPage(remote)).toBe("")
  })

  test("the remote the branch follows first, then origin, then any other that has a page", () => {
    const listed = [
      "copia\t/srv/fotos.git (fetch)",
      "copia\t/srv/fotos.git (push)",
      "origin\tgit@github.com:ana/fotos.git (fetch)",
      "origin\tgit@github.com:ana/fotos.git (push)",
      "eva\thttps://gitlab.com/eva/fotos.git (fetch) [blob:none]",
    ].join("\r\n")
    expect(repoPageOf(listed, "eva")).toBe("https://gitlab.com/eva/fotos")
    expect(repoPageOf(listed, "")).toBe("https://github.com/ana/fotos")
    // One of a folder, and one that is not there, give way to origin.
    expect(repoPageOf(listed, "copia")).toBe("https://github.com/ana/fotos")
    expect(repoPageOf(listed, ".")).toBe("https://github.com/ana/fotos")
    expect(repoPageOf("eva\thttps://gitlab.com/eva/fotos.git (fetch)", "")).toBe("https://gitlab.com/eva/fotos")
    // A branch can follow an address itself.
    expect(repoPageOf("", "https://gitlab.com/eva/fotos.git")).toBe("https://gitlab.com/eva/fotos")
    expect(repoPageOf("", "")).toBe("")
  })

  test("it is opened once asked of git, and what kept it from opening is said", async () => {
    const asked: string[][] = []
    const opened: string[] = []
    const git = (remotes: string) => async (args: readonly string[]) => {
      asked.push([...args])
      return args.includes("remote") ? remotes : "origin\n"
    }
    const open = (link: string) => opened.push(link) > 0
    expect(await createRepoOpener({ git: git("origin\tgit@github.com:ana/fotos.git (fetch)\n"), open })("C:/fotos", "arreglo/uno")).toBe("")
    expect(opened).toEqual(["https://github.com/ana/fotos"])
    expect(asked).toEqual([["-C", "C:/fotos", "remote", "-v"], ["-C", "C:/fotos", "config", "--get", "branch.arreglo/uno.remote"]])
    expect(await createRepoOpener({ git: git(""), open })("C:/fotos", "main")).toBe("este repo no tiene una página web")
    expect(opened).toHaveLength(1)
    expect(await createRepoOpener({ git: git("origin\thttps://github.com/ana/fotos (fetch)"), open: () => false })("C:/fotos", "main")).toBe("no pude abrir https://github.com/ana/fotos")
    // Git failing, or not answering in time, is not a repository with no page.
    expect(await createRepoOpener({ git: async () => undefined, open })("C:/fotos", "main")).toBe("no pude leer los remotos de este repo")
    // With git's own, a branch that follows nothing makes its question fail, and the page is still found.
    const folder = mkdtempSync(join(tmpdir(), "speedy-repo-"))
    try {
      const openRepo = createRepoOpener({ open })
      expect(await openRepo(folder, "main")).toBe("no pude leer los remotos de este repo")
      Bun.spawnSync(["git", "-C", folder, "init", "-q", "-b", "main"])
      expect(await openRepo(folder, "main")).toBe("este repo no tiene una página web")
      Bun.spawnSync(["git", "-C", folder, "remote", "add", "origin", "git@github.com:eva/fotos.git"])
      expect([await openRepo(folder, "main"), opened.at(-1)]).toEqual(["", "https://github.com/eva/fotos"])
    } finally {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  })

  test("the second click of a double click opens it no more; one after the pause does", async () => {
    const opened: string[] = []
    let now = 50_000
    const openRepo = createRepoOpener({ git: async () => "origin\tgit@github.com:ana/fotos.git (fetch)", open: (link) => opened.push(link) > 0, now: () => now })
    const both = [openRepo("C:/fotos", "main")]
    now += 150
    both.push(openRepo("C:/fotos", "main"))
    expect([await Promise.all(both), opened.length]).toEqual([["", ""], 1])
    // Another folder's is another one: the pause is not its own.
    await openRepo("C:/otra", "main")
    expect(opened).toHaveLength(2)
    now += 3000
    await openRepo("C:/otra", "main")
    expect(opened).toHaveLength(3)
  })

  test("after a failure the next click asks again at once, and one that fails late leaves another folder's pause alone", async () => {
    const opened: string[] = []
    const answers: ((listed: string | undefined) => void)[] = []
    const git = (args: readonly string[]) => (args.includes("remote") ? new Promise<string | undefined>((done) => answers.push(done)) : Promise.resolve(undefined))
    const openRepo = createRepoOpener({ git, open: (link) => opened.push(link) > 0, now: () => 50_000 })
    const listed = "origin\tgit@github.com:ana/fotos.git (fetch)"
    const late = openRepo("C:/fotos", "main")
    const other = openRepo("C:/otra", "main")
    answers[0]?.(undefined)
    expect(await late).toBe("no pude leer los remotos de este repo")
    // The second of a double click on the other folder, still its own pause's.
    expect(await openRepo("C:/otra", "main")).toBe("")
    answers[1]?.(listed)
    expect([await other, answers.length, opened.length]).toEqual(["", 2, 1])
    const again = openRepo("C:/fotos", "main")
    answers[2]?.(undefined)
    await again
    const third = openRepo("C:/fotos", "main")
    answers[3]?.(listed)
    expect([await third, opened.length]).toEqual(["", 2])
  })
})
