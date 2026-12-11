import { describe, expect, test } from "bun:test"
import { chmod, lstat, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// The first one that runs: a name may be there and be no Python (the Store's stand-in on Windows).
const python = ["python3", "python"]
  .map((name) => Bun.which(name))
  .find((path) => path && Bun.spawnSync([path, "-c", "print(1)"], { stdout: "pipe", stderr: "ignore" }).exitCode === 0)
const script = join(import.meta.dir, "..", "setup", "pi_extension.py")
const ENTRY = "/opt/speedy-code/pi/index.ts"

/** Two homes of its own, Pi's with settings and Gentle Shell's as given, and the script run on them. */
async function homes(pi: unknown, gentle: unknown | "absent" | "empty") {
  const folder = await mkdtemp(join(tmpdir(), "speedy-pi-homes-"))
  const piHome = join(folder, "pi", "agent")
  const gentleHome = join(folder, "gentle", "agent")
  await mkdir(piHome, { recursive: true })
  if (pi !== "empty") await writeFile(join(piHome, "settings.json"), typeof pi === "string" ? pi : `${JSON.stringify(pi, null, 2)}\n`)
  if (gentle !== "absent") {
    await mkdir(gentleHome, { recursive: true })
    if (gentle !== "empty") await writeFile(join(gentleHome, "settings.json"), `${JSON.stringify(gentle, null, 2)}\n`)
  }
  const run = async (...flags: string[]) => {
    const child = Bun.spawn([python ?? "python", script, ...flags, "--entry", ENTRY, "--home", `Pi=${piHome}`, "--home", `Gentle Shell=${gentleHome}`], { stdout: "pipe", stderr: "pipe" })
    const out = (await new Response(child.stdout).text()).trim()
    return { out, code: await child.exited }
  }
  const read = async (home: string) => JSON.parse(await readFile(join(home, "settings.json"), "utf8")) as Record<string, unknown>
  return { folder, piHome, gentleHome, run, read }
}

describe.skipIf(!python)("speedy-code registered in Pi and in Gentle Shell", () => {
  test("adds the extension to each home, keeps every other key and entry, and leaves a copy of the file as it was", async () => {
    const pi = { defaultModel: "x", packages: ["git:github.com/a/b"], terminal: { showImages: true } }
    const gentle = { packages: ["npm:pi-btw"], extensions: ["-builtin:codemode"] }
    const at = await homes(pi, gentle)
    try {
      expect(await at.run("--check")).toEqual({ out: "fail falta en Pi, Gentle Shell", code: 1 })
      expect(await at.read(at.piHome)).toEqual(pi)

      expect(await at.run()).toEqual({ out: "Pi: registrado, Gentle Shell: registrado", code: 0 })
      expect(await at.read(at.piHome)).toEqual({ ...pi, extensions: [ENTRY] })
      expect(await at.read(at.gentleHome)).toEqual({ ...gentle, extensions: ["-builtin:codemode", ENTRY] })
      expect(JSON.parse(await readFile(join(at.piHome, "settings.json.speedy.bak"), "utf8"))).toEqual(pi)
      // Pi writes its settings with two spaces and a line end: so is the file left.
      expect(await readFile(join(at.piHome, "settings.json"), "utf8")).toBe(`${JSON.stringify({ ...pi, extensions: [ENTRY] }, null, 2)}\n`)

      expect(await at.run()).toEqual({ out: "Pi: ya estaba, Gentle Shell: ya estaba", code: 0 })
      expect(await at.run("--check")).toEqual({ out: "ok Pi, Gentle Shell", code: 0 })
    } finally {
      await rm(at.folder, { recursive: true, force: true })
    }
  })

  test("a program that is not installed is left alone: no home is made for it", async () => {
    const at = await homes({}, "absent")
    try {
      expect(await at.run()).toEqual({ out: "Pi: registrado, Gentle Shell: no está instalado", code: 0 })
      expect(existsSync(at.gentleHome)).toBe(false)
      expect(await at.run("--check")).toEqual({ out: "ok Pi", code: 0 })
    } finally {
      await rm(at.folder, { recursive: true, force: true })
    }
  })

  test("a home with no settings yet gets a file with the extension alone", async () => {
    const at = await homes("empty", "empty")
    try {
      expect(await at.run()).toEqual({ out: "Pi: registrado, Gentle Shell: registrado", code: 0 })
      expect(await at.read(at.piHome)).toEqual({ extensions: [ENTRY] })
      expect(existsSync(join(at.piHome, "settings.json.speedy.bak"))).toBe(false)
    } finally {
      await rm(at.folder, { recursive: true, force: true })
    }
  })

  test("speedy's entry from another clone is replaced, never loaded twice; Windows' slashes are the same path", async () => {
    const at = await homes({ extensions: ["C:\\old\\speedy-code\\pi\\index.ts", "/other/ext.ts"] }, { extensions: [ENTRY.replace(/\//g, "\\")] })
    try {
      expect(await at.run("--check")).toEqual({ out: "fail falta en Pi", code: 1 })
      expect(await at.run()).toEqual({ out: "Pi: registrado, Gentle Shell: ya estaba", code: 0 })
      expect((await at.read(at.piHome)).extensions).toEqual(["/other/ext.ts", ENTRY])
    } finally {
      await rm(at.folder, { recursive: true, force: true })
    }
  })

  test("--remove takes it out of both and keeps the rest; taken out already, nothing is written", async () => {
    const at = await homes({ theme: "dark", extensions: ["/other/ext.ts", ENTRY] }, { extensions: [ENTRY] })
    try {
      expect(await at.run("--remove")).toEqual({ out: "Pi: quitado, Gentle Shell: quitado", code: 0 })
      expect(await at.read(at.piHome)).toEqual({ theme: "dark", extensions: ["/other/ext.ts"] })
      expect(await at.read(at.gentleHome)).toEqual({ extensions: [] })
      expect(await at.run("--remove")).toEqual({ out: "Pi: no estaba, Gentle Shell: no estaba", code: 0 })
      expect(await at.run("--check")).toEqual({ out: "fail falta en Pi, Gentle Shell", code: 1 })
    } finally {
      await rm(at.folder, { recursive: true, force: true })
    }
  })

  test("settings that cannot be read as they should are not touched: the reason is said, and it ends in 1", async () => {
    const broken = '{ "extensions": [ '
    const at = await homes(broken, { extensions: "one.ts" })
    try {
      const said = await at.run()
      expect(said.code).toBe(1)
      expect(said.out).toContain("Pi: no pude leer settings.json")
      expect(said.out).toContain("Gentle Shell: extensions no es una lista")
      expect(await readFile(join(at.piHome, "settings.json"), "utf8")).toBe(broken)
      expect(await at.read(at.gentleHome)).toEqual({ extensions: "one.ts" })
    } finally {
      await rm(at.folder, { recursive: true, force: true })
    }
  })

  test("the copy is the file as it was before speedy's entry: --remove and a change of clone do not write over it", async () => {
    const pi = { theme: "dark" }
    const at = await homes(pi, { extensions: ["C:\\old\\speedy-code\\pi\\index.ts"] })
    const copy = (home: string) => join(home, "settings.json.speedy.bak")
    try {
      expect((await at.run()).code).toBe(0)
      expect(JSON.parse(await readFile(copy(at.piHome), "utf8"))).toEqual(pi)
      // Gentle Shell's file already held speedy's entry, from another clone: it is not the file as it was.
      expect(existsSync(copy(at.gentleHome))).toBe(false)
      expect(await at.run("--remove")).toEqual({ out: "Pi: quitado, Gentle Shell: quitado", code: 0 })
      expect(JSON.parse(await readFile(copy(at.piHome), "utf8"))).toEqual(pi)
      expect(existsSync(copy(at.gentleHome))).toBe(false)
    } finally {
      await rm(at.folder, { recursive: true, force: true })
    }
  })

  test("an argument it does not know, or one without its value, writes nothing and ends in 2", async () => {
    const pi = { theme: "dark" }
    const at = await homes(pi, "absent")
    try {
      // A slip of --check must not register.
      expect(await at.run("--chek")).toEqual({ out: "fail argumento desconocido: --chek", code: 2 })
      expect(await at.run("--home")).toEqual({ out: "fail --home necesita un valor", code: 2 })
      expect(await at.run("--home", "Pi")).toEqual({ out: "fail --home necesita <nombre>=<carpeta>", code: 2 })
      expect(await at.run("--check", "--remove")).toEqual({ out: "fail --check y --remove no van juntos", code: 2 })
      expect(await at.read(at.piHome)).toEqual(pi)
      expect(existsSync(join(at.piHome, "settings.json.speedy.bak"))).toBe(false)
    } finally {
      await rm(at.folder, { recursive: true, force: true })
    }
  })

  test("--check goes through every home: one that cannot be read and one without the entry are both said", async () => {
    const at = await homes('{ "extensions": [ ', { extensions: ["other.ts"] })
    try {
      const said = await at.run("--check")
      expect(said.code).toBe(1)
      expect(said.out.startsWith("fail ")).toBe(true)
      expect(said.out).toContain("Pi: no pude leer settings.json")
      expect(said.out).toContain("falta en Gentle Shell")
    } finally {
      await rm(at.folder, { recursive: true, force: true })
    }
  })

  test.skipIf(process.platform === "win32")("settings that are a link stay a link, and the file keeps who may read it", async () => {
    const at = await homes("empty", { extensions: [] })
    try {
      // Pi's settings kept elsewhere (a dotfiles folder) and linked from its home.
      const real = join(at.folder, "dotfiles-settings.json")
      await writeFile(real, `${JSON.stringify({ theme: "dark" })}\n`)
      await chmod(real, 0o640)
      await symlink(real, join(at.piHome, "settings.json"))
      await chmod(join(at.gentleHome, "settings.json"), 0o600)
      expect((await at.run()).code).toBe(0)
      expect((await lstat(join(at.piHome, "settings.json"))).isSymbolicLink()).toBe(true)
      expect(JSON.parse(await readFile(real, "utf8"))).toEqual({ theme: "dark", extensions: [ENTRY] })
      expect((await stat(real)).mode & 0o777).toBe(0o640)
      expect((await stat(join(at.gentleHome, "settings.json"))).mode & 0o777).toBe(0o600)
    } finally {
      await rm(at.folder, { recursive: true, force: true })
    }
  })
})
