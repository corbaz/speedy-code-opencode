import { describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const python = Bun.which("python3") ?? Bun.which("python")
const script = join(import.meta.dir, "..", "setup", "cli_prefs.py")

/** Runs the script on a config file of its own, and says what it printed and how it ended. */
async function prefs(path: string, ...flags: string[]) {
  const child = Bun.spawn([python ?? "python", script, ...flags, path], { stdout: "pipe", stderr: "pipe" })
  const out = (await new Response(child.stdout).text()).trim()
  return { out, code: await child.exited }
}

describe.skipIf(!python)("OpenCode's own preferences", () => {
  test("hides the sidebar, keeps every other key and leaves a copy of the file as it was", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-prefs-"))
    const path = join(folder, "cli.json")
    const before = JSON.stringify({ theme: { name: "x" }, session: { scrollbar: false } })
    await writeFile(path, before)
    try {
      expect(await prefs(path, "--check")).toEqual({ out: "fail a la vista", code: 1 })
      expect(await readFile(path, "utf8")).toBe(before)

      expect(await prefs(path)).toEqual({ out: "session.sidebar: — → hide, session.verbosity: — → high", code: 0 })
      expect(JSON.parse(await readFile(path, "utf8"))).toEqual({
        theme: { name: "x" },
        session: { scrollbar: false, sidebar: "hide", verbosity: "high" },
      })
      expect(await readFile(`${path}.bak`, "utf8")).toBe(before)

      expect(await prefs(path)).toEqual({ out: "ya estaba bien", code: 0 })
      expect(await prefs(path, "--check")).toEqual({ out: "ok oculta", code: 0 })
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })

  test("writes the file when OpenCode has not made it yet", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-prefs-"))
    const path = join(folder, "cli.json")
    try {
      expect((await prefs(path)).code).toBe(0)
      expect(JSON.parse(await readFile(path, "utf8")).session).toEqual({ sidebar: "hide", verbosity: "high" })
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })

  test("Foco off by default: verbosity high only where none was chosen; one chosen (low, Foco on) stays", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-prefs-"))
    const path = join(folder, "cli.json")
    await writeFile(path, JSON.stringify({ session: { sidebar: "hide", verbosity: "low" } }))
    try {
      expect(await prefs(path)).toEqual({ out: "ya estaba bien", code: 0 })
      expect(JSON.parse(await readFile(path, "utf8")).session).toEqual({ sidebar: "hide", verbosity: "low" })
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })

  test("leaves a file it cannot read as it is, and says why", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-prefs-"))
    const path = join(folder, "cli.json")
    await writeFile(path, "{ // a comment\n}")
    try {
      const result = await prefs(path)
      expect(result.code).toBe(1)
      expect(result.out).toStartWith("no pude cambiar")
      expect(await readFile(path, "utf8")).toBe("{ // a comment\n}")
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })
})

describe.skipIf(!python)("the icon font's check", () => {
  const font = join(import.meta.dir, "..", "setup", "nerd_font.py")
  const check = async (folder: string) => {
    const child = Bun.spawn([python ?? "python", font, "--check", folder], { stdout: "pipe", stderr: "pipe" })
    const out = (await new Response(child.stdout).text()).trim()
    return { out, code: await child.exited }
  }

  test("says whether the font is in the folder, and fetches nothing", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-font-"))
    try {
      expect(await check(folder)).toEqual({ out: "fail falta", code: 1 })
      await writeFile(join(folder, "SymbolsNerdFontMono-Regular.ttf"), "font")
      expect(await check(folder)).toEqual({ out: "ok instalada", code: 0 })
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })

  test("adds the icon font after Windows Terminal's fonts, once, and keeps the file as it was", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-font-"))
    const path = join(folder, "settings.json")
    const before = JSON.stringify({
      theme: "dark",
      profiles: { defaults: {}, list: [{ name: "A" }, { name: "B", font: { face: "Consolas", size: 11 } }, { name: "C", font: { face: "JetBrainsMono NF" } }] },
    })
    await writeFile(path, before)
    const run = async () => {
      const child = Bun.spawn([python ?? "python", font, "--windows-terminal", path], { stdout: "pipe", stderr: "pipe" })
      const out = (await new Response(child.stdout).text()).trim()
      return { out, code: await child.exited }
    }
    try {
      expect(await run()).toEqual({ out: "Windows Terminal la usa detrás de su fuente", code: 0 })
      const after = JSON.parse(await readFile(path, "utf8"))
      expect(after.theme).toBe("dark")
      expect(after.profiles.defaults.font.face).toBe("Cascadia Mono, Symbols Nerd Font Mono")
      expect(after.profiles.list[0]).toEqual({ name: "A" })
      expect(after.profiles.list[1].font).toEqual({ face: "Consolas, Symbols Nerd Font Mono", size: 11 })
      expect(after.profiles.list[2].font.face).toBe("JetBrainsMono NF")
      expect(await readFile(`${path}.speedy.bak`, "utf8")).toBe(before)
      expect(await run()).toEqual({ out: "Windows Terminal ya la usa", code: 0 })
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })
})

describe.skipIf(!python)("the terminal's font", () => {
  const script = join(import.meta.dir, "..", "setup", "terminal_font.py")
  const run = async (...flags: string[]) => {
    const child = Bun.spawn([python ?? "python", script, ...flags], { stdout: "pipe", stderr: "pipe" })
    const out = (await new Response(child.stdout).text()).trim()
    return { out, code: await child.exited }
  }

  test("Windows Terminal takes the face and the size, keeps the rest, and one copy of the file as it first was", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-termfont-"))
    const path = join(folder, "settings.json")
    const before = JSON.stringify({
      theme: "dark",
      profiles: { defaults: { font: { face: "Cascadia Mono, Symbols Nerd Font Mono", weight: "medium" } }, list: [{ name: "A" }, { name: "B", font: { face: "Consolas", size: 11 } }] },
    })
    await writeFile(path, before)
    try {
      expect(await run("--size", "14", "--face", "JetBrainsMono NFM", "--windows-terminal", path)).toEqual({ out: "cambiada", code: 0 })
      const after = JSON.parse(await readFile(path, "utf8"))
      expect(after.theme).toBe("dark")
      expect(after.profiles.defaults.font).toEqual({ face: "JetBrainsMono NFM", weight: "medium", size: 14 })
      expect(after.profiles.list).toEqual([{ name: "A" }, { name: "B", font: { face: "JetBrainsMono NFM", size: 14 } }])
      expect(await run("--size", "14", "--face", "JetBrainsMono NFM", "--windows-terminal", path)).toEqual({ out: "ya estaba", code: 0 })
      expect((await run("--size", "12", "--face", "JetBrainsMono NFM", "--windows-terminal", path)).out).toBe("cambiada")
      expect(JSON.parse(await readFile(path, "utf8")).profiles.defaults.font.size).toBe(12)
      expect(await readFile(`${path}.speedy-font.bak`, "utf8")).toBe(before)
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })

  test("the check says which family is not whole in the folder, and fetches nothing", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-termfont-"))
    try {
      expect(await run("--check", "--folder", folder)).toEqual({ out: "fail falta JetBrains Mono y Meslo", code: 1 })
      for (const style of ["Regular", "Bold", "Italic", "BoldItalic"]) await writeFile(join(folder, `JetBrainsMonoNerdFont-${style}.ttf`), "font")
      expect(await run("--check", "--folder", folder)).toEqual({ out: "fail falta Meslo", code: 1 })
      for (const style of ["Regular", "Bold", "Italic", "BoldItalic"]) await writeFile(join(folder, `MesloLGSNerdFont-${style}.ttf`), "font")
      expect(await run("--check", "--folder", folder)).toEqual({ out: "ok instaladas", code: 0 })
      expect(await run("--size", "12", "--family", "arial")).toEqual({ out: "la fuente es una de: jetbrains, meslo", code: 1 })
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })

  test("an editor's settings get the terminal's font and size in place of theirs, comments and the rest kept", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-termfont-"))
    const path = join(folder, "settings.json")
    await writeFile(path, '{\n  // mine\n  "editor.fontSize": 13,\n  "terminal.integrated.fontFamily": "monospace",\n}\n')
    try {
      expect(await run("--size", "14", "--face", "MesloLGS Nerd Font", "--editor", path)).toEqual({ out: "cambiada", code: 0 })
      expect(await readFile(path, "utf8")).toBe(
        `{\n  "terminal.integrated.fontSize": 14,\n  // mine\n  "editor.fontSize": 13,\n  "terminal.integrated.fontFamily": "'MesloLGS Nerd Font'",\n}\n`,
      )
      expect(await run("--size", "14", "--face", "MesloLGS Nerd Font", "--editor", path)).toEqual({ out: "ya estaba", code: 0 })
      expect(await readFile(`${path}.speedy-font.bak`, "utf8")).toContain('"monospace"')
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })

  test("iTerm2 gets a profile of its own with the font, written again only when it changes", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-termfont-"))
    const profiles = join(folder, "DynamicProfiles")
    try {
      expect(await run("--size", "13", "--face", "MesloLGSNF-Regular", "--iterm", profiles)).toEqual({ out: "cambiada", code: 0 })
      const written = JSON.parse(await readFile(join(profiles, "speedy-code.json"), "utf8"))
      expect(written.Profiles).toEqual([
        {
          Name: "speedy-code",
          Guid: "speedy-code-font-profile",
          "Normal Font": "MesloLGSNF-Regular 13",
          "Non Ascii Font": "MesloLGSNF-Regular 13",
          "Window Type": 15,
        },
      ])
      expect(await run("--size", "13", "--face", "MesloLGSNF-Regular", "--iterm", profiles)).toEqual({ out: "ya estaba", code: 0 })
      expect((await run("--size", "15", "--face", "JetBrainsMonoNF-Regular", "--iterm", profiles)).out).toBe("cambiada")
      expect(JSON.parse(await readFile(join(profiles, "speedy-code.json"), "utf8")).Profiles[0]["Normal Font"]).toBe("JetBrainsMonoNF-Regular 15")
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })

  test("only an editor's own terminal, by TERM_PROGRAM, changes the editors: Ghostty with a VS Code variable left over does not", async () => {
    const base = await mkdtemp(join(tmpdir(), "speedy-termfont-"))
    const code = "import sys, terminal_font; print(terminal_font.editors_here(sys.argv[1]))"
    const here = async (env: Record<string, string>) => {
      const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "TERM_PROGRAM" && !key.startsWith("VSCODE_")))
      const child = Bun.spawn([python ?? "python", "-c", code, base], {
        cwd: join(import.meta.dir, "..", "setup"),
        env: { ...clean, ...env },
        stdout: "pipe",
        stderr: "pipe",
      })
      await child.exited
      return (await new Response(child.stdout).text()).trim()
    }
    try {
      await Bun.write(join(base, "Code", "User", "settings.json"), "{}")
      expect(await here({ TERM_PROGRAM: "ghostty", VSCODE_INJECTION: "1" })).toBe("None")
      expect(await here({ TERM_PROGRAM: "iTerm.app" })).toBe("None")
      expect(await here({ TERM_PROGRAM: "zed" })).toBe("None")
      expect(await here({ TERM_PROGRAM: "vscode" })).toContain("VS Code")
      expect(await here({ TERM_PROGRAM: "kiro" })).toContain("VS Code")
      // Antigravity says it is VS Code too: its own paths tell it apart, and its settings change.
      await Bun.write(join(base, "Antigravity IDE", "User", "settings.json"), "{}")
      const antigravity = await here({ TERM_PROGRAM: "vscode", VSCODE_GIT_ASKPASS_NODE: "C:\Programs\Antigravity IDE\Antigravity IDE.exe" })
      expect(antigravity).toContain("Antigravity")
      expect(antigravity).not.toContain("'VS Code'")
    } finally {
      await rm(base, { recursive: true, force: true })
    }
  })

  test("Terminal, when this runs in it, is not looked for among the processes: it is changed at once", async () => {
    const code = [
      "import subprocess, terminal_font",
      "asked = []",
      "def run(argv, **_):",
      "    asked.append(argv[0])",
      "    return subprocess.CompletedProcess(argv, 1 if argv[0] == 'pgrep' else 0, '', '')",
      "terminal_font.subprocess.run = run",
      "print(terminal_font.mac_terminal('MesloLGSNF-Regular', 12, True), asked)",
      "asked.clear()",
      "print(terminal_font.mac_terminal('MesloLGSNF-Regular', 12, False), asked)",
    ].join(String.fromCharCode(10))
    const child = Bun.spawn([python ?? "python", "-c", code], { cwd: join(import.meta.dir, "..", "setup"), stdout: "pipe", stderr: "pipe" })
    await child.exited
    const lines = (await new Response(child.stdout).text()).trim().split(/\r?\n/)
    expect(lines).toEqual(["True ['osascript']", "False ['pgrep']"])
  })

  test("Zed gets the terminal's font in its own settings, inside `terminal`, comments and the rest kept", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-termfont-"))
    const path = join(folder, "settings.json")
    try {
      // No `terminal` yet: it is added first.
      await writeFile(path, '// Zed settings\n{\n  "buffer_font_size": 15,\n}\n')
      expect(await run("--size", "13", "--face", "JetBrainsMono NF", "--zed", path)).toEqual({ out: "cambiada", code: 0 })
      expect(await readFile(path, "utf8")).toBe(
        '// Zed settings\n{\n  "terminal": { "font_family": "JetBrainsMono NF", "font_size": 13 },\n  "buffer_font_size": 15,\n}\n',
      )
      expect(await run("--size", "13", "--face", "JetBrainsMono NF", "--zed", path)).toEqual({ out: "ya estaba", code: 0 })
      // A `terminal` of its own: its values change in place, a missing one is added, the rest kept.
      await writeFile(path, '{\n  "font_size": 20,\n  "terminal": {\n    // mine\n    "font_size": 11,\n    "dock": "bottom"\n  }\n}\n')
      expect(await run("--size", "14", "--face", "MesloLGS Nerd Font", "--zed", path)).toEqual({ out: "cambiada", code: 0 })
      expect(await readFile(path, "utf8")).toBe(
        '{\n  "font_size": 20,\n  "terminal": { "font_family": "MesloLGS Nerd Font",\n    // mine\n    "font_size": 14,\n    "dock": "bottom"\n  }\n}\n',
      )
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })

  test("Ghostty and kitty get their two lines in place of the ones they had, and nothing else moves", async () => {
    const folder = await mkdtemp(join(tmpdir(), "speedy-termfont-"))
    const ghostty = join(folder, "config")
    const kitty = join(folder, "kitty.conf")
    await writeFile(ghostty, "theme = dark\nfont-family = Menlo\nfont-size = 11\n# font-size = 9\nfont-feature = -calt\n")
    try {
      expect((await run("--size", "14", "--face", "JetBrainsMono Nerd Font Mono", "--ghostty", ghostty)).out).toBe("cambiada")
      expect(await readFile(ghostty, "utf8")).toBe(
        'theme = dark\n# font-size = 9\nfont-feature = -calt\nfont-family = "JetBrainsMono Nerd Font Mono"\nfont-size = 14\n',
      )
      expect(await readFile(`${ghostty}.speedy-font.bak`, "utf8")).toContain("font-family = Menlo")
      expect((await run("--size", "12", "--face", "JetBrainsMono Nerd Font Mono", "--kitty", kitty)).out).toBe("cambiada")
      expect(await readFile(kitty, "utf8")).toBe("font_family JetBrainsMono Nerd Font Mono\nfont_size 12.0\n")
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })

  test("a size out of range changes nothing and says the range", async () => {
    expect(await run("--size", "99", "--face", "X", "--ghostty", join(tmpdir(), "speedy-never-written"))).toEqual({
      out: "el tamaño va de 6 a 40 puntos",
      code: 1,
    })
  })
})
