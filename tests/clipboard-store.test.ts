import { describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const python = Bun.which("python3") ?? Bun.which("python")
const script = join(import.meta.dir, "..", "engine", "clipboard.py")

type History = {
  next: number
  texts: Array<{ id: number; text: string; at: string }>
  images: Array<{ id: number; file: string; width: number; height: number; thumb: { width: number; height: number; pixels: string[] } }>
}

/** Runs clipboard.py with its arguments and stdin; what it says. */
async function run(args: string[], input: Uint8Array | string): Promise<string> {
  const child = Bun.spawn([python ?? "python", script, ...args], { stdin: "pipe", stdout: "pipe", stderr: "pipe" })
  child.stdin.write(input)
  child.stdin.end()
  const out = await new Response(child.stdout).text()
  await child.exited
  return out.trim()
}

const history = (folder: string): History => JSON.parse(readFileSync(join(folder, "history.json"), "utf8"))

/** A width x height image, its left half one color and its right half another, as RGB bytes. */
function halves(width: number, height: number, left: number[], right: number[]) {
  const pixels = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) pixels.set(x < width / 2 ? left : right, (y * width + x) * 3)
  return pixels
}

describe.skipIf(!python)("the clipboard's history", () => {
  test("keeps texts newest first, once each, 15 at most, and no blank one", async () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-clipboard-"))
    try {
      expect(await run(["add-text", folder], "uno á ñ")).toBe("kept")
      expect(await run(["add-text", folder], "dos\nlíneas")).toBe("kept")
      expect(await run(["add-text", folder], "   \n")).toBe("none")
      // The same text again goes back to the top.
      expect(await run(["add-text", folder], "uno á ñ")).toBe("kept")
      expect(history(folder).texts.map((one) => one.text)).toEqual(["uno á ñ", "dos\nlíneas"])
      for (let i = 1; i <= 16; i++) await run(["add-text", folder], `texto ${i}`)
      const texts = history(folder).texts
      expect(texts.length).toBe(15)
      expect(texts[0]?.text).toBe("texto 16")
      expect(texts[14]?.text).toBe("texto 2")
      expect(texts[0]?.at).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d$/)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 60000)

  test("copies kept at the same time are all kept: each waits its turn at the history, none undoes another", async () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-clipboard-"))
    try {
      const said = await Promise.all(Array.from({ length: 12 }, (_, i) => run(["add-text", folder], `junto ${i}`)))
      expect(said).toEqual(Array.from({ length: 12 }, () => "kept"))
      expect(history(folder).texts.map((one) => one.text).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `junto ${i}`).sort())
      // The hold is let go: nothing of it stays in the folder.
      expect(existsSync(join(folder, "history.lock"))).toBe(false)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 60000)

  test("keeps images as PNG files with a thumb, once each, and lets the 13th oldest go from the disk", async () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-clipboard-"))
    try {
      expect(await run(["add-image", folder, "40", "20"], halves(40, 20, [255, 0, 0], [0, 0, 255]))).toBe("kept")
      const [first] = history(folder).images
      expect(first).toMatchObject({ width: 40, height: 20, file: "images/1.png" })
      // Its thumb fits 32 x 20 pixels with the image's shape, in an even number of rows: 32 x 16 here.
      expect(first?.thumb).toMatchObject({ width: 32, height: 16 })
      expect(first?.thumb.pixels.length).toBe(32 * 16)
      expect(first?.thumb.pixels[0]).toBe("ff0000")
      expect(first?.thumb.pixels[31]).toBe("0000ff")
      const png = readFileSync(join(folder, "images", "1.png"))
      expect([...png.subarray(1, 4)].map((c) => String.fromCharCode(c)).join("")).toBe("PNG")
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([40, 20])
      // A tall one keeps its shape too.
      await run(["add-image", folder, "10", "40"], halves(10, 40, [0, 255, 0], [0, 255, 0]))
      expect(history(folder).images[0]?.thumb).toMatchObject({ width: 5, height: 20 })
      // The first again goes back to the top, with its file and number.
      await run(["add-image", folder, "40", "20"], halves(40, 20, [255, 0, 0], [0, 0, 255]))
      expect(history(folder).images.map((one) => one.id)).toEqual([1, 2])
      for (let i = 0; i < 12; i++) await run(["add-image", folder, "4", "2"], halves(4, 2, [i, i, i], [9, 9, 9]))
      const images = history(folder).images
      expect(images.length).toBe(12)
      expect(images.some((one) => one.id === 1 || one.id === 2)).toBe(false)
      expect(readdirSync(join(folder, "images")).length).toBe(12)
      expect(existsSync(join(folder, "images", "1.png"))).toBe(false)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 120000)
  test("clear forgets every text, or every image and its file, and leaves the other kind", async () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-clipboard-"))
    try {
      await run(["add-text", folder], "uno")
      await run(["add-image", folder, "4", "2"], halves(4, 2, [0, 255, 0], [0, 0, 0]))
      expect(await run(["clear", folder, "texts"], "")).toBe("cleared")
      expect(history(folder).texts).toEqual([])
      expect(history(folder).images.length).toBe(1)
      expect(await run(["clear", folder, "images"], "")).toBe("cleared")
      expect(history(folder).images).toEqual([])
      expect(readdirSync(join(folder, "images"))).toEqual([])
      // Ids go on from where they were: a copy after the clearing is never taken for one before it.
      await run(["add-text", folder], "dos")
      expect(history(folder).texts[0]?.id).toBe(3)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 60000)
  test("forget lets one image go, its file too, and leaves the others", async () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-clipboard-"))
    try {
      await run(["add-image", folder, "4", "2"], halves(4, 2, [1, 1, 1], [0, 0, 0]))
      await run(["add-image", folder, "4", "2"], halves(4, 2, [2, 2, 2], [0, 0, 0]))
      expect(await run(["forget", folder, "images", "1"], "")).toBe("forgot")
      expect(history(folder).images.map((one) => one.id)).toEqual([2])
      expect(readdirSync(join(folder, "images"))).toEqual(["2.png"])
      expect(await run(["forget", folder, "images", "1"], "")).toBe("none")
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 60000)
  test("an image kept says its number in the history: the same one for the same image, none when there is no image", async () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-clipboard-"))
    try {
      // What keep-image says of the clipboard's image, by the pixels it would read there.
      const code = [
        "import sys",
        "sys.path.insert(0, sys.argv[1])",
        "import clipboard",
        "folder = sys.argv[2]",
        "said = [clipboard.kept_said(clipboard.add_image(folder, 2, 1, bytearray(pixels))) for pixels in ([1, 2, 3, 4, 5, 6], [9, 9, 9, 9, 9, 9], [1, 2, 3, 4, 5, 6])]",
        "said.append(clipboard.kept_said(clipboard.add_image(folder, 0, 0, bytearray())))",
        "print('|'.join(said))",
      ].join("\n")
      const child = Bun.spawn([python ?? "python", "-c", code, join(import.meta.dir, "..", "engine"), folder], { stdout: "pipe", stderr: "pipe" })
      const out = (await new Response(child.stdout).text()).trim()
      await child.exited
      expect(out).toBe("kept 1|kept 2|kept 1|none")
      // The one kept twice is one file, back at the top.
      expect(history(folder).images.map((one) => one.file)).toEqual(["images/1.png", "images/2.png"])
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 60000)
  // A holder as another program's watcher: it takes the lock, writes watch.owner as told, and goes when
  // watch.quit names it, as every watcher does.
  const HOLDER = [
    "import msvcrt, os, sys, time",
    "folder, owner = sys.argv[1], sys.argv[2]",
    "os.makedirs(folder, exist_ok=True)",
    "lock = open(os.path.join(folder, 'watch.lock'), 'a+b'); lock.seek(0); msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)",
    "open(os.path.join(folder, 'watch.owner'), 'w').write(owner % os.getpid())",
    "print('holding', flush=True)",
    "quit = os.path.join(folder, 'watch.quit')",
    "while not (os.path.exists(quit) and open(quit).read() == str(os.getpid())): time.sleep(0.2)",
  ].join(String.fromCharCode(10))

  /** Starts a holder, then the watcher; whether the holder still runs `seconds` later, and what watch.owner says. */
  async function contest(owner: string, seconds: number) {
    const folder = mkdtempSync(join(tmpdir(), "speedy-clipboard-"))
    const holder = Bun.spawn([python ?? "python", "-c", HOLDER, folder, owner], { stdout: "pipe" })
    const reader = holder.stdout.getReader()
    await reader.read()
    const watcher = Bun.spawn([python ?? "python", "-u", script, "watch", folder], { stdout: "ignore", stderr: "ignore" })
    await Bun.sleep(seconds * 1000)
    const held = holder.exitCode === null
    const said = readFileSync(join(folder, "watch.owner"), "utf8").split(" ")
    watcher.kill()
    holder.kill()
    await Promise.all([watcher.exited, holder.exited])
    rmSync(folder, { recursive: true, force: true })
    return { held, said }
  }

  test.skipIf(process.platform !== "win32")("a watcher takes the folder from an older one of another program, and waits for one as new", async () => {
    // One from before versions (watch.owner with no version) is asked to go: a session not reloaded since an
    // update never keeps the new code from watching.
    const older = await contest("99999 %d", 4)
    expect(older.held).toBe(false)
    expect(older.said.length).toBe(3)
    // One of the same version, of another program, keeps the folder: the new one waits its turn.
    const version = /^VERSION = (\d+)/m.exec(readFileSync(script, "utf8"))?.[1]
    const same = await contest(`99999 %d ${version}`, 4)
    expect(same.held).toBe(true)
    expect(same.said[0]).toBe("99999")
  }, 60000)
})
