/**
 * What was copied and what is captured, in Pi: ▾ beside 📥 lists the texts copied, 🖼️ pastes the clipboard's
 * image, ▾ beside it shows the images copied in the engine's popup, and 📸 takes a capture. The engine and the
 * folder of copies are the ones OpenCode's port and Claude Code's plugin use (src/clipboard-history.ts).
 *
 * An image goes into Pi's prompt as Pi itself pastes one: as the path of its file, which the model reads. That
 * file is the history's own, whichever control puts it there (🖼️, 📸, a card of the popup, a row of the menu):
 * one image has one path, the one its preview and its ⓘ show, and its box in the popup is checked.
 */

import { spawn, type ChildProcess } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

import { clipboardDir, copiesCommand, copiesOf, copiesSaid, keptImage, wakeText, type CopiedImage, type CopiedText } from "../src/clipboard-history"
import { POWERSHELL } from "../src/powershell"
import { shotCommand, shotName, shotSaid, shotTold } from "../src/shot"
import { run } from "../src/system"
import { aside, within } from "./aside"
import { systemName } from "./ear"
import { copiedMenu, textsMenu } from "./menus"
import type { Shell } from "./shell"
import { DATA_ROOT } from "./store"
import { endProcess, type Viewers } from "./viewer"

export interface Copies {
  /** True while 📸 waits for a capture to be taken on the screen. */
  readonly shooting: () => boolean
  /** 🖼️: the clipboard's image, kept and put in the prompt. */
  pasteImage(): Promise<void>
  /** ▾ beside 📥. */
  openTexts(): Promise<void>
  /** ▾ beside 🖼️. */
  openImages(): Promise<void>
  /** 📸. */
  takeShot(): Promise<void>
  /** 📥 pasted the clipboard's text: on macOS it goes to the history. */
  keepPasted(): Promise<void>
  /** The popup of images goes (🧹). */
  closePopup(): void
  /** Pi ends: the popup, the one standing by and the clipboard's watcher go with it. */
  stop(): void
}

type CopiesRun = { wake: string; isAlive: boolean; isEnded: boolean; up: Promise<boolean>; end: () => void }

/** A prompt without the path of an image, and without the blank that set it apart: the rest stays as written. */
export function withoutPath(draft: string, path: string): string {
  const apart = new RegExp(`(^|[ \\t])${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([ \\t]|$)`, "gm")
  let text = draft
  // Two paths side by side share a blank: the second is found once the first is out.
  for (let before = ""; before !== text; ) {
    before = text
    text = text.replace(apart, (_all, left: string, right: string) => (left && right ? " " : ""))
  }
  return text.split(path).join("")
}

/** How long the popup of the images copied is waited for to come up. */
const POPUP_UP_MS = 15000

export function createCopies(shell: Shell, viewers: Viewers, info: (path: string) => void): Copies {
  const { platform, root, python } = shell.engine
  const failed = (message: string): void => shell.say(message, "error")
  const shared: { watcher?: ChildProcess; standby?: CopiesRun } = {}
  const imagesDir = join(DATA_ROOT, "images")
  const copiesDir = clipboardDir(platform, homedir(), process.env.LOCALAPPDATA)
  const script = (name: string): string => join(root, "engine", name)
  let texts: CopiedText[] = []
  let images: CopiedImage[] = []
  let isShooting = false

  // On Windows clipboard.py keeps what is copied while Pi runs, in the folder every program with speedy shares;
  // one watcher writes it at a time. macOS has none: clipboard.js keeps what 📥 and 🖼️ paste instead.
  if (platform === "win32" && !shared.watcher && existsSync(python)) {
    try {
      const watcher = spawn(python, ["-u", script("clipboard.py"), "watch", copiesDir], {
        stdio: "ignore",
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      })
      watcher.on("error", () => {})
      watcher.on("exit", () => {
        if (shared.watcher === watcher) shared.watcher = undefined
      })
      shared.watcher = watcher
    } catch {
      // No Python yet: the menus show what was kept before.
    }
  }

  const refresh = async (): Promise<void> => {
    const json = await readFile(join(copiesDir, "history.json"), "utf8").catch(() => "")
    ;({ texts, images } = copiesOf(json, copiesDir))
    shell.redraw()
  }

  const keepPasted = async (): Promise<void> => {
    if (platform !== "darwin") return
    await run(["osascript", "-l", "JavaScript", script("clipboard.js"), "keep", copiesDir]).catch(() => undefined)
    await refresh()
  }

  const engineCopies = (...args: string[]): string[] =>
    platform === "darwin" ? ["osascript", "-l", "JavaScript", script("clipboard.js"), ...args] : [python, script("clipboard.py"), ...args]

  const clear = async (kind: "texts" | "images"): Promise<void> => {
    const result = await run(engineCopies("clear", copiesDir, kind)).catch(() => undefined)
    if (result?.stdout.trim() !== "cleared") shell.say("no pude borrar el historial")
    await refresh()
  }

  const forget = async (kind: "texts" | "images", id: number): Promise<void> => {
    const said = (await run(engineCopies("forget", copiesDir, kind, String(id))).catch(() => undefined))?.stdout.trim() ?? ""
    if (said !== "forgot" && said !== "none") shell.say("no pude borrar la imagen")
    await refresh()
  }

  // ---- An image into the prompt

  /** The images of the history pasted from its popup, by their id there: the path each went in as. */
  const pasted = new Map<number, string>()
  const attach = (path: string): void => shell.insert(path, " ")
  const pasteCopy = (one: CopiedImage): void => {
    attach(one.path)
    pasted.set(one.id, one.path)
  }
  /** A box unchecked in the popup: that image's path out of the prompt. */
  const unpasteCopy = (id: number): void => {
    const path = pasted.get(id)
    pasted.delete(id)
    if (!path) return
    const draft = shell.prompt.text()
    if (draft.includes(path)) shell.prompt.set(withoutPath(draft, path))
  }
  /** The ids of the history's images pasted from the popup that the prompt still holds. */
  const inPrompt = (): number[] => {
    const draft = shell.prompt.text()
    return [...pasted].filter(([, path]) => draft.includes(path)).map(([id]) => id)
  }

  /**
   * A copy of the clipboard's image in Pi's own folder, if it holds one: only for an image the history could
   * not keep (no Python yet, or a kind of image the engine does not read).
   */
  const keepOwnCopy = async (): Promise<string | undefined> => {
    const now = new Date()
    const two = (value: number): string => String(value).padStart(2, "0")
    const stamp = `${String(now.getFullYear()).slice(2)}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`
    const path = join(imagesDir, `${stamp}.png`)
    await mkdir(imagesDir, { recursive: true })
    const argv =
      platform === "win32"
        ? [
            POWERSHELL,
            "-NoProfile",
            "-NonInteractive",
            "-STA",
            "-Command",
            "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $image = [Windows.Forms.Clipboard]::GetImage(); if ($image) { $image.Save($env:SPEEDY_IMAGE, [Drawing.Imaging.ImageFormat]::Png); 'kept' } else { 'none' }",
          ]
        : [
            "/bin/sh",
            "-c",
            "osascript -e 'set png to (the clipboard as «class PNGf»)' -e 'set out to open for access POSIX file (system attribute \"SPEEDY_IMAGE\") with write permission' -e 'write png to out' -e 'close access out' >/dev/null 2>&1 && echo kept || echo none",
          ]
    const result = await run(argv, { SPEEDY_IMAGE: path })
    return result.stdout.trim() === "kept" ? path : undefined
  }

  /**
   * The image on the clipboard, kept in the history and put in the prompt as the history's file: the path it
   * went in as, none when the clipboard holds no image.
   */
  const attachClipboardImage = async (): Promise<string | undefined> => {
    const said = (await run(engineCopies("keep-image", copiesDir))).stdout
    await refresh()
    const kept = keptImage(said, images)
    if (kept) {
      pasteCopy(kept)
      return kept.path
    }
    const path = await keepOwnCopy()
    if (path) attach(path)
    return path
  }

  // ---- The popup of the images copied

  let popup: CopiesRun | undefined
  let isOpening = false
  /** The popup never came up when woken (macOS with no pywebview): none stands by. */
  let isMissing = false
  /** The images the popup asked to paste, one after another. */
  let pastes: Promise<void> = Promise.resolve()

  /**
   * Starts the popup of the images copied (copies.ps1 on Windows, copies.py on macOS), standing by on a wake
   * file of its own. A card pressed says `pick <id>` once the popup is gone; a box checked `paste <id>`,
   * unchecked `unpaste <id>`; a card's 🗑 `delete <id>`, "Borrar Historial" `clear`, a card's ⓘ `info <id>`.
   */
  const start = (wake = join(DATA_ROOT, "control", `copies-${Date.now()}-${Math.random().toString(16).slice(2)}.wake`)): CopiesRun => {
    let tell: (isShown: boolean) => void = () => {}
    let child: ChildProcess | undefined
    const one: CopiesRun = {
      wake,
      isAlive: true,
      isEnded: false,
      up: new Promise<boolean>((resolve) => {
        tell = resolve
      }),
      end: () => {
        one.isEnded = true
        if (child) endProcess(child)
      },
    }
    const over = (): void => {
      one.isAlive = false
      if (popup === one) popup = undefined
      if (shared.standby === one) shared.standby = undefined
      tell(false)
    }
    const { argv, env } = copiesCommand(platform, root, python, POWERSHELL, copiesDir, wake)
    let pending = ""
    try {
      child = spawn(argv[0] as string, argv.slice(1), { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "ignore"], windowsHide: true })
      child.stdout?.setEncoding("utf8")
      child.stdout?.on("data", (chunk: string) => {
        pending += chunk
        const lines = pending.split("\n")
        pending = lines.pop() ?? ""
        for (const line of lines) {
          const said = copiesSaid(line)
          if (said?.kind === "shown") tell(true)
          else if (said?.kind === "clear") aside(clear("images"), failed)
          else if (said?.kind === "delete") aside(forget("images", said.id), failed)
          else if (said?.kind === "info") {
            const id = said.id
            aside(
              refresh().then(() => {
                const shown = images.find((image) => image.id === id)
                if (shown) info(shown.path)
                else shell.say("esa imagen ya no está guardada", "error")
              }),
              failed,
            )
          } else if (said?.kind === "unpaste") {
            const id = said.id
            pastes = pastes.then(() => unpasteCopy(id)).catch(() => undefined)
          } else if (said?.kind === "pick" || said?.kind === "paste") {
            const id = said.id
            pastes = pastes
              .then(async () => {
                await refresh()
                const picked = images.find((image) => image.id === id)
                if (picked) pasteCopy(picked)
              })
              .catch(() => undefined)
          }
        }
      })
      child.on("error", over)
      child.on("exit", over)
    } catch {
      over()
    }
    return one
  }

  /** A popup started ahead to stand by for the next ▾, unless one does already. */
  const ready = (): void => {
    if (isMissing || shared.standby?.isAlive) return
    shared.standby = start()
  }

  const imagesSpec = copiedMenu(() => ({ images, systemName: systemName(platform), paste: (one) => (shell.closeMenu(), pasteCopy(one)), clear: () => void clear("images") }))
  const textsSpec = textsMenu(() => ({
    texts,
    systemName: systemName(platform),
    paste: (one) => {
      shell.closeMenu()
      shell.prompt.paste(one.text)
    },
    clear: () => void clear("texts"),
  }))

  const openImages = async (): Promise<void> => {
    if (isOpening) return
    isOpening = true
    try {
      shell.closeMenu()
      // One that ended by itself is no popup any more.
      if (popup && !popup.isAlive) popup = undefined
      // A second ▾ with the popup up closes it.
      if (popup) {
        popup.end()
        popup = undefined
        return
      }
      viewers.tellPlace()
      const standing = shared.standby?.isAlive ? shared.standby : undefined
      shared.standby = undefined
      const said = wakeText(inPrompt(), process.env.SPEEDY_PLACE ?? "", process.env.SPEEDY_BRANCH ?? "")
      // A second try reads the same wake file, so none that the first never read is left behind.
      let isShown = false
      let isLate = false
      let last: CopiesRun | undefined
      for (let attempt = 0; attempt < 2 && !isShown; attempt++) {
        const one = attempt === 0 && standing ? standing : start(last?.wake)
        last = one
        await mkdir(dirname(one.wake), { recursive: true })
        await writeFile(one.wake, said)
        popup = one
        if (attempt === 0) ready()
        // A popup that neither comes up nor ends is not waited for: it is ended, and the menu shows the images.
        const came = await within(one.up, POPUP_UP_MS)
        if (came === "late") one.end()
        isShown = came === true
        // Closed meanwhile, by a second ▾ or 🧹: nothing more.
        if (one.isEnded && came !== "late") return
        if (came === "late") {
          isLate = true
          break
        }
        // One woken from standing by that had ended meanwhile gets a second try, started now.
        if (!isShown && one !== standing) break
      }
      if (!isShown) {
        if (popup && (!popup.isAlive || popup.isEnded)) popup = undefined
        if (last) await rm(last.wake, { force: true }).catch(() => undefined)
        // Late once is not a system without the popup: the next ▾ tries it again.
        isMissing = !isLate
        await keepPasted()
        await refresh()
        shell.openMenu(imagesSpec)
      }
    } finally {
      isOpening = false
    }
  }

  return {
    shooting: () => isShooting,
    keepPasted,
    async pasteImage() {
      if (!(await attachClipboardImage())) shell.say("no hay una imagen en el portapapeles")
      else await keepPasted()
    },
    async openTexts() {
      await keepPasted()
      shell.openMenu(textsSpec)
      await refresh()
    },
    openImages,
    async takeShot() {
      if (isShooting) return shell.say("ya espero una captura: marcala en la pantalla, o Escape para dejarla")
      // A file of its own for each capture, named as it would be saved.
      const name = shotName(new Date())
      const file = join(DATA_ROOT, "shots", name)
      const shot = shotCommand(platform, root, file)
      if (!shot) return shell.say("este sistema no tiene una captura de pantalla propia", "warning")
      isShooting = true
      shell.redraw()
      let said = ""
      try {
        await mkdir(dirname(file), { recursive: true })
        said = (await run(shot.argv, shot.env)).stdout
      } finally {
        // Whatever happened, the hourglass ends with the wait.
        isShooting = false
        shell.redraw()
      }
      const taken = shotSaid(said)
      if (taken.kind === "none") return shell.say("no se tomó ninguna captura")
      if (taken.kind === "error") return shell.say(`no pude tomar la captura${taken.why ? `: ${taken.why}` : ""}`, "error")
      const attached = await attachClipboardImage()
      shell.say(shotTold(taken.size, attached !== undefined))
      await keepPasted()
      // Its preview, after the paste: of the file the prompt names, so both show one path. With the popup of
      // images copied up, none: the capture comes into it as the newest card, and a second window over it
      // would hide it.
      if (!popup) viewers.view(attached ?? file, "view.ps1", "no pude mostrar la captura", { saveAs: name, onInfo: info })
    },
    closePopup() {
      const open = popup
      popup = undefined
      open?.end()
    },
    stop() {
      popup?.end()
      shared.standby?.end()
      shared.standby = undefined
      if (shared.watcher) endProcess(shared.watcher)
      shared.watcher = undefined
    },
  }
}
