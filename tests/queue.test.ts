import { describe, expect, test } from "bun:test"

import { AnswerQueue } from "../src/queue"

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

/** An answer said by its `text`; late when it ended with the person elsewhere. */
const said = (text: string, isLate = false) => ({ text, isLate })

/** A queue over a voice the test drives: `sounds` while one is listened to, and what was read, in order. */
function voice() {
  const at = { sounds: false, read: [] as string[], failed: [] as string[], fails: "" }
  const queue = new AnswerQueue<ReturnType<typeof said>>({
    isFree: (takesPlace) => !at.sounds || takesPlace,
    read: async ({ text, isLate }) => {
      at.read.push(isLate ? `${text} en pausa` : text)
      if (at.fails === text) throw new Error("sin voz")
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
    for (const answer of ["uno", "dos", "tres"]) queue.add(said(answer))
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
    queue.add(said("uno"))
    queue.add(said("dos"))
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
    queue.add(said("uno"))
    queue.add(said("dos"))
    queue.clear()
    end()
    await settle()
    expect(at.read).toEqual(["uno"])
    at.fails = "tres"
    queue.add(said("tres"))
    queue.add(said("cuatro"))
    await settle()
    expect([at.read, at.failed]).toEqual([["uno", "tres", "cuatro"], ["sin voz"]])
  })

  test("the late ones come paused, one at a time, until the person plays one: the ones after it sound by themselves", async () => {
    const { at, queue, end } = voice()
    for (const text of ["uno", "dos", "tres", "cuatro"]) queue.add(said(text, true))
    await settle()
    expect(at.read).toEqual(["uno en pausa"])
    // Its popup closed without a press: the next one is there, paused too.
    end()
    await settle()
    expect(at.read).toEqual(["uno en pausa", "dos en pausa"])
    queue.heard()
    end()
    await settle()
    end()
    await settle()
    expect(at.read).toEqual(["uno en pausa", "dos en pausa", "tres", "cuatro"])
  })

  test("one that ends with the person here goes before the late ones, and takes the place of the one nobody played", async () => {
    const { at, queue, end } = voice()
    queue.add(said("uno", true))
    queue.add(said("dos", true))
    await settle()
    queue.add(said("tres"))
    await settle()
    expect(at.read).toEqual(["uno en pausa", "tres"])
    // It sounds by itself: that is no press, so the late one after it is still paused.
    queue.heard()
    queue.add(said("cuatro"))
    await settle()
    expect(at.read).toEqual(["uno en pausa", "tres"])
    end()
    await settle()
    end()
    await settle()
    expect(at.read).toEqual(["uno en pausa", "tres", "cuatro", "dos en pausa"])
  })

  test("the person gone as one comes up: the ones that ended meanwhile are late too, and none takes its place before they come", async () => {
    const { at, queue } = voice()
    const [first, second, third, fourth] = ["uno", "dos", "tres", "cuatro"].map((text) => said(text))
    for (const answer of [first, second, third]) queue.add(answer as ReturnType<typeof said>)
    await settle()
    // Its popup says so: paused, unplayed.
    queue.missed(first as ReturnType<typeof said>)
    queue.next()
    await settle()
    expect([at.read, first?.isLate, second?.isLate, third?.isLate]).toEqual([["uno"], true, true, true])
    // Back, one that ends goes first; an old popup's word changes nothing of what is read now.
    queue.add(fourth as ReturnType<typeof said>)
    await settle()
    expect(at.read).toEqual(["uno", "cuatro"])
    queue.add(said("cinco"))
    queue.missed(first as ReturnType<typeof said>)
    at.sounds = false
    queue.next()
    await settle()
    expect(at.read).toEqual(["uno", "cuatro", "cinco"])
  })

  test("where a reading lasts as long as its sound, a late one there, paused, holds the others no more", async () => {
    const read: string[] = []
    let [state, over] = ["idle", () => {}]
    const queue = new AnswerQueue<ReturnType<typeof said>>({
      isFree: (takesPlace) => state === "idle" || (state === "paused" && takesPlace),
      read: async ({ text, isLate }, isThere) => {
        over()
        read.push(isLate ? `${text} en pausa` : text)
        state = isLate ? "paused" : "playing"
        if (isLate) isThere()
        await new Promise<void>((resolve) => void (over = resolve))
      },
      onError: (message) => read.push(message),
    })
    queue.add(said("uno", true))
    queue.add(said("dos", true))
    await settle()
    expect(read).toEqual(["uno en pausa"])
    queue.add(said("tres"))
    await settle()
    expect(read).toEqual(["uno en pausa", "tres"])
    // A press under way still holds them, and one that sounds lasts until its end.
    queue.add(said("cuatro"))
    await queue.hold(async () => {
      state = "idle"
      over()
      await settle()
      expect(read).toEqual(["uno en pausa", "tres"])
    })
    await settle()
    expect(read).toEqual(["uno en pausa", "tres", "cuatro"])
  })

  test("something else the person plays in place of the late one is no press on it: the ones after are still late, and none takes its place", async () => {
    const { at, queue, end } = voice()
    queue.add(said("uno", true))
    queue.add(said("dos", true))
    await settle()
    await queue.hold(async () => queue.taken())
    queue.heard()
    queue.add(said("tres"))
    await settle()
    expect(at.read).toEqual(["uno en pausa"])
    end()
    await settle()
    end()
    await settle()
    expect(at.read).toEqual(["uno en pausa", "tres", "dos en pausa"])
  })
})
