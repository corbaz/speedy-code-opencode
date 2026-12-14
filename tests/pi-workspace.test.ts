import { describe, expect, test } from "bun:test"

import { moveRequest, moveSession, sameFolder, type MoveInput } from "../pi/workspace"

/** A move with everything it touches kept to be looked at. */
function move(over: Partial<MoveInput> = {}) {
  const did: string[] = []
  const input: MoveInput = {
    folder: "C:/www/alfajor",
    kind: "new",
    current: "C:/sessions/now.jsonl",
    isFolder: () => true,
    isFile: () => true,
    sessions: {
      fresh: async (folder) => (did.push(`fresh ${folder}`), "C:/sessions/fresh.jsonl"),
      copy: async (from, folder) => (did.push(`copy ${from} -> ${folder}`), "C:/sessions/copy.jsonl"),
    },
    switchTo: async (file) => (did.push(`switch ${file}`), { cancelled: false }),
    remove: (file) => void did.push(`remove ${file}`),
    ...over,
  }
  return { did, input }
}

describe("the window's work moved to another folder", () => {
  test("a new chat there: a session of that folder with nothing said takes the window", async () => {
    const { did, input } = move()
    expect(await moveSession(input)).toBe("")
    expect(did).toEqual(["fresh C:/www/alfajor", "switch C:/sessions/fresh.jsonl"])
  })

  test("this conversation there: a copy of it for that folder takes the window; the one here is not touched", async () => {
    const { did, input } = move({ kind: "keep" })
    expect(await moveSession(input)).toBe("")
    expect(did).toEqual(["copy C:/sessions/now.jsonl -> C:/www/alfajor", "switch C:/sessions/copy.jsonl"])
  })

  test("a conversation with nothing said yet has no file to copy: it is a new chat there", async () => {
    for (const over of [{ current: undefined }, { isFile: () => false }]) {
      const { did, input } = move({ kind: "keep", ...over })
      expect(await moveSession(input)).toBe("")
      expect(did).toEqual(["fresh C:/www/alfajor", "switch C:/sessions/fresh.jsonl"])
    }
  })

  test("what is not a folder is told, and nothing is written or switched", async () => {
    const { did, input } = move({ isFolder: () => false })
    expect(await moveSession(input)).toBe("no es una carpeta: C:/www/alfajor")
    expect(did).toEqual([])
  })

  test("a switch that is cancelled is told and its session removed; after one that fails the session is left: the window may be in it", async () => {
    const cancelled = move({ switchTo: async () => ({ cancelled: true }) })
    expect(await moveSession(cancelled.input)).toBe("no pasé a C:/www/alfajor: se canceló")
    expect(cancelled.did).toEqual(["fresh C:/www/alfajor", "remove C:/sessions/fresh.jsonl"])
    const failed = move({
      kind: "keep",
      switchTo: async () => {
        throw new Error("no trust")
      },
    })
    expect(await moveSession(failed.input)).toBe("no pude pasar a C:/www/alfajor: no trust")
    expect(failed.did).toEqual(["copy C:/sessions/now.jsonl -> C:/www/alfajor"])
  })

  test("a session that cannot be written is told, and nothing is switched", async () => {
    const { did, input } = move({
      sessions: {
        fresh: async () => {
          throw new Error("disk full")
        },
        copy: async () => "x",
      },
    })
    expect(await moveSession(input)).toBe("no pude pasar a C:/www/alfajor: disk full")
    expect(did).toEqual([])
  })
})

describe("the folder a move is asked for", () => {
  test("the one 📍 left waiting comes first; else the one written after the command, a new chat there; else none", () => {
    expect(moveRequest({ folder: "C:/a", kind: "keep" }, "C:/b")).toEqual({ folder: "C:/a", kind: "keep" })
    expect(moveRequest(undefined, "  C:/mis docs/x  ")).toEqual({ folder: "C:/mis docs/x", kind: "new" })
    expect(moveRequest(undefined, '"C:/mis docs/x"')).toEqual({ folder: "C:/mis docs/x", kind: "new" })
    expect(moveRequest(undefined, "   ")).toBeUndefined()
  })

  test("two names of one folder are the same: slashes, the one at the end and, on Windows and macOS, the case", () => {
    expect(sameFolder("C:\\www\\Alfajor\\", "c:/www/alfajor", "win32")).toBe(true)
    expect(sameFolder("/Users/Ana/x/", "/users/ana/x", "darwin")).toBe(true)
    expect(sameFolder("/home/Ana/x", "/home/ana/x", "linux")).toBe(false)
    expect(sameFolder("C:/www/alfajor", "C:/www/alfajor2", "win32")).toBe(false)
  })
})

describe("a conversation that moved is followed to its copy", () => {
  test("a copy made for a folder is told to the one keeping the record, once the copy is written", async () => {
    const told: string[] = []
    const { input } = move({ kind: "keep", onCopied: (from, copy) => void told.push(`${from} => ${copy}`) })
    expect(await moveSession(input)).toBe("")
    expect(told).toEqual(["C:/sessions/now.jsonl => C:/sessions/copy.jsonl"])
    // A new chat is no copy of anything: nothing is told.
    const fresh = move({ onCopied: () => void told.push("never") })
    await moveSession(fresh.input)
    expect(told).toHaveLength(1)
  })

  test("going to the copy that exists writes no new one and removes nothing, cancelled or not", async () => {
    const { did, input } = move({ kind: "follow", target: "C:/sessions/copy.jsonl" })
    expect(await moveSession(input)).toBe("")
    expect(did).toEqual(["switch C:/sessions/copy.jsonl"])
    const cancelled = move({ kind: "follow", target: "C:/sessions/copy.jsonl", switchTo: async () => ({ cancelled: true }) })
    await moveSession(cancelled.input)
    expect(cancelled.did).toEqual([])
  })
})

describe("the record of a copy", () => {
  test("a record that cannot be written does not make a move that happened a failed one: it is warned on its own", async () => {
    const warned: string[] = []
    const { did, input } = move({
      kind: "keep",
      onCopied: () => {
        throw new Error("disk full")
      },
      warn: (message) => void warned.push(message),
    })
    expect(await moveSession(input)).toBe("")
    expect(did).toEqual(["copy C:/sessions/now.jsonl -> C:/www/alfajor", "switch C:/sessions/copy.jsonl"])
    expect(warned).toEqual(["no pude anotar que la conversación sigue en C:/www/alfajor: disk full"])
  })

  test("is written only once the switch happened: not when it is cancelled, nor when it fails", async () => {
    const order: string[] = []
    const ok = move({ kind: "keep", onCopied: () => void order.push("recorded"), switchTo: async () => (order.push("switched"), { cancelled: false }) })
    await moveSession(ok.input)
    expect(order).toEqual(["switched", "recorded"])

    const told: string[] = []
    const cancelled = move({ kind: "keep", onCopied: () => void told.push("cancelled"), switchTo: async () => ({ cancelled: true }) })
    await moveSession(cancelled.input)
    const failed = move({ kind: "keep", onCopied: () => void told.push("failed"), switchTo: async () => { throw new Error("no trust") } })
    await moveSession(failed.input)
    expect(told).toEqual([])
  })
})
