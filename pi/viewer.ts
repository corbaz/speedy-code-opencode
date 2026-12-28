/**
 * The popups that show a file in the middle of the screen, as OpenCode's port opens them: the engine's own
 * windows (src/viewer.ts says what runs them and what they say). One of each kind at a time: the one that
 * sounds (a narration, a sound, a video) and the one that shows (a text, a page, a picture).
 */

import { spawn, type ChildProcess } from "node:child_process"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { sep } from "node:path"

import { folderLabel, type SpeechState } from "../src/footer"
import { SPEED } from "../src/narration"
import { voiceFor } from "../src/settings"
import type { ComingAnswer } from "../src/queue"
import { run } from "../src/system"
import { createViewerReader, mediaSaid, placeSaid, popupCheckCommand, popupKind, viewerCommand, type ViewerScript } from "../src/viewer"
import { controlFile, removeControl, writeControl } from "./control"
import { appName } from "./env"
import { createLines } from "../src/lines"
import type { Shell } from "./shell"

export interface ViewOptions {
  /** The file the popup's sound obeys (`pause`, `play`): a narration played there. */
  readonly control?: string
  /** Heard once: whether the popup came up. */
  readonly onShown?: (isShown: boolean) => void
  /** A capture: the image popup has Guardar, which saves it under this name. */
  readonly saveAs?: string
  /** The popup's arrows went to another file of the folder. */
  readonly onViewing?: (path: string, was?: string) => void
  /** Heard once, when the last popup of a chain of arrows closes. */
  readonly onClosed?: () => void
  /** The popup this one shows a file in place of: it stays up until this one is. */
  readonly replacing?: ChildProcess
  /** The names in the folder of the file shown that its arrows go to. */
  readonly among?: (shown: string) => string[] | undefined
  /** Info pressed in the popup. */
  readonly onInfo?: (shown: string) => void
  /** A commit's popup: its title, and what an arrow does (the child is the popup that asked, left waiting). */
  readonly commit?: { readonly title: string; readonly onStep: (by: 1 | -1, waiting: ChildProcess) => void }
  /** The answer it reads: it comes by itself, not because the person pressed something. */
  readonly coming?: ComingAnswer
  /** The popup says the person was not there for that answer: it opened paused. */
  readonly onMissed?: () => void
}

/** A narration kept, sounding in the viewer's popup: driven by a control file the popup obeys. */
export interface PopupSound {
  readonly state: SpeechState
  /** Whether it came to its end: the popup stays up, paused there, and nothing is listened to. */
  readonly hasEnded: boolean
  pause(): Promise<void>
  resume(): Promise<void>
  /** Ends the sound and its popup; `except` is a popup that stays up (the one a commit's arrow waits in). */
  stop(except?: ChildProcess): Promise<void>
}

export interface PlayOptions {
  readonly commit?: ViewOptions["commit"]
  readonly replacing?: ChildProcess
  readonly onShown?: (isShown: boolean) => void
  readonly coming?: ComingAnswer
  readonly onMissed?: () => void
}

export interface Viewers {
  readonly popup: PopupSound
  /** Whether a sound or a video the person opened is listened to: until its end, or its popup's. */
  readonly isSoundOpen: boolean
  /** Who is told as one opens (or plays again), and as it is over. */
  onSound(listener: () => void): void
  /** Shows `path` in a popup; `failure` is said when it cannot open. */
  view(path: string, script: ViewerScript, failure: string, options?: ViewOptions): void
  /**
   * Plays a narration kept in the popup, where its bar seeks; false where there is no popup or no file. A
   * commit's, with its title and arrows, takes the place of the popup `replacing` that waited for it. An answer
   * read (`coming`) opens out of sight while the person is elsewhere, and a late one waits there, paused.
   */
  play(path: string, options?: PlayOptions): Promise<boolean>
  /** Whether this system has the popups. */
  hasPopup(): Promise<boolean>
  /** Closes the popup of a kind; with none named, both. */
  close(kind?: "sound" | "page"): void
  /** Every popup goes: the two kinds and the captures' previews. */
  closeAll(): void
  /** What the popups about to open sign themselves with: the program, the folder and its branch. */
  tellPlace(): void
}

/** Ends a popup's process with what it started: on Windows by its tree. */
export function endProcess(child: ChildProcess): void {
  try {
    if (process.platform === "win32" && typeof child.pid === "number") {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
    } else child.kill()
  } catch {
    // Already gone.
  }
}

/** What a test puts in place of the real ones: how a popup's process is started, and where the control files go. */
export type ViewerDeps = { readonly start?: typeof spawn; readonly controlRoot?: string }

export function createViewers(shell: Shell, onPopupState: (state: SpeechState) => void, deps: ViewerDeps = {}): Viewers {
  const start = deps.start ?? spawn
  const open: { sound?: ChildProcess; page?: ChildProcess } = {}
  const previews = new Set<ChildProcess>()

  let popupState: SpeechState = "idle"
  let popupControl = ""
  let hasEnded = false
  /** The sound or video opened that is listened to now, by its view. */
  let opened: object | undefined
  let soundChanged = (): void => {}
  const setOpened = (sound?: object): void => {
    if (opened === sound) return
    opened = sound
    soundChanged()
  }

  const setPopup = (state: SpeechState, isEnd = false): void => {
    popupState = state
    hasEnded = isEnd
    onPopupState(state)
  }
  /** The popup closed, or was told to: its narration is over. */
  const endPopup = (): void => {
    if (popupState === "idle") return
    const control = popupControl
    popupControl = ""
    setPopup("idle")
    // One that cannot be removed stays: nothing reads it any more.
    if (control) removeControl(control).catch(() => undefined)
  }
  const popup: PopupSound = {
    get state() {
      return popupState
    },
    get hasEnded() {
      return hasEnded
    },
    async pause() {
      if (popupState !== "playing") return
      await writeControl(popupControl, "pause")
      setPopup("paused")
    },
    async resume() {
      if (popupState !== "paused") return
      await writeControl(popupControl, "play")
      setPopup("playing")
    },
    async stop(except) {
      if (popupState === "idle") return
      endPopup()
      if (!(except && open.sound === except)) close("sound")
    },
  }

  const close = (kind?: "sound" | "page"): void => {
    if (!kind) return void (close("sound"), close("page"))
    const child = open[kind]
    open[kind] = undefined
    if (child) endProcess(child)
  }

  const tellPlace = (): void => {
    process.env.SPEEDY_APP = appName()
    process.env.SPEEDY_PLACE = folderLabel(shell.cwd(), homedir(), sep === "\\" ? "\\" : "/")
    process.env.SPEEDY_BRANCH = shell.branch()
  }

  const view = (path: string, script: ViewerScript, failure: string, options: ViewOptions = {}): void => {
    const { control = "", onShown, saveAs = "", onViewing, onClosed, replacing, among, onInfo, commit, coming, onMissed } = options
    tellPlace()
    const amongHere = onViewing ? among?.(path) : undefined
    // The popup says `shown` once it is up; ended before that, it never was.
    let isTold = false
    const tell = (isShown: boolean): void => {
      if (isTold) return
      isTold = true
      // Up, or never: the popup this one shows a file for in place of closes.
      if (replacing) endProcess(replacing)
      onShown?.(isShown)
    }
    // A file of another kind handed to a popup of its own: that one's close is the one heard.
    let isHanded = false
    const kind = popupKind(path, control)
    // A capture's preview is apart: it stands beside the others, a step aside from the last, and closes nothing.
    const shift = previews.size
    // A sound or a video opened is listened to from now on, before what it takes the place of ends.
    const mine = kind === "sound" && !control && !saveAs ? {} : undefined
    if (!saveAs) {
      if (mine) {
        setOpened(mine)
        endPopup()
      } else if (kind === "sound") opened = undefined
      if (open[kind] !== replacing) close(kind)
    }
    const settings = shell.settings()
    const { argv, env } = viewerCommand(shell.engine.platform, script, path, shell.engine.root, shell.engine.python, {
      voice: voiceFor(settings.picks, settings.picks.active),
      speed: SPEED,
    }, saveAs, commit && { title: commit.title })
    try {
      const child = start(argv[0] as string, argv.slice(1), {
        env: {
          ...process.env,
          ...env,
          ...(control ? { SPEEDY_CONTROL: control } : {}),
          ...(coming ? { SPEEDY_CAME: "1" } : {}),
          ...(saveAs ? { SPEEDY_SHIFT: String(shift) } : {}),
          ...(onViewing ? { SPEEDY_SIBLINGS: "1" } : {}),
          ...(amongHere ? { SPEEDY_AMONG: Buffer.from(amongHere.join("\n"), "utf8").toString("base64") } : {}),
          ...(onInfo ? { SPEEDY_HAS_INFO: "1" } : {}),
        },
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
      })
      const reader = createViewerReader((said) => {
        if (said.kind === "saved") return shell.say(`guardé la captura en ${said.path}`)
        if (said.kind === "save-failed") return shell.say("no pude guardar la captura", "error")
        if (said.kind === "mention") return shell.insert(said.text, " ")
        if (said.kind === "viewing") return onViewing?.(said.path, said.was)
        if (said.kind === "info") return onInfo?.(said.path)
        // An arrow of a commit's popup: the commit after or before is read, its popup taking this one's place.
        if (said.kind === "step") {
          if (!commit || isHanded) return
          isHanded = true
          return commit.onStep(said.by, child)
        }
        // An arrow came to a file of another kind: a popup of that kind shows it, in place of this one.
        if (said.kind === "next") {
          if (!onViewing || isHanded) return
          isHanded = true
          onViewing(said.path)
          return view(said.path, script, failure, { onViewing, onClosed, replacing: child, among, onInfo })
        }
        shell.prompt.paste(said.text)
      })
      child.stdout?.setEncoding("utf8")
      // Read by whole lines: one cut between two pieces of the output is still heard.
      const lines = createLines((line) => {
        if (line === "shown") tell(true)
        const isOut = placeSaid(line)
        if (isOut !== undefined) shell.seen(child, isOut)
        if (mine && open.sound === child) for (const said of mediaSaid(line)) setOpened(said === "ended" ? undefined : mine)
        // `media playing`, `media paused`, `media ended`: the popup's own button, or its sound's end; `media back`: it
        // sounds again, the person back in this terminal; `media late`: it opened paused, the person not there for it.
        // The control file is set to match, so the next pause or play asked from the bar is a change the popup sees.
        if (!control || popupControl !== control) return
        for (const said of mediaSaid(line)) {
          if (said === "late") onMissed?.()
          const state = said === "playing" || said === "back" ? "playing" : "paused"
          // A control file that cannot be written (its folder gone) changes nothing here: the bar says the state.
          writeControl(control, state === "playing" ? "play" : "pause").catch(() => undefined)
          setPopup(state, said === "ended")
        }
      })
      child.stdout?.on("data", (chunk: string) => {
        reader.push(chunk)
        lines.push(chunk)
      })
      let isClosed = false
      const closed = (): void => {
        if (isClosed) return
        isClosed = true
        if (!isHanded) onClosed?.()
      }
      // Over: it ended, or it never started (an error, and then no exit follows). Once, whichever comes.
      let isOver = false
      const over = (): void => {
        if (isOver) return
        isOver = true
        shell.seen(child)
        tell(false)
        closed()
        if (open[kind] === child) open[kind] = undefined
        previews.delete(child)
        if (mine && opened === mine) setOpened()
        if (control && popupControl === control) endPopup()
      }
      child.on("error", () => {
        over()
        shell.say(failure, "error")
      })
      child.on("exit", over)
      if (saveAs) previews.add(child)
      else open[kind] = child
    } catch {
      // Never up: the popup it was to replace closes, and its opener is told.
      tell(false)
      onClosed?.()
      if (mine && opened === mine) setOpened()
      if (control && popupControl === control) endPopup()
      shell.say(failure, "error")
    }
  }

  let macPopup: Promise<boolean> | undefined
  const hasPopup = async (): Promise<boolean> => {
    if (shell.engine.platform === "win32") return true
    if (shell.engine.platform !== "darwin") return false
    macPopup ??= run(popupCheckCommand(shell.engine.python)).then(
      (result) => result.code === 0,
      () => false,
    )
    const has = await macPopup
    // Not there now is asked again the next time: the setup may bring it meanwhile.
    if (!has) macPopup = undefined
    return has
  }

  const play = async (path: string, { coming, ...options }: PlayOptions = {}): Promise<boolean> => {
    if (!path || !existsSync(path) || !(await hasPopup())) return false
    const control = controlFile("popup", deps.controlRoot)
    await writeControl(control, coming?.isLate ? "pause" : "play")
    popupControl = control
    setPopup(coming?.isLate ? "paused" : "playing")
    view(path, "view_file.ps1", "no pude abrir el audio", { ...options, control, coming })
    return true
  }

  return {
    popup,
    get isSoundOpen() {
      return opened !== undefined
    },
    onSound(listener) {
      soundChanged = listener
    },
    view,
    play,
    hasPopup,
    close,
    tellPlace,
    closeAll() {
      endPopup()
      close()
      const all = [...previews]
      previews.clear()
      for (const child of all) endProcess(child)
    },
  }
}
