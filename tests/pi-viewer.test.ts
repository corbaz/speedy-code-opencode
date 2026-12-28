import { describe, expect, test } from "bun:test"
import { EventEmitter } from "node:events"
import { readFileSync } from "node:fs"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { DEFAULT_SETTINGS } from "../src/settings"
import type { Shell } from "../pi/shell"
import { createLines } from "../src/lines"
import { createViewers } from "../pi/viewer"

/** A process as the popups hold one: what it says, and how it ends. */
const process_ = () => Object.assign(new EventEmitter(), { stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), kill: () => true, pid: 0 })

async function sound(work: (at: { path: string; child: ReturnType<typeof process_>; states: string[]; said: string[]; seen: unknown[]; viewers: ReturnType<typeof createViewers> }) => Promise<void>) {
  const folder = await mkdtemp(join(tmpdir(), "speedy-pi-viewer-"))
  const kept = { app: process.env.SPEEDY_APP, place: process.env.SPEEDY_PLACE, branch: process.env.SPEEDY_BRANCH }
  try {
    const path = join(folder, "answer.mp3")
    await writeFile(path, "")
    const states: string[] = []
    const said: string[] = []
    const seen: unknown[] = []
    const child = process_()
    const shell = {
      engine: { platform: "win32", root: folder, python: "python" },
      settings: () => DEFAULT_SETTINGS,
      cwd: () => folder,
      branch: () => "",
      say: (message: string) => said.push(message),
      seen: (popup: object, isOut?: boolean) => seen.push([popup === child, isOut]),
    } as unknown as Shell
    const viewers = createViewers(shell, (state) => states.push(state), { start: () => child as never, controlRoot: folder })
    await work({ path, child, states, said, seen, viewers })
  } finally {
    for (const [name, value] of [["SPEEDY_APP", kept.app], ["SPEEDY_PLACE", kept.place], ["SPEEDY_BRANCH", kept.branch]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    await rm(folder, { recursive: true, force: true })
  }
}

describe("the popup a narration plays in", () => {
  test("one that never starts leaves the bar's sound idle, and says so once", async () => {
    await sound(async ({ path, child, states, said, viewers }) => {
      expect(await viewers.play(path)).toBe(true)
      expect(viewers.popup.state).toBe("playing")
      // No exit follows a process that was never started.
      child.emit("error", new Error("spawn ENOENT"))
      expect(viewers.popup.state).toBe("idle")
      expect(states).toEqual(["playing", "idle"])
      expect(said).toEqual(["no pude abrir el audio"])
    })
  })

  test("one that plays and is closed ends the sound, with nothing said", async () => {
    await sound(async ({ path, child, states, said, viewers }) => {
      expect(await viewers.play(path)).toBe(true)
      child.stdout.emit("data", "shown\n")
      child.emit("exit", 0)
      expect(states).toEqual(["playing", "idle"])
      expect(said).toEqual([])
    })
  })

  test("what the popup says is read by lines: one cut between two pieces is still heard", async () => {
    await sound(async ({ path, child, states, viewers }) => {
      expect(await viewers.play(path)).toBe(true)
      child.stdout.emit("data", "sho")
      child.stdout.emit("data", "wn\r\nmedia pa")
      expect(states).toEqual(["playing"])
      child.stdout.emit("data", "used\n")
      expect(states).toEqual(["playing", "paused"])
      child.stdout.emit("data", "media playing\nmedia paused\n")
      expect(states).toEqual(["playing", "paused", "playing", "paused"])
      child.emit("exit", 0)
    })
  })

  test("a sound that came to its end is told from one paused, until it plays again or its popup closes", async () => {
    await sound(async ({ path, child, viewers }) => {
      expect(await viewers.play(path)).toBe(true)
      const says = (text: string) => (child.stdout.emit("data", text), [viewers.popup.state, viewers.popup.hasEnded])
      expect(says("shown\nmedia paused\n")).toEqual(["paused", false])
      expect(says("media playing\nmedia ended\n")).toEqual(["paused", true])
      expect(says("media playing\n")).toEqual(["playing", false])
      expect(says("media ended\n")).toEqual(["paused", true])
      child.emit("exit", 0)
      expect([viewers.popup.state, viewers.popup.hasEnded]).toEqual(["idle", false])
    })
  })

  test("one hidden as the person went elsewhere is paused, and sounds again as they are back", async () => {
    await sound(async ({ path, child, states, viewers }) => {
      expect(await viewers.play(path)).toBe(true)
      child.stdout.emit("data", "shown\nmedia paused\nmedia back\n")
      expect(states).toEqual(["playing", "paused", "playing"])
      child.emit("exit", 0)
    })
  })

  test("an answer that came late, by what its popup sees, waits paused; where the person is, is told while the popup is up", async () => {
    await sound(async ({ path, child, states, seen, viewers }) => {
      let missed = 0
      expect(await viewers.play(path, { coming: { isLate: false }, onMissed: () => void (missed += 1) })).toBe(true)
      child.stdout.emit("data", "media late\nshown\nterminal away\n")
      expect([states, missed, seen]).toEqual([["playing", "paused"], 1, [[true, true], [true, true]]])
      child.stdout.emit("data", "terminal here\nmedia playing\n")
      expect([states, seen]).toEqual([["playing", "paused", "playing"], [[true, true], [true, true], [true, false]]])
      child.emit("exit", 0)
      expect(seen.at(-1)).toEqual([true, undefined])
    })
  })

  test("lines come whole, each once, whatever the pieces", () => {
    const got: string[] = []
    const lines = createLines((line) => got.push(line))
    lines.push("uno\ndo")
    lines.push("s\r\n\ntres")
    expect(got).toEqual(["uno", "dos", ""])
    lines.push("\ncuatro")
    expect(got).toEqual(["uno", "dos", "", "tres"])
    // What was said last, with no line end, is given when the process ends, once.
    lines.end()
    lines.end()
    expect(got).toEqual(["uno", "dos", "", "tres", "cuatro"])
  })
})

describe("a commit's popup (S8)", () => {
  /** Popups started as the test asks: each one's process and the environment it was given. */
  async function popups(work: (at: { path: string; started: Array<{ child: ReturnType<typeof process_>; env: Record<string, string | undefined> }>; viewers: ReturnType<typeof createViewers>; fail: { next: boolean } }) => Promise<void>) {
    const folder = await mkdtemp(join(tmpdir(), "speedy-pi-commit-popup-"))
    const kept = { app: process.env.SPEEDY_APP, place: process.env.SPEEDY_PLACE, branch: process.env.SPEEDY_BRANCH }
    try {
      const path = join(folder, "commit.mp3")
      await writeFile(path, "")
      const started: Array<{ child: ReturnType<typeof process_>; env: Record<string, string | undefined> }> = []
      const shell = {
        engine: { platform: "win32", root: folder, python: "python" },
        settings: () => DEFAULT_SETTINGS,
        cwd: () => folder,
        branch: () => "",
        say: () => {},
        seen: () => {},
      } as unknown as Shell
      const fail = { next: false }
      const start = ((_command: string, _args: string[], options: { env: Record<string, string | undefined> }) => {
        if (fail.next) throw new Error("spawn failed")
        const child = process_()
        started.push({ child, env: options.env })
        return child
      }) as never
      await work({ path, started, fail, viewers: createViewers(shell, () => {}, { start, controlRoot: folder }) })
    } finally {
      for (const [name, value] of [["SPEEDY_APP", kept.app], ["SPEEDY_PLACE", kept.place], ["SPEEDY_BRANCH", kept.branch]] as const) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
      await rm(folder, { recursive: true, force: true })
    }
  }

  test("an answer's popup is told it comes by itself, and a late one is told to wait from the start; one pressed is neither", async () => {
    await popups(async ({ path, started, viewers }) => {
      const asked = () => readFileSync(started[started.length - 1]?.env.SPEEDY_CONTROL as string, "utf8")
      await viewers.play(path, { coming: { isLate: true } })
      expect([started[0]?.env.SPEEDY_CAME, asked(), viewers.popup.state]).toEqual(["1", "pause", "paused"])
      await viewers.play(path, { coming: { isLate: false } })
      expect([started[1]?.env.SPEEDY_CAME, asked(), viewers.popup.state]).toEqual(["1", "play", "playing"])
      await viewers.play(path)
      expect([started[2]?.env.SPEEDY_CAME, asked(), viewers.popup.state]).toEqual([undefined, "play", "playing"])
    })
  })

  test("is given its title and the arrows of its own list; an arrow is heard once, with the popup that asked", async () => {
    await popups(async ({ path, started, viewers }) => {
      const steps: Array<[number, unknown]> = []
      expect(await viewers.play(path, { commit: { title: "abc1234  fix: ñandú", onStep: (by, waiting) => void steps.push([by, waiting]) } })).toBe(true)
      const first = started[0]!
      expect(first.env.SPEEDY_TITLE).toBe(Buffer.from("abc1234  fix: ñandú", "utf8").toString("base64"))
      expect(first.env.SPEEDY_STEPS).toBe("1")
      expect(first.env).not.toHaveProperty("SPEEDY_SIBLINGS")
      first.child.stdout.emit("data", "step -1\nstep 1\n")
      expect(steps).toEqual([[-1, first.child]])
      first.child.emit("exit", 0)
    })
  })

  test("the popup of the next commit takes the waiting one's place: the waiting one closes once the new one is up", async () => {
    await popups(async ({ path, started, viewers }) => {
      const options = { commit: { title: "a  one", onStep: () => {} } }
      await viewers.play(path, options)
      const waiting = started[0]!.child
      let isKilled = false
      // No process id: the popup is ended through its own kill, not through the system's.
      ;(waiting as { pid?: number }).pid = undefined
      waiting.kill = () => ((isKilled = true), true)
      await viewers.play(path, { commit: { title: "b  two", onStep: () => {} }, replacing: waiting as never })
      expect(started).toHaveLength(2)
      expect(isKilled).toBe(false)
      started[1]!.child.stdout.emit("data", "shown\n")
      expect(isKilled).toBe(true)
      started[1]!.child.emit("exit", 0)
    })
  })

  test("a next popup that errors, ends before it is shown, or cannot be started closes the one that waited, and says it never was", async () => {
    await popups(async ({ path, started, viewers, fail }) => {
      const waiting = (): { child: ReturnType<typeof process_>; isKilled: () => boolean } => {
        const child = process_()
        let killed = false
        ;(child as { pid?: number }).pid = undefined
        child.kill = () => ((killed = true), true)
        return { child, isKilled: () => killed }
      }
      const shownTold: boolean[] = []
      const options = (one: ReturnType<typeof waiting>) => ({ commit: { title: "b  two", onStep: () => {} }, replacing: one.child as never, onShown: (isShown: boolean) => void shownTold.push(isShown) })
      // It errors (the process cannot run).
      const first = waiting()
      await viewers.play(path, options(first))
      started.at(-1)!.child.emit("error", new Error("spawn ENOENT"))
      expect(first.isKilled()).toBe(true)
      // It ends before it said `shown`.
      const second = waiting()
      await viewers.play(path, options(second))
      started.at(-1)!.child.emit("exit", 1)
      expect(second.isKilled()).toBe(true)
      // It cannot be started at all.
      const third = waiting()
      fail.next = true
      await viewers.play(path, options(third))
      expect(third.isKilled()).toBe(true)
      expect(shownTold).toEqual([false, false, false])
    })
  })

  test("the popup that is shown says so to its opener: the relay depends on it", async () => {
    await popups(async ({ path, started, viewers }) => {
      const told: boolean[] = []
      await viewers.play(path, { commit: { title: "a  one", onStep: () => {} }, onShown: (isShown) => void told.push(isShown) })
      started[0]!.child.stdout.emit("data", "shown\n")
      expect(told).toEqual([true])
      started[0]!.child.emit("exit", 0)
      expect(told).toEqual([true])
    })
  })

  test("a popup that is not a commit's hears no step, has no title, and the explorer's arrows keep SPEEDY_SIBLINGS", async () => {
    await popups(async ({ path, started, viewers }) => {
      const seen: string[] = []
      viewers.view(path, "view_file.ps1", "no pude abrir el archivo", { onViewing: (shown) => void seen.push(shown) })
      const env = started[0]!.env
      expect(env.SPEEDY_SIBLINGS).toBe("1")
      expect(env).not.toHaveProperty("SPEEDY_TITLE")
      expect(env).not.toHaveProperty("SPEEDY_STEPS")
      started[0]!.child.stdout.emit("data", `step 1\nviewing ${Buffer.from("C:/fotos/b.png", "utf8").toString("base64")}\n`)
      expect(seen).toEqual(["C:/fotos/b.png"])
      started[0]!.child.emit("exit", 0)
    })
  })
})
