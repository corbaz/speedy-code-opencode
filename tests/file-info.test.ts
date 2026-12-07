import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const python = Bun.which("python3") ?? Bun.which("python")
const script = join(import.meta.dir, "..", "engine", "file_info.py")

/** What file_info.py says of a path: its rows by label, or its error. */
async function infoOf(path: string, more: Record<string, string> = {}): Promise<{ rows: Record<string, string>; labels: string[]; error?: string; code: number }> {
  const child = Bun.spawn([python ?? "python", script], { env: { ...process.env, SPEEDY_FILE: path, PYTHONIOENCODING: "utf-8", ...more }, stdout: "pipe", stderr: "pipe" })
  const out = await new Response(child.stdout).text()
  const code = await child.exited
  const said = JSON.parse(out.trim().split("\n").at(-1) ?? "{}") as { rows?: Array<[string, string]>; error?: string }
  return { rows: Object.fromEntries(said.rows ?? []), labels: (said.rows ?? []).map(([label]) => label), error: said.error, code }
}

/** A PNG's first bytes: its signature and the header that holds its size. */
function pngHead(width: number, height: number): Buffer {
  const head = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0)
  head.writeUInt32BE(13, 8)
  head.write("IHDR", 12, "latin1")
  head.writeUInt32BE(width, 16)
  head.writeUInt32BE(height, 20)
  return head
}

describe.skipIf(!python)("what the explorer's ℹ shows of a file or a folder", () => {
  test("a text: its name, kind, extension, size, dates, lines and encoding; a picture its pixels; a folder what it holds", async () => {
    const root = mkdtempSync(join(tmpdir(), "speedy-info-"))
    try {
      mkdirSync(join(root, "fotos"))
      writeFileSync(join(root, "notas año.txt"), "hola\r\nñandú\r\n")
      writeFileSync(join(root, "fotos", "a.png"), pngHead(640, 480))
      const text = await infoOf(join(root, "notas año.txt"))
      expect(text.code).toBe(0)
      expect(text.rows).toMatchObject({ Nombre: "notas año.txt", Tipo: "Texto", Extensión: ".txt", "Tipo MIME": "text/plain", Tamaño: "15 bytes", Líneas: "2", Codificación: "UTF-8", "Fin de línea": "Windows (CRLF)" })
      expect(text.rows.Ruta).toContain("notas año.txt")
      expect(text.rows.Modificado).toMatch(/^\d+ \w{3} \d{4}, \d\d:\d\d:\d\d \((ahora|hace .+)\)$/)
      expect(text.rows.Atributos).toBeDefined()
      expect((await infoOf(join(root, "fotos", "a.png"))).rows).toMatchObject({ Tipo: "Imagen PNG", Dimensiones: "640 × 480 px" })
      const folder = await infoOf(root)
      expect(folder.rows).toMatchObject({ Tipo: "Carpeta", Contiene: "2 archivos y 1 carpeta", Tamaño: "48 bytes" })
      expect(folder.rows["Espacio del disco"]).toMatch(/libres de/)
      expect(folder.rows.Extensión).toBeUndefined()
      // Nothing there: it says so, and exits 1.
      const none = await infoOf(join(root, "no está.txt"))
      expect([none.code, none.rows, typeof none.error]).toEqual([1, {}, "string"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("brief, for the viewer's Info: a file manager's columns alone, its name, when it was modified, its kind, its size and its path", async () => {
    const root = mkdtempSync(join(tmpdir(), "speedy-info-"))
    try {
      writeFileSync(join(root, "notas año.txt"), "hola\r\nñandú\r\n")
      const text = await infoOf(join(root, "notas año.txt"), { SPEEDY_BRIEF: "1" })
      expect(text.code).toBe(0)
      expect(text.labels).toEqual(["Nombre", "Fecha de modificación", "Tipo", "Tamaño", "Path"])
      expect(text.rows).toMatchObject({ Nombre: "notas año.txt", Tipo: "Texto", Tamaño: "15 bytes", Path: join(root, "notas año.txt") })
      expect(text.rows["Fecha de modificación"]).toMatch(/^\d\d\/\d\d\/\d{4} \d\d:\d\d$/)
      // A folder has no size counted; nothing there is said, as whole.
      expect((await infoOf(root, { SPEEDY_BRIEF: "1" })).labels).toEqual(["Nombre", "Fecha de modificación", "Tipo", "Path"])
      expect((await infoOf(join(root, "no está.txt"), { SPEEDY_BRIEF: "1" })).code).toBe(1)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
