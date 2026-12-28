/**
 * The narrator in Pi: each answer read aloud as its turn ends (🔊), ⏵ to hear the last one again, 🗣 to pick the
 * voice and 📎 for the narrations kept. The engine is OpenCode's port's own (src/narration.ts, src/history.ts);
 * this file is what tui.tsx does with it there, for Pi.
 */

import type { ChildProcess } from "node:child_process"
import { existsSync } from "node:fs"
import { appendFile, mkdir, readdir, rm } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"

import { createPlayer, createSpeaker } from "../src/engine"
import type { SpeechState } from "../src/footer"
import { CommitAudios, commitKey, readCommitKept, commitMessage, commitReading, commitTitle, readCommits, readRelayed, takeStep, waitingFrom, type Relay, shownFrom as rowSource, type Commit, type CommitList } from "../src/commits"
import { ClipPlayer, listClips, projectAudios, withStarted, type HistoryClip } from "../src/history"
import { Narration, historyName, plain } from "../src/narration"
import { createPolisher } from "../src/polish"
import { AnswerQueue, type ComingAnswer } from "../src/queue"
import { LANGUAGES, languageName, voiceFor } from "../src/settings"
import { readClipboard, run } from "../src/system"
import { cutWhole, narrationRequest, parseVoices, voiceSample, voicesDir, type NarrationMode, type Voice as EngineVoice } from "../src/voices"
import { aside } from "./aside"
import { controlFile, removeControl, writeControl } from "./control"
import { historyMenu, voiceMenu, type Gender, type ReadRow } from "./menus"
import type { Shell } from "./shell"
import { DATA_ROOT } from "./store"
import { endProcess, type Viewers } from "./viewer"

/** A commit being read in the player popup: it, the popup of the commit before that waits for this one's, and whether this one's opened. */
interface CommitView {
  readonly commit: Commit
  readonly waiting?: ChildProcess
  relay?: Relay
}

export interface Voice {
  /** What the bar's ⏵ shows: idle, thinking (a narration being made), playing or paused. */
  readonly state: () => SpeechState
  /** An answer ended: the text ⏵ reads again, and the one read when its turn is over. */
  heard(text: string): void
  /** The turn is over: its last words are read, once, when the narrator is on; while another audio sounds, after it. */
  settled(): void
  /** Nothing more is read: what is made or sounds ends, and the answers waiting are forgotten. */
  silence(): Promise<void>
  togglePlay(): Promise<void>
  toggleNarrator(): Promise<void>
  /** What sounds pauses: the microphone is about to listen. */
  quiet(): Promise<void>
  openVoices(): void
  openHistory(): Promise<void>
  /** The session ends: nothing more sounds. */
  stop(): Promise<void>
}

export function createVoice(shell: Shell, viewers: Viewers, popupState: { set(listener: (state: SpeechState) => void): void }): Voice {
  const settings = shell.settings
  const failed = (message: string): void => shell.say(message, "error")
  /** The folder of the audios of the project the session works in. */
  const audioDir = (): string => projectAudios(DATA_ROOT, shell.cwd())
  let state: SpeechState = "idle"
  /** What sounds or is being made: a 📎 row, a narration's file, or nothing. */
  let source = ""
  // The 📎 row reading now, from its press until its narration is in the history, and the press last made.
  let readingRow: ReadRow | string = ""
  let readRun = 0
  let clips: HistoryClip[] = []
  // Whether 📎 shows the working folder's commits instead of the audios, and what was read of them.
  let commitsOpen = false
  let commits: CommitList | undefined

  const onSpeech = (asked: SpeechState): void => {
    // A 📎 row reading keeps its ⏸ through the stops on the way to its narration.
    state = asked === "idle" && readingRow ? "thinking" : asked
    if (state === "idle") source = ""
    if (state === "playing") answers.heard()
    shell.redraw()
    answers.next()
  }
  /** The answers that ended while another audio was made or sounded: read one after another. */
  const answers = new AnswerQueue<ComingAnswer & { readonly text: string }>({
    isFree: (takesPlace) => !viewers.isSoundOpen && (state === "idle" || (state === "paused" && (viewers.popup.hasEnded || takesPlace))),
    read: (answer, isThere) => narrate(answer.text, true, "answer", undefined, answer, isThere),
    onError: failed,
  })
  popupState.set(onSpeech)
  // A sound or a video opened takes the place of what is read, or made to be read; the answers wait for its end.
  viewers.onSound(() => {
    if (viewers.isSoundOpen && state !== "idle") return aside(endReading(), failed)
    answers.next()
  })

  // The answer last narrated, its language, how it was told and the file it is kept in once it has played.
  let kept = { answer: "", lang: "", mode: "answer" as NarrationMode, file: "" }
  // The narrations started and listed before their file is written.
  const startedClips = new Set<string>()
  // Whether the narration about to be asked for is a 📎 row's.
  let isRowRead = false
  // The narration under way: one asked for after it takes its place.
  let narrating = 0
  // The narration that is a 📎 row's, by its number: it goes to the history as it starts. None while 0, and a
  // narration that took its place is not it.
  let rowNarration = 0

  const narration = new Narration({
    speak: createSpeaker(shell.engine),
    controlPath: () => controlFile("control"),
    savePath: (input) => {
      // Said again, it is already kept: nothing is written twice, and its row is the one playing.
      const isAgain = kept.file !== ""
      const file = isAgain ? kept.file : join(audioDir(), historyName(input.text, new Date()))
      kept = { ...kept, file }
      if (rowNarration !== 0 && rowNarration === narrating) {
        rowNarration = 0
        readingRow = ""
        if (!isAgain) startedClips.add(file)
        // A commit's row goes on showing the reading: its audio is in the history all the same.
        if (!source.startsWith("commit:")) source = file
        clips = withStarted(clips, startedClips, dirname(file))
        shell.redraw()
      }
      return isAgain ? undefined : file
    },
    writeControl,
    removeControl,
    onState: onSpeech,
    onError: (message) => shell.say(message, "error"),
  })

  const clipPlayer = new ClipPlayer({
    play: createPlayer(shell.engine),
    controlPath: () => controlFile("clip"),
    writeControl,
    removeControl,
    onState: onSpeech,
    onError: (message) => shell.say(message, "error"),
  })

  const polish = createPolisher(shell.engine)

  // The pause, resume and stop commands drive whichever sound is playing.
  const activeSpeech = () => (viewers.popup.state !== "idle" ? viewers.popup : clipPlayer.state === "idle" ? narration : clipPlayer)

  /** Ends a kept narration sounding, in the popup or by the player. */
  const stopClips = async (except?: ChildProcess): Promise<void> => {
    await viewers.popup.stop(except)
    await clipPlayer.stop()
  }

  /** An answer about to sound is late too when its audio is ready with the person gone. It says whether it is. */
  const markLate = (coming?: ComingAnswer): boolean => {
    if (coming && shell.isAway()) answers.missed(coming)
    return coming?.isLate === true
  }

  /** A narration kept, played in the popup, its row `from` the one marked; false where it cannot open. */
  const playInViewer = async (path: string, from = "", view?: CommitView, coming?: ComingAnswer): Promise<boolean> => {
    if (!coming) answers.taken()
    if (!path || !existsSync(path) || !(await viewers.hasPopup())) return false
    await narration.stop()
    await stopClips(view?.waiting)
    // A commit's popup is titled with it and has the arrows to the commits around it; it takes the place of
    // the popup that waited for it, when an arrow asked for it.
    const own = view && {
      title: commitTitle(view.commit),
      onStep: (by: 1 | -1, waiting: ChildProcess) => stepCommitPopup(view.commit, by, waiting),
    }
    markLate(coming)
    if (!(await viewers.play(path, { coming, onMissed: () => void (coming && answers.missed(coming)), commit: own, replacing: view?.waiting, onShown: (isShown) => void (isShown ? view?.relay?.up() : view?.relay?.never()) }))) return false
    // Started: the viewer closes the popup that waited once this one is up, or if it never is.
    view?.relay?.opened()
    source = from
    shell.redraw()
    return true
  }

  /**
   * Reads `answer` aloud with the voice of the language narrated in: as it is, or translated or told short by a
   * model when it is in another language or long. `inPopup`: where there is the viewer's popup the narration is
   * made first, whole, and then played there, with its bar to seek and its speeds. `coming`: it is an answer
   * read by itself, not one the person asked for, under the queue's own hold (`held`).
   */
  const narrate = (answer: string, inPopup = false, mode: NarrationMode = "answer", view?: CommitView, coming?: ComingAnswer, held?: () => void): Promise<void> => answers.hold(async (isThere) => {
    if (!coming) answers.taken()
    // A row's narration in the history is the one marked playing in the popup, as anywhere else. Taken as the
    // narration is asked for, before anything is waited for: it is this narration's, not the next one's.
    const isRow = isRowRead
    isRowRead = false
    const picks = settings().picks
    // A commit is read in the language ⚙ → Commits says, with the voice the narrator would have in it.
    const reading = mode === "commit" ? commitReading(settings()) : undefined
    const lang = reading?.lang ?? (picks.active || "es")
    const voice = reading?.voice ?? voiceFor(picks, picks.active)
    const wantsPopup = inPopup && (await viewers.hasPopup())
    // Any other narration ends a 📎 row still reading.
    if (!isRow) {
      readRun += 1
      readingRow = ""
    }
    const sounding = source
    const shownFrom = (file: string): string => rowSource(isRow, file, sounding)
    // Said again where there is the popup: the file it was kept in plays there.
    const isSame = kept.answer === answer && kept.lang === lang && kept.mode === mode
    if (wantsPopup && isSame && (await playInViewer(kept.file, shownFrom(kept.file), view, coming))) return
    const mine = ++narrating
    rowNarration = isRow ? mine : 0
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
    void mkdir(DATA_ROOT, { recursive: true })
      .then(() => appendFile(join(DATA_ROOT, "narrations.log"), `${new Date().toISOString()} voice=${voice} active=${picks.active} chars=${text.length}\n`))
      .catch(() => {})
    await stopClips(view?.waiting)
    const startsPaused = (): boolean => {
      const waits = !wantsPopup && markLate(coming)
      // Said by the voice itself it lasts until it is played and over: paused, it holds the answers after it no more.
      if (waits) isThere()
      return waits
    }
    const isOnlyMade = await narration.narrate({ text, voice, isOnlyMade: wantsPopup, startsPaused })
    // Made: it plays in the popup at once, unless another narration was asked meanwhile.
    if (isOnlyMade && mine === narrating) await playInViewer(kept.file, shownFrom(kept.file), view, coming)
  }, held)

  // ---- The answer

  let reply = ""
  let isUnread = false

  const togglePlay = (): Promise<void> => answers.hold(async () => {
    const sound = activeSpeech()
    if (sound.state === "playing") return sound.pause()
    if (sound.state === "paused") return sound.resume()
    // Being made: its ⏸ ends it.
    if (state === "thinking") return endReading()
    const text = plain(reply).trim()
    if (!text) return shell.say("no hay respuesta para leer")
    // The answer already read and kept plays in the popup, where it can be sought; otherwise it is read again.
    if (kept.answer === text && kept.lang === (settings().picks.active || "es") && (await playInViewer(kept.file))) return
    await narrate(text, true)
  })

  // Switching the narrator off while it speaks pauses it, so switching it on goes on from there.
  let pausedByOff = false
  const toggleNarrator = async (): Promise<void> => {
    const on = !settings().narrator
    shell.update((draft) => {
      draft.narrator = on
    })
    // Off, the answers are not read on their own: the ones waiting neither.
    if (!on) answers.clear()
    if (!on && state === "playing") {
      await activeSpeech().pause()
      pausedByOff = true
    } else if (!on && state === "thinking") {
      await endReading()
    } else if (on && pausedByOff && state === "paused") {
      await activeSpeech().resume()
    }
    if (on) pausedByOff = false
  }

  // ---- 🗣 The voices

  let voices: EngineVoice[] | undefined
  let tab = "es"
  let gender: Gender = "Female"
  let page = 0
  let sampling = ""
  let sampleRun = 0

  /** The neural voices edge-tts offers in the tabs' languages. */
  const loadVoices = async (): Promise<EngineVoice[]> => {
    const result = await run([shell.engine.python, "-m", "edge_tts", "--list-voices"])
    const found = result.code === 0 ? parseVoices(result.stdout) : []
    // Not listed is not none: said, so the empty menu is not taken for a language without voices.
    if (result.code !== 0) shell.say("no pude listar las voces: revisá la conexión o instalá desde ⚙", "warning")
    voices = found.length > 0 || voices === undefined ? found : voices
    shell.redraw()
    return found
  }

  /**
   * A voice's ▶: it says its sample with that voice, as a narration sounds, so ⏸ in the bar pauses it and
   * another narration ends it; no popup opens, nothing is kept in the history, and the voice narrating stays.
   */
  const sampleVoice = (voice: EngineVoice): Promise<void> => answers.hold(async () => {
    // Its ⏸, pressed while the sample is made or sounds, ends it.
    if (sampling === voice.value) {
      sampleRun += 1
      sampling = ""
      shell.redraw()
      await narration.stop()
      return
    }
    answers.taken()
    const mine = ++sampleRun
    // A narration still being written drops its text: the sample took its place.
    narrating += 1
    sampling = voice.value
    shell.redraw()
    try {
      await stopClips()
      // Kept for good once made: the next ▶ of this voice says it at once, with nothing to make.
      const keepIn = voicesDir(process.platform, homedir(), process.env.LOCALAPPDATA)
      await narration.narrate({ text: voiceSample(voice), voice: voice.value, isKept: false, keepIn })
    } finally {
      if (mine === sampleRun) {
        sampling = ""
        shell.redraw()
      }
    }
  })

  const pickVoice = (voice: EngineVoice): void => {
    shell.update((draft) => {
      draft.picks[voice.lang] = voice.value
      draft.picks.active = voice.lang
    })
    shell.say(`el narrador ahora habla en ${languageName(voice.lang)}, con ${voice.name} · ${voice.country}`)
    shell.closeMenu()
  }

  const voicesSpec = voiceMenu(() => ({
    voices,
    picks: settings().picks,
    tab,
    gender,
    page,
    sampling,
    on: {
      tab: (code) => void ((tab = code), (page = 0)),
      gender: (kind) => void ((gender = kind), (page = 0)),
      page: (to) => void (page = to),
      sample: (voice) => void sampleVoice(voice),
      pick: pickVoice,
    },
  }))

  const openVoices = (): void => {
    const active = settings().picks.active || "es"
    const genderOf = (list: readonly EngineVoice[]): void => {
      const current = list.find((voice) => voice.value === settings().picks[active])
      if (current) gender = current.gender
    }
    tab = active
    page = 0
    genderOf(voices ?? [])
    if (!voices || voices.length === 0) aside(loadVoices().then(genderOf).then(shell.redraw), failed)
    shell.openMenu(voicesSpec)
  }

  // ---- 📎 The narrations kept

  const refreshClips = async (): Promise<void> => {
    const folder = audioDir()
    clips = withStarted(await listClips(folder), startedClips, folder)
    shell.redraw()
  }

  // What the clipboard held when the history was cleared: it is not read again, only a text copied after.
  let clearedClipboard: string | undefined
  const freshClipboard = (text: string): string => {
    if (clearedClipboard !== undefined && text === clearedClipboard) return ""
    clearedClipboard = undefined
    return text
  }

  /** Ends a 📎 row's narration while it is read, made or sounds: nothing more of it is made or played. */
  const endReading = (): Promise<void> => answers.hold(async () => {
    readRun += 1
    readingRow = ""
    isRowRead = false
    narrating += 1
    await clipPlayer.stop()
    await narration.stop()
    onSpeech("idle")
  })

  /** A row of 📎 that reads: the clipboard as it is now, whole or told short; with nothing to read, it says so. */
  const readRow = (row: ReadRow): Promise<void> => answers.hold(async () => {
    // Its ⏸, pressed while its narration is being made or sounds, ends it.
    if (source === row && state !== "idle") return endReading()
    // ⏸ in yellow at once, from the press: the text is being read and its audio made, which takes a while.
    const mine = ++readRun
    // A narration still being written drops its text: the row pressed took its place.
    narrating += 1
    readingRow = row
    await clipPlayer.stop()
    await narration.stop()
    source = row
    onSpeech("thinking")
    const text = plain(freshClipboard(await readClipboard().catch(() => "")))
    // Ended while the clipboard was read (its ⏸, or another row or narration since): nothing is made.
    if (mine !== readRun) return
    if (!text.trim()) {
      readingRow = ""
      onSpeech("idle")
      return shell.say("copiá un texto primero")
    }
    reply = text
    isRowRead = true
    // Made first, whole, then played in the viewer's popup with its bar and speeds, as an answer is.
    aside(
      narrate(text, true, row === "summary" ? "summary" : "whole").then(() => {
        if (mine === readRun) readingRow = ""
        return refreshClips()
      }),
      failed,
    )
  })

  /** A narration's row: the one playing pauses or goes on; another starts. */
  const pressClip = (clip: HistoryClip): Promise<void> => answers.hold(async () => {
    if (source === clip.path && state === "thinking") return endReading()
    if (source === clip.path && state === "playing") return activeSpeech().pause()
    if (source === clip.path && state === "paused") return activeSpeech().resume()
    // A narration still being written drops its text: the row pressed took its place.
    narrating += 1
    if (await playInViewer(clip.path, clip.path)) return
    await narration.stop()
    await stopClips()
    source = clip.path
    await clipPlayer.play(clip)
  })

  /** The row that reads the commits: the working folder's last ones take the menu's place. */
  const openCommits = async (): Promise<void> => {
    commitsOpen = true
    commits = undefined
    shell.redraw()
    const list = await readCommits(shell.cwd()).catch((): CommitList => ({ kind: "failed" }))
    if (!commitsOpen) return
    commits = list
    shell.redraw()
  }

  /** A commit's ▶: its whole message is read, translated to the narrator's language when it is in another. */
  const pressCommit = async (commit: Commit): Promise<void> => {
    const key = commitKey(commit)
    if (source === key && state === "playing") return activeSpeech().pause()
    if (source === key && state === "paused") return activeSpeech().resume()
    if (source === key && state !== "idle") return endReading()
    return readCommit(commit)
  }

  /** An arrow of a commit's popup: the commit after or before it in the list shown; none to go to closes the popup that waits. */
  const stepCommitPopup = (from: Commit, by: 1 | -1, waiting: ChildProcess): void => {
    takeStep(commits, from, by, waiting, { read: (next, popup) => void readCommit(next, popup), end: endProcess })
  }

  /**
   * Reads a commit; `waiting` is the popup of the commit before, kept up until this one's takes its place. The
   * popup that waits is watched: closed by the person before the next is up, the reading is cancelled; a reading
   * that fails or comes to no popup closes it.
   */
  const commitAudios = new CommitAudios()
  const readCommit = (commit: Commit, waiting?: ChildProcess): Promise<void> => answers.hold(async () => {
    const key = commitKey(commit)
    const mine = ++readRun
    // A narration still being written drops its text: the commit took its place.
    narrating += 1
    readingRow = key
    const view: CommitView = { commit, waiting }
    await readRelayed({
      waiting: waiting && waitingFrom(waiting, () => endProcess(waiting)),
      isCurrent: () => mine === readRun,
      cancel: (wasOpened) => {
        void endReading()
        // The next popup was started: nothing opens, so it goes too.
        if (wasOpened) viewers.close("sound")
      },
      fail: (message) => {
        if (mine === readRun) {
          readingRow = ""
          onSpeech("idle")
        }
        failed(message)
      },
      work: async (relay) => {
        view.relay = relay
        await clipPlayer.stop()
        await narration.stop()
        source = key
        onSpeech("thinking")
        const text = commitMessage(commit)
        // One read in this session, in this language, plays its kept audio again: nothing is made.
        await readCommitKept(commitAudios, commit, commitReading(settings()).lang, {
          begin: () => void (reply = text),
          exists: existsSync,
          play: async (file) => {
            if (await playInViewer(file, key, view)) return true
            // No popup here: the player plays it.
            source = key
            await clipPlayer.play({ path: file, name: basename(file, ".mp3") })
            return true
          },
          make: async (_commit, lang) => {
            isRowRead = true
            await narrate(text, true, "commit", view)
            return kept.answer === text && kept.lang === lang && kept.file ? kept.file : undefined
          },
        })
        if (mine === readRun) readingRow = ""
        await refreshClips()
      },
    })
  })

  const clearClips = (): Promise<void> => answers.hold(async () => {
    await activeSpeech().stop()
    const folder = audioDir()
    const names = await readdir(folder).catch(() => [] as string[])
    await Promise.all(names.filter((name) => /\.(mp3|txt)$/i.test(name)).map((name) => rm(join(folder, name), { force: true })))
    startedClips.clear()
    clearedClipboard = await readClipboard().catch(() => undefined)
    // The answer kept for the play button has no file any more.
    kept = { ...kept, file: "" }
    await refreshClips()
  })

  const historySpec = historyMenu(() => ({
    clips,
    source,
    speech: state,
    commitsOpen,
    commits,
    on: {
      read: (row) => void readRow(row),
      press: (clip) => void pressClip(clip),
      openCommits: () => void openCommits(),
      closeCommits: () => {
        commitsOpen = false
        shell.redraw()
      },
      pressCommit: (commit) => void pressCommit(commit),
      clear: () => void clearClips(),
    },
  }))

  return {
    state: () => state,
    heard(text) {
      reply = text
      isUnread = true
    },
    settled() {
      if (!isUnread) return
      isUnread = false
      const text = plain(reply).trim()
      if (settings().narrator && text) answers.add({ text, isLate: shell.isAway() })
    },
    async silence() {
      answers.clear()
      if (state !== "idle") await endReading()
    },
    togglePlay,
    toggleNarrator,
    async quiet() {
      if (state === "playing") await activeSpeech().pause()
    },
    openVoices,
    async openHistory() {
      commitsOpen = false
      shell.openMenu(historySpec)
      await refreshClips()
    },
    async stop() {
      answers.clear()
      readRun += 1
      narrating += 1
      readingRow = ""
      await narration.stop().catch(() => {})
      await clipPlayer.stop().catch(() => {})
    },
  }
}
