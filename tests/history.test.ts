import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { POWERSHELL } from "../src/powershell"

import { ClipPlayer, HISTORY_LENGTH, clipParts, listClips, playCommand, projectAudios, projectFolder, projectKey, withStarted, type Directory } from "../src/history"
import type { SpeakingProcess } from "../src/speech"

/** A process the test drives by hand. */
function fakeProcess(chunks: readonly string[] = []) {
  const state = { stopped: false }
  const process: SpeakingProcess = {
    stop: () => {
      state.stopped = true
    },
    output: (async function* () {
      for (const chunk of chunks) yield chunk
    })(),
  }
  return { process, state }
}

async function flush() {
  for (let index = 0; index < 10; index += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

describe("playCommand", () => {
  test("plays through PowerShell on Windows", () => {
    const command = playCommand({
      platform: "win32",
      root: "C:\\plugin",
      python: "python",
      clip: "C:\\audio\\uno.mp3",
      control: "C:\\control\\clip.txt",
    })

    expect(command.argv).toEqual([
      POWERSHELL,
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      "C:\\plugin\\engine\\play.ps1",
    ])
    expect(command.env).toEqual({ SPEEDY_CLIP: "C:\\audio\\uno.mp3", SPEEDY_CONTROL: "C:\\control\\clip.txt" })
  })

  test("plays through Python elsewhere", () => {
    const command = playCommand({
      platform: "darwin",
      root: "/plugin",
      python: "/venv/bin/python",
      clip: "/audio/uno.mp3",
      control: "/control/clip.txt",
    })

    expect(command.argv).toEqual(["/venv/bin/python", "/plugin/engine/play.py"])
    expect(command.env).toEqual({ SPEEDY_CLIP: "/audio/uno.mp3", SPEEDY_CONTROL: "/control/clip.txt" })
  })
})

describe("listClips", () => {
  const directory: Directory = {
    read: async () => ["viejo.mp3", "nuevo.mp3", "notas.txt"],
    modified: async (path) =>
      path.endsWith("nuevo.mp3") ? 2_000 : path.endsWith("viejo.mp3") ? 1_000 : 0,
    join: (dir, name) => `${dir}/${name}`,
  }

  test("lists the newest first and drops everything that is not a narration", async () => {
    expect(await listClips("/audio", 10, directory)).toEqual([
      { path: "/audio/nuevo.mp3", name: "nuevo" },
      { path: "/audio/viejo.mp3", name: "viejo" },
    ])
  })

  test("keeps only the newest ones the history holds", async () => {
    const clips = await listClips("/audio", 1, directory)
    expect(clips.map((clip) => clip.name)).toEqual(["nuevo"])
    expect(HISTORY_LENGTH).toBe(10)
  })

  test("holds nothing when the folder cannot be read", async () => {
    const missing: Directory = {
      read: async () => {
        throw new Error("ENOENT")
      },
      modified: async () => 0,
      join: (dir, name) => `${dir}/${name}`,
    }
    expect(await listClips("/audio", 10, missing)).toEqual([])
  })
})

describe("clipParts", () => {
  test("splits the description from the stamp", () => {
    expect(clipParts({ path: "/a", name: "Hola-mundo-26-11-15_09-04-07" })).toEqual({
      description: "Hola-mundo",
      stamp: "26-11-15_09-04-07",
    })
  })

  test("keeps a name without a stamp whole", () => {
    expect(clipParts({ path: "/a", name: "notas" })).toEqual({ description: "notas", stamp: "" })
  })
})

describe("ClipPlayer", () => {
  test("reports playing as soon as the clip starts", async () => {
    const fake = fakeProcess(["..\n"])
    const states: string[] = []
    const player = new ClipPlayer({
      play: () => fake.process,
      controlPath: () => "clip.txt",
      writeControl: async () => {},
      onState: (state) => states.push(state),
    })

    await player.play({ path: "/audio/uno.mp3", name: "uno" })

    expect(states).toEqual(["idle", "playing", "idle"])
  })

  test("passes the clip and the control file to the engine", async () => {
    const fake = fakeProcess([])
    const seen: Array<{ clip: string; controlPath: string }> = []
    const player = new ClipPlayer({
      play: (request) => {
        seen.push(request)
        return fake.process
      },
      controlPath: () => "clip.txt",
      writeControl: async () => {},
      onState: () => {},
    })

    await player.play({ path: "/audio/uno.mp3", name: "uno" })

    expect(seen).toEqual([{ clip: "/audio/uno.mp3", controlPath: "clip.txt" }])
  })

  test("pauses and resumes through the control file", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const written: string[] = []
    const player = new ClipPlayer({
      play: () => ({
        stop: () => {},
        output: (async function* () {
          await gate
        })(),
      }),
      controlPath: () => "clip.txt",
      writeControl: async (_path, asked) => {
        written.push(asked)
      },
      onState: () => {},
    })

    const running = player.play({ path: "/audio/uno.mp3", name: "uno" })
    await flush()
    await player.pause()
    await player.resume()
    release()
    await running

    expect(written).toEqual(["play", "pause", "play"])
  })

  test("stops the clip and removes its control file", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const state = { stopped: false }
    const removed: string[] = []
    const player = new ClipPlayer({
      play: () => ({
        stop: () => {
          state.stopped = true
        },
        output: (async function* () {
          await gate
        })(),
      }),
      controlPath: () => "clip.txt",
      writeControl: async () => {},
      removeControl: async (path) => {
        removed.push(path)
      },
      onState: () => {},
    })

    const running = player.play({ path: "/audio/uno.mp3", name: "uno" })
    await flush()
    await player.stop()
    release()
    await running

    expect(state.stopped).toBe(true)
    expect(removed).toEqual(["clip.txt"])
    expect(player.state).toBe("idle")
  })
})

test("withStarted: a narration started is on top of the list before its file is written, and waited for no more once it is", () => {
  const started = new Set(["C:\\audio\\Hola-26-11-23_10-00-00.mp3"])
  const kept = [{ path: "C:\\audio\\Viejo-26-11-01_09-00-00.mp3", name: "Viejo-26-11-01_09-00-00" }]
  // Another project's is on that one's list.
  expect(withStarted(kept, started, "C:\\audio-otro")).toEqual(kept)
  expect(withStarted(kept, started, "C:\\audio")).toEqual([{ path: "C:\\audio\\Hola-26-11-23_10-00-00.mp3", name: "Hola-26-11-23_10-00-00" }, ...kept])
  // Found on the disk: listed once, from the disk.
  const found = [{ path: "C:\\audio\\Hola-26-11-23_10-00-00.mp3", name: "Hola-26-11-23_10-00-00" }, ...kept]
  expect(withStarted(found, started, "C:\\audio")).toEqual(found)
  expect(started.size).toBe(0)
})

describe("the project's own audios", () => {
  test("its folder is named as its path, as Claude Code's speedy and agy's name it", () => {
    expect(projectKey("C:\\Users\\Sancho\\.claude\\local-mods")).toBe("c-users-sancho-claude-local-mods-f46a23bd")
    expect(projectKey("c:/users/sancho/.claude/local-mods/")).toBe("c-users-sancho-claude-local-mods-f46a23bd")
    expect(projectKey("/Users/ana/Canción nº 2")).toBe("users-ana-canción-nº-2-8823bdf3")
    expect(projectKey("/Users/ana/Cancio\u0301n")).toBe("users-ana-canción-e73dd9b7")
    expect(projectKey("/")).toBe("root-811c9dc5")
    expect(projectKey(`/${"a".repeat(200)}/fin`)).toBe(`${"a".repeat(76)}-fin-c163d3ac`)
    // Two projects whose paths differ in their marks alone.
    expect([projectKey("C:\\www\\mi-app"), projectKey("C:\\www\\mi\\app")]).toEqual(["c-www-mi-app-dd9bccbd", "c-www-mi-app-973f3c1b"])
  })

  test("a mark of a repository that cannot be read leaves the audios in the folder's own", () => {
    const denied = () => {
      throw new Error("EACCES")
    }
    expect(projectFolder("/srv/app", { stat: denied, read: () => "" })).toBe("/srv/app")
    expect(projectFolder("/srv/app", { stat: () => ({ isDirectory: () => false }), read: denied })).toBe("/srv/app")
  })

  test("it is the repository the folder is in, a worktree's the one it came from, else the folder itself", async () => {
    const root = await mkdtemp(join(tmpdir(), "speedy-project-"))
    try {
      const repo = join(root, "repo")
      for (const folder of [join(repo, ".git", "worktrees", "tree"), join(repo, "src", "deep"), join(repo, "module"), join(root, "tree", "src"), join(root, "other")]) await mkdir(folder, { recursive: true })
      await writeFile(join(root, "tree", ".git"), `gitdir: ${join(repo, ".git", "worktrees", "tree").replaceAll("\\", "/")}\n`)
      await writeFile(join(repo, "module", ".git"), "gitdir: ../.git/modules/module\n")
      expect([repo, join(repo, "src", "deep"), join(root, "tree", "src"), join(repo, "module"), join(root, "other")].map((folder) => projectFolder(folder))).toEqual([repo, repo, repo, join(repo, "module"), join(root, "other")])
      expect(projectAudios(root, join(repo, "src"))).toBe(join(root, "audio", projectKey(repo)))
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
