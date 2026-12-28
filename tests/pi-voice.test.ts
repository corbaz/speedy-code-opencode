import { afterAll, describe, expect, test } from "bun:test"
import { EventEmitter } from "node:events"
import { existsSync } from "node:fs"
import { access, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { SpeechState } from "../src/footer"
import { projectKey } from "../src/history"
import { DEFAULT_SETTINGS } from "../src/settings"
import type { MenuSpec } from "../pi/menu"
import type { Shell } from "../pi/shell"
import { DATA_ROOT } from "../pi/store"
import { createViewers, type Viewers } from "../pi/viewer"
import { createVoice } from "../pi/voice"

const root = await mkdtemp(join(tmpdir(), "speedy-pi-voice-"))
afterAll(() => rm(root, { recursive: true, force: true }))

// The voice's engine, in place of speak.py: it writes the audio it was asked to make.
await mkdir(join(root, "engine"))
await writeFile(
  join(root, "engine", "speak.py"),
  `const { mkdirSync, writeFileSync } = require("node:fs"); const { dirname } = require("node:path")
const file = process.env.NARRATOR_SAVE_AS; mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, process.env.NARRATOR_TEXT)
// With no popup it sounds here, once its control file says so, until the test says it is over.
if (process.env.NARRATOR_ONLY_MAKE !== "1") {
  const { existsSync, readFileSync } = require("node:fs"); const end = Date.now() + 15000; console.log("voice prueba")
  const look = () => (existsSync(file + ".over") && readFileSync(process.env.NARRATOR_CONTROL, "utf8") === "play") || Date.now() > end || setTimeout(look, 20); look()
}`,
)

// The model that translates or sums up, in place of polish.py: it answers once `sums` is there, and leaves `summed` as it ends.
const sums = join(root, "sums")
const summed = join(root, "summed")
await writeFile(
  join(root, "engine", "polish.py"),
  `const { existsSync, writeFileSync } = require("node:fs"); const end = Date.now() + 15000
const look = () => existsSync(${JSON.stringify(sums)}) || Date.now() > end ? console.log(JSON.stringify({ text: "Resumida la respuesta larga." })) : setTimeout(look, 20)
process.on("exit", () => writeFileSync(${JSON.stringify(summed)}, "")); look()`,
)

const until = async (is: () => boolean | Promise<boolean>) => {
  for (let tries = 0; tries < 400 && !(await is()); tries += 1) await new Promise((resolve) => setTimeout(resolve, 10))
}
const exists = (path: string) => access(path).then(() => true, () => false)
const settle = () => new Promise((resolve) => setTimeout(resolve, 60))

/** The voice of a session in `folder`, its popup played by the test: `played` is each audio it opened with. */
function session(folder: string, hasPopup = true) {
  const played: string[] = []
  /** Whether the person is elsewhere, and whether the audio opened last was told to wait for them, paused. */
  const person = { isAway: false, waits: false }
  const popup = { state: "idle" as SpeechState, ended: false }
  let hear = (_state: SpeechState): void => {}
  const say = (state: SpeechState, ended = false) => {
    popup.state = state
    popup.ended = ended
    hear(state)
  }
  let menu: MenuSpec | undefined
  const settings = structuredClone(DEFAULT_SETTINGS)
  settings.narrator = true
  const shell = {
    cwd: () => folder,
    engine: { platform: "linux", root, python: process.execPath },
    settings: () => settings,
    update: (change: (draft: typeof settings) => void) => change(settings),
    say: () => {},
    redraw: () => {},
    isAway: () => person.isAway,
    openMenu: (spec: MenuSpec) => void (menu = spec),
  } as unknown as Shell
  const viewers = {
    popup: {
      get state() { return popup.state },
      get hasEnded() { return popup.ended },
      pause: async () => say("paused"),
      resume: async () => say("playing"),
      stop: async () => void (popup.state !== "idle" && say("idle")),
    },
    hasPopup: async () => hasPopup,
    play: async (path: string, options: { coming?: { isLate: boolean } } = {}) => {
      played.push(path)
      person.waits = options.coming?.isLate === true
      say(person.waits ? "paused" : "playing")
      return true
    },
    close: () => {},
    isSoundOpen: false,
    onSound: () => {},
  } as unknown as Viewers
  const voice = createVoice(shell, viewers, { set: (listener) => void (hear = listener) })
  const answer = (text: string) => {
    voice.heard(text)
    voice.settled()
  }
  const rows = () => (menu?.build(120) ?? []).map((row) => row.spans.map((span) => span.text).join(""))
  /** Presses the row of 📎 that has `text`. */
  const press = (text: string) => (menu?.build(120) ?? []).find((row) => row.spans.some((span) => span.text.includes(text)))?.action?.()
  return { voice, answer, played, person, say, rows, press, settings }
}

const first = (path: string | undefined) => path?.split(/[\\/]/).pop()?.split("-")[0]

describe("the narrator of a session in Pi", () => {
  test("an answer that ends while another sounds is read once that one is over, or its popup closed", async () => {
    const { voice, answer, played, say } = session(join(root, "uno"))
    answer("Primera respuesta que se lee en voz alta por la voz.")
    answer("Segunda respuesta que se lee cuando la de antes termina.")
    await until(() => played.length > 0)
    answer("Tercera respuesta que se lee la última de las tres.")
    await settle()
    expect(played.map(first)).toEqual(["Primera"])
    // Paused it is still being listened to; its sound over, the next one takes its place.
    say("paused")
    await settle()
    expect(played.length).toBe(1)
    say("paused", true)
    await until(() => played.length > 1)
    expect(played.map(first)).toEqual(["Primera", "Segunda"])
    say("idle")
    await until(() => played.length > 2)
    expect(played.map(first)).toEqual(["Primera", "Segunda", "Tercera"])
    await voice.stop()
  })

  test("answers that end while the person is elsewhere wait for them, paused, until one is played", async () => {
    const { voice, answer, played, person, say } = session(join(root, "lejos"))
    person.isAway = true
    answer("Primera respuesta que se lee en voz alta por la voz.")
    answer("Segunda respuesta que se lee cuando la de antes termina.")
    answer("Tercera respuesta que se lee la última de las tres.")
    await until(() => played.length > 0)
    expect([played.map(first), person.waits]).toEqual([["Primera"], true])
    // Back in the terminal, its popup closed without a press: the next one is there, paused too.
    person.isAway = false
    say("idle")
    await until(() => played.length > 1)
    expect([played.map(first), person.waits]).toEqual([["Primera", "Segunda"], true])
    // Played, the person is listening: the one after it sounds by itself.
    say("playing")
    say("paused", true)
    await until(() => played.length > 2)
    expect([played.map(first), person.waits]).toEqual([["Primera", "Segunda", "Tercera"], false])
    await voice.stop()
  })

  test("an answer that ends with the person here takes the place of one that waits unplayed; its audio ready with them gone, it waits too", async () => {
    const { voice, answer, played, person } = session(join(root, "cerca"))
    person.isAway = true
    answer("Primera respuesta que se lee en voz alta por la voz.")
    await until(() => played.length > 0)
    person.isAway = false
    answer("Segunda respuesta que se lee cuando la de antes termina.")
    await until(() => played.length > 1)
    expect([played.map(first), person.waits]).toEqual([["Primera", "Segunda"], false])
    await voice.silence()
    answer("Tercera respuesta que se lee la última de las tres.")
    person.isAway = true
    await until(() => played.length > 2)
    expect([played.map(first), person.waits]).toEqual([["Primera", "Segunda", "Tercera"], true])
    await voice.stop()
  })

  test("an audio of the history played in place of a late answer nobody played: the late one after it still comes paused", async () => {
    const { voice, answer, played, person, say, press } = session(join(root, "historial"))
    answer("Vieja respuesta que ya se leyó y quedó guardada.")
    await until(() => played.length > 0)
    say("idle")
    person.isAway = true
    answer("Primera respuesta que se lee en voz alta por la voz.")
    answer("Segunda respuesta que se lee cuando la de antes termina.")
    await until(() => played.length > 1)
    person.isAway = false
    await voice.openHistory()
    press("Vieja")
    await until(() => played.length > 2)
    expect([played.map(first), person.waits]).toEqual([["Vieja", "Primera", "Vieja"], false])
    say("paused", true)
    await until(() => played.length > 3)
    expect([played.map(first), person.waits]).toEqual([["Vieja", "Primera", "Vieja", "Segunda"], true])
    await voice.stop()
  })

  test("with no popup, an answer that ends with the person here takes the place of a late one that waits, paused", async () => {
    const folder = join(root, "sin-popup")
    const { voice, answer, person, rows } = session(folder, false)
    const audios = join(DATA_ROOT, "audio", projectKey(folder))
    const made = async () => (await readdir(audios).catch(() => [])).filter((name) => !name.endsWith(".over")).sort().map(first)
    const say = (state: SpeechState) => until(() => voice.state() === state)
    try {
      person.isAway = true
      answer("Primera respuesta que se lee en voz alta por la voz.")
      answer("Segunda respuesta que se lee cuando la de antes termina.")
      await say("paused")
      expect([voice.state(), await made()]).toEqual(["paused", ["Primera"]])
      person.isAway = false
      answer("Tercera respuesta que se lee la última de las tres.")
      await until(async () => (await made()).length > 1)
      await say("playing")
      expect([voice.state(), await made()]).toEqual(["playing", ["Primera", "Tercera"]])
      // Over, the late one after it is there, paused as it was; played and over, nothing is left.
      const over = async (name: string) => writeFile(join(audios, `${(await readdir(audios)).find((one) => one.startsWith(name))}.over`), "")
      await over("Tercera")
      await until(async () => (await made()).length > 2)
      await say("paused")
      expect([voice.state(), await made()]).toEqual(["paused", ["Primera", "Segunda", "Tercera"]])
      await over("Segunda")
      await voice.togglePlay()
      await say("idle")
      expect(voice.state()).toBe("idle")
    } finally {
      await voice.stop()
      await rm(audios, { recursive: true, force: true })
    }
  })

  test("the narrator switched off, and the session's end, forget the answers waiting", async () => {
    const { voice, answer, played, say, settings } = session(join(root, "dos"))
    answer("Primera respuesta que se lee en voz alta por la voz.")
    answer("Segunda respuesta que se lee cuando la de antes termina.")
    await until(() => played.length > 0)
    await voice.toggleNarrator()
    expect(settings.narrator).toBe(false)
    say("idle")
    await settle()
    await voice.toggleNarrator()
    answer("Tercera respuesta que se lee la última de las tres.")
    answer("Cuarta respuesta que no llega a leerse nunca.")
    await until(() => played.length > 1)
    expect(played.map(first)).toEqual(["Primera", "Tercera"])
    await voice.silence()
    say("idle")
    await settle()
    expect(played.length).toBe(2)
    await voice.stop()
  })

  test("a narration still being written by the model never cuts the row pressed meanwhile", async () => {
    const folder = join(root, "cuatro")
    const { voice, answer, played, say, press } = session(folder)
    answer("Primera respuesta que se lee en voz alta por la voz.")
    await until(() => played.length > 0)
    say("idle")
    await voice.openHistory()
    await rm(sums, { force: true })
    await rm(summed, { force: true })
    // Long, it is told short by the model; a row of 📎 is pressed before it answers.
    answer("Una respuesta larga que el modelo resume antes de que se lea en voz alta. ".repeat(60))
    await until(() => voice.state() === "thinking")
    press("Primera")
    await until(() => played.length > 1)
    await writeFile(sums, "")
    await until(() => exists(summed))
    expect(await exists(summed)).toBe(true)
    // Its text came, late: time enough for the audio of it to be made and opened, were it read.
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(played.map(first)).toEqual(["Primera", "Primera"])
    await voice.stop()
  })

  test("a commit read again plays its kept audio, and a narration still being written by the model never cuts it", async () => {
    const folder = join(root, "cinco")
    await mkdir(folder)
    const git = (...args: string[]) => Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: folder })
    git("init", "-q")
    git("commit", "-q", "--allow-empty", "-m", "Un cambio que se lee en voz alta")
    const { voice, answer, played, say, press, rows } = session(folder)
    await writeFile(sums, "")
    await voice.openHistory()
    press("leer los últimos commits")
    await until(() => rows().some((row) => row.includes("Un cambio")))
    press("Un cambio")
    await until(() => played.length > 0)
    say("idle")
    await settle()
    await rm(sums)
    await rm(summed, { force: true })
    answer("Una respuesta larga que el modelo resume antes de que se lea en voz alta. ".repeat(60))
    await until(() => voice.state() === "thinking")
    press("Un cambio")
    await until(() => played.length > 1)
    await writeFile(sums, "")
    await until(() => exists(summed))
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(played.length).toBe(2)
    expect(played[1]).toBe(played[0]!)
    await voice.stop()
  })

  test("a sound or a video opened takes the voice: the answers wait for its end, or its popup's, and none closes it", async () => {
    const folder = join(root, "tres")
    await mkdir(folder)
    const media = join(folder, "video.mp4")
    await writeFile(media, "")
    const popups: Array<{ name: string; say: (line: string) => void; end: () => void; isEnded: () => boolean }> = []
    const start = ((_command: string, _args: string[], options: { env: Record<string, string> }) => {
      let isEnded = false
      const child = Object.assign(new EventEmitter(), { stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), kill: () => (end(), true) })
      const end = (): void => {
        if (isEnded) return
        isEnded = true
        child.emit("exit", 0)
      }
      popups.push({ name: first(options.env.SPEEDY_FILE ?? options.env.SPEEDY_IMAGE) ?? "", say: (line) => void child.stdout.emit("data", `${line}\n`), end, isEnded: () => isEnded })
      return child
    }) as never
    const settings = structuredClone(DEFAULT_SETTINGS)
    settings.narrator = true
    const shell = {
      cwd: () => folder,
      branch: () => "",
      engine: { platform: "win32", root, python: process.execPath },
      settings: () => settings,
      update: () => {},
      say: () => {},
      redraw: () => {},
      isAway: () => false,
      seen: () => {},
      openMenu: () => {},
    } as unknown as Shell
    // The popups are Windows'; the engine that makes the audios is the stand-in above.
    const viewers = createViewers(shell, (state) => hear(state), { start, controlRoot: folder })
    let hear = (_state: SpeechState): void => {}
    const voice = createVoice({ ...shell, engine: { platform: "linux", root, python: process.execPath } } as unknown as Shell, viewers, { set: (listener) => void (hear = listener) })
    const answer = (text: string): void => {
      voice.heard(text)
      voice.settled()
    }
    const seen = () => popups.map((one) => `${one.name}${one.isEnded() ? " (closed)" : ""}`)
    answer("Primera respuesta que se lee en voz alta por la voz.")
    await until(() => popups.length > 0)
    answer("Segunda respuesta que se lee cuando la de antes termina.")
    viewers.view(media, "view_file.ps1", "no")
    await settle()
    expect([seen(), viewers.isSoundOpen]).toEqual([["Primera (closed)", "video.mp4"], true])
    // Its end lets the next one be read, in its place; played again before, it would go on being listened to.
    popups[1]?.say("media ended")
    await until(() => popups.length > 2)
    expect(seen()).toEqual(["Primera (closed)", "video.mp4 (closed)", "Segunda"])
    // Closed by the person, the ones waiting go on too.
    viewers.view(media, "view_file.ps1", "no")
    answer("Tercera respuesta que se lee la última de las tres.")
    await settle()
    expect(popups.length).toBe(4)
    popups[3]?.end()
    await until(() => popups.length > 4)
    expect(seen().slice(3)).toEqual(["video.mp4 (closed)", "Tercera"])
    await voice.stop()
    viewers.closeAll()
  })

  test("the audios are kept by project: 📎 lists the ones of the session's folder alone", async () => {
    const [one, two] = [join(root, "Mi App"), join(root, "otra")]
    await mkdir(join(one, ".git"), { recursive: true })
    await mkdir(join(one, "src"))
    const here = session(join(one, "src"))
    here.answer("Hecho aquí, en este repositorio, lo que se pidió.")
    await until(() => here.played.length > 0)
    const folder = join(DATA_ROOT, "audio", projectKey(one))
    expect(here.played[0]?.startsWith(folder)).toBe(true)
    expect((await readdir(folder)).length).toBe(1)
    await here.voice.openHistory()
    expect(here.rows().some((row) => row.includes("Hecho-aquí"))).toBe(true)
    const there = session(two)
    await there.voice.openHistory()
    expect(there.rows().some((row) => row.includes("Hecho-aquí"))).toBe(false)
    expect(there.rows().some((row) => row.includes("Todavía no hay audios de este proyecto."))).toBe(true)
    expect(existsSync(here.played[0] ?? "")).toBe(true)
    await Promise.all([here.voice.stop(), there.voice.stop()])
  })
})
