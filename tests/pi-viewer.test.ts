import { describe, expect, test } from "bun:test"
import { EventEmitter } from "node:events"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { DEFAULT_SETTINGS } from "../src/settings"
import type { Shell } from "../pi/shell"
import { createViewers } from "../pi/viewer"

/** A process as the popups hold one: what it says, and how it ends. */
const process_ = () => Object.assign(new EventEmitter(), { stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), kill: () => true, pid: 0 })

async function sound(work: (at: { path: string; child: ReturnType<typeof process_>; states: string[]; said: string[]; viewers: ReturnType<typeof createViewers> }) => Promise<void>) {
  const folder = await mkdtemp(join(tmpdir(), "speedy-pi-viewer-"))
  const kept = { app: process.env.SPEEDY_APP, place: process.env.SPEEDY_PLACE, branch: process.env.SPEEDY_BRANCH }
  try {
    const path = join(folder, "answer.mp3")
    await writeFile(path, "")
    const states: string[] = []
    const said: string[] = []
    const child = process_()
    const shell = {
      engine: { platform: "win32", root: folder, python: "python" },
      settings: () => DEFAULT_SETTINGS,
      cwd: () => folder,
      branch: () => "",
      say: (message: string) => said.push(message),
    } as unknown as Shell
    const viewers = createViewers(shell, (state) => states.push(state), { start: () => child as never, controlRoot: folder })
    await work({ path, child, states, said, viewers })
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
})
