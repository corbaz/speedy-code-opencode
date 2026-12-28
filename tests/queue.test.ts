import { describe, expect, test } from "bun:test"

import { AnswerQueue } from "../src/queue"

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

/** A queue over a voice the test drives: `sounds` while one is listened to, and what was read, in order. */
function voice() {
  const at = { sounds: false, read: [] as string[], failed: [] as string[], fails: "" }
  const queue = new AnswerQueue<string>({
    isFree: () => !at.sounds,
    read: async (answer) => {
      at.read.push(answer)
      if (at.fails === answer) throw new Error("sin voz")
      at.sounds = true
    },
    onError: (message) => at.failed.push(message),
  })
  const end = () => {
    at.sounds = false
    queue.next()
  }
  return { at, queue, end }
}

describe("the answers that wait for the voice", () => {
  test("one is read at once when nothing sounds, and the ones after wait their turn, in order", async () => {
    const { at, queue, end } = voice()
    for (const answer of ["uno", "dos", "tres"]) queue.add(answer)
    await settle()
    expect(at.read).toEqual(["uno"])
    end()
    await settle()
    expect(at.read).toEqual(["uno", "dos"])
    end()
    await settle()
    expect(at.read).toEqual(["uno", "dos", "tres"])
    end()
    await settle()
    expect(at.read).toEqual(["uno", "dos", "tres"])
  })

  test("while the person's press puts one sound in place of another, the silence between them is not the voice's end", async () => {
    const { at, queue } = voice()
    queue.add("uno")
    queue.add("dos")
    await settle()
    await queue.hold(async () => {
      at.sounds = false
      queue.next()
      await settle()
      at.sounds = true
    })
    await settle()
    expect(at.read).toEqual(["uno"])
    // A press that leaves nothing sounding lets the next one be read; one inside another waits for both.
    await queue.hold(async () => {
      await queue.hold(async () => void (at.sounds = false))
      await settle()
      expect(at.read).toEqual(["uno"])
    })
    await settle()
    expect(at.read).toEqual(["uno", "dos"])
  })

  test("cleared, none is left; one that fails says so and leaves its place to the next", async () => {
    const { at, queue, end } = voice()
    queue.add("uno")
    queue.add("dos")
    queue.clear()
    end()
    await settle()
    expect(at.read).toEqual(["uno"])
    at.fails = "tres"
    queue.add("tres")
    queue.add("cuatro")
    await settle()
    expect([at.read, at.failed]).toEqual([["uno", "tres", "cuatro"], ["sin voz"]])
  })
})
