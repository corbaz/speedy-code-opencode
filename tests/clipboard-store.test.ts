import { describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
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

/** A GIF of a frame per color, the whole picture of it: each pixel after a clear code, so no table ever grows. */
function gif(width: number, height: number, frames: number[][]): Uint8Array {
  const word = (value: number) => [value & 255, value >> 8]
  const colors = [...frames, ...Array(4 - frames.length).fill([0, 0, 0])].flat()
  const picture = (index: number) => {
    const codes = Array(width * height).fill([4, index]).flat().concat(5)
    const bytes: number[] = []
    codes.forEach((code: number, at: number) => {
      for (let bit = 0; bit < 3; bit++) {
        const place = at * 3 + bit
        bytes[place >> 3] = (bytes[place >> 3] ?? 0) | (((code >> bit) & 1) << (place & 7))
      }
    })
    return [0x21, 0xf9, 4, 4, ...word(20), 0, 0, 0x2c, ...word(0), ...word(0), ...word(width), ...word(height), 0, 2, bytes.length, ...bytes, 0]
  }
  return new Uint8Array([...new TextEncoder().encode("GIF89a"), ...word(width), ...word(height), 0x91, 0, 0, ...colors, ...frames.flatMap((_, index) => picture(index)), 0x3b])
}

/** What clipboard.py is run with to have a clipboard of its own: a window station apart, never the person's. */
const OWN_CLIPBOARD = `
import ctypes, io, contextlib, os, struct, sys
from ctypes import wintypes
sys.path.insert(0, sys.argv[1])
import clipboard
folder, files = sys.argv[2], sys.argv[3]
user32 = ctypes.WinDLL('user32', use_last_error=True)
kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
user32.CreateWindowStationW.restype = ctypes.c_void_p
user32.CreateWindowStationW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p]
user32.SetProcessWindowStation.argtypes = [ctypes.c_void_p]
user32.SetClipboardData.argtypes = [wintypes.UINT, ctypes.c_void_p]
kernel32.GlobalAlloc.restype = kernel32.GlobalLock.restype = ctypes.c_void_p
kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
kernel32.GlobalLock.argtypes = kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
station = user32.CreateWindowStationW(None, 0, 0x37F, None)
if not station or not user32.SetProcessWindowStation(station):
    sys.exit('no window station of its own')
def put(**kinds):
    user32.OpenClipboard(None)
    user32.EmptyClipboard()
    for name, data in kinds.items():
        kind = {'files': 15, 'dib': 8}.get(name) or user32.RegisterClipboardFormatW(name)
        if name == 'files':
            data = struct.pack('<IiiII', 20, 0, 0, 0, 1) + chr(0).join(os.path.join(files, one) for one in data).encode('utf-16-le') + bytes(4)
        handle = kernel32.GlobalAlloc(2, len(data))
        ctypes.memmove(kernel32.GlobalLock(handle), data, len(data))
        kernel32.GlobalUnlock(handle)
        user32.SetClipboardData(kind, handle)
    user32.CloseClipboard()
dib = struct.pack('<IiiHHIIiiII', 40, 1, 1, 1, 24, 0, 4, 0, 0, 0, 0) + bytes([1, 2, 3, 0])
board = clipboard.Windows()
def watched():
    found = board.read()
    clipboard.keep(folder, found)
    return found[0]
def pressed(command):
    sys.argv = ['clipboard.py', command, folder]
    said = io.StringIO()
    with contextlib.redirect_stdout(said):
        clipboard.main()
    return said.getvalue().strip()
`

/** Runs `code` after OWN_CLIPBOARD, on a folder of copies and one of files: what it prints, by lines. */
async function onOwnClipboard(folder: string, files: string, code: string): Promise<string[]> {
  const child = Bun.spawn([python ?? "python", "-c", OWN_CLIPBOARD + code, join(import.meta.dir, "..", "engine"), folder, files], { stdout: "pipe", stderr: "pipe" })
  const [out, failed] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
  await child.exited
  expect(failed).toBe("")
  return out.trim().split(/\r?\n/)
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
  test.skipIf(process.platform !== "win32")("a GIF copied as a file is kept as it is, moving, once; other files are not", async () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-clipboard-"))
    const files = mkdtempSync(join(tmpdir(), "speedy-files-"))
    try {
      const moving = gif(8, 4, [[255, 0, 0], [0, 0, 255]])
      writeFileSync(join(files, "salud\u00f3 1.GIF"), moving)
      writeFileSync(join(files, "otro.gif"), gif(2, 2, [[0, 255, 0], [0, 0, 0]]))
      writeFileSync(join(files, "roto.gif"), "not a picture")
      writeFileSync(join(files, "foto.png"), "not looked at")
      const said = await onOwnClipboard(folder, files, `
for names in (['salud\\u00f3 1.GIF'], ['otro.gif'], ['salud\\u00f3 1.GIF'], ['salud\\u00f3 1.GIF', 'otro.gif'], ['foto.png'], ['roto.gif'], ['no-esta.gif']):
    put(files=names)
    print(watched())
# Beside a picture of it (a program that copies both), the file is the one that moves; marked, it is not kept.
put(files=['otro.gif'], dib=dib)
print(watched())
put(files=['foto.png'], dib=dib)
print(watched())
# A GIF that cannot be read leaves the picture copied beside it, as before.
put(files=['roto.gif'], dib=dib)
print(watched())
put(files=['salud\\u00f3 1.GIF'], ExcludeClipboardContentFromMonitorProcessing=bytes(4))
print(watched())
clipboard.GIF_LIMIT = 10
put(files=['salud\\u00f3 1.GIF'])
print(watched())
`)
      expect(said).toEqual(["gif", "gif", "gif", "skip", "skip", "gif", "gif", "gif", "image", "gif", "skip", "gif"])
      const { images } = history(folder)
      expect(images.map((one) => one.file)).toEqual(["images/3.png", "images/2.gif", "images/1.gif"])
      expect(readdirSync(join(folder, "images")).sort()).toEqual(["1.gif", "2.gif", "3.png"])
      expect(readFileSync(join(folder, "images", "1.gif")).equals(moving)).toBe(true)
      // Its thumb is the first frame's.
      expect(images[2]).toMatchObject({ width: 8, height: 4, thumb: { width: 32, height: 16 } })
      expect(new Set(images[2]?.thumb.pixels)).toEqual(new Set(["ff0000"]))
      // What was not kept is said in the log, by its reason alone.
      const log = readFileSync(join(folder, "watch.log"), "utf8")
      expect(log.match(/not kept: a GIF that could not be read, or over 32 MB/g)?.length).toBe(3)
      expect(log).not.toContain("salud")
    } finally {
      rmSync(folder, { recursive: true, force: true })
      rmSync(files, { recursive: true, force: true })
    }
  }, 60000)
  test.skipIf(process.platform !== "win32")("a button keeps the GIF file the clipboard holds, however it is marked, and says its number", async () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-clipboard-"))
    const files = mkdtempSync(join(tmpdir(), "speedy-files-"))
    try {
      writeFileSync(join(files, "a.gif"), gif(8, 4, [[255, 0, 0], [0, 0, 255]]))
      writeFileSync(join(files, "roto.gif"), "not a picture")
      const said = await onOwnClipboard(folder, files, `
put(files=['a.gif'], dib=dib, ExcludeClipboardContentFromMonitorProcessing=bytes(4))
print(pressed('keep-gif'), pressed('keep-image'), sep='|')
put(dib=dib)
print(pressed('keep-gif'), pressed('keep-image'), sep='|')
put(files=['roto.gif'], dib=dib)
print(pressed('keep-gif'), pressed('keep-image'), sep='|')
put(files=['a.gif', 'roto.gif'])
print(pressed('keep-gif'), pressed('keep-image'), sep='|')
`)
      expect(said).toEqual(["kept 1|kept 1", "none|kept 2", "none|kept 2", "none|none"])
      expect(history(folder).images.map((one) => one.file)).toEqual(["images/2.png", "images/1.gif"])
    } finally {
      rmSync(folder, { recursive: true, force: true })
      rmSync(files, { recursive: true, force: true })
    }
  }, 60000)
  // On macOS clipboard.js keeps it: run on a pasteboard of its own name, never the person's.
  test.skipIf(process.platform !== "darwin")("on a Mac a GIF copied in Finder is kept as it is, moving; other files are not", async () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-clipboard-"))
    const files = mkdtempSync(join(tmpdir(), "speedy-files-"))
    const board = `speedy-test-${process.pid}`
    const engine = join(files, "clipboard.js")
    const own = readFileSync(join(import.meta.dir, "..", "engine", "clipboard.js"), "utf8")
    writeFileSync(engine, own.replaceAll("$.NSPasteboard.generalPasteboard", `$.NSPasteboard.pasteboardWithName('${board}')`))
    const copier = join(files, "copy.js")
    writeFileSync(copier, `ObjC.import('AppKit')
function run (paths) {
  const board = $.NSPasteboard.pasteboardWithName('${board}')
  board.clearContents
  if (paths.length === 0) board.releaseGlobally
  else board.writeObjects($(paths.map(path => $.NSURL.fileURLWithPath(path))))
}`)
    const script = async (...args: string[]) => {
      const child = Bun.spawn(["osascript", "-l", "JavaScript", ...args], { stdout: "pipe", stderr: "pipe" })
      const out = (await new Response(child.stdout).text()).trim()
      await child.exited
      return out
    }
    const copied = (...names: string[]) => script(copier, ...names.map((name) => join(files, name)))
    try {
      const moving = gif(8, 4, [[255, 0, 0], [0, 0, 255]])
      writeFileSync(join(files, "salud\u00f3 1.GIF"), moving)
      writeFileSync(join(files, "roto.gif"), "not a picture")
      writeFileSync(join(files, "foto.png"), "not looked at")
      const said: string[] = []
      for (const names of [["salud\u00f3 1.GIF"], ["salud\u00f3 1.GIF", "roto.gif"], ["foto.png"], ["roto.gif"]]) {
        await copied(...names)
        said.push(`${await script(engine, "keep", folder)} ${await script(engine, "keep-gif", folder)}`)
      }
      expect(said).toEqual(["image kept 1", "skip none", "skip none", "skip none"])
      expect(history(folder).images).toMatchObject([{ file: "images/1.gif", width: 8, height: 4 }])
      expect(readFileSync(join(folder, "images", "1.gif")).equals(moving)).toBe(true)
      // Put back on the clipboard it is not kept twice, and a button still finds the GIF there.
      expect(await script(engine, "put", join(folder, "images", "1.gif"))).toBe("set")
      expect(await script(engine, "keep", folder)).toBe("skip")
      expect(await script(engine, "keep-image", folder)).toBe("kept 1")
    } finally {
      await script(copier)
      rmSync(folder, { recursive: true, force: true })
      rmSync(files, { recursive: true, force: true })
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
