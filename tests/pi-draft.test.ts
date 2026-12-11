import { describe, expect, test } from "bun:test"

import { DRAFT_BACK_TRIES, createDrafts } from "../pi/draft"

/** A prompt, the slot that outlives the app, and the waits run by hand. */
function world(text: string) {
  const prompt = { now: text, text: () => prompt.now, set: (next: string) => void (prompt.now = next) }
  const slot = { kept: undefined as string | undefined, get: () => slot.kept, set: (draft: string | undefined) => void (slot.kept = draft) }
  const waits: Array<() => void> = []
  const life = { isLive: true }
  const drafts = createDrafts({ prompt, slot, isLive: () => life.isLive, later: (work) => void waits.push(work) })
  /** A command of the host's, run as the app runs one: its text in the prompt, the draft kept, Enter. */
  const command = (startsSession: boolean): void => {
    const draft = prompt.now
    prompt.now = "/command"
    drafts.keep(draft, startsSession)
  }
  const tick = (times = 1): void => {
    for (let at = 0; at < times; at++) waits.shift()?.()
  }
  return { prompt, slot, waits, life, drafts, command, tick }
}

describe("what was written in the prompt when a control runs a command of Pi's", () => {
  test("a command that keeps the session: the draft is back once the prompt is empty again", () => {
    const at = world("un borrador")
    at.command(false)
    expect(at.slot.kept).toBeUndefined()
    at.tick()
    expect(at.prompt.now).toBe("/command")
    at.prompt.now = ""
    at.tick()
    expect(at.prompt.now).toBe("un borrador")
    expect(at.waits.length).toBe(0)
  })

  test("a command that starts a session keeps it for that one, and puts it back in this one when none starts", () => {
    const at = world("un borrador")
    at.command(true)
    expect(at.slot.kept).toBe("un borrador")
    at.prompt.now = ""
    at.tick()
    expect(at.prompt.now).toBe("un borrador")
  })

  test("the session that starts gets it once: sent or cleared right after, it is not written again", () => {
    const at = world("un borrador")
    at.command(true)
    at.prompt.now = ""
    at.tick()
    at.drafts.restore()
    expect(at.slot.kept).toBeUndefined()
    at.tick()
    at.prompt.now = ""
    at.tick(DRAFT_BACK_TRIES + 2)
    expect(at.prompt.now).toBe("")
    expect(at.waits.length).toBe(0)
  })

  test("a session whose prompt came empty gets the kept draft", () => {
    const at = world("un borrador")
    at.command(true)
    at.life.isLive = false
    at.tick()
    at.life.isLive = true
    at.prompt.now = ""
    at.drafts.restore()
    at.tick()
    expect(at.prompt.now).toBe("un borrador")
  })

  test("a prompt that holds something else is waited for, then left: nothing is written over it", () => {
    const at = world("un borrador")
    at.command(false)
    at.tick(DRAFT_BACK_TRIES + 1)
    expect(at.waits.length).toBe(0)
    at.prompt.now = ""
    at.tick()
    expect(at.prompt.now).toBe("")
  })

  test("the agent at work again, or a later command, drops a draft kept for a session that never started", () => {
    const at = world("un borrador")
    at.command(true)
    at.drafts.drop()
    at.drafts.restore()
    expect(at.waits.length).toBe(1)

    const other = world("otro")
    other.command(true)
    other.prompt.now = ""
    other.command(false)
    expect(other.slot.kept).toBeUndefined()
  })
})
