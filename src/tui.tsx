import { execFile, spawn, spawnSync } from "node:child_process"
import { appendFile, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { basename, dirname, join, resolve, sep } from "node:path"

import { Plugin } from "@opencode/plugin/tui"
import { Show, createEffect, createSignal, onCleanup } from "solid-js"

import { COMMAND_HELP, routeCommand } from "./commands"
import { CommitAudios, commitKey, readCommitKept, commitMessage, commitReading, commitTitle, readCommits, readRelayed, takeStep, waitingFrom, type Relay, shownFrom as rowSource, type Commit, type CommitList } from "./commits"
import { changeMicrophone, Dictation } from "./dictation"
import { createListener, createPlayer, createSpeaker } from "./engine"
import {
  LABEL_FILL,
  LABEL_TEXT,
  cells,
  footerControls,
  newSessionChoice,
  versionLabel,
  newestCommit,
  folderLabel,
  opensFolder,
  folderCommand,
  footerFit,
  footerRoom,
  hiddenGroups,
  visibleControls,
  type FooterControl,
  type SpeechState,
} from "./footer"
import { dialogAnswer, dialogCommand, fileCopyCommand, findCommand, infoCommand, mkdirCommand, pasteCommand, renameCommand, trashCommand } from "./file-tools"
import { POWERSHELL } from "./powershell"
import { SCREEN_ONLY, fromFolder, leaveOnExit, resumeCommand } from "./leave"
import { watchModels } from "./models"
import { createRepoOpener } from "./repo-page"
import { openLink, readClipboard, run, writeClipboard } from "./system"
import { FOCUS_TARGET, cliConfigPath, cyclesTo, focusOf, verbosityOf, type Focus, type Verbosity } from "./focus"
import { shotCommand, shotName, shotSaid, shotTold } from "./shot"
import { createViewerReader, isInDraft, mediaSaid, placeSaid, popupCheckCommand, popupKind, popupPaste, promptInsertion, viewerCommand, type ViewerScript } from "./viewer"
import { EMPTY_EXPLORER, createExplorer, infoRows, slashed, type ExplorerState } from "./explorer"
import { explorerIO as explorerIO_of } from "./explorer-io"
import { remoteAnswer, remoteCommand, withRemotes } from "./remote"
import { EXPLORER_PANEL, ExplorerPanel, type ExplorerPanelApi } from "./explorer-panel"
import { behindOrigin, takeUpdate, type Git } from "./update"
import { ClipPlayer, inProject, listClips, projectAudios, withStarted, type HistoryClip } from "./history"
import { createLines } from "./lines"
import {
  DESKTOP_FONT,
  DESKTOP_FONT_COPIED,
  DraftImages,
  INITIAL_MENU,
  folderName,
  MenuFrame,
  setMenuIcons,
  type ReadRow,
  type KeptImage,
  type MenuApi,
  type MenuName,
  type MenuState,
  type SetupCheck,
} from "./menus"
import {
  clipboardDir,
  copiesCommand,
  copiesOf,
  copiesSaid,
  keptImage,
  wakeText,
  takeOutMark,
  virtualMarks,
  type CopiedImage,
  type CopiedText,
  type MarkedField,
} from "./clipboard-history"
import { Narration, SPEED, historyName, plain } from "./narration"
import { createPolisher } from "./polish"
import { Here, followTerminalFocus } from "./here"
import { AnswerQueue, type ComingAnswer } from "./queue"
import {
  DEFAULT_SETTINGS,
  SPEEDY_STORE_KEY,
  LANGUAGES,
  adjustLevel,
  cloneSettings,
  importClaude,
  languageName,
  movePart,
  resetSettings,
  sameSettings,
  settingsFromSaved,
  stepCommits,
  voiceFor,
  voiceShortName,
  type SpeedySettings,
} from "./settings"
import { SOCIALS, accountLabel, accountUrl, accountsOf, networkOf, nextAccount, withoutEmptyAccounts } from "./socials"
import { fontFolders, iconText, isNerdFontFile, startIcons } from "./icons"
import { projectSessions } from "./sessions"
import { agentRowsOf } from "./agents"
import { FONT_FAMILIES } from "./settings"
import { statusLine, type Run, type StatusLimit } from "./statusline"
import { cutWhole, nameOf, narrationRequest, parseMics, parseVoices, voiceSample, voicesDir, type NarrationMode, type Voice } from "./voices"

/** What the status line reads of a session, a message and a model: the host types do not resolve locally. */
interface SessionShape {
  readonly model?: { readonly id?: string; readonly variant?: string }
  readonly time?: { readonly created?: number }
  readonly location?: { readonly directory?: string }
}
interface MessageShape {
  readonly type?: string
  readonly tokens?: {
    readonly input?: number
    readonly output?: number
    readonly cache?: { readonly read?: number; readonly write?: number }
  }
}
interface ModelShape {
  readonly name?: string
  readonly limit?: { readonly context?: number }
}
/** The plan's usage windows, as the host's `usage.limits` answers. */
interface LimitsShape {
  readonly data?: {
    readonly workspace?: { readonly id?: string }
    readonly go?: Record<string, { readonly percent?: number; readonly resetsAt?: number } | undefined>
  }
}
/** The prompt's text field, as the renderer holds it while it has the focus. */
/** A commit being read in the player popup: it, the popup of the commit before that waits for this one's, and whether this one's opened. */
interface CommitView {
  readonly commit: Commit
  readonly waiting?: ReturnType<typeof spawn>
  relay?: Relay
}

interface EditorShape {
  readonly plainText?: string
  setText?: (text: string) => void
  insertText?: (text: string) => void
  /** Where the cursor is, in characters from the start. */
  readonly cursorOffset?: number
  readonly isDestroyed?: boolean
  focus?: () => void
  readonly id?: string
}

/**
 * One colored stretch of a row: a text of its own. A `<span fg>` inside a text
 * is drawn in the text's color, so every color needs its own text element.
 */
function Tinted(props: { fg: string; bold?: boolean; children?: string }) {
  return (
    <text wrapMode="none" selectable={false} flexShrink={0} fg={props.fg} attributes={props.bold ? 1 : 0}>
      {props.children}
    </text>
  )
}

/** The plugin's own folder: the engine scripts live beside `src`. */
export const PLUGIN_ROOT = resolve(import.meta.dir, "..")

/** The runtime data root the setup scripts create. */
export const DATA_ROOT = join(homedir(), ".config", "opencode", "speedy-code")
/** The names of the models OpenCode has listed so far: one it lists that this lacks is told as new. */
export const MODEL_NAMES_FILE = join(DATA_ROOT, "model-names.json")
/** The program this plugin runs in, as its popups sign themselves on their bottom line: every process it starts is told. */
export const APP_NAME = "OpenCode"

/** Where the popup of images standing by is kept for the whole process, so a plugin loaded again finds it. */
const COPIES_STANDBY = Symbol.for("speedy-code.copies-standby")
process.env.SPEEDY_APP = APP_NAME

/** Where the Claude Code plugin keeps the same environment: used when this one was never installed. */
export const CLAUDE_ROOT = join(homedir(), ".claude", "speedy-code")

/**
 * The Python that runs the engine: this port's own environment, else the one
 * the Claude Code plugin installed, else whatever the PATH finds.
 */
export function pythonPath(): string {
  const inVenv = (root: string) =>
    process.platform === "win32" ? join(root, "venv", "Scripts", "python.exe") : join(root, "venv", "bin", "python")
  for (const root of [DATA_ROOT, CLAUDE_ROOT]) {
    if (existsSync(inVenv(root))) return inVenv(root)
  }
  return process.platform === "win32" ? "python" : "python3"
}

export default Plugin.define({
  id: "speedy-code.tui",
  setup(context) {
    const [settings, update] = context.storage.store(SPEEDY_STORE_KEY, { initial: DEFAULT_SETTINGS })
    const [speech, setSpeech] = context.storage.memory<{ state: SpeechState }>("speedy-code.speech", {
      initial: { state: "idle" },
    })
    const [listen, setListen] = context.storage.memory<{
      state: "off" | "loading" | "on"
      heard: string
      partial: string
    }>("speedy-code.listen", { initial: { state: "off", heard: "", partial: "" } })
    // The reply on screen, so it can be copied or read again.
    const [reply, setReply] = context.storage.memory<{ sessionID: string; text: string }>(
      "speedy-code.reply",
      { initial: { sessionID: "", text: "" } },
    )
    // The pen's glyph says it is at work while the request is out.
    const [wand, setWand] = context.storage.memory<{ busy: boolean }>("speedy-code.wand", {
      initial: { busy: false },
    })
    // A row's menu of the explorer: whether one is open, as the panel says, and the times Escape closed it.
    const [isRowMenuOpen, setRowMenuOpen] = createSignal(false)
    /** Whether 📸 is waiting for a capture to be taken on the screen: its control shows the hourglass. */
    const [shooting, setShooting] = createSignal(false)
    const [rowMenuCloses, setRowMenuCloses] = createSignal(0)
    const [menus, setMenus] = context.storage.memory<MenuState>("speedy-code.menus.2", {
      initial: { ...INITIAL_MENU },
    })
    // The plan's usage windows, asked now and then.
    const [limits, setLimits] = createSignal<{ five_hour?: StatusLimit; seven_day?: StatusLimit; monthly?: StatusLimit }>({})
    // The page of the workspace's usage, as the host names the workspace: where a click on a window goes.
    const [usageUrl, setUsageUrl] = createSignal("")
    // The minute the status line counts the session in: read by its render, so it redraws.
    const [clock, setClock] = createSignal(Date.now())
    // The version that closes the status line: the newest commit of this clone and of Claude Code's
    // (~/.claude/local-mods), so OpenCode, Claude Code and agy show one version. Asked of git before the
    // first draw and again every minute, so a pull shows without a new session.
    // Forward slashes: a git reached through a shell wrapper loses the backslashes of a Windows path.
    const versionRoots = [PLUGIN_ROOT, join(homedir(), ".claude", "local-mods")].map((root) => root.split(sep).join("/"))
    const versionArgs = (root: string) => ["-C", root, "log", "-1", "--format=%ct"]
    const [version, setVersion] = createSignal((() => {
      try {
        const stamps = versionRoots.map((root) => {
          const asked = spawnSync("git", versionArgs(root), { encoding: "utf8", windowsHide: true, timeout: 3000 })
          return asked.status === 0 ? asked.stdout : ""
        })
        return stamps[0] ? versionLabel(newestCommit(stamps)) : ""
      } catch {
        return ""
      }
    })())
    /** Asks git again, apart from the draw: the label changes only when a clone's last commit did. */
    const askVersion = (): void => {
      const stampOf = (root: string) => new Promise<string>((done) => {
        try {
          execFile("git", versionArgs(root), { windowsHide: true, timeout: 3000 }, (error, stdout) => done(error ? "" : String(stdout)))
        } catch {
          // No git to run: nothing from this clone.
          done("")
        }
      })
      void Promise.all(versionRoots.map(stampOf)).then((stamps) => {
        const label = stamps[0] ? versionLabel(newestCommit(stamps)) : ""
        if (label && label !== version()) setVersion(label)
      })
    }

    // Repair an older or hand-edited value once, without writing when it is already whole.
    const repaired = settingsFromSaved(settings)
    if (!sameSettings(repaired, settings)) {
      void update((draft) => {
        Object.assign(draft, repaired)
      })
    }

    // What the Claude Code plugin keeps is brought in once: the voices, the microphone and the networks.
    let importing: Promise<void> = Promise.resolve()
    if (!settings.imported) {
      importing = (async () => {
        let claude: unknown
        try {
          const dir = join(homedir(), ".claude", "plugins", "store")
          const name = (await readdir(dir)).find((one) => /^speedy-code_speedy-code-.*\.json$/.test(one))
          if (name) claude = JSON.parse(await readFile(join(dir, name), "utf8"))
        } catch {
          // No Claude Code plugin on this machine: the defaults stay.
        }
        await update((draft) => {
          Object.assign(draft, importClaude(cloneSettings(draft as SpeedySettings), claude))
        })
      })()
    }

    // Nerd Fonts glyphs whenever a Nerd Font is installed, for this user or for all; emojis only where none is.
    void importing.then(async () => {
      let hasFont = false
      for (const folder of fontFolders(process.platform, homedir(), process.env.LOCALAPPDATA)) {
        if ((await readdir(folder).catch(() => [] as string[])).some(isNerdFontFile)) {
          hasFont = true
          break
        }
      }
      const icons = startIcons(settings.icons, hasFont)
      if (icons !== settings.icons) {
        await update((draft) => {
          draft.icons = icons
        })
      }
    })

    const toast = (message: string, variant: "info" | "success" | "error" | "warning" = "info") =>
      context.ui.toast.show({ message: `speedy-code: ${message}`, variant })

    // A newer version on GitHub: the commits main has that this clone lacks. More than none puts a yellow
    // down arrow after the version, and 🔄 takes them: see update.ts.
    const [behind, setBehind] = createSignal(0)
    const git: Git = (args) =>
      new Promise((done) => {
        try {
          execFile(
            "git",
            ["-C", PLUGIN_ROOT.split(sep).join("/"), ...args],
            { windowsHide: true, timeout: 120000 },
            (error, stdout, stderr) => {
              const code = error ? (typeof error.code === "number" ? error.code : 1) : 0
              done({ code, stdout: String(stdout), stderr: String(stderr) })
            },
          )
        } catch (error) {
          done({ code: 1, stdout: "", stderr: String(error) })
        }
      })
    const checkUpdate = async (): Promise<void> => {
      setBehind(await behindOrigin(git))
    }
    /** 🔄 with a newer version waiting: it is taken, the packages installed again if they changed, then reloaded. */
    const updateAndReload = async (): Promise<void> => {
      toast("actualizando desde GitHub…")
      const taken = await takeUpdate(git)
      if (!taken.ok) {
        toast(`no pude actualizar: ${taken.why}`, "error")
        return
      }
      setBehind(0)
      if (taken.install) {
        await new Promise<void>((done) => {
          try {
            execFile("bun", ["install"], { cwd: PLUGIN_ROOT, windowsHide: true, timeout: 300000 }, () => done())
          } catch {
            done()
          }
        })
      }
      askVersion()
      toast("actualizado; recargando.", "success")
      context.keymap.dispatch("location.reload")
    }

    const writeControl = async (path: string, asked: "pause" | "play") => {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, asked, "utf8")
    }

    const writeDictation = async (path: string, asked: "listen" | "stop") => {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, asked, "utf8")
    }

    const removeControl = async (path: string) => {
      await rm(path, { force: true })
    }

    const engine = { platform: process.platform, root: PLUGIN_ROOT, python: pythonPath() }

    // Every popup started from here is told whether the person is in this terminal, by its file.
    const here = new Here(join(DATA_ROOT, "control"))
    process.env.SPEEDY_HERE = here.file
    const leaveFocus = followTerminalFocus(context.renderer, (isFocused) => here.tell(isFocused))

    // A sound that ends leaves no row of the history menu marked as playing.
    // The 📎 row reading now, from its press until its narration is in the history, and the press last made:
    // one ended or followed by another while the clipboard is read makes nothing.
    let readingRow: ReadRow | string = ""
    let readRun = 0
    const onSpeech = (asked: SpeechState) => {
      // A 📎 row reading keeps its ⏸ through the stops on the way to its narration.
      const state = asked === "idle" && readingRow ? "thinking" : asked
      setSpeech((draft) => {
        draft.state = state
      })
      if (state === "idle") {
        setMenus((draft) => {
          draft.clipNow = ""
        })
      }
      if (state === "playing") answers.heard()
      answers.next()
    }

    /** The folder of the audios of the project the session works in. */
    const audioDir = () => projectAudios(DATA_ROOT, sessionFolder())
    // The folder the narration being made is kept in.
    let keptIn = ""

    // The answer last narrated, its language, how it was told and the file it is kept in once it has played.
    let kept = { answer: "", lang: "", mode: "answer" as NarrationMode, file: "" }
    // The narrations started and listed before their file is written.
    const startedClips = new Set<string>()
    // Whether the narration being started is a selection read: it goes to the history as it starts.
    let isSelectionRead = false

    const narration = new Narration({
      speak: createSpeaker(engine),
      controlPath: () => join(DATA_ROOT, "control", `control-${crypto.randomUUID()}.txt`),
      savePath: (input) => {
        // Where this narration is kept once it has played: the play button opens it from there.
        // Said again, it is already kept: nothing is written twice, and its row is the one playing.
        const isAgain = kept.file !== ""
        const file = isAgain ? kept.file : join(keptIn || audioDir(), historyName(input.text, new Date()))
        kept = { ...kept, file }
        // A selection read is in the history as it starts: its row there is the one playing, with ⏸ and ⏵,
        // and the selection's own row is free for the next text.
        if (isSelectionRead) {
          isSelectionRead = false
          readingRow = ""
          if (!isAgain) startedClips.add(file)
          setMenus((draft) => {
            // A commit's row goes on showing the reading: its audio is in the history all the same.
            if (!draft.clipNow.startsWith("commit:")) draft.clipNow = file
            draft.clips = withStarted(draft.clips, startedClips, audioDir())
          })
        }
        return isAgain ? undefined : file
      },
      writeControl,
      removeControl,
      onState: onSpeech,
      onError: (message) => toast(message, "error"),
    })

    const clipPlayer = new ClipPlayer({
      play: createPlayer(engine),
      controlPath: () => join(DATA_ROOT, "control", `clip-${crypto.randomUUID()}.txt`),
      writeControl,
      removeControl,
      onState: onSpeech,
      onError: (message) => toast(message, "error"),
    })

    /**
     * A narration kept, sounding in the viewer's popup (Windows): driven as the others are, by a control file
     * the popup obeys, its state following what the popup says of its sound. `stop` closes the popup.
     */
    const popup = {
      state: "idle" as SpeechState,
      control: "",
      /** Whether it came to its end: the popup stays up, paused there, and nothing is listened to. */
      hasEnded: false,
      set(state: SpeechState, isEnd = false) {
        popup.state = state
        popup.hasEnded = isEnd
        onSpeech(state)
      },
      async pause() {
        if (popup.state !== "playing") return
        await writeControl(popup.control, "pause")
        popup.set("paused")
      },
      async resume() {
        if (popup.state !== "paused") return
        await writeControl(popup.control, "play")
        popup.set("playing")
      },
      /** Ends the sound in the popup; `except` is a popup that stays up (the one a commit's arrow is waiting in). */
      async stop(except?: ReturnType<typeof spawn>) {
        if (popup.state === "idle") return
        popup.end()
        if (!(except && viewers.sound === except)) closeViewer("sound")
      },
      /** The popup closed, or was told to: its narration is over. */
      end() {
        if (popup.state === "idle") return
        const control = popup.control
        popup.control = ""
        popup.set("idle")
        if (control) void removeControl(control)
      },
    }

    // The sound or video the person opened that is listened to now, by its view: until its end, or its popup's.
    let openedSound: object | undefined
    /** One opened (or played again) takes the place of what is read, or made to be read; the answers wait for its end. */
    const setOpenedSound = (sound?: object) => {
      if (openedSound === sound) return
      openedSound = sound
      if (sound && speech.state !== "idle") void endReading()
      else answers.next()
    }

    // The pause, resume and stop commands drive whichever sound is playing.
    /** The answers that ended while another audio was made or sounded, each with where its audio goes: read one after another. */
    const answers = new AnswerQueue<ComingAnswer & { readonly text: string; readonly folder: string }>({
      isFree: (takesPlace) => !openedSound && (speech.state === "idle" || (speech.state === "paused" && (popup.hasEnded || takesPlace))),
      read: (answer, isThere) => narrate(answer.text, true, "answer", undefined, answer.folder, answer, isThere),
      onError: (message) => toast(message, "error"),
    })

    /** An answer about to sound is late too when its audio is ready with the person gone. It says whether it is. */
    const markLate = (coming?: ComingAnswer): boolean => {
      if (coming && here.isAway) answers.missed(coming)
      return coming?.isLate === true
    }

    const activeSpeech = () => (popup.state !== "idle" ? popup : clipPlayer.state === "idle" ? narration : clipPlayer)

    /** Ends a kept narration sounding, in the popup or by the player. */
    const stopClips = async (except?: ReturnType<typeof spawn>) => {
      await popup.stop(except)
      await clipPlayer.stop()
    }

    const voiceForCode = (code: string) => voiceFor(settings.picks, code)
    // The footer names the voice itself, as the original does: `Victor · ES`.
    const voiceName = () =>
      voiceShortName(voiceForCode(settings.picks.active)) || languageName(settings.picks.active)

    const polish = createPolisher(engine)

    // The narration under way: one asked for after it takes its place.
    let narrating = 0

    /**
     * Reads `answer` aloud with the voice of the language narrated in: as it
     * is, or translated or told short by a model when it is in another
     * language or long, as the original does. `inPopup`, for an answer: where there is the viewer's popup
     * the narration is made first, whole, and then played in the popup, with its bar to seek and its speeds.
     * `folder`: where its audio is kept, the project's of the session on screen when none is given. `coming`: it
     * is an answer read by itself, not one the person asked for, under the queue's own hold (`held`).
     */
    const narrate = (answer: string, inPopup = false, mode: NarrationMode = "answer", view?: CommitView, folder = audioDir(), coming?: ComingAnswer, held?: () => void): Promise<void> => answers.hold(async (isThere) => {
      if (!coming) answers.taken()
      // A commit is read in the language ⚙ → Commits says, with the voice the narrator would have in it.
      const reading = mode === "commit" ? commitReading(settings) : undefined
      const lang = reading?.lang ?? (settings.picks.active || "es")
      const voice = reading?.voice ?? voiceForCode(settings.picks.active)
      const wantsPopup = inPopup && (await hasPopup())
      // A selection's row in the history is the one marked playing in the popup, as anywhere else.
      const isSelection = isSelectionRead
      // Any other narration ends a 📎 row still reading.
      if (!isSelection) {
        readRun += 1
        readingRow = ""
      }
      const sounding = menus.clipNow
      const shownFrom = (file: string) => rowSource(isSelection, file, sounding)
      // Said again where there is the popup: the file it was kept in plays there.
      const isSame = kept.answer === answer && kept.lang === lang && kept.mode === mode
      if (wantsPopup && isSame && (await playInViewer(kept.file, shownFrom(kept.file), view, coming))) {
        isSelectionRead = false
        return
      }
      const mine = ++narrating
      // The same answer in the same language keeps the file it was kept in: it is not kept again.
      if (!isSame) kept = { answer, lang, mode, file: "" }
      // A whole text a 📎 row reads is cut where the voice engine and a model can take it.
      let text = mode === "whole" || mode === "commit" ? cutWhole(answer) : answer
      const request = narrationRequest(text, lang, reading?.target ?? LANGUAGES.find(([code]) => code === lang)?.[2] ?? "Spanish", mode)
      if (request) {
        await stopClips(view?.waiting)
        await narration.stop()
        onSpeech("thinking")
        const result = await polish(request)
        if (mine !== narrating) return
        if ("text" in result && result.text.trim()) text = result.text.trim()
        else onSpeech("idle")
      }
      void appendFile(
        join(DATA_ROOT, "narrations.log"),
        `${new Date().toISOString()} voice=${voice} active=${settings.picks.active} chars=${text.length}\n`,
      ).catch(() => {})
      await stopClips(view?.waiting)
      keptIn = folder
      const startsPaused = () => {
        const waits = !wantsPopup && markLate(coming)
        // Said by the voice itself it lasts until it is played and over: paused, it holds the answers after it no more.
        if (waits) isThere()
        return waits
      }
      const isOnlyMade = await narration.narrate({ text, voice, isOnlyMade: wantsPopup, startsPaused })
      // Made: it plays in the popup at once, unless another narration was asked meanwhile.
      if (isOnlyMade && mine === narrating) await playInViewer(kept.file, shownFrom(kept.file), view, coming)
    }, held)

    /** The prompt's text field, when it has the focus. */
    const editor = (): EditorShape | undefined => {
      const focused = (context.renderer as unknown as { currentFocusedRenderable?: EditorShape })
        .currentFocusedRenderable
      // The mod's own fields (the explorer's, for a path) are never the prompt.
      return focused && typeof focused.plainText === "string" && !String(focused.id ?? "").startsWith("speedy-") ? focused : undefined
    }

    // The prompt's field as last seen with the focus: a press in the side panel may leave the focus elsewhere.
    let promptSeen: EditorShape | undefined
    /** The prompt's text field: the one with the focus, else the one last seen, while it is still drawn. */
    const promptField = (): EditorShape | undefined => {
      const field = editor()
      if (field) promptSeen = field
      return promptSeen && !promptSeen.isDestroyed ? promptSeen : undefined
    }
    // Looked for twice a second, so the field is known before a press in the side panel takes the focus.
    const promptWatch = setInterval(() => { promptField() }, 500)

    /**
     * Puts `text` into the prompt at the cursor, as typed there: see promptInsertion. Without the prompt's
     * field it goes in as a paste through the clipboard, unless `byClipboard` is false (the clipboard holds
     * a file that must stay there).
     */
    const insertInPrompt = async (text: string, separator: " " | "\n", byClipboard = true): Promise<void> => {
      const field = promptField()
      if (field?.insertText) {
        const draft = field.plainText ?? ""
        field.insertText(promptInsertion(draft.slice(0, field.cursorOffset ?? draft.length), text, separator))
        // The keys go back to the prompt, so what is typed next follows what was put there.
        field.focus?.()
        return
      }
      if (byClipboard && (await writeClipboard(promptInsertion("", text, separator)))) context.keymap.dispatch("prompt.paste")
    }

    /** Writes `text` into the prompt where the cursor is: straight into its field, else as a paste. */
    const typeIntoPrompt = async (text: string): Promise<boolean> => {
      const field = editor()
      if (field?.insertText) {
        field.insertText(text)
        return true
      }
      if (await writeClipboard(text)) {
        context.keymap.dispatch("prompt.paste")
        return true
      }
      return false
    }

    // What is heard goes into the prompt as it is heard, as the original writes it;
    // only what could not be written there is delivered when the dictation ends.
    let deliverOnEnd = false
    let dictationField: EditorShape | undefined

    const deliverDictation = async () => {
      const text = listen.heard.trim()
      setListen((draft) => {
        draft.heard = ""
        draft.partial = ""
      })
      if (!text) return
      if (await typeIntoPrompt(`${text} `)) return
      await context.ui.dialog.alert({ title: "speedy-code · dictado", message: text })
    }

    const dictation = new Dictation({
      listen: createListener(engine),
      controlPath: () => join(DATA_ROOT, "control", `listen-${crypto.randomUUID()}.txt`),
      writeControl: writeDictation,
      removeControl,
      onState: (state) => {
        setListen((draft) => {
          draft.state = state
        })
        if (state === "off" && deliverOnEnd) {
          deliverOnEnd = false
          void deliverDictation()
        }
      },
      onText: (words) => {
        const field = dictationField ?? editor()
        if (field?.insertText) {
          field.insertText(words)
          setListen((draft) => {
            draft.partial = ""
          })
          return
        }
        setListen((draft) => {
          draft.heard += words
        })
      },
      onPartial: (text) => {
        setListen((draft) => {
          draft.partial = text
        })
      },
      onError: (message) => toast(message, "error"),
    })

    const toggleDictation = async () => {
      if (listen.state === "off") {
        // The voice would be heard by the microphone near the speakers: it pauses.
        if (speech.state === "playing") await activeSpeech().pause()
        deliverOnEnd = true
        dictationField = editor()
        setListen((draft) => {
          draft.heard = ""
          draft.partial = ""
        })
        void dictation.start(settings.picks.active ?? "es", settings.mic || undefined)
        return
      }
      // The engine still writes the phrase under way before it ends.
      await dictation.finish()
    }

    const stopEverything = async () => {
      deliverOnEnd = false
      setListen((draft) => {
        draft.heard = ""
        draft.partial = ""
      })
      answers.clear()
      await popup.stop()
      await Promise.all([endReading(), dictation.stop()])
    }

    const copyText = async (text: string, label: string) => {
      if ((await writeClipboard(text)) || (context.renderer?.copyToClipboardOSC52?.(text) ?? false)) {
        toast(`${label} copiado al portapapeles`, "success")
        return true
      }
      await context.ui.dialog.alert({ title: `speedy-code · ${label}`, message: text })
      return false
    }

    /** The text selected on the screen now, when it holds words: a click leaves a glyph or two selected behind. */
    const selectionNow = () => {
      const selected =
        (context.renderer as unknown as { getSelection?: () => { getSelectedText?: () => string } | null })
          .getSelection?.()
          ?.getSelectedText?.()
          ?.trim() ?? ""
      return /\p{L}{3,}/u.test(selected) ? selected : ""
    }
    /**
     * The selection as a footer control was pressed down: the renderer clears it on that press, before the
     * control's release runs, so 📋 and 📎 read it from here.
     */
    let pressedSelection = ""
    const takePressedSelection = () => {
      pressedSelection = selectionNow()
    }
    const selectedWords = () => selectionNow() || pressedSelection

    /** The copy button: the text selected on the screen, as Ctrl+C copies it; with none, the last reply. */
    const copyReply = async () => {
      const selected = selectedWords()
      if (selected) {
        await copyText(selected, "texto seleccionado")
        await keepPasted()
        return
      }
      const text = plain(reply.text).trim()
      if (!text) {
        toast("no hay respuesta para copiar")
        return
      }
      await copyText(text, "respuesta")
    }

    /** The pen: corrects what is written in the prompt, as the original does. */
    const polishDraft = async () => {
      if (wand.busy) return
      const field = editor()
      const draft = field?.plainText?.trim() ?? ""
      if (!field || !draft) {
        toast("escribí algo en el prompt para corregirlo")
        return
      }
      setWand((one) => {
        one.busy = true
      })
      let result: Awaited<ReturnType<typeof polish>>
      try {
        result = await polish({ text: draft })
      } finally {
        setWand((one) => {
          one.busy = false
        })
      }
      if ("error" in result) {
        toast(result.error, "error")
        return
      }
      if (field.setText) field.setText(result.text)
      else await copyText(result.text, "texto corregido")
    }

    /** Reads the sessions the host keeps of the project worked in, for their menu. */
    const refreshSessions = async () => {
      try {
        const sessions = (context.client as unknown as { session: { list: (input?: object) => Promise<unknown> } }).session
        const found = await projectSessions((input) => sessions.list(input), inProject(sessionFolder()))
        setMenus((draft) => {
          draft.sessions = found
        })
      } catch {
        // No answer: the menu says there are none.
      }
    }

    /** The `☰` menu's click: goes to that session, in its tab when it has one. */
    const openSession = (id: string) => {
      closeMenu()
      if (!context.ui.tabs.focus(id)) context.ui.router.navigate({ type: "session", sessionID: id })
    }

    /**
     * The `+` menu's answer: a session under the name typed; an empty name is the host's own. Opened by 📍, the
     * session is made in that folder.
     */
    const startSession = async (name: string) => {
      const folder = menus.newFolder
      closeMenu()
      const choice = newSessionChoice(name)
      if (choice.kind === "none") return
      if (choice.kind === "plain" && !folder) return context.keymap.dispatch("session.new")
      try {
        const made = await context.client.session.create({
          ...(choice.kind === "named" ? { title: choice.title } : {}),
          location: folder ? { directory: folder } : (context.location ?? context.data.location.default()),
        })
        if (!context.ui.tabs.focus(made.id)) context.ui.router.navigate({ type: "session", sessionID: made.id })
      } catch (error) {
        toast(`no pude crear la sesión: ${error instanceof Error ? error.message : String(error)}`, "error")
      }
    }

    /** The folder the session works in, as the system writes it. */
    const sessionFolder = () => {
      const route = context.ui.router.current() as { type?: string; sessionID?: string } | undefined
      const session = route?.type === "session" && route.sessionID ? context.data.session.get(route.sessionID) : undefined
      return (session as { location?: { directory?: string } } | undefined)?.location?.directory ?? context.location?.directory ?? process.cwd()
    }

    /** 📍 on a folder of the explorer: the `+` menu for it, unless the session already works there. */
    const workIn = async (path: string) => {
      const folder = process.platform === "win32" ? path.replace(/\//g, "\\") : path
      const key = (one: string) => (process.platform === "win32" ? one.toLowerCase() : one).replace(/[\\/]+$/, "")
      if (key(sessionFolder()) === key(folder)) {
        toast(`la sesión ya trabaja en ${folderName(folder)}.`)
        return
      }
      closeMenu()
      setMenus((draft) => {
        draft.newFolder = folder
      })
      await openMenu("new")
    }

    /** Seguir esta: this session moves to the folder 📍 was pressed on, as OpenCode's own move does. */
    const keepSession = async () => {
      const folder = menus.newFolder
      const route = context.ui.router.current() as { type?: string; sessionID?: string } | undefined
      closeMenu()
      if (!folder) return
      if (route?.type !== "session" || !route.sessionID) {
        // No session open yet: there is nothing to move, so one is made there.
        return startSession("")
      }
      try {
        await (context.client.session as unknown as { move: (input: { sessionID: string; directory: string }) => Promise<void> }).move({ sessionID: route.sessionID, directory: folder })
        // The explorer goes with it.
        await showExplorer(folder)
      } catch (error) {
        toast(`no pude pasar a ${folder}: ${error instanceof Error ? error.message : String(error)}`, "error")
      }
    }

    /** Asks for a network's user name and keeps it; an empty answer clears it. */
    const editSocial = async (id: string) => {
      const social = SOCIALS.find((one) => one.id === networkOf(id))
      if (!social) return
      const typed = await context.ui.dialog.prompt({
        title: `speedy-code · ${social.name}`,
        description: social.hint ?? "Usuario",
        placeholder: settings.socials[id] || social.hint || "usuario",
      })
      await update((draft) => {
        if (typed !== undefined) draft.socials[id] = typed.trim()
        // An added account left empty goes.
        draft.socials = withoutEmptyAccounts(draft.socials)
      })
    }

    /** The + of a network: another account of it, asked for at once. */
    const addAccount = async (id: string) => {
      const key = nextAccount(settings.socials, id)
      await update((draft) => {
        draft.socials[key] = draft.socials[key] ?? ""
      })
      await editSocial(key)
    }

    /** The − of an added account: it goes, whatever it holds. */
    const removeAccount = async (key: string) => {
      if (!key.includes("#")) return
      await update((draft) => {
        delete draft.socials[key]
      })
    }

    // Clicking a badge does what the original's badge did: opens that profile.
    const openSocial = async (id: string) => {
      const social = SOCIALS.find((one) => one.id === networkOf(id))
      if (!social) return
      const url = accountUrl(id, settings.socials[id] ?? "")
      if (!url) return editSocial(id)
      if (!openLink(url)) await copyText(url, `enlace de ${social.name}`)
    }

    // The play control: pauses what sounds, or reads the last reply again.
    const togglePlay = () => answers.hold(async () => {
      const sound = activeSpeech()
      if (sound.state === "playing") return sound.pause()
      if (sound.state === "paused") return sound.resume()
      // Being made: its ⏸ ends it.
      if (speech.state === "thinking") return endReading()
      const text = plain(reply.text).trim()
      if (!text) {
        toast("no hay respuesta para leer")
        return
      }
      // The answer already read and kept plays in the popup, where it can be sought; otherwise it is read again.
      if (kept.answer === text && kept.lang === (settings.picks.active || "es") && (await playInViewer(kept.file))) return
      await narrate(text, true)
    })

    // Switching the narrator off while it speaks pauses it, so switching it on goes on from there.
    let pausedByOff = false

    const setNarrator = async (on: boolean) => {
      await update((draft) => {
        draft.narrator = on
      })
      // Off, the answers are not read on their own: the ones waiting neither.
      if (!on) answers.clear()
      if (!on && speech.state === "playing") {
        await activeSpeech().pause()
        pausedByOff = true
      } else if (!on && speech.state === "thinking") {
        await endReading()
      } else if (on && pausedByOff && speech.state === "paused") {
        await activeSpeech().resume()
      }
      if (on) pausedByOff = false
    }

    const toggleNarrator = () => setNarrator(!settings.narrator)

    /** The neural voices edge-tts offers in the tabs' languages. */
    const loadVoices = async () => {
      const result = await run([pythonPath(), "-m", "edge_tts", "--list-voices"])
      const found = result.code === 0 ? parseVoices(result.stdout) : []
      if (found.length > 0) {
        setMenus((draft) => {
          draft.voices = found
        })
      }
      return found
    }

    /** The microphones connected, as the engine lists them. */
    const loadMics = async () => {
      const result = await run([pythonPath(), join(PLUGIN_ROOT, "engine", "listen.py"), "--list"])
      const found = result.code === 0 ? parseMics(result.stdout) : []
      setMenus((draft) => {
        draft.mics = found
      })
      return found
    }

    const refreshClips = async () => {
      const folder = audioDir()
      const found = await listClips(folder)
      setMenus((draft) => {
        draft.clips = withStarted(found, startedClips, folder)
      })
    }

    const setCheck = (name: string, check: SetupCheck) =>
      setMenus((draft) => {
        draft.setup = { ...draft.setup, [name]: check }
      })

    /** What is installed, checked as the engine uses it. */
    const checkSetup = async () => {
      const python = pythonPath()
      const owned = python !== "python" && python !== "python3"
      setCheck("uv", (await run(["uv", "--version"])).code === 0 ? { state: "ok", detail: "listo" } : { state: "fail", detail: "falta" })
      setCheck("python", owned ? { state: "ok", detail: "listo" } : { state: "fail", detail: "falta" })
      const packages = (await run([python, "-c", "import edge_tts, transcribe_cpp, sounddevice, numpy"])).code === 0
      setCheck("packages", packages ? { state: "ok", detail: "listos" } : { state: "fail", detail: "faltan" })
      const loaded = packages
        ? (await run([python, join(PLUGIN_ROOT, "engine", "listen.py"), "--check", settings.picks.active || "es"])).stdout.trim()
        : ""
      setCheck(
        "model",
        loaded.startsWith("ok ")
          ? { state: "ok", detail: loaded.slice(3) }
          : { state: "fail", detail: loaded.startsWith("fail ") ? loaded.slice(5) : "faltan los paquetes" },
      )
      const mics = packages ? await loadMics() : []
      setCheck(
        "mics",
        mics.length > 0
          ? { state: "ok", detail: `${mics.length} conectado(s)` }
          : { state: "fail", detail: packages ? "ninguno conectado" : "se buscan al instalar" },
      )
      const voices = menus.voices.length > 0 ? menus.voices : await loadVoices()
      setCheck(
        "voices",
        voices.length > 0 ? { state: "ok", detail: `${voices.length} voces` } : { state: "fail", detail: "sin conexión" },
      )
      const sidebar = (await run([python, join(PLUGIN_ROOT, "setup", "cli_prefs.py"), "--check"])).stdout.trim()
      setCheck(
        "sidebar",
        sidebar.startsWith("ok ")
          ? { state: "ok", detail: sidebar.slice(3) }
          : { state: "fail", detail: sidebar.startsWith("fail ") ? sidebar.slice(5) : "sin revisar" },
      )
      const font = (await run([python, join(PLUGIN_ROOT, "setup", "nerd_font.py"), "--check"])).stdout.trim()
      setCheck(
        "font",
        font.startsWith("ok ")
          ? { state: "ok", detail: font.slice(3) }
          : { state: "fail", detail: font.startsWith("fail ") ? font.slice(5) : "sin revisar" },
      )
      const fonts = (await run([python, join(PLUGIN_ROOT, "setup", "terminal_font.py"), "--check"])).stdout.trim()
      setCheck(
        "fonts",
        fonts.startsWith("ok ")
          ? { state: "ok", detail: fonts.slice(3) }
          : { state: "fail", detail: fonts.startsWith("fail ") ? fonts.slice(5) : "sin revisar" },
      )
      // What the plugin uses beside its own Python, as extras.py finds it. The other machines are tried by the
      // setup alone: that goes over the network.
      for (const name of ["ffmpeg", "git", "bun", "access"]) {
        const said = (await run([python, join(PLUGIN_ROOT, "setup", "extras.py"), name])).stdout.trim()
        setCheck(
          name,
          said.startsWith("ok ")
            ? { state: "ok", detail: said.slice(3) }
            : { state: "fail", detail: said.startsWith("fail ") ? said.slice(5) : "sin revisar" },
        )
      }
      setCheck(
        "groq",
        process.env.GROQ_API_KEY ? { state: "ok", detail: "presente" } : { state: "fail", detail: "falta GROQ_API_KEY" },
      )
    }

    /** When Desinstalar was pressed a first time: a second press within ten seconds is what removes. */
    let removeAskedAt = 0

    /**
     * Runs the setup, showing each step as it reports it. `all` is the installer; `lean` the same without the
     * dictation's model (750 MB less); `remove` is the uninstaller, which takes away what the setup put in the
     * plugin's own folder: it is asked twice.
     */
    const runSetup = (what: "all" | "lean" | "remove" = "all") => {
      if (menus.installing) return
      if (what === "remove" && Date.now() - removeAskedAt > 10000) {
        removeAskedAt = Date.now()
        setMenus((draft) => {
          draft.setupLog = [
            "¿Seguro? Se borran el entorno de Python, el modelo de dictado y el ffmpeg propio (vuelven con Instalar).",
            "Tus audios, imágenes, historial y ajustes se quedan. Pulsá Desinstalar otra vez en 10 s para borrar.",
          ]
        })
        return
      }
      removeAskedAt = 0
      setMenus((draft) => {
        draft.installing = true
        draft.setupLog = []
      })
      const script = what === "remove" ? "uninstall" : "install"
      const argv =
        process.platform === "win32"
          ? [
              POWERSHELL,
              "-NoProfile",
              "-NonInteractive",
              "-ExecutionPolicy",
              "Bypass",
              "-File",
              join(PLUGIN_ROOT, "setup", `${script}.ps1`),
            ]
          : ["/bin/bash", join(PLUGIN_ROOT, "setup", `${script}.sh`)]
      const finish = () => {
        setMenus((draft) => {
          draft.installing = false
        })
        engine.python = pythonPath()
        void loadVoices()
        void checkSetup()
      }
      try {
        const env = what === "lean" ? { ...process.env, SPEEDY_NO_DICTATION: "1" } : process.env
        const child = spawn(argv[0] as string, argv.slice(1), { stdio: ["ignore", "pipe", "ignore"], windowsHide: true, env })
        let pending = ""
        child.stdout?.setEncoding("utf8")
        child.stdout?.on("data", (chunk: string) => {
          pending += chunk
          const lines = pending.split(/\r?\n/)
          pending = lines.pop() ?? ""
          for (const line of lines) {
            const [word, name = "", ...rest] = line.split(" ")
            const detail = rest.join(" ")
            if (word === "step") setCheck(name, { state: "working", detail })
            else if (word === "ok" || word === "fail") setCheck(name, { state: word, detail })
            else if (word === "info" && line.length > 5) {
              setMenus((draft) => {
                draft.setupLog = [...draft.setupLog, line.slice(5)].slice(-6)
              })
            }
          }
        })
        child.on("error", (error) => {
          toast(`no pude correr el instalador: ${error.message}`, "error")
          finish()
        })
        child.on("exit", finish)
      } catch (error) {
        toast(`no pude correr el instalador: ${error instanceof Error ? error.message : String(error)}`, "error")
        finish()
      }
    }

    // The clipboard's text as it was when the history was cleared.
    let clearedClipboard: string | undefined
    // The selection as 📎 took it when the menu opened, read by its rows, and the one there when the history was cleared.
    let takenSelection = ""
    let clearedSelection: string | undefined
    /** The clipboard's text for 📎 to read: none while it is still the one the history was cleared with. */
    const freshClipboard = (text: string): string => {
      if (clearedClipboard !== undefined && text === clearedClipboard) return ""
      clearedClipboard = undefined
      return text
    }

    const closeMenu = () =>
      setMenus((draft) => {
        draft.open = ""
        draft.commitsOpen = false
      })

    /** Opens a menu above the prompt; its icon clicked again closes it. */
    const openMenu = async (which: Exclude<MenuName, "">) => {
      if (menus.open === which) return closeMenu()
      if (which === "voices") {
        const active = settings.picks.active || "es"
        const current = menus.voices.find((voice) => voice.value === settings.picks[active])
        setMenus((draft) => {
          draft.tab = active
          draft.page = 0
          if (current) draft.gender = current.gender
        })
        if (menus.voices.length === 0) {
          void loadVoices().then((found) => {
            const now = found.find((voice) => voice.value === settings.picks[active])
            if (now) {
              setMenus((draft) => {
                draft.gender = now.gender
              })
            }
          })
        }
      }
      if (which === "history") {
        setMenus((draft) => {
          draft.commitsOpen = false
        })
        // Only a selection that holds words counts. The clipboard is read after the menu is open:
        // PowerShell takes seconds to start on a busy machine.
        const selected = selectedWords()
        // The selection the history was cleared with is passed over, as the clipboard's text is.
        if (clearedSelection !== undefined && selected !== clearedSelection) clearedSelection = undefined
        takenSelection = clearedSelection === undefined ? selected : ""
        await refreshClips()
      }
      if (which === "texts" || which === "copied") await refreshCopies()
      if (which === "sessions") await refreshSessions()
      if (which === "agent") {
        const found = agentRowsOf((context.data.location.agent as unknown as { list: () => unknown }).list())
        setMenus((draft) => {
          draft.agents = found
        })
      }
      if (which === "mic") void loadMics()
      if (which === "settings") void checkSetup()
      setMenus((draft) => {
        draft.open = which
      })
    }

    /** The voice whose ▶ in the voice menu sounds its sample now; empty while none does. */
    const [sampling, setSampling] = createSignal("")
    let sampleRun = 0
    /**
     * A voice's ▶ in the voice menu: it says its sample (voiceSample) with that voice, as a narration sounds,
     * so ⏸ in the footer pauses it and another narration ends it; no popup opens, nothing is kept in the
     * history, and the voice narrating stays the one picked.
     */
    const sampleVoice = (voice: Voice) => answers.hold(async () => {
      // Its ⏸, pressed while the sample is made or sounds, ends it.
      if (sampling() === voice.value) {
        sampleRun += 1
        setSampling("")
        await narration.stop()
        return
      }
      answers.taken()
      const mine = ++sampleRun
      // A narration still being written drops its text: the sample took its place.
      narrating += 1
      setSampling(voice.value)
      try {
        await stopClips()
        // Kept for good once made: the next ▶ of this voice says it at once, with nothing to make.
        const keepIn = voicesDir(process.platform, homedir(), process.env.LOCALAPPDATA)
        await narration.narrate({ text: voiceSample(voice), voice: voice.value, isKept: false, keepIn })
      } finally {
        if (mine === sampleRun) setSampling("")
      }
    })

    const pickVoice = async (voice: Voice) => {
      await update((draft) => {
        draft.picks[voice.lang] = voice.value
        draft.picks.active = voice.lang
      })
      toast(`el narrador ahora habla en ${languageName(voice.lang)}, con ${voice.name} · ${voice.country}`)
      closeMenu()
    }

    /** The first row of the 📎 menu: reads the selection taken when 📎 was pressed. */
    /**
     * A row of the 📎 menu that reads: what was selected when the menu opened (else the clipboard), or the
     * clipboard, whole or told short; with nothing to read, it says so. The clipboard as it is now, not as it was
     * when the menu opened: a text copied since is the one read.
     */
    const readSelection = (row: ReadRow) => answers.hold(async () => {
      // Its ⏸, pressed while its narration is being made or sounds, ends it.
      if (menus.clipNow === row && speech.state !== "idle") return endReading()
      // ⏸ in yellow at once, from the press: the text is being read and its audio made, which takes a while.
      const mine = ++readRun
      // A narration still being written drops its text: the row pressed took its place.
      narrating += 1
      readingRow = row
      await clipPlayer.stop()
      await narration.stop()
      setMenus((draft) => {
        draft.clipNow = row
      })
      onSpeech("thinking")
      // A text selected while the menu is open counts too: the row's press took it, and it is the newer.
      const selected = selectedWords()
      if (selected) {
        if (clearedSelection !== undefined && selected !== clearedSelection) clearedSelection = undefined
        if (clearedSelection === undefined) takenSelection = selected
      }
      const fromClipboard = row === "clipboard" || !plain(takenSelection).trim()
      const text = plain(fromClipboard ? freshClipboard(await readClipboard().catch(() => "")) : takenSelection)
      // Ended while the clipboard was read (its ⏸, or another row or narration since): nothing is made.
      if (mine !== readRun) return
      if (!text.trim()) {
        readingRow = ""
        onSpeech("idle")
        toast(row === "clipboard" ? "copiá un texto primero" : "seleccioná o copiá un texto primero")
        return
      }
      setReply((draft) => {
        draft.text = text
      })
      isSelectionRead = true
      // Made first, whole, then played in the viewer's popup with its bar and speeds, as an answer is.
      void narrate(text, true, row === "summary" ? "summary" : "whole").then(() => {
        if (mine === readRun) readingRow = ""
        return refreshClips()
      })
    })

    /** Ends a 📎 row's narration while it is read, made or sounds: nothing more of it is made or played. */
    const endReading = () => answers.hold(async () => {
      readRun += 1
      readingRow = ""
      isSelectionRead = false
      narrating += 1
      await clipPlayer.stop()
      await narration.stop()
      onSpeech("idle")
    })

    /** A row's button: the narration playing from it pauses or goes on; another row starts. */
    const pressClip = (clip: HistoryClip) => answers.hold(async () => {
      // Being made: its ⏸ ends it.
      if (menus.clipNow === clip.path && speech.state === "thinking") return endReading()
      if (menus.clipNow === clip.path && speech.state === "playing") return activeSpeech().pause()
      if (menus.clipNow === clip.path && speech.state === "paused") return activeSpeech().resume()
      // A narration still being written drops its text: the row pressed took its place.
      narrating += 1
      if (await playInViewer(clip.path, clip.path)) return
      await narration.stop()
      await stopClips()
      setMenus((draft) => {
        draft.clipNow = clip.path
      })
      await clipPlayer.play(clip)
    })

    /** The row that reads the commits: the working folder's last ones take the menu's place. */
    const openCommits = async () => {
      setMenus((draft) => {
        draft.commitsOpen = true
        draft.commits = undefined
      })
      const list = await readCommits(sessionFolder()).catch((): CommitList => ({ kind: "failed" }))
      // Closed, or gone back to the audios, while git answered: the answer is not shown.
      if (!menus.commitsOpen) return
      setMenus((draft) => {
        draft.commits = list
      })
    }

    /** A commit's ▶: its whole message is read, translated to the narrator's language when it is in another. */
    const pressCommit = async (commit: Commit) => {
      const key = commitKey(commit)
      if (menus.clipNow === key && speech.state === "playing") return activeSpeech().pause()
      if (menus.clipNow === key && speech.state === "paused") return activeSpeech().resume()
      if (menus.clipNow === key && speech.state !== "idle") return endReading()
      return readCommit(commit)
    }

    /** An arrow of a commit's popup: the commit after or before it in the list shown; none to go to closes the popup that waits. */
    const stepCommitPopup = (from: Commit, by: 1 | -1, waiting: ReturnType<typeof spawn>) =>
      takeStep(menus.commits, from, by, waiting, { read: (next, popup) => void readCommit(next, popup), end: endViewer })

    /**
     * Reads a commit; `waiting` is the popup of the commit before, kept up until this one's takes its place. The
     * popup that waits is watched: closed by the person before the next is up, the reading is cancelled; a
     * reading that fails or comes to no popup closes it.
     */
    const commitAudios = new CommitAudios()
    const readCommit = (commit: Commit, waiting?: ReturnType<typeof spawn>) => answers.hold(async () => {
      const key = commitKey(commit)
      const mine = ++readRun
      // A narration still being written drops its text: the commit took its place.
      narrating += 1
      readingRow = key
      const view: CommitView = { commit, waiting }
      await readRelayed({
        waiting: waiting && waitingFrom(waiting, () => endViewer(waiting)),
        isCurrent: () => mine === readRun,
        cancel: (wasOpened) => {
          void endReading()
          // The next popup was started: nothing opens, so it goes too.
          if (wasOpened) closeViewer("sound")
        },
        fail: (message) => {
          // The reading failed: its row is no longer the one reading.
          if (mine === readRun) {
            readingRow = ""
            isSelectionRead = false
            onSpeech("idle")
          }
          toast(message, "error")
        },
        work: async (relay) => {
          view.relay = relay
          await clipPlayer.stop()
          await narration.stop()
          setMenus((draft) => {
            draft.clipNow = key
          })
          onSpeech("thinking")
          const text = commitMessage(commit)
          // One read in this session, in this language, plays its kept audio again: nothing is made.
          await readCommitKept(commitAudios, commit, commitReading(settings).lang, {
            begin: () =>
              setReply((draft) => {
                draft.text = text
              }),
            exists: existsSync,
            play: async (file) => {
              if (await playInViewer(file, key, view)) return true
              // No popup here: the player plays it.
              await clipPlayer.play({ path: file, name: basename(file, ".mp3") })
              return true
            },
            make: async (_commit, lang) => {
              isSelectionRead = true
              await narrate(text, true, "commit", view)
              return kept.answer === text && kept.lang === lang && kept.file ? kept.file : undefined
            },
          })
          if (mine === readRun) readingRow = ""
          // The history listing is no part of the reading: its failure is not reported as one.
          await refreshClips().catch(() => {})
        },
      })
    })

    const clearClips = () => answers.hold(async () => {
      await activeSpeech().stop()
      const dir = audioDir()
      const names = await readdir(dir).catch(() => [] as string[])
      await Promise.all(
        names.filter((name) => /\.(mp3|txt)$/i.test(name)).map((name) => rm(join(dir, name), { force: true })),
      )
      // The selection's row is blanked with them, and the answer kept for the play button has no file any more.
      clearedSelection = takenSelection || undefined
      takenSelection = ""
      startedClips.clear()
      // What the clipboard holds now was there before the clearing: it is not read again, only a text copied after.
      clearedClipboard = await readClipboard().catch(() => undefined)
      kept = { ...kept, file: "" }
      await refreshClips()
    })

    const pickMic = async (name: string) => {
      const previous = settings.mic
      await update((draft) => {
        draft.mic = name
      })
      closeMenu()
      // On, the capture goes on with the picked device; the end of the old one is not the dictation's end.
      const wasDelivering = deliverOnEnd
      deliverOnEnd = false
      const restarted = changeMicrophone(dictation, previous, name, settings.picks.active ?? "es")
      if (restarted) await restarted
      deliverOnEnd = wasDelivering
    }

    const imagesDir = join(DATA_ROOT, "images")

    // The texts and images copied: on Windows clipboard.py keeps them while the session runs, in a folder every
    // session of OpenCode and Claude Code shares; one watcher writes it at a time, and another takes over when it
    // ends. macOS has none (its endpoint security ends a program that watches the clipboard): clipboard.js keeps
    // what 📥 and 🖼️ paste there instead.
    const copiesDir = clipboardDir(process.platform, homedir(), process.env.LOCALAPPDATA)
    let clipboardWatcher: ReturnType<typeof spawn> | undefined
    const watchClipboard = () => {
      if (process.platform !== "win32") return
      const python = pythonPath()
      if (!existsSync(python)) return
      try {
        clipboardWatcher = spawn(python, ["-u", join(PLUGIN_ROOT, "engine", "clipboard.py"), "watch", copiesDir], {
          stdio: "ignore",
          windowsHide: true,
          env: { ...process.env, PYTHONIOENCODING: "utf-8" },
        })
        clipboardWatcher.on("error", () => {})
      } catch {
        // No Python yet: the menus show what was kept before.
      }
    }
    /** Reads the copies again; the menus draw again only when they changed. */
    const refreshCopies = async () => {
      const json = await readFile(join(copiesDir, "history.json"), "utf8").catch(() => "")
      const { texts, images } = copiesOf(json, copiesDir)
      const stamp = (list: ReadonlyArray<{ id: number; at: string }>) => list.map((one) => `${one.id}@${one.at}`).join("|")
      if (stamp(texts) === stamp(menus.copiedTexts) && stamp(images) === stamp(menus.copiedImages)) return
      setMenus((draft) => {
        draft.copiedTexts = texts
        draft.copiedImages = images
      })
    }
    /**
     * On macOS, what the clipboard holds goes to the history: clipboard.js keeps it as clipboard.py would. There
     * no watcher may run, so it is kept as the plugin's buttons touch the clipboard: 📥 or 🖼️ pasting it, 📸
     * putting a capture on it, and a ▾ opening, so the last thing copied is in the history it shows.
     */
    const keepPasted = async () => {
      if (process.platform !== "darwin") return
      await run(["osascript", "-l", "JavaScript", join(PLUGIN_ROOT, "engine", "clipboard.js"), "keep", copiesDir]).catch(() => undefined)
      await refreshCopies()
    }
    /** 🗑️ in a ▾ menu of copies: every text, or every image, forgotten. */
    const clearCopies = async (kind: "texts" | "images") => {
      const argv =
        process.platform === "darwin"
          ? ["osascript", "-l", "JavaScript", join(PLUGIN_ROOT, "engine", "clipboard.js"), "clear", copiesDir, kind]
          : [pythonPath(), join(PLUGIN_ROOT, "engine", "clipboard.py"), "clear", copiesDir, kind]
      const result = await run(argv).catch(() => undefined)
      if (result?.stdout.trim() !== "cleared") toast("no pude borrar el historial")
      await refreshCopies()
    }
    /** A text copied, pasted as 📥 pastes the clipboard's: at the caret. The menu closes, as Windows + V's does. */
    const pasteCopiedText = async (one: CopiedText) => {
      closeMenu()
      const field = editor()
      if (field?.insertText) return field.insertText(one.text)
      if (await writeClipboard(one.text)) context.keymap.dispatch("prompt.paste")
    }
    /** An image copied, pasted as 🖼️ pastes the clipboard's: it goes on the clipboard and the host pastes it. */
    const pasteCopiedImage = (one: CopiedImage) => pasteImage({ path: one.path, stamp: one.at })
    /**
     * The images of the history pasted from its popup, by their id there: the field's mark each became and its
     * chip. A box unchecked takes that one out of the prompt again, and the popup opens with the boxes of those
     * still in the prompt checked.
     */
    const pastedCopies = new Map<number, { mark: number; chip?: KeptImage }>()
    /** An image of the history pasted, and the mark the field made of it noted (looked for up to two seconds). */
    const pasteCopy = async (one: CopiedImage) => {
      const before = virtualMarks(editor() as Partial<MarkedField> | undefined)
      await pasteCopiedImage(one)
      const chip = menus.draftImages.at(-1)
      for (let look = 0; look < 20; look++) {
        const fresh = [...virtualMarks(editor() as Partial<MarkedField> | undefined)].find((mark) => !before.has(mark))
        if (fresh !== undefined) {
          pastedCopies.set(one.id, { mark: fresh, chip })
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    /** A box unchecked in the popup: that image out of the prompt, and its chip with it. */
    const unpasteCopy = (id: number) => {
      const pasted = pastedCopies.get(id)
      pastedCopies.delete(id)
      const field = editor() as Partial<MarkedField> | undefined
      if (!pasted || !field?.extmarks || !field.deleteCharBackward) return
      takeOutMark(field as MarkedField, pasted.mark)
      if (pasted.chip) {
        setMenus((draft) => {
          draft.draftImages = draft.draftImages.filter((image) => image !== pasted.chip)
        })
      }
    }
    /** The ids of the history's images pasted from the popup that the prompt still holds. */
    const copiesInPrompt = () => {
      const marks = virtualMarks(editor() as Partial<MarkedField> | undefined)
      return [...pastedCopies].filter(([, pasted]) => marks.has(pasted.mark)).map(([id]) => id)
    }
    /**
     * A popup of the images copied (copies.ps1 on Windows, copies.py on macOS), started: it gets ready unseen and
     * comes up once its wake file is written (SPEEDY_STANDBY), at once when that is written before it starts.
     * `up` says whether it came up; `end` closes it.
     */
    type CopiesRun = { wake: string; isAlive: boolean; isEnded: boolean; up: Promise<boolean>; end: () => void }
    /** The popup of the images copied, while it is up: a second ▾ closes it and opens it again. */
    let copiesPopup: CopiesRun | undefined
    /** The popup standing by for the next ▾: started ahead, so it comes up at once instead of in two seconds. */
    let copiesStandby: CopiesRun | undefined
    /** A ▾ is bringing the popup up: a second press meanwhile does nothing (it would close it and start over). */
    let isOpeningCopies = false
    /** The popup never came up when woken (macOS with no pywebview): none stands by. */
    let isCopiesMissing = false
    /** The images the popup asked to paste, one after another. */
    let pastes: Promise<void> = Promise.resolve()
    /** 🗑️ on a card of the popup of copies: that one copy forgotten, an image's file too. */
    const forgetCopy = async (kind: "texts" | "images", id: number) => {
      const argv =
        process.platform === "darwin"
          ? ["osascript", "-l", "JavaScript", join(PLUGIN_ROOT, "engine", "clipboard.js"), "forget", copiesDir, kind, String(id)]
          : [pythonPath(), join(PLUGIN_ROOT, "engine", "clipboard.py"), "forget", copiesDir, kind, String(id)]
      const said = (await run(argv).catch(() => undefined))?.stdout.trim() ?? ""
      if (said !== "forgot" && said !== "none") toast("no pude borrar la imagen")
      await refreshCopies()
    }
    /**
     * Starts the popup of the images copied, standing by on a wake file of its own. A card pressed says
     * `pick <id>` once the popup is gone, and that image is pasted as 🖼️ pastes; a box checked says `paste <id>`,
     * unchecked `unpaste <id>`; a card's 🗑 says `delete <id>`, "Borrar Historial" says `clear`. A card's ⓘ says
     * `info <id>`: that image's name, date, kind, size and path, in a dialog over the popup, which stays up.
     */
    const startCopies = (wake = join(DATA_ROOT, "control", `copies-${crypto.randomUUID()}.wake`)): CopiesRun => {
      let tell: (isShown: boolean) => void = () => {}
      let child: ReturnType<typeof spawn> | undefined
      const run: CopiesRun = {
        wake,
        isAlive: true,
        isEnded: false,
        up: new Promise<boolean>((resolve) => {
          tell = resolve
        }),
        end: () => {
          run.isEnded = true
          child?.kill()
        },
      }
      const over = () => {
        run.isAlive = false
        if (copiesPopup === run) copiesPopup = undefined
        if (copiesStandby === run) copiesStandby = undefined
        tell(false)
      }
      const { argv, env } = copiesCommand(process.platform, PLUGIN_ROOT, pythonPath(), POWERSHELL, copiesDir, wake)
      let pending = ""
      try {
        child = spawn(argv[0] as string, argv.slice(1), {
          env: { ...process.env, ...env },
          stdio: ["ignore", "pipe", "ignore"],
          windowsHide: true,
        })
        child.stdout?.setEncoding("utf8")
        child.stdout?.on("data", (chunk: string) => {
          pending += chunk
          const lines = pending.split("\n")
          pending = lines.pop() ?? ""
          for (const line of lines) {
            const said = copiesSaid(line)
            if (said?.kind === "shown") tell(true)
            else if (said?.kind === "clear") void clearCopies("images")
            else if (said?.kind === "delete") void forgetCopy("images", said.id)
            else if (said?.kind === "info") {
              const id = said.id
              void (async () => {
                await refreshCopies()
                const shown = menus.copiedImages.find((one) => one.id === id)
                if (shown) await explorer.info(slashed(shown.path), true)
                else toast("esa imagen ya no está guardada", "error")
              })().catch(() => undefined)
            }
            else if (said?.kind === "unpaste") {
              const id = said.id
              pastes = pastes.then(() => unpasteCopy(id)).catch(() => undefined)
            }
            else if (said?.kind === "pick" || said?.kind === "paste") {
              // `pick`: a card pressed, the popup gone. `paste`: a card checked, the popup still up. Each is
              // pasted in turn, as 🖼️ pastes: one goes on the clipboard only once the one before is in.
              const id = said.id
              pastes = pastes.then(async () => {
                await refreshCopies()
                const picked = menus.copiedImages.find((one) => one.id === id)
                if (picked) await pasteCopy(picked)
              }).catch(() => undefined)
            }
          }
        })
        child.on("error", over)
        child.on("exit", over)
      } catch {
        over()
      }
      return run
    }
    /** A popup started ahead to stand by for the next ▾, unless one does already. */
    const readyCopies = () => {
      if (isCopiesMissing || copiesStandby?.isAlive) return
      // One stands by per OpenCode: the plugin loaded again (an update) ends the one the plugin before started.
      const shared = globalThis as unknown as Record<symbol, CopiesRun | undefined>
      const before = shared[COPIES_STANDBY]
      // The one woken now is up, not standing by: it stays.
      if (before !== undefined && before !== copiesStandby && before !== copiesPopup) before.end()
      copiesStandby = startCopies()
      shared[COPIES_STANDBY] = copiesStandby
    }
    /**
     * ▾ beside 🖼️: the images copied in a popup, as Windows + V shows them, each the picture itself on a card. The
     * popup standing by is woken, and another starts to stand by for the next time; with none, one starts woken
     * already. Where the popup does not come up (macOS with no pywebview), the menu above the prompt shows them
     * instead. On macOS the popup keeps what the clipboard holds itself, once up.
     */
    const openCopies = async () => {
      if (isOpeningCopies) return
      isOpeningCopies = true
      try {
        closeMenu()
        copiesPopup?.end()
        copiesPopup = undefined
        tellPlace()
        const standing = copiesStandby?.isAlive ? copiesStandby : undefined
        copiesStandby = undefined
        const said = wakeText(copiesInPrompt(), process.env.SPEEDY_PLACE ?? "", process.env.SPEEDY_BRANCH ?? "")
        // A second try reads the same wake file, so none that the first never read is left behind.
        let isShown = false
        let last: CopiesRun | undefined
        for (let attempt = 0; attempt < 2 && !isShown; attempt++) {
          const popup = attempt === 0 && standing ? standing : startCopies(last?.wake)
          last = popup
          await mkdir(dirname(popup.wake), { recursive: true })
          await writeFile(popup.wake, said)
          copiesPopup = popup
          if (attempt === 0) readyCopies()
          isShown = await popup.up
          // Closed meanwhile, by a second ▾ or 🧹: nothing more.
          if (popup.isEnded) return
          // One woken from standing by that had ended meanwhile gets a second try, started now.
          if (!isShown && popup !== standing) break
        }
        if (!isShown) {
          // One that never came up may not have read it.
          if (last) await rm(last.wake, { force: true }).catch(() => undefined)
          isCopiesMissing = true
          await keepPasted()
          await refreshCopies()
          openMenu("copied")
        }
      } finally {
        isOpeningCopies = false
      }
    }

    /** Keeps the image on the clipboard, if it holds one, so it can be seen and pasted again. */
    const keepClipboardImage = async (): Promise<KeptImage | undefined> => {
      const now = new Date()
      const two = (value: number) => String(value).padStart(2, "0")
      const stamp = `${String(now.getFullYear()).slice(2)}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`
      const path = join(imagesDir, `${stamp}.png`)
      await mkdir(imagesDir, { recursive: true })
      const argv =
        process.platform === "win32"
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
      if (result.stdout.trim() !== "kept") return undefined
      return { path, stamp }
    }

    /** The paste controls: the image on the clipboard is kept and shown as a chip, then the host pastes. */
    /**
     * A GIF file the clipboard holds (copied in the Explorer, or Finder), kept in the history as it is and pasted
     * from there, so its chip shows it moving. Says whether there was one.
     */
    const pasteGifFile = async (): Promise<boolean> => {
      const argv =
        process.platform === "darwin"
          ? ["osascript", "-l", "JavaScript", join(PLUGIN_ROOT, "engine", "clipboard.js"), "keep-gif", copiesDir]
          : [pythonPath(), join(PLUGIN_ROOT, "engine", "clipboard.py"), "keep-gif", copiesDir]
      const said = (await run(argv).catch(() => undefined))?.stdout ?? ""
      if (!said.trim().startsWith("kept ")) return false
      await refreshCopies()
      const kept = keptImage(said, menus.copiedImages)
      if (kept) await pasteCopy(kept)
      return kept !== undefined
    }

    /** 🖼️: pastes the image on the clipboard, and only an image: it is kept and shown as a chip. */
    const pasteClipboardImage = async () => {
      if (await pasteGifFile()) return
      if (!(await attachClipboardImage())) toast("no hay una imagen en el portapapeles")
      else await keepPasted()
    }

    /** The image on the clipboard, kept, shown as a chip and pasted by the host: whether there was one. */
    const attachClipboardImage = async (): Promise<boolean> => {
      const kept = await keepClipboardImage()
      if (!kept) return false
      setMenus((draft) => {
        draft.draftImages = [...draft.draftImages, kept]
      })
      context.keymap.dispatch("prompt.paste")
      return true
    }

    /** 📥: pastes the text on the clipboard, and only text. */
    const pasteClipboardText = async () => {
      const text = await readClipboard()
      if (!text) {
        toast("no hay texto en el portapapeles")
        return
      }
      const field = editor()
      if (field?.insertText) field.insertText(text)
      else context.keymap.dispatch("prompt.paste")
      await keepPasted()
    }

    // The popups open, one of each kind at most: the one that sounds (a narration, a sound, a video) and the one
    // that shows (a text, a page, a picture). Another of its kind closes it; one of the other kind leaves it.
    const viewers: { sound?: ReturnType<typeof spawn>; page?: ReturnType<typeof spawn> } = {}

    /** Ends a popup's process, with what it started. */
    const endViewer = (open: ReturnType<typeof spawn>): void => {
      try {
        if (process.platform === "win32" && typeof open.pid === "number") {
          spawn("taskkill", ["/pid", String(open.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
        } else open.kill()
      } catch {
        // Already gone.
      }
    }

    /** Closes the popup of a kind; with none named, both. */
    const closeViewer = (kind?: "sound" | "page"): void => {
      if (!kind) return void (closeViewer("sound"), closeViewer("page"))
      const open = viewers[kind]
      viewers[kind] = undefined
      if (open) endViewer(open)
    }

    /**
     * Shows a file in a popup in the middle of the screen, as the original does: `view.ps1` a pasted
     * image in its own proportions, `view_file.ps1` a file the explorer lists. One of each kind at a time.
     * With `onViewing`, a picture, a sound or a video has arrows to the pictures, sounds and videos of its
     * folder; one of another kind is shown by a popup of that kind, `replacing` this one: this one stays up
     * until that one is (and closes then, or when that one ends without ever being up), so nothing blinks
     * between, and `onClosed` is heard once, when the last of them closes. With `among`, the names in the
     * folder of the file shown that its arrows go to (SPEEDY_AMONG, in Base64, one a line).
     */
    const viewFile = (
      path: string,
      script: ViewerScript,
      failure: string,
      control = "",
      onShown?: (isShown: boolean) => void,
      saveAs = "",
      onViewing?: (path: string, was?: string) => void,
      onClosed?: () => void,
      replacing?: ReturnType<typeof spawn>,
      among?: (shown: string) => string[] | undefined,
      onInfo?: (shown: string) => void,
      commitView?: { title: string; onStep: (by: 1 | -1, child: ReturnType<typeof spawn>) => void },
      // It comes by itself, an answer read, not because the person pressed something.
      coming?: ComingAnswer,
    ): void => {
      tellPlace()
      const amongHere = onViewing ? among?.(path) : undefined
      // The popup says `shown` once it is up; ended before that, it never was.
      let isTold = false
      const tell = (isShown: boolean) => {
        if (isTold) return
        isTold = true
        // Up, or never: the popup this one shows a file for in place of closes.
        if (replacing) endViewer(replacing)
        onShown?.(isShown)
      }
      // A file of another kind handed to a popup of its own: that one's close is the one heard.
      let isHanded = false
      // One popup of a kind at a time. A sound or a video ends a narration sounding in the popup, with its
      // popup; a file that is only shown leaves it sounding.
      const kind = popupKind(path, control)
      // A capture's preview is apart: it stands beside the others, a step aside from the last, and closes nothing.
      const shift = capturePreviews.size
      // Listened to from now on, before what it takes the place of ends.
      const mine = kind === "sound" && !control && !saveAs ? {} : undefined
      if (!saveAs) {
        if (mine) {
          setOpenedSound(mine)
          popup.end()
        } else if (kind === "sound") openedSound = undefined
        if (viewers[kind] !== replacing) closeViewer(kind)
      }
      // The narrator's voice, for a narration's Resumen read aloud there (Escuchar), at the speed narrations take.
      const { argv, env } = viewerCommand(process.platform, script, path, PLUGIN_ROOT, pythonPath(), {
        voice: voiceForCode(settings.picks.active),
        speed: SPEED,
      }, saveAs, commitView && { title: commitView.title })
      try {
        const child = spawn(argv[0] as string, argv.slice(1), {
          // With `control`, the popup's sound obeys that file's `pause` and `play`.
          env: { ...process.env, ...env, ...(control ? { SPEEDY_CONTROL: control } : {}), ...(coming ? { SPEEDY_CAME: "1" } : {}), ...(saveAs ? { SPEEDY_SHIFT: String(shift) } : {}), ...(onViewing ? { SPEEDY_SIBLINGS: "1" } : {}), ...(amongHere ? { SPEEDY_AMONG: Buffer.from(amongHere.join(String.fromCharCode(10)), "utf8").toString("base64") } : {}), ...(onInfo ? { SPEEDY_HAS_INFO: "1" } : {}) },
          stdio: ["ignore", "pipe", "ignore"],
          windowsHide: true,
        })
        // It says a dot ten times a second while it is up, read so it never stalls. Its Copiar says
        // `copied <base64>`: the text goes into the prompt on a line of its own; `attach <base64>`: a
        // picture file, attached to the prompt as @path.
        const reader = createViewerReader((said) => {
          // A capture's Guardar: where it wrote it, or that it could not.
          if (said.kind === "saved") return toast(`guardé la captura en ${said.path}`, "success")
          if (said.kind === "save-failed") return toast("no pude guardar la captura", "error")
          if (said.kind === "mention") return void insertInPrompt(said.text, " ")
          // An arrow showed another of the folder's: the explorer marks it.
          if (said.kind === "viewing") return onViewing?.(said.path, said.was)
          // An arrow of a commit's popup: the commit after or before is read, its popup taking this one's place.
          if (said.kind === "step") {
            if (!commitView || isHanded) return
            isHanded = true
            return commitView.onStep(said.by, child)
          }
          // Info pressed: what a file manager says of the file shown, in the dialog over the popup.
          if (said.kind === "info") return onInfo?.(said.path)
          // An arrow came to a file of another kind: a popup of that kind shows it, in place of this one.
          if (said.kind === "next") {
            if (!onViewing || isHanded) return
            isHanded = true
            onViewing(said.path)
            return viewFile(said.path, script, failure, "", undefined, "", onViewing, onClosed, child, among, onInfo)
          }
          const field = promptField()
          if (field?.insertText) field.insertText(said.text)
          else void typeIntoPrompt(said.text)
        })
        child.stdout?.setEncoding("utf8")
        // Read by whole lines: one cut between two pieces of the output is still heard.
        const lines = createLines((line) => {
          if (line === "shown") tell(true)
          const isOut = placeSaid(line)
          if (isOut !== undefined) here.seen(child, isOut)
          if (mine && viewers.sound === child) for (const said of mediaSaid(line)) setOpenedSound(said === "ended" ? undefined : mine)
          // `media playing`, `media paused`, `media ended`: the popup's own button, or its sound's end; `media
          // back`: it sounds again, the person back in this terminal; `media late`: it opened paused, the person not
          // there for it. The control file is set to match, so the next pause or play asked from here is a change
          // the popup sees.
          if (!control || popup.control !== control) return
          for (const said of mediaSaid(line)) {
            if (said === "late" && coming) answers.missed(coming)
            const state = said === "playing" || said === "back" ? "playing" : "paused"
            void writeControl(control, state === "playing" ? "play" : "pause")
            popup.set(state, said === "ended")
          }
        })
        child.stdout?.on("data", (chunk: string) => {
          reader.push(chunk)
          lines.push(chunk)
        })
        // Ended or never started, it is closed: once.
        let isClosed = false
        const closed = () => {
          if (isClosed) return
          isClosed = true
          if (!isHanded) onClosed?.()
        }
        child.on("error", () => {
          here.seen(child)
          tell(false)
          closed()
          if (mine && openedSound === mine) setOpenedSound()
          toast(failure, "error")
        })
        child.on("exit", () => {
          here.seen(child)
          tell(false)
          closed()
          if (viewers[kind] === child) viewers[kind] = undefined
          if (mine && openedSound === mine) setOpenedSound()
          capturePreviews.delete(child)
          if (control && popup.control === control) popup.end()
        })
        if (saveAs) capturePreviews.add(child)
        else viewers[kind] = child
      } catch {
        // Never up: the popup it was to replace closes, and its opener is told.
        tell(false)
        onClosed?.()
        if (mine && openedSound === mine) setOpenedSound()
        toast(failure, "error")
      }
    }

    /**
     * 🧹, left of the footer's ×: every popup and panel the mod has open goes, the explorer alone stays (with
     * the dialogs it asks in). The menu above the prompt closes; the popups of files, narrations, captures and
     * images copied end.
     */
    const closeAll = (): void => {
      closeMenu()
      // What is made to be read ends too: its popup would come up after the others went.
      answers.clear()
      if (speech.state !== "idle") void endReading()
      popup.end()
      closeViewer()
      const previews = [...capturePreviews]
      capturePreviews.clear()
      for (const child of previews) endProcess(child)
      // As a second ▾ ends it: ended by hand, it is not taken for a popup that never came up.
      const copies = copiesPopup
      copiesPopup = undefined
      copies?.end()
    }

    /** A popup's process ended, with the ones it started: on Windows by taskkill, as closeViewer does. */
    const endProcess = (child: ReturnType<typeof spawn>): void => {
      try {
        if (process.platform === "win32" && typeof child.pid === "number") {
          spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
        } else child.kill()
      } catch {
        // Already gone.
      }
    }

    /**
     * The session's folder and its branch, as the footer has them, for the popup about to open: with the
     * program's name (SPEEDY_APP) they are what it signs itself with on its bottom line.
     */
    const tellPlace = (): void => {
      process.env.SPEEDY_PLACE = folderLabel(context.location?.directory ?? process.cwd(), homedir(), sep === "\\" ? "\\" : "/")
      process.env.SPEEDY_BRANCH = context.data.location.vcs.info()?.branch?.current ?? ""
    }

    /** The popups captures are previewed in, while they are up: as many as were taken, each closed by hand. */
    const capturePreviews = new Set<ReturnType<typeof spawn>>()

    /**
     * 📸: a capture taken with the system's own tool (shot.ts). Once taken it is on the clipboard, it is
     * pasted in the prompt as 🖼️ pastes one, and it shows in the image popup, where Guardar saves it to the
     * disk. Nothing taken (Escape): it says so and no more.
     */
    const takeShot = async () => {
      if (shooting()) return toast("ya espero una captura: marcala en la pantalla, o Escape para dejarla")
      // A file of its own for each capture, named as it would be saved: the previews of the ones before stay
      // open, each holding its own, and let go of it as they close.
      const name = shotName(new Date())
      const file = join(DATA_ROOT, "shots", name)
      const shot = shotCommand(process.platform, PLUGIN_ROOT, file)
      if (!shot) return toast("este sistema no tiene una captura de pantalla propia", "warning")
      setShooting(true)
      let said = ""
      try {
        said = (await run(shot.argv, shot.env)).stdout
      } finally {
        // Whatever happened, the hourglass ends with the wait.
        setShooting(false)
      }
      const taken = shotSaid(said)
      if (taken.kind === "none") return toast("no se tomó ninguna captura")
      if (taken.kind === "error") return toast(`no pude tomar la captura${taken.why ? `: ${taken.why}` : ""}`, "error")
      toast(shotTold(taken.size, await attachClipboardImage()), "success")
      // On macOS, where no watcher sees it, the capture goes to the history of images copied.
      await keepPasted()
      // Its preview, after the paste: the popup takes the keys as it comes up. With the popup of images copied
      // up, none: the capture comes into it as the newest card, and a second window over it would hide it.
      if (!copiesPopup) viewFile(file, "view.ps1", "no pude mostrar la captura", "", undefined, name, undefined, undefined, undefined, undefined, imageInfo)
    }

    /** Whether macOS has the popups (pywebview in the engine's Python): asked once. */
    let macPopup: Promise<boolean> | undefined
    const hasPopup = async (): Promise<boolean> => {
      if (process.platform === "win32") return true
      if (process.platform !== "darwin") return false
      macPopup ??= run(popupCheckCommand(pythonPath())).then((result) => result.code === 0)
      return macPopup
    }

    /**
     * A narration kept, played in the viewer's popup, where its bar seeks back and forth: where there is the
     * popup (Windows; macOS with pywebview), and only while the file is there. It says whether it opened;
     * elsewhere the player plays it. An answer read (`coming`) opens out of sight while the person is elsewhere,
     * and a late one waits there, paused.
     */
    const playInViewer = async (path: string, source = "", view?: CommitView, coming?: ComingAnswer): Promise<boolean> => {
      if (!coming) answers.taken()
      if (!path || !existsSync(path) || !(await hasPopup())) return false
      await narration.stop()
      await stopClips(view?.waiting)
      const control = join(DATA_ROOT, "control", `popup-${crypto.randomUUID()}.txt`)
      const isLate = markLate(coming)
      await writeControl(control, isLate ? "pause" : "play")
      popup.control = control
      popup.set(isLate ? "paused" : "playing")
      // The row it plays from shows what the footer shows: ⏸ while it plays, ⏵ paused.
      setMenus((draft) => {
        draft.clipNow = source
      })
      // A commit's popup is titled with it and has the arrows to the commits around it; it takes the place of
      // the popup that waited for it, when an arrow asked for it.
      const own = view && {
        title: commitTitle(view.commit),
        onStep: (by: 1 | -1, child: ReturnType<typeof spawn>) => stepCommitPopup(view.commit, by, child),
      }
      viewFile(path, "view_file.ps1", "no pude abrir el audio", control, (isShown) => void (isShown ? view?.relay?.up() : view?.relay?.never()), "", undefined, undefined, view?.waiting, undefined, undefined, own, coming)
      // Started: the viewer closes the popup that waited once this one is up, or if it never is.
      view?.relay?.opened()
      return true
    }

    /** Info in a pasted image's popup, or a capture's: its name, date, kind, size and path, in the dialog over it. */
    const imageInfo = (shown: string) => void explorer.info(slashed(shown), true)
    const viewImage = (image: KeptImage) => viewFile(image.path, "view.ps1", "no pude abrir la imagen", "", undefined, "", undefined, undefined, undefined, undefined, imageInfo)

    /** Pastes a kept image again: it goes on the clipboard, then the host pastes. */
    const pasteImage = async (image: KeptImage) => {
      const argv =
        process.platform === "win32"
          ? [
              POWERSHELL,
              "-NoProfile",
              "-NonInteractive",
              "-STA",
              "-Command",
              // Not for monitors (ExcludeClipboardContentFromMonitorProcessing): an image pasted again from the
              // history is not kept in it again, so the history and its popup stay as they were. A GIF goes with its
              // file too: a picture of it does not move, and 🖼️ pressed again finds the GIF.
              "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $image = [Drawing.Image]::FromFile($env:SPEEDY_IMAGE); $data = New-Object Windows.Forms.DataObject; $data.SetImage($image); if ($env:SPEEDY_IMAGE -like '*.gif') { $files = New-Object Collections.Specialized.StringCollection; [void]$files.Add($env:SPEEDY_IMAGE); $data.SetFileDropList($files) }; $data.SetData('ExcludeClipboardContentFromMonitorProcessing', (New-Object IO.MemoryStream(, [byte[]](0, 0, 0, 0)))); [Windows.Forms.Clipboard]::SetDataObject($data, $true); $image.Dispose(); 'set'",
            ]
          : // clipboard.js puts it marked as not for histories: an image pasted from the history is not kept again.
            ["osascript", "-l", "JavaScript", join(PLUGIN_ROOT, "engine", "clipboard.js"), "put", image.path]
      if ((await run(argv, { SPEEDY_IMAGE: image.path })).stdout.trim() !== "set") {
        toast("no pude pegar la imagen", "error")
        return
      }
      closeMenu()
      setMenus((draft) => {
        draft.draftImages = [...draft.draftImages, image]
      })
      context.keymap.dispatch("prompt.paste")
    }

    // The controls the footer left out, for the ⋯ menu.
    let hiddenNow: readonly FooterControl[] = []

    // Every control the footer draws runs the same thing its command runs.
    // The explorer the folder after the exit opens beside the chat, in the host's side panel.
    const [explorerState, setExplorerState] = createSignal<ExplorerState>(EMPTY_EXPLORER)
    // The explorer's hands (src/explorer-io.ts): this machine's files and the other machines', with what is
    // OpenCode's own told to it: the viewer's popup, the prompt, the toasts.
    const explorerIO = explorerIO_of({
      root: PLUGIN_ROOT,
      python: pythonPath,
      view: (path, onShown, onViewing, onClosed, among, onInfo) => viewFile(path, "view_file.ps1", "no pude abrir el archivo", "", onShown, "", onViewing, onClosed, undefined, among, onInfo),
      copyText: async (text) => (await writeClipboard(text)) || (context.renderer?.copyToClipboardOSC52?.(text) ?? false),
      draft: () => promptField()?.plainText ?? "",
      insert: (text, separator) => insertInPrompt(text, separator, false),
      // What ℹ's Copiar took stands apart in the prompt, as a popup's Copiar puts it.
      putApart: async (text) => {
        const field = promptField()
        if (field?.insertText) field.insertText(popupPaste(text))
        else await typeIntoPrompt(popupPaste(text))
      },
      toast: (message, isError) => toast(message, isError ? "error" : "info"),
      tellPlace,
    })
    const explorer = createExplorer(explorerIO, process.platform, (state) => setExplorerState(() => state))

    // The explorer on the home screen, where the host has no side panel: drawn by the mod at the right,
    // over the home screen, as wide as the panel would be.
    const [homeExplorer, setHomeExplorer] = createSignal(false)

    /** Whether the explorer is open: in the host's side panel, or the mod's own on the home screen. */
    const isExploring = (): boolean => context.ui.panel.current()?.name === EXPLORER_PANEL || homeExplorer()

    /**
     * The folder after the exit: opens the explorer beside the chat, read afresh down to the session's
     * folder; clicked while it is open, it closes it. On the home screen, where the host has no side panel
     * to open, the mod draws the same explorer at the right of the screen.
     */
    const toggleExplorer = async (): Promise<void> => {
      // Closed, a filter's search ends with it.
      if (context.ui.panel.current()?.name === EXPLORER_PANEL) {
        explorer.clearFilter()
        context.ui.panel.close()
        return
      }
      if (homeExplorer()) {
        explorer.clearFilter()
        setHomeExplorer(false)
        return
      }
      await showExplorer()
    }

    /**
     * Opens the host's side panel with the explorer. The host gives the keys to a panel it opens: its own command
     * gives them back to the chat, so what is typed next goes to the prompt.
     */
    const openExplorerPanel = (): boolean => {
      const isOpen = context.ui.panel.open(EXPLORER_PANEL)
      if (isOpen) setTimeout(() => context.keymap.dispatch("pane.focus.left"), 50)
      return isOpen
    }
    /**
     * Opens the explorer on `folder` (the session's, when none is given), read afresh down to it, its filter
     * off; open already, it is drawn again for that folder. On the home screen the mod draws it at the right.
     */
    const showExplorer = async (folder = sessionFolder()): Promise<void> => {
      explorer.clearFilter()
      await explorer.open(folder)
      const route = context.ui.router.current() as { type?: string; sessionID?: string } | undefined
      const panel = context.ui.panel.current()
      const isOpen = panel?.name === EXPLORER_PANEL && route?.type === "session" && panel.sessionID === route.sessionID
      setHomeExplorer(!(isOpen || openExplorerPanel()))
    }
    const openRepo = createRepoOpener()

    const runControl = async (id: string): Promise<void> => {
      // 📋 and 📥 of the explorer go one right after the other: a control of the footer lets go of what 📋 took.
      explorer.dropClip()
      if (id.startsWith("social:")) return openSocial(id.slice("social:".length))
      switch (id) {
        case "copy":
          return void (await copyReply())
        case "polish":
          return polishDraft()
        // The host's own commands, run by their names: its model list changes
        // the model, which no plugin call can.
        case "paste":
          return pasteClipboardText()
        case "image":
          return pasteClipboardImage()
        case "shot":
          return takeShot()
        case "socials":
          return openMenu("socials")
        case "texts":
          return keepPasted().then(() => openMenu("texts"))
        case "copied":
          return openCopies()
        case "clear":
          setMenus((draft) => {
            draft.draftImages = []
          })
          return context.keymap.dispatch("prompt.clear")
        case "model":
          return context.keymap.dispatch("model.list")
        case "effort":
          return context.keymap.dispatch("variant.list")
        case "compact":
          return context.keymap.dispatch("session.compact")
        case "send":
          return context.keymap.dispatch("prompt.submit")
        case "new":
          setMenus((draft) => {
            draft.newFolder = ""
          })
          return openMenu("new")
        case "sessions":
          return openMenu("sessions")
        case "agent":
          return openMenu("agent")
        case "focus":
          return openMenu("focus")
        case "reload":
          if (behind() > 0) return updateAndReload()
          return context.keymap.dispatch("location.reload")
        case "closeall":
          return closeAll()
        case "exit": {
          // As OpenCode ends the screen is cleared and the way back to this session is left written.
          const route = context.ui.router.current() as { type?: string; sessionID?: string } | undefined
          // A session moved to another folder (📍) is reopened there: the terminal is still where it was.
          const back = fromFolder(resumeCommand("opencode", route?.type === "session" ? route.sessionID : undefined), sessionFolder(), process.cwd())
          // Copied now (a command started as this process ends is not waited for here), waiting
          // for a few seconds at most: a clipboard that does not answer keeps nobody from leaving.
          if (back) await Promise.race([writeClipboard(back).catch(() => false), new Promise((done) => setTimeout(done, 3000))])
          leaveOnExit(back, process, SCREEN_ONLY)
          return context.keymap.dispatch("app.exit")
        }
        case "place":
          // The folder after the exit: the explorer beside the chat.
          return toggleExplorer()
        case "branch": {
          const problem = await openRepo(context.location?.directory ?? process.cwd(), context.data.location.vcs.info()?.branch?.current ?? "")
          return problem ? toast(problem) : undefined
        }
        case "voice":
          return openMenu("voices")
        case "narrator":
          return toggleNarrator()
        case "mic":
          return toggleDictation()
        case "mics":
          return openMenu("mic")
        case "play":
          return togglePlay()
        case "history":
          return openMenu("history")
        case "settings":
          return openMenu("settings")
        case "config":
          return context.keymap.dispatch("opencode.settings")
        case "more":
          return openMenu("more")
      }
    }

    const runCommand = async (input: string) => {
      const action = routeCommand(input)
      switch (action.kind) {
        case "settings":
          return openMenu("settings")
        case "narrator":
          return setNarrator(action.on)
        case "voices":
          return openMenu("voices")
        case "history":
          return openMenu("history")
        case "dictation":
          return toggleDictation()
        case "copy":
          return void (await copyReply())
        case "polish":
          return polishDraft()
        case "model":
          return context.keymap.dispatch("model.list")
        case "sessions":
          return openMenu("sessions")
        case "socials":
          return openMenu("socials")
        case "play":
          return togglePlay()
        case "stop":
          return stopEverything()
        case "pause":
          return activeSpeech().pause()
        case "resume":
          return activeSpeech().resume()
        default:
          context.ui.toast.show({ message: COMMAND_HELP, variant: "warning" })
      }
    }

    context.keymap.layer(() => ({
      commands: [
        {
          id: "speedy",
          title: "speedy-code",
          description: "Narración y voz: on, off, stop, pausa, seguir, voces, historial, dictado",
          group: "speedy-code",
          slash: { name: "speedy", arguments: true },
          run: (input) => runCommand(input ?? ""),
        },
        {
          id: "speedy.menu.close",
          title: "speedy-code: cerrar el menú",
          group: "speedy-code",
          bind: "escape",
          enabled: () => menus.open !== "",
          run: () => closeMenu(),
        },
        {
          id: "speedy.explorer.menu.close",
          title: "speedy-code: cerrar el menú de una fila del explorador",
          group: "speedy-code",
          bind: "escape",
          enabled: () => isRowMenuOpen(),
          run: () => void setRowMenuCloses((count) => count + 1),
        },
        {
          id: "speedy.settings",
          title: "speedy-code: configuración",
          group: "speedy-code",
          palette: true,
          run: () => openMenu("settings"),
        },
        {
          id: "speedy.voices",
          title: "speedy-code: voces",
          group: "speedy-code",
          palette: true,
          run: () => openMenu("voices"),
        },
        {
          id: "speedy.narrator",
          title: "speedy-code: alternar narrador",
          group: "speedy-code",
          palette: true,
          run: () => toggleNarrator(),
        },
        {
          id: "speedy.dictation",
          title: "speedy-code: dictado",
          description: "Escuchar el micrófono y escribir lo dicho en el prompt",
          group: "speedy-code",
          palette: true,
          run: () => toggleDictation(),
        },
        {
          id: "speedy.history",
          title: "speedy-code: audios guardados",
          group: "speedy-code",
          palette: true,
          run: () => openMenu("history"),
        },
        {
          id: "speedy.copy",
          title: "speedy-code: copiar la respuesta",
          group: "speedy-code",
          palette: true,
          run: () => void copyReply(),
        },
        {
          id: "speedy.polish",
          title: "speedy-code: corregir lo escrito",
          group: "speedy-code",
          palette: true,
          run: () => polishDraft(),
        },
        {
          id: "speedy.stop",
          title: "speedy-code: detener la narración",
          group: "speedy-code",
          palette: true,
          run: () => stopEverything(),
        },
      ],
    }))

    // The session whose last text was not read aloud yet.
    let unread = ""

    // A reply's text is kept as each part ends; only the session on screen is read aloud.
    const disposeNarration = context.data.on("session.text.ended", (event) => {
      const route = context.ui.router.current()
      if (route.type !== "session" || route.sessionID !== event.data.sessionID) return
      const text = plain(event.data.text)
      if (!text.trim()) return
      setReply((draft) => {
        draft.sessionID = event.data.sessionID
        draft.text = text
      })
      unread = event.data.sessionID
    })
    // The turn is over: its last words are read, once, as the original reads the answer.
    const disposeTurn = context.data.on("session.execution.succeeded", (event) => {
      if (unread !== event.data.sessionID) return
      unread = ""
      const text = plain(reply.text).trim()
      if (settings.narrator && text) answers.add({ text, folder: audioDir(), isLate: here.isAway })
    })
    // A message sent takes its image chips with it.
    const disposeSent = context.data.on("session.execution.started", () => {
      setMenus((draft) => {
        draft.draftImages = []
      })
    })

    /** Asks the host for the plan's windows: the rolling one is the 5-hour window. */
    const askLimits = async () => {
      try {
        const usage = (context.client as unknown as { usage?: { limits?: (input: object) => Promise<LimitsShape> } })
          .usage
        const data = (await usage?.limits?.({}))?.data
        const go = data?.go
        // The workspace's id is letters, digits and `_` alone: anything else names no page.
        const workspace = data?.workspace?.id ?? ""
        setUsageUrl(/^[\w-]+$/.test(workspace) ? `https://opencode.ai/console/${workspace}` : "")
        const window = (one: { percent?: number; resetsAt?: number } | undefined): StatusLimit | undefined =>
          one && typeof one.percent === "number" ? { percent: one.percent, resetsAt: one.resetsAt } : undefined
        setLimits({ five_hour: window(go?.rolling), seven_day: window(go?.weekly), monthly: window(go?.monthly) })
      } catch {
        // No plan, or no answer: the line is drawn without the windows.
      }
    }
    void askLimits()

    // The clipboard watched from the start; what is copied while a ▾ menu of copies is open shows in it.
    watchClipboard()
    // The popup of the images copied, ready ahead and unseen: ▾ brings it up at once.
    readyCopies()
    // While a ▾ menu of copies is open, what is copied meanwhile shows in it. On macOS no watcher keeps it:
    // clipboard.js does, once, when the clipboard's change count moved.
    // One look at a time: a slow osascript never has a second one start over it.
    let isFollowing = false
    const copiesWatch = setInterval(() => {
      if (menus.open !== "texts" && menus.open !== "copied") return
      if (isFollowing) return
      isFollowing = true
      void (async () => {
        if (process.platform === "darwin") {
          await run(["osascript", "-l", "JavaScript", join(PLUGIN_ROOT, "engine", "clipboard.js"), "follow", copiesDir]).catch(() => undefined)
        }
        await refreshCopies()
      })().finally(() => {
        isFollowing = false
      })
    }, 1500)

    // The focus view, as cli.json says it (session.verbosity): read now and every two seconds, so a change in
    // OpenCode's own settings shows in the footer too.
    const cliConfig = cliConfigPath(process.env, homedir())
    const [focusNow, setFocusNow] = createSignal<Focus | undefined>(undefined)
    const readVerbosity = async (): Promise<Verbosity> => verbosityOf(await readFile(cliConfig, "utf8").catch(() => ""))
    const followFocus = async () => {
      const now = focusOf(await readVerbosity())
      if (now !== focusNow()) setFocusNow(now)
    }
    void followFocus()
    const focusWatch = setInterval(() => void followFocus(), 2000)
    /** Foco on or off: OpenCode's own verbosity cycle, run until cli.json holds low (on) or high (off). */
    const setFocus = async (target: "on" | "off") => {
      closeMenu()
      const want = FOCUS_TARGET[target]
      // OpenCode's verbosity cycle is a command of a session's screen: on the home screen there is none to run.
      if (!context.keymap.commands().some((one) => one.id === "session.verbosity.cycle")) {
        if ((await readVerbosity()) !== want) toast("Foco se cambia dentro de una sesión: abrí o empezá una y probá de nuevo.", "warning")
        return
      }
      for (let tries = 0; tries < 3; tries++) {
        const before = await readVerbosity()
        if (before === want) break
        if (cyclesTo(before, want) === 0) break
        context.keymap.dispatch("session.verbosity.cycle")
        // The cycle writes cli.json: waited for, so the next run starts from the level it left.
        for (let waited = 0; waited < 2000 && (await readVerbosity()) === before; waited += 100) {
          await new Promise((done) => setTimeout(done, 100))
        }
      }
      await followFocus()
      if ((await readVerbosity()) !== want) toast(`No pude cambiar el foco; en OpenCode: Configuración → Verbosity → ${want}.`, "warning")
    }

    /**
     * A model OpenCode's own list has that it did not have before is told, once: the menu is the host's and has
     * it already. Looked at every minute and not at the start, when the host may still be loading its providers.
     */
    const lookAtModels = watchModels(MODEL_NAMES_FILE)
    const MODELS_NOTE_MS = 20000
    const followModels = (): void => {
      try {
        const note = lookAtModels((context.data.location.model.list() ?? []).map((one) => one.name ?? one.modelID))
        // Told once, so it stays long enough to be read.
        if (note) context.ui.toast.show({ message: `speedy-code: ${note}`, variant: "info", duration: MODELS_NOTE_MS })
      } catch {
        // No list to look at: the next minute's look has it.
      }
    }

    let ticks = 0
    const ticking = setInterval(() => {
      setClock(Date.now())
      ticks += 1
      if (ticks % 2 === 0) {
        void askLimits()
        askVersion()
        followModels()
      }
      // GitHub every hour: 120 ticks of 30 seconds.
      if (ticks % 120 === 0) void checkUpdate()
    }, 30000)
    void checkUpdate()

    // The terminal's size, read again when it changes: a window made smaller or larger (a font changed
    // in a terminal that keeps its rows and columns) fits the footer and the status line again.
    const [resized, setResized] = createSignal(0)
    ;(context.renderer as unknown as { on?: (event: string, listener: () => void) => void } | undefined)?.on?.("resize", () =>
      setResized((count) => count + 1),
    )
    const columnsNow = () => (resized(), context.renderer?.terminalWidth ?? 80)
    const rowsNow = () => (resized(), (context.renderer as unknown as { terminalHeight?: number }).terminalHeight ?? 40)

    /** The status line of the session on screen, or of none on the home screen. */
    const statusRuns = (sessionID: string | undefined, columns: number): Run[] => {
      const picked = context.ui.model.current()
      const session = sessionID ? (context.data.session.get(sessionID) as SessionShape | undefined) : undefined
      const messages = sessionID ? (context.data.session.message.list(sessionID) as MessageShape[]) : []
      const last = [...messages].reverse().find((one) => one.type === "assistant" && one.tokens)
      const modelID = picked?.modelID ?? session?.model?.id
      const info = (context.data.location.model.list() ?? []).find(
        (one) => one.modelID === modelID && (!picked || one.providerID === picked.providerID),
      ) as ModelShape | undefined
      return statusLine(
        {
          cwd: session?.location?.directory ?? context.location?.directory ?? process.cwd(),
          home: homedir(),
          branch: context.data.location.vcs.info()?.branch?.current,
          version: context.app.version,
          app: version(),
          update: behind() > 0,
          durationMs: session?.time?.created ? clock() - session.time.created : 0,
          inputTokens: last?.tokens?.input,
          outputTokens: last?.tokens?.output,
          cacheReadTokens: last?.tokens?.cache?.read,
          cacheWriteTokens: last?.tokens?.cache?.write,
          contextSize: info?.limit?.context,
          limits: limits(),
          usageUrl: usageUrl(),
          now: clock(),
          icons: settings.icons,
        },
        columns,
        settings.barLevels,
        settings.barOrder,
      )
    }

    const StatusRow = (props: { sessionID?: string }) => (
      <Show when={settings.statusBar}>
        <box flexDirection="row" flexShrink={0} justifyContent="center" width="100%">
          {statusRuns(props.sessionID, columnsNow()).map((run) => (
            <Show
              when={run.link}
              fallback={
                <Tinted fg={run.color} bold={run.bold}>
                  {run.text}
                </Tinted>
              }
            >
              {/* A link: its own box, so it takes its own click. */}
              <box flexShrink={0} onMouseUp={() => void openLink(run.link as string)}>
                <Tinted fg={run.color} bold={run.bold}>
                  {run.text}
                </Tinted>
              </box>
            </Show>
          ))}
        </box>
      </Show>
    )

    // The footer control under the pointer, by name: its name shows above it.
    const [tipped, setTipped] = createSignal("")

    // The columns the explorer takes at the right: the host's side panel, or the mod's own on the home screen,
    // with the rule at its left.
    const [panelWidth, setPanelWidth] = createSignal(0)
    const explorerTaken = () => (panelWidth() > 0 ? panelWidth() + 2 : homeExplorer() ? homeWidth() + 1 : 0)

    /** The row of controls, each its own box so each takes its own click. */
    const FooterRow = () => {
      const view = () => {
        const model = context.ui.model.current()
        // A badge per account with a user name that builds a link, in the networks' order.
        const linked = SOCIALS.flatMap((social) =>
          accountsOf(settings.socials, social.id)
            .filter((key) => accountUrl(key, settings.socials[key] ?? ""))
            .map((key) => ({ id: key, badge: accountLabel(social.badge, key), color: social.color })),
        )
        const named = (context.data.location.model.list() ?? []).find(
          (one) => one.modelID === model?.modelID && one.providerID === model?.providerID,
        ) as ModelShape | undefined
        const voice = voiceForCode(settings.picks.active)
        const controls = footerControls({
          narrator: settings.narrator,
          speech: speech.state,
          listening: listen.state,
          model: named?.name ?? model?.modelID,
          effort: model?.variant,
          voice: nameOf(voice).name || voiceName(),
          voiceColor: LANGUAGES.find(([code]) => code === settings.picks.active)?.[3],
          language: settings.picks.active.toUpperCase(),
          polishing: wand.busy,
          shooting: shooting(),
          socials: linked,
          icons: settings.icons,
          folder: folderLabel(context.location?.directory ?? process.cwd(), homedir(), sep === "\\" ? "\\" : "/"),
          branch: context.data.location.vcs.info()?.branch?.current,
          exploring: isExploring(),
          focus: focusNow(),
        })
        const result = footerFit(controls, footerRoom(columnsNow()))
        hiddenNow = hiddenGroups(controls, result) as FooterControl[]
        const shown = visibleControls(controls, result)
        // The bar after the networks goes with them.
        const hasSocials = shown.some((control) => control.name === "socials")
        return { shown: shown.filter((control) => control.name !== "divider" || hasSocials), hidden: hiddenNow }
      }
      return (
        <box flexDirection="row" flexShrink={0} justifyContent="center" width="100%">
          {view().shown.map((control) => (
            <box
              flexShrink={0}
              onMouseDown={takePressedSelection}
              onMouseUp={control.id === undefined ? undefined : () => void runControl(control.id as string)}
              onMouseOver={() => setTipped(control.name)}
              onMouseOut={() => setTipped((now) => (now === control.name ? "" : now))}
            >
              <Show
                when={control.parts}
                fallback={
                  <Tinted fg={control.color} bold={control.bold}>
                    {control.text}
                  </Tinted>
                }
              >
                <box flexDirection="row" flexShrink={0}>
                  {(control.parts ?? []).map((part) => (
                    <Tinted fg={part.color} bold={control.bold}>
                      {part.text}
                    </Tinted>
                  ))}
                </box>
              </Show>
              {/* ⚙ → Ver labels: what the control does, just above it and centered on it while the pointer is on it. */}
              <Show when={settings.labels && control.tip !== undefined && tipped() === control.name}>
                <box
                  position="absolute"
                  top={-1}
                  left={Math.floor((cells(control.text) - cells(` ${control.tip} `)) / 2)}
                  zIndex={60}
                  width={cells(` ${control.tip} `)}
                  flexShrink={0}
                >
                  <text wrapMode="none" selectable={false} fg={LABEL_TEXT} bg={LABEL_FILL} attributes={1}>
                    {` ${control.tip} `}
                  </text>
                </box>
              </Show>
            </box>
          ))}
          {view().hidden.length > 0 ? (
            <box flexShrink={0} onMouseDown={takePressedSelection} onMouseUp={() => void runControl("more")}>
              <Tinted fg="#adb5bd" bold>
                {iconText(" ⋯ ", settings.icons)}
              </Tinted>
            </box>
          ) : null}
        </box>
      )
    }

    /** While dictating: what was heard so far, over the prompt as the original shows it. */
    const HeardRow = () => (
      <Show when={listen.state !== "off"}>
        <box flexDirection="row" flexShrink={0} paddingLeft={1}>
          <Tinted fg={listen.state === "on" ? "#ff6b6b" : "#748ffc"}>
            {iconText(listen.state === "on" ? "🔴 dictando " : "🔵 cargando el modelo… ", settings.icons)}
          </Tinted>
          <Tinted fg="#868e96">{`${listen.heard}${listen.partial}`.slice(-Math.max(20, columnsNow() - 16))}</Tinted>
        </box>
      </Show>
    )

    // The theme's own background: a color object the host's elements take as they take a string.
    const screenBackground = (context.theme as unknown as { background?: { base?: string } }).background?.base

    // The menus draw with the icons the settings say.
    createEffect(() => setMenuIcons(settings.icons === "nerd" ? "nerd" : "emoji"))

    const menuApi: MenuApi = {
      settings: settings as SpeedySettings,
      state: menus,
      set: setMenus,
      speech: () => speech.state,
      narrator: () => settings.narrator,
      // Left of the explorer, when it is open: a menu under it would hide its right edge and its close mark.
      width: () => Math.max(40, columnsNow() - 4 - explorerTaken()),
      rows: () => Math.max(10, Math.floor(rowsNow() / 2)),
      close: closeMenu,
      pickVoice: (voice) => void pickVoice(voice),
      sampleVoice: (voice) => void sampleVoice(voice),
      sampling,
      readSelection: (row) => void readSelection(row),
      takeSelection: takePressedSelection,
      pressClip: (clip) => void pressClip(clip),
      openCommits: () => void openCommits(),
      closeCommits: () =>
        setMenus((draft) => {
          draft.commitsOpen = false
        }),
      pressCommit: (commit) => void pressCommit(commit),
      clearClips: () => void clearClips(),
      pickMic: (name) => void pickMic(name),
      viewImage,
      pasteImage: (image) => void pasteImage(image),
      pasteCopiedText: (one) => void pasteCopiedText(one),
      pasteCopiedImage: (one) => void pasteCopiedImage(one),
      clearCopies: (kind) => void clearCopies(kind),
      systemName: process.platform === "win32" ? "Windows" : process.platform === "darwin" ? "macOS" : "Linux",
      openSocial: (key) => void openSocial(key),
      startSession: (name) => void startSession(name),
      keepSession: () => void keepSession(),
      cancelNew: () => {
        closeMenu()
        setMenus((draft) => {
          draft.newFolder = ""
        })
      },
      openSession: (id) => openSession(id),
      cycleAgent: () => {
        closeMenu()
        context.keymap.dispatch("agent.cycle")
      },
      pickAgent: () => {
        closeMenu()
        context.keymap.dispatch("agent.list")
      },
      sessionNow: () => {
        const route = context.ui.router.current() as { type?: string; sessionID?: string } | undefined
        return route?.type === "session" ? (route.sessionID ?? "") : ""
      },
      background: () => screenBackground,
      editSocial: (id) => void editSocial(id),
      addAccount: (id) => void addAccount(id),
      removeAccount: (key) => void removeAccount(key),
      runSetup,
      adjustLevel: (key, delta) =>
        void update((draft) => {
          draft.barLevels = adjustLevel(draft.barLevels, key, delta)
        }),
      movePart: (key, delta) =>
        void update((draft) => {
          draft.barOrder = movePart(draft.barOrder, key, delta)
        }),
      resetBar: () =>
        void update((draft) => {
          Object.assign(draft, resetSettings(cloneSettings(draft as SpeedySettings)))
        }),
      toggleBar: () =>
        void update((draft) => {
          draft.statusBar = !draft.statusBar
        }),
      barOn: () => settings.statusBar,
      toggleIcons: () =>
        void update((draft) => {
          draft.icons = draft.icons === "nerd" ? "emoji" : "nerd"
        }),
      icons: () => settings.icons,
      commits: () => settings.commits,
      stepCommits: (delta) =>
        void update((draft) => {
          draft.commits = stepCommits(draft.commits, delta)
        }),
      toggleLabels: () =>
        void update((draft) => {
          draft.labels = !draft.labels
        }),
      labels: () => settings.labels,
      setFont: (family, size) => {
        toast(`poniendo ${FONT_FAMILIES.find(([id]) => id === family)?.[1] ?? family} a ${size} pt en tu terminal…`)
        void run([pythonPath(), join(PLUGIN_ROOT, "setup", "terminal_font.py"), "--family", family, "--size", String(size)], {
          PYTHONIOENCODING: "utf-8",
        }).then((result) => {
          const said = result.stdout.trim()
          if (result.code !== 0) return toast(said || "no pude cambiar la fuente: falta instalar", "error")
          void update((draft) => {
            draft.fontSize = size
            draft.fontFamily = family
          })
          toast(said, "success")
        })
      },
      fontSize: () => settings.fontSize,
      fontFamily: () => settings.fontFamily,
      hidden: () => hiddenNow,
      runControl: (id) => void runControl(id),
      focus: () => focusNow(),
      setFocus: (target) => void setFocus(target),
      copyDesktopFont: () => {
        void (async () => {
          const isCopied =
            (await writeClipboard(DESKTOP_FONT)) || (context.renderer?.copyToClipboardOSC52?.(DESKTOP_FONT) ?? false)
          toast(isCopied ? DESKTOP_FONT_COPIED : `No pude copiar; el nombre es ${DESKTOP_FONT}.`, isCopied ? "success" : "warning")
        })()
      },
    }

    // In a session the menu and what is being dictated sit over the prompt.
    const disposeMenu = context.ui.slot({
      append: "session.composer.top",
      render: () => (
        <box flexDirection="column" flexShrink={0}>
          <MenuFrame api={menuApi} />
          <DraftImages api={menuApi} />
          <HeardRow />
        </box>
      ),
    })
    // Both rows own the whole footer of the prompt, the status line over the
    // controls, as the original lays them out: nothing of the host is beside them.
    const disposeFooter = context.ui.slot({
      replace: "prompt.footer",
      render: (input) => (
        <Show when={input.sessionID}>
          <box flexDirection="column" flexShrink={0} flexGrow={1} width="100%">
            <StatusRow sessionID={input.sessionID} />
            <FooterRow />
          </box>
        </Show>
      ),
    })
    // The home screen's prompt is narrow and centered: there everything goes
    // at the bottom of the screen, over the host's own footer.
    const disposeHome = context.ui.slot({
      before: "home.footer",
      render: () => (
        <box flexDirection="column" flexShrink={0} width="100%">
          <MenuFrame api={menuApi} />
          <DraftImages api={menuApi} />
          <HeardRow />
          <StatusRow />
          <FooterRow />
        </box>
      ),
    })

    /** What the explorer's panel reads and does, in the host's side panel or drawn by the mod on the home screen. */
    const explorerApi = (width: () => number, close: () => void): ExplorerPanelApi => ({
      state: explorerState,
      width,
      icons: () => (settings.icons === "nerd" ? "nerd" : "emoji"),
      labels: () => settings.labels,
      pickDrive: (drive) => void explorer.pickDrive(drive),
      toggleFolder: (path) => void explorer.toggleFolder(path),
      pressFile: (path) => explorer.pressFile(path),
      tool: (kind, path) => {
        // 📂 opens the file in the viewer, as a double click on its name does.
        if (kind === "open") explorer.pressFile(path)
        else if (kind === "copy") void explorer.copyFile(path)
        else if (kind === "path") void explorer.copyPath(path)
        else if (kind === "rename") void explorer.rename(path)
        else if (kind === "info") void explorer.info(path)
        else if (kind === "paste") void explorer.paste(path)
        else if (kind === "mkdir") void explorer.newFolder(path)
        else if (kind === "work") {
          explorer.dropClip()
          explorer.flash(`work:${path}`)
          void workIn(path)
        } else void explorer.trash(path)
      },
      collapse: () => explorer.collapse(),
      goTo: (text) => {
        void explorer.goTo(text)
        // The keys go back to the prompt, once the field has let them go.
        setTimeout(() => promptField()?.focus?.(), 50)
      },
      submit: (text) => {
        void explorer.submit(text)
        // The keys go back to the prompt, once the field has let them go.
        setTimeout(() => promptField()?.focus?.(), 50)
      },
      search: (text) => {
        explorer.flash("search:")
        void explorer.submit(text)
        setTimeout(() => promptField()?.focus?.(), 50)
      },
      flash: (key) => explorer.flash(key),
      menuShown: (isShown) => void setRowMenuOpen(isShown),
      menuCloses: rowMenuCloses,
      pick: (path) => explorer.pick(path),
      clearFilter: () => {
        explorer.clearFilter()
        setTimeout(() => promptField()?.focus?.(), 50)
      },
      pauseFilter: () => explorer.pauseFilter(),
      openSystem: () => void explorer.openSystem(),
      close: () => {
        explorer.clearFilter()
        close()
      },
    })

    // The explorer, in the side panel the host opens for it beside the chat. While it is drawn, its width is
    // kept, so the menus over the prompt stand left of it.
    const PanelWidth = (props: { width: number }) => {
      createEffect(() => setPanelWidth(props.width))
      onCleanup(() => setPanelWidth(0))
      return null
    }
    const disposeExplorer = context.ui.slot({
      append: "session.panel",
      render: (input) => (
        <Show when={input.name === EXPLORER_PANEL}>
          <PanelWidth width={input.width} />
          <ExplorerPanel api={explorerApi(() => input.width, () => input.close())} />
        </Show>
      ),
    })

    // On the home screen, the same explorer at the right, over the home screen, under a rule at its left.
    // A session opened from there takes it to the host's side panel.
    const homeWidth = () => Math.max(44, Math.round(columnsNow() * 0.3))
    // The home screen's own rows at the bottom, the status line and the footer among them: the explorer stops above them.
    const HOME_FOOTER_ROWS = 5
    createEffect(() => {
      const route = context.ui.router.current() as { type?: string } | undefined
      if (!homeExplorer() || route?.type === "home") return
      setHomeExplorer(false)
      openExplorerPanel()
    })
    // The explorer is open from the start, and again on each session shown (a new one, another one, one
    // moved), on that session's folder.
    let explorerFor = ""
    createEffect(() => {
      const route = context.ui.router.current() as { type?: string; sessionID?: string } | undefined
      const folder = sessionFolder()
      const key = `${route?.type ?? ""}:${route?.sessionID ?? ""}:${folder}`
      if (key === explorerFor) return
      explorerFor = key
      // After the screen it goes to is drawn: its side panel is there to open then.
      setTimeout(() => void showExplorer(folder).catch(() => {}), 0)
    })
    const disposeHomeExplorer = context.ui.slot({
      append: "app",
      render: () => (
        <Show when={homeExplorer() && (context.ui.router.current() as { type?: string } | undefined)?.type === "home"}>
          <box
            position="absolute"
            top={0}
            right={0}
            bottom={HOME_FOOTER_ROWS}
            width={homeWidth()}
            zIndex={50}
            flexDirection="column"
            backgroundColor="#141414"
            border={["left"]}
            borderColor="#3a3a3a"
          >
            <ExplorerPanel api={explorerApi(() => homeWidth() - 1, () => setHomeExplorer(false))} />
          </box>
        </Show>
      ),
    })

    return () => {
      clearInterval(promptWatch)
      disposeExplorer()
      disposeHomeExplorer()
      disposeNarration()
      disposeTurn()
      disposeSent()
      disposeMenu()
      disposeFooter()
      disposeHome()
      clearInterval(ticking)
      clearInterval(copiesWatch)
      clearInterval(focusWatch)
      clipboardWatcher?.kill()
      // The popup of images, up or standing by, goes with the plugin.
      copiesStandby?.end()
      copiesPopup?.end()
      explorer.clearFilter()
      answers.clear()
      closeViewer()
      void dictation.stop()
      void popup.stop()
      void clipPlayer.stop()
      leaveFocus()
      here.end()
      return narration.stop()
    }
  },
})
