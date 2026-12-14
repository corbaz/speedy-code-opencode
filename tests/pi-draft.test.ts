import { describe, expect, test } from "bun:test"

import { DRAFT_BACK_TRIES, NOTICE_FRESH_MS, createDrafts, createKeptNotice, type Notice } from "../pi/draft"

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

describe("what an update left to say, across the reload that clears Pi's notices", () => {
  function world() {
    const slot = { kept: undefined as Notice | undefined, get: () => slot.kept, set: (notice: Notice | undefined) => void (slot.kept = notice) }
    const waits: Array<() => void> = []
    const said: string[] = []
    const state = { isLive: true, now: 1000 }
    const make = () => createKeptNotice({ slot, isLive: () => state.isLive, later: (work) => void waits.push(work), say: (notice, kind) => void said.push(kind === "info" ? `info ${notice}` : notice), now: () => state.now })
    return { slot, waits, said, state, make }
  }

  test("kept before the reload, it is said once by the app that starts after it", () => {
    const at = world()
    at.make().keep("no pude actualizar: sin red")
    const next = at.make()
    next.sayKept()
    expect(at.said).toEqual([])
    at.waits.shift()?.()
    expect(at.said).toEqual(["no pude actualizar: sin red"])
    expect(at.slot.kept).toBeUndefined()
    next.sayKept()
    expect(at.waits.length).toBe(0)
  })

  test("a notice kept as information is said as information; one with no kind is an error as before", () => {
    const at = world()
    at.make().keep("esta conversación sigue en C:/www/b", "info")
    at.make().sayKept()
    at.waits.shift()?.()
    expect(at.said).toEqual(["info esta conversación sigue en C:/www/b"])
  })

  test("an app stopped before it was said leaves it kept: the one that starts next says it", () => {
    const at = world()
    at.make().keep("no pude actualizar: sin red")
    at.make().sayKept()
    at.state.isLive = false
    at.waits.shift()?.()
    expect(at.said).toEqual([])
    expect(at.slot.kept?.text).toBe("no pude actualizar: sin red")
    at.state.isLive = true
    at.make().sayKept()
    at.waits.shift()?.()
    expect(at.said).toEqual(["no pude actualizar: sin red"])
  })

  test("a reload that never came: a start long after does not say it; nothing wrong, nothing kept", () => {
    const at = world()
    at.make().keep("no pude actualizar: sin red")
    at.state.now += NOTICE_FRESH_MS + 1
    at.make().sayKept()
    expect(at.waits.length).toBe(0)
    expect(at.slot.kept).toBeUndefined()

    at.make().keep("")
    expect(at.slot.kept).toBeUndefined()
  })

  test("a notice kept by an older speedy, as a plain text, is said as it is", () => {
    const at = world()
    at.slot.set("actualicé, pero no pude instalar los paquetes" as unknown as Notice)
    at.make().sayKept()
    at.waits.shift()?.()
    expect(at.said).toEqual(["actualicé, pero no pude instalar los paquetes"])
    expect(at.slot.kept).toBeUndefined()
  })
})
