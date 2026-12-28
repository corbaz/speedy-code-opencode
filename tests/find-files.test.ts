import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const python = Bun.which("python3") ?? Bun.which("python")
const script = join(import.meta.dir, "..", "engine", "find_files.py")

// The files find_files.py says it found under `root`, as paths from it.
async function find(root: string, pattern: string): Promise<string[]> {
  const child = Bun.spawn([python ?? "python", script], {
    env: { ...process.env, SPEEDY_ROOT: root, SPEEDY_PATTERN: pattern, SPEEDY_FIRST: "" },
    stdout: "pipe",
    stderr: "pipe",
  })
  const out = await new Response(child.stdout).text()
  expect(await child.exited).toBe(0)
  const lines = out.trim().split("\n").map((line) => JSON.parse(line))
  expect(lines.at(-1).done).toBe(true)
  const base = root.replaceAll("\\", "/")
  return lines.flatMap((line) => line.paths as string[]).map((path) => path.slice(base.length + 1)).sort()
}

describe.skipIf(!python)("the search behind the explorer's filter", () => {
  test("finds the files that match, and leaves node_modules and .git unread wherever they are", async () => {
    const root = mkdtempSync(join(tmpdir(), "speedy-find-"))
    try {
      for (const folder of ["docs", "app/node_modules/pkg", "app/.git/objects", "app/src"]) mkdirSync(join(root, folder), { recursive: true })
      for (const file of ["docs/a.pdf", "docs/b.txt", "app/node_modules/pkg/c.pdf", "app/.git/objects/d.pdf", "app/src/e.PDF"]) writeFileSync(join(root, file), "")
      expect(await find(root, "*.pdf")).toEqual(["app/src/e.PDF", "docs/a.pdf"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a folder of one's own called Windows is searched: only the disk's own is left unread", async () => {
    const root = mkdtempSync(join(tmpdir(), "speedy-find-"))
    try {
      mkdirSync(join(root, "Windows"))
      writeFileSync(join(root, "Windows", "a.pdf"), "")
      expect(await find(root, "*.pdf")).toEqual(["Windows/a.pdf"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("patterns joined with && all match a name, with || either does, && first", async () => {
    const root = mkdtempSync(join(tmpdir(), "speedy-find-"))
    try {
      for (const folder of ["boca/gol", "otra"]) mkdirSync(join(root, folder), { recursive: true })
      for (const file of ["la boca.mp4", "boca/b.mp3", "boca/gol/boca 2.mkv", "otra/boca.txt"]) writeFileSync(join(root, file), "")
      expect(await find(root, "boca && *.videos")).toEqual(["boca/gol/boca 2.mkv", "la boca.mp4"])
      expect(await find(root, "gol/ || *.audios")).toEqual(["boca/b.mp3", "boca/gol/"])
      expect(await find(root, '"boca" && txt || gol && *.videos')).toEqual(["otra/boca.txt"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a pattern with / or \ before or after it finds the folders by that name, and still looks inside them", async () => {
    const root = mkdtempSync(join(tmpdir(), "speedy-find-"))
    try {
      for (const folder of ["a/videos/videos", "b/Videos2", "c/other"]) mkdirSync(join(root, folder), { recursive: true })
      for (const file of ["a/videos/clip.mp4", "c/videos.txt"]) writeFileSync(join(root, file), "")
      // A folder found is said with `/` at its end.
      for (const pattern of ["videos/", "\\videos", "/videos", "videos\\"]) expect(await find(root, pattern)).toEqual(["a/videos/", "a/videos/videos/", "b/Videos2/"])
      // A pattern of files finds the folders by their names too.
      expect(await find(root, "videos")).toEqual(["a/videos/", "a/videos/videos/", "b/Videos2/", "c/videos.txt"])
      expect(await find(root, "*.mp4")).toEqual(["a/videos/clip.mp4"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("*.imagenes, *.videos and *.audios find every picture, video or sound by its extension, and no folder", async () => {
    const root = mkdtempSync(join(tmpdir(), "speedy-find-"))
    try {
      for (const folder of ["fotos/videos", "musica"]) mkdirSync(join(root, folder), { recursive: true })
      for (const file of ["fotos/a.JPG", "fotos/b.heic", "fotos/videos/c.mkv", "fotos/videos/d.mp4", "musica/e.mp3", "musica/f.tta", "musica/notas.txt", "videos.txt", "fotos/videos/index.d.mts", "fotos/videos/boda.MTS"]) writeFileSync(join(root, file), "")
      expect(await find(root, "*.imagenes")).toEqual(["fotos/a.JPG", "fotos/b.heic"])
      // Whatever the case or the accents, and the words alike.
      expect(await find(root, " *.Imágenes ")).toEqual(["fotos/a.JPG", "fotos/b.heic"])
      expect(await find(root, "*.fotos")).toEqual(["fotos/a.JPG", "fotos/b.heic"])
      // A TypeScript declaration is no video, though `.mts` is one's.
      expect(await find(root, "*.VIDEOS")).toEqual(["fotos/videos/boda.MTS", "fotos/videos/c.mkv", "fotos/videos/d.mp4"])
      expect(await find(root, "*.audios")).toEqual(["musica/e.mp3", "musica/f.tta"])
      expect(await find(root, "*.música")).toEqual(["musica/e.mp3", "musica/f.tta"])
      // Any other pattern is as it was.
      expect(await find(root, "*.txt")).toEqual(["musica/notas.txt", "videos.txt"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("held by its file it waits, saying nothing found; let go, it goes on and ends, and removes the file", async () => {
    const root = mkdtempSync(join(tmpdir(), "speedy-find-"))
    const pause = join(mkdtempSync(join(tmpdir(), "speedy-hold-")), "find.pause")
    try {
      writeFileSync(join(root, "a.pdf"), "")
      writeFileSync(pause, "1")
      const child = Bun.spawn([python ?? "python", script], {
        env: { ...process.env, SPEEDY_ROOT: root, SPEEDY_PATTERN: "*.pdf", SPEEDY_FIRST: "", SPEEDY_PAUSE: pause },
        stdout: "pipe",
        stderr: "pipe",
      })
      // Held from its first folder: a second later it has not ended.
      const ended = await Promise.race([child.exited.then(() => true), new Promise<boolean>((done) => setTimeout(() => done(false), 1000))])
      expect(ended).toBe(false)
      writeFileSync(pause, "0")
      const out = await new Response(child.stdout).text()
      expect(await child.exited).toBe(0)
      const lines = out.trim().split("\n").map((line) => JSON.parse(line))
      expect(lines.at(-1).done).toBe(true)
      expect(lines.flatMap((line) => line.paths as string[]).map((path) => path.split("/").pop())).toEqual(["a.pdf"])
      expect(existsSync(pause)).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
      rmSync(join(pause, ".."), { recursive: true, force: true })
    }
  })
})
