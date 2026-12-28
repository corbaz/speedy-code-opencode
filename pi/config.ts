/**
 * ⚙ in Pi: what its menu shows and what its buttons do. The setup and its checks, the status line's settings,
 * the networks, speedy's version and the newer one waiting on GitHub. A port of what tui.tsx does for OpenCode.
 *
 * The engine's environment is the one OpenCode's port makes (~/.config/opencode/speedy-code): the extension
 * lives in that clone, so Pi installs, repairs and removes that same one, and no model is kept twice.
 */

import { execFile, spawn, type ChildProcess } from "node:child_process"
import { readFile, readdir } from "node:fs/promises"
import { homedir } from "node:os"
import { join, sep } from "node:path"

import { newestCommit, versionLabel } from "../src/footer"
import { fontFolders, isNerdFontFile, startIcons } from "../src/icons"
import { FONT_FAMILIES, adjustLevel, cloneSettings, importClaude, movePart, resetSettings, sameSettings, settingsFromSaved, stepCommits } from "../src/settings"
import { DESKTOP_FONT, DESKTOP_FONT_COPIED } from "../src/settings-text"
import { SOCIALS, accountUrl, networkOf, nextAccount, withoutEmptyAccounts } from "../src/socials"
import { openLink, run, writeClipboard } from "../src/system"
import { behindOrigin, takeUpdate as pullUpdate, type Git } from "../src/update"
import { parseMics, parseVoices } from "../src/voices"
import { aside, oneAtATime } from "./aside"
import { pythonPath } from "./env"
import { createLines } from "../src/lines"
import { settingsMenu, socialsMenu, type SettingsTab, type SetupCheck } from "./settings-menu"
import type { MenuSpec } from "./menu"
import type { Shell } from "./shell"

const POWERSHELL = "powershell.exe"

/** What a line the installer prints means: a step's state, a note for the log, or nothing. */
export type SetupLine =
  | { readonly kind: "check"; readonly name: string; readonly check: SetupCheck }
  | { readonly kind: "info"; readonly text: string }
  | { readonly kind: "none" }

/** Reads a line of the installer: `step <name> <what>`, `ok <name> <found>`, `fail <name> <why>`, `info <note>`. */
export function setupLine(line: string): SetupLine {
  const [word, name = "", ...rest] = line.split(" ")
  const detail = rest.join(" ")
  if (word === "step") return { kind: "check", name, check: { state: "working", detail } }
  if (word === "ok" || word === "fail") return { kind: "check", name, check: { state: word, detail } }
  if (word === "info" && line.length > 5) return { kind: "info", text: line.slice(5) }
  return { kind: "none" }
}

/** What a check script said, `ok <found>` or `fail <why>`, as a step's state. */
export function checkOf(said: string): SetupCheck {
  if (said.startsWith("ok ")) return { state: "ok", detail: said.slice(3) }
  return { state: "fail", detail: said.startsWith("fail ") ? said.slice(5) : "sin revisar" }
}

/** The installer's command: `install` or `uninstall`, as this system runs it. */
export function setupCommand(script: "install" | "uninstall", platform: NodeJS.Platform, root: string): string[] {
  return platform === "win32"
    ? [POWERSHELL, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(root, "setup", `${script}.ps1`)]
    : ["/bin/bash", join(root, "setup", `${script}.sh`)]
}

export interface Config {
  /** ⚙: the settings, on the tab last open. */
  open(): void
  /** Redes ▾: the accounts that build a link. */
  openSocials(): void
  /** speedy's version: the newest commit of its clones; empty while git has not answered. */
  version(): string
  /** The commits GitHub has that the clone lacks. */
  behind(): number
  /**
   * Takes the newer version, and says so. What it answers is what went wrong, to say again once Pi has loaded
   * its extensions anew (a reload clears what was said before it); empty when all went well.
   */
  takeUpdate(): Promise<string>
  stop(): void
}

export interface ConfigHost {
  /** The program's name: Pi, or Gentle Shell. */
  readonly name: string
  /** Opens the program's own settings. */
  settings(): void
  /** Asks for a line of text; nothing when it was let go. */
  ask(title: string, placeholder: string): Promise<string | undefined>
  /** git in speedy's clone; the machine's unless given. */
  readonly git?: Git
}

/**
 * The packages put in again after an update that changed them (`bun install` in the clone). Nothing when it is
 * done; else why not, in a line: bun's error line (it says what it is doing first), else its last words, or
 * the error starting it.
 */
export function installPackages(root: string, exec: typeof execFile = execFile): Promise<string | undefined> {
  return new Promise((done) => {
    try {
      exec("bun", ["install"], { cwd: root, windowsHide: true, timeout: 300000 }, (error, _stdout, stderr) => {
        if (!error) return done(undefined)
        const lines = String(stderr).split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
        done(lines.find((line) => /^error\b/i.test(line)) || lines[lines.length - 1] || error.message)
      })
    } catch (error) {
      done(error instanceof Error ? error.message : String(error))
    }
  })
}

/**
 * 🔄: Pi loads its extensions again; with a newer speedy waiting on GitHub that one is taken first. An update
 * that fails (no network, a clone with changes) has said why, and the reload still runs: it is what was asked.
 * The reload clears what was said, so the reason is handed on to be said again once loaded. Pressed again
 * while the update runs, nothing more is started.
 */
export function reloader(input: {
  behind: () => number
  /** What went wrong, to say again after the reload; empty when the update was taken whole. */
  takeUpdate: () => Promise<string>
  reload: (problem: string) => void
}): () => Promise<void> {
  let isRunning = false
  return async () => {
    if (isRunning) return
    isRunning = true
    let problem = ""
    try {
      if (input.behind() > 0) problem = await input.takeUpdate()
    } finally {
      isRunning = false
    }
    input.reload(problem)
  }
}

/** The dictation's model as ⚙ shows it: what the engine's own check said (`ok …`, `fail …`). */
export function modelCheck(hasPackages: boolean, said: string): SetupCheck {
  if (!hasPackages) return { state: "fail", detail: "faltan los paquetes" }
  if (said.startsWith("ok ")) return { state: "ok", detail: said.slice(3) }
  return { state: "fail", detail: said.startsWith("fail ") ? said.slice(5) : "no pude comprobarlo" }
}

/** The narrator's voices as ⚙ shows them: how many the service listed. */
export function voicesCheck(hasPackages: boolean, count: number): SetupCheck {
  if (!hasPackages) return { state: "fail", detail: "faltan los paquetes" }
  return count > 0 ? { state: "ok", detail: `${count} voces` } : { state: "fail", detail: "sin conexión" }
}

/** What to say of an installer that ended: nothing when it ended well; else its code and its last words. */
export function installerProblem(code: number | null, lastWords: string): string {
  if (code === 0) return ""
  if (code === null) return "el instalador no terminó"
  return `el instalador terminó con un error (${code})${lastWords ? `: ${lastWords}` : ""}`
}

/**
 * Reads an installer as it runs: each whole line of its steps, and, once all it said has come (its close: its
 * exit may come while its pipes still hold what it said last), how it ended and its last words of error. One
 * that could not be started is told as that, once: the close that follows its error is not an ending.
 */
export function readInstaller(
  child: Pick<ChildProcess, "stdout" | "stderr" | "on">,
  onStep: (line: string) => void,
  onEnd: (code: number | null, lastWords: string) => void,
  onFailed: (error: Error) => void,
): void {
  const steps = createLines(onStep)
  child.stdout?.setEncoding("utf8")
  child.stdout?.on("data", (chunk: string) => steps.push(chunk))
  let lastWords = ""
  const errors = createLines((line) => {
    if (line.trim()) lastWords = line.trim()
  })
  child.stderr?.setEncoding("utf8")
  child.stderr?.on("data", (chunk: string) => errors.push(chunk))
  let isOver = false
  child.on("error", (error: Error) => {
    if (isOver) return
    isOver = true
    onFailed(error)
  })
  child.on("close", (code: number | null) => {
    if (isOver) return
    isOver = true
    // Its last step, said with no line end after it, is a step too.
    steps.end()
    errors.end()
    onEnd(code, lastWords)
  })
}

/** How long what a button did stays under the open tab. */
const NOTE_MS = 6000
/** How long a first press on Desinstalar waits for the second. */
const REMOVE_CONFIRM_MS = 10000
/** The settings' clock: the status line's minute, the version every two ticks, GitHub every hour. */
const TICK_MS = 30000
const VERSION_EVERY_TICKS = 2
const UPDATE_EVERY_TICKS = 120

export function createConfig(shell: Shell, host: ConfigHost): Config {
  const root = shell.engine.root
  let tab: SettingsTab = "setup"
  let checks: Record<string, SetupCheck> = {}
  let installing = false
  let setupLog: string[] = []
  let isStopped = false
  let note = ""
  let noteTimer: ReturnType<typeof setTimeout> | undefined
  /** Says what a button did: as a notice of Pi's, and under the open tab while the menu covers the notices. */
  const tell = (text: string, kind: "info" | "warning" | "error" = "info"): void => {
    shell.say(text, kind)
    note = text
    if (noteTimer) clearTimeout(noteTimer)
    noteTimer = setTimeout(() => {
      note = ""
      shell.redraw()
    }, NOTE_MS)
    shell.redraw()
  }
  const setCheck = (name: string, check: SetupCheck): void => {
    checks = { ...checks, [name]: check }
    shell.redraw()
  }

  // ---- What is installed, checked as the engine uses it

  const failed = (message: string): void => shell.say(message, "error")
  /** One of the setup's own scripts, run with the engine's Python; what it says is read as UTF-8. */
  const script = (name: string, ...args: string[]) => run([pythonPath(), join(root, "setup", name), ...args], { PYTHONIOENCODING: "utf-8" })

  // One check at a time: asked again while it runs (the installer ended meanwhile), it runs once more after.
  const checkSetup = oneAtATime(async (): Promise<void> => {
    const python = pythonPath()
    const isOwned = python !== "python" && python !== "python3"
    setCheck("uv", (await run(["uv", "--version"])).code === 0 ? { state: "ok", detail: "listo" } : { state: "fail", detail: "falta" })
    setCheck("python", isOwned ? { state: "ok", detail: "listo" } : { state: "fail", detail: "falta" })
    const hasPackages = (await run([python, "-c", "import edge_tts, transcribe_cpp, sounddevice, numpy"])).code === 0
    setCheck("packages", hasPackages ? { state: "ok", detail: "listos" } : { state: "fail", detail: "faltan" })
    const loaded = hasPackages ? (await run([python, join(root, "engine", "listen.py"), "--check", shell.settings().picks.active || "es"])).stdout.trim() : ""
    setCheck("model", modelCheck(hasPackages, loaded))
    const listed = hasPackages ? await run([python, join(root, "engine", "listen.py"), "--list"]) : undefined
    const mics = listed?.code === 0 ? parseMics(listed.stdout) : []
    setCheck("mics", mics.length > 0 ? { state: "ok", detail: `${mics.length} conectado(s)` } : { state: "fail", detail: hasPackages ? "ninguno conectado" : "se buscan al instalar" })
    const voices = hasPackages ? parseVoices((await run([python, "-m", "edge_tts", "--list-voices"])).stdout) : []
    setCheck("voices", voicesCheck(hasPackages, voices.length))
    setCheck("pi", checkOf((await script("pi_extension.py", "--check")).stdout.trim()))
    setCheck("font", checkOf((await script("nerd_font.py", "--check")).stdout.trim()))
    setCheck("fonts", checkOf((await script("terminal_font.py", "--check")).stdout.trim()))
    // What speedy uses beside its own Python, as extras.py finds it. The other machines are tried by the setup
    // alone: that goes over the network.
    for (const name of ["ffmpeg", "git", "bun", "access"]) setCheck(name, checkOf((await script("extras.py", name)).stdout.trim()))
    setCheck("groq", process.env.GROQ_API_KEY ? { state: "ok", detail: "presente" } : { state: "fail", detail: "falta GROQ_API_KEY" })
  })

  /**
   * speedy in the list of extensions of each home, Pi's and Gentle Shell's: the one this session was not
   * started from gets it too. Desinstalar leaves it there: ⚙ is how what it removed comes back.
   */
  const register = async (): Promise<void> => {
    setCheck("pi", { state: "working", detail: "Registrando speedy-code en Pi y Gentle Shell" })
    const result = await script("pi_extension.py")
    const said = result.stdout.trim()
    setCheck("pi", result.code === 0 ? { state: "ok", detail: said } : { state: "fail", detail: said || "no pude registrarlo" })
  }

  /** When Desinstalar was pressed a first time: a second press within ten seconds is what removes. */
  let removeAskedAt = 0
  let installer: ReturnType<typeof spawn> | undefined

  /**
   * Runs the setup, each step shown as it reports it. `all` is the installer; `lean` the same without the
   * dictation's model (750 MB less); `remove` the uninstaller, asked for twice.
   */
  const runSetup = (what: "all" | "lean" | "remove" = "all"): void => {
    if (installing) return
    if (what === "remove" && Date.now() - removeAskedAt > REMOVE_CONFIRM_MS) {
      removeAskedAt = Date.now()
      setupLog = [
        "¿Seguro? Se borran el entorno de Python, el modelo de dictado y el ffmpeg propio (vuelven con Instalar).",
        "Es el mismo entorno que usa OpenCode. Tus audios, imágenes, historial y ajustes se quedan.",
        "Pulsá Desinstalar otra vez en 10 s para borrar.",
      ]
      return shell.redraw()
    }
    removeAskedAt = 0
    installing = true
    setupLog = []
    shell.redraw()
    const finish = (): void => {
      if (!installing) return
      installing = false
      installer = undefined
      shell.engine.python = pythonPath()
      shell.redraw()
      if (!isStopped) aside(checkSetup(), failed)
    }
    const argv = setupCommand(what === "remove" ? "uninstall" : "install", shell.engine.platform, root)
    try {
      const env = what === "lean" ? { ...process.env, SPEEDY_NO_DICTATION: "1" } : process.env
      const child = spawn(argv[0] as string, argv.slice(1), { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env })
      installer = child
      readInstaller(
        child,
        (line) => {
          const read = setupLine(line)
          if (read.kind === "check") setCheck(read.name, read.check)
          else if (read.kind === "info") {
            setupLog = [...setupLog, read.text].slice(-6)
            shell.redraw()
          }
        },
        (code, lastWords) => {
          const problem = installerProblem(code, lastWords)
          if (problem) tell(problem, "error")
          // The installer made the Python the registration runs with; one that ended badly may have made it too.
          if (what === "remove" || isStopped) finish()
          else void register().then(finish, finish)
        },
        (error) => {
          shell.say(`no pude correr el instalador: ${error.message}`, "error")
          finish()
        },
      )
    } catch (error) {
      shell.say(`no pude correr el instalador: ${error instanceof Error ? error.message : String(error)}`, "error")
      finish()
    }
  }

  // ---- The terminal's font

  const setFont = (family: (typeof FONT_FAMILIES)[number][0], size: number): void => {
    tell(`poniendo ${FONT_FAMILIES.find(([id]) => id === family)?.[1] ?? family} a ${size} pt en tu terminal…`)
    void run([pythonPath(), join(root, "setup", "terminal_font.py"), "--family", family, "--size", String(size)], { PYTHONIOENCODING: "utf-8" }).then((result) => {
      const said = result.stdout.trim()
      if (result.code !== 0) return tell(said || "no pude cambiar la fuente: falta instalar", "error")
      shell.update((draft) => {
        draft.fontSize = size
        draft.fontFamily = family
      })
      tell(said)
    })
  }

  // ---- The networks

  /** Asks for a network's user name and keeps it; an empty answer clears it. */
  const editSocial = async (key: string): Promise<void> => {
    const social = SOCIALS.find((one) => one.id === networkOf(key))
    if (!social) return
    // The question takes the keys: the menu steps aside for it and comes back with the answer in its table.
    const wasOpen = shell.menuOpen() === menu.key
    shell.closeMenu()
    const typed = await host.ask(`speedy-code · ${social.name}: ${social.hint ?? "usuario"}`, shell.settings().socials[key] || social.hint || "usuario")
    shell.update((draft) => {
      if (typed !== undefined) draft.socials[key] = typed.trim()
      // An added account left empty goes.
      draft.socials = withoutEmptyAccounts(draft.socials)
    })
    if (wasOpen && !isStopped && shell.menuOpen() === "") shell.openMenu(menu)
  }
  /** The + of a network: another account of it, asked for at once. */
  const addAccount = async (id: string): Promise<void> => {
    const key = nextAccount(shell.settings().socials, id)
    shell.update((draft) => {
      draft.socials[key] = draft.socials[key] ?? ""
    })
    await editSocial(key)
  }
  /** A press on an account: its profile in the browser; where the system opens none, its link is copied. */
  const openSocial = async (key: string): Promise<void> => {
    const social = SOCIALS.find((one) => one.id === networkOf(key))
    if (!social) return
    const url = accountUrl(key, shell.settings().socials[key] ?? "")
    if (!url) return editSocial(key)
    if (openLink(url)) return
    shell.say((await writeClipboard(url)) ? `enlace de ${social.name} copiado` : `no pude abrir ${url}`)
  }

  // ---- speedy's version, and the newer one on GitHub

  // The newest commit of this clone and of Claude Code's (~/.claude/local-mods): every app shows one version.
  // Forward slashes: a git reached through a shell wrapper loses the backslashes of a Windows path.
  const clone = root.split(sep).join("/")
  const versionRoots = [clone, join(homedir(), ".claude", "local-mods").split(sep).join("/")]
  let version = ""
  let behind = 0
  const askVersion = (): void => {
    const stampOf = (folder: string) =>
      new Promise<string>((done) => {
        try {
          execFile("git", ["-C", folder, "log", "-1", "--format=%ct"], { windowsHide: true, timeout: 3000 }, (error, stdout) => done(error ? "" : String(stdout)))
        } catch {
          // No git to run: nothing from this clone.
          done("")
        }
      })
    void Promise.all(versionRoots.map(stampOf)).then((stamps) => {
      const label = stamps[0] ? versionLabel(newestCommit(stamps)) : ""
      if (!label || label === version) return
      version = label
      shell.redraw()
    })
  }
  const git: Git = host.git ?? ((args) =>
    new Promise((done) => {
      try {
        execFile("git", ["-C", clone, ...args], { windowsHide: true, timeout: 120000 }, (error, stdout, stderr) => {
          const code = error ? (typeof error.code === "number" ? error.code : 1) : 0
          done({ code, stdout: String(stdout), stderr: String(stderr) })
        })
      } catch (error) {
        done({ code: 1, stdout: "", stderr: String(error) })
      }
    }))
  const checkUpdate = async (): Promise<void> => {
    const found = await behindOrigin(git)
    if (found === behind) return
    behind = found
    shell.redraw()
  }
  let ticks = 0
  const ticking = setInterval(() => {
    ticks += 1
    // The minute the status line counts the session in.
    shell.redraw()
    if (ticks % VERSION_EVERY_TICKS === 0) askVersion()
    if (ticks % UPDATE_EVERY_TICKS === 0) aside(checkUpdate(), failed)
  }, TICK_MS)
  ticking.unref?.()
  askVersion()
  aside(checkUpdate(), failed)

  // ---- The settings as they start

  // An older or hand-edited value is repaired once, without writing when it is already whole.
  const repaired = settingsFromSaved(shell.settings())
  if (!sameSettings(repaired, shell.settings())) shell.update((draft) => void Object.assign(draft, repaired))

  void (async () => {
    // What the Claude Code plugin keeps is brought in once: the voices, the microphone and the networks.
    if (!shell.settings().imported) {
      let claude: unknown
      try {
        const folder = join(homedir(), ".claude", "plugins", "store")
        const name = process.env.SPEEDY_PI_HOME ? undefined : (await readdir(folder)).find((one) => /^speedy-code_speedy-code-.*\.json$/.test(one))
        if (name) claude = JSON.parse(await readFile(join(folder, name), "utf8"))
      } catch {
        // No Claude Code plugin on this machine: the defaults stay.
      }
      if (isStopped) return
      shell.update((draft) => void Object.assign(draft, importClaude(cloneSettings(draft), claude)))
    }
    // Nerd Fonts glyphs whenever a Nerd Font is installed, for this user or for all; emojis only where none is.
    let hasFont = false
    for (const folder of fontFolders(process.platform, homedir(), process.env.LOCALAPPDATA)) {
      if ((await readdir(folder).catch(() => [] as string[])).some(isNerdFontFile)) {
        hasFont = true
        break
      }
    }
    const icons = startIcons(shell.settings().icons, hasFont)
    if (!isStopped && icons !== shell.settings().icons) shell.update((draft) => void (draft.icons = icons))
  })()

  const menu: MenuSpec = settingsMenu(() => ({
    tab,
    settings: shell.settings(),
    checks,
    installing,
    setupLog,
    note,
    hostName: host.name,
    on: {
      tab: (next) => {
        tab = next
        if (next === "setup" && !installing) aside(checkSetup(), failed)
      },
      runSetup,
      toggleBar: () => shell.update((draft) => void (draft.statusBar = !draft.statusBar)),
      toggleIcons: () => shell.update((draft) => void (draft.icons = draft.icons === "nerd" ? "emoji" : "nerd")),
      stepCommits: (delta) => shell.update((draft) => void (draft.commits = stepCommits(draft.commits, delta))),
      toggleLabels: () => shell.update((draft) => void (draft.labels = !draft.labels)),
      setFont,
      adjustLevel: (key, delta) => shell.update((draft) => void (draft.barLevels = adjustLevel(draft.barLevels, key, delta))),
      movePart: (key, delta) => shell.update((draft) => void (draft.barOrder = movePart(draft.barOrder, key, delta))),
      resetBar: () => shell.update((draft) => void Object.assign(draft, resetSettings(cloneSettings(draft)))),
      editSocial: (key) => aside(editSocial(key), failed),
      addAccount: (id) => aside(addAccount(id), failed),
      removeAccount: (key) => {
        if (key.includes("#")) shell.update((draft) => void delete draft.socials[key])
      },
      hostConfig: () => host.settings(),
      copyDesktopFont: () => void writeClipboard(DESKTOP_FONT).then((isCopied) => tell(isCopied ? DESKTOP_FONT_COPIED : `No pude copiar; el nombre es ${DESKTOP_FONT}.`, isCopied ? "info" : "warning")),
    },
  }))

  return {
    open() {
      const wasOpen = shell.menuOpen() === menu.key
      shell.openMenu(menu)
      if (!wasOpen && tab === "setup" && !installing) aside(checkSetup(), failed)
    },
    openSocials: () =>
      shell.openMenu(
        socialsMenu(() => ({
          socials: shell.settings().socials,
          open: (key) => {
            shell.closeMenu()
            aside(openSocial(key), failed)
          },
        })),
      ),
    version: () => version,
    behind: () => behind,
    async takeUpdate() {
      shell.say("actualizando desde GitHub…")
      const taken = await pullUpdate(git)
      if (!taken.ok) {
        const problem = `no pude actualizar: ${taken.why}`
        shell.say(problem, "error")
        return problem
      }
      behind = 0
      let problem = ""
      if (taken.install) {
        const why = await installPackages(root)
        // The new code is in place either way: it is loaded, and what it may lack is said.
        if (why) problem = `actualicé, pero no pude instalar los paquetes (${why}). Corré "bun install" en ${root}`
        if (problem) shell.say(problem, "error")
      }
      askVersion()
      return problem
    },
    stop() {
      isStopped = true
      clearInterval(ticking)
      if (noteTimer) clearTimeout(noteTimer)
      // A setup left running would go on writing to an app that is gone: it ends with it.
      try {
        installer?.kill()
      } catch {
        // Already gone.
      }
    },
  }
}
