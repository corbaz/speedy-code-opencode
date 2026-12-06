import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const python = Bun.which("python3") ?? Bun.which("python")
const engine = join(import.meta.dir, "..", "engine")

// The names of the files view_readers.siblings gives for a file of `folder`, one per line.
async function siblings(folder: string, name: string): Promise<string[]> {
  const lines = "import os, view_readers\nfor one in view_readers.siblings(os.path.join(sys.argv[2], sys.argv[3])): print(os.path.basename(one))"
  const child = Bun.spawn([python ?? "python", "-c", `import sys; sys.path.insert(0, sys.argv[1])\n${lines}`, engine, folder, name], {
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    stdout: "pipe",
    stderr: "pipe",
  })
  const out = await new Response(child.stdout).text()
  expect(await child.exited).toBe(0)
  return out.split(/\r?\n/).filter(Boolean)
}

describe.skipIf(!python)("the popup's arrows on macOS", () => {
  test("a picture, a sound or a video goes through the pictures, sounds and videos of its folder, all together, by name as the explorer lists them", async () => {
    const root = mkdtempSync(join(tmpdir(), "speedy-siblings-"))
    try {
      for (const name of ["img10.PNG", "img2.png", "img1.png", ".oculta.png", "foto.jpg", "a.wav", "b.mp3", "notas.txt", "v.mp4", "index.d.mts"]) {
        writeFileSync(join(root, name), "")
      }
      // Numbers by their value, whatever the case; a hidden one is left out; pictures, sounds and videos together.
      const all = ["a.wav", "b.mp3", "foto.jpg", "img1.png", "img2.png", "img10.PNG", "v.mp4"]
      expect(await siblings(root, "img2.png")).toEqual(all)
      expect(await siblings(root, "a.wav")).toEqual(all)
      expect(await siblings(root, "v.mp4")).toEqual(all)
      // A file of any other kind has none; a TypeScript declaration is code, though `.mts` is a video's.
      expect(await siblings(root, "notas.txt")).toEqual([])
      expect(await siblings(root, "index.d.mts")).toEqual([])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
