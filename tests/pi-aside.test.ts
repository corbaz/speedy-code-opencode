import { describe, expect, test } from "bun:test"

import { aside, oneAtATime, single, within } from "../pi/aside"

describe("a control's work left to run on its own", () => {
  test("what it throws is said, and nothing is left unheard; done well, nothing is said", async () => {
    const said: string[] = []
    const say = (message: string) => said.push(message)
    aside(Promise.reject(new Error("EACCES: no se puede escribir")), say)
    aside(Promise.reject("sin detalle"), say)
    aside(Promise.resolve("done"), say)
    aside(undefined, say)
    await new Promise((done) => setTimeout(done, 0))
    expect(said).toEqual(["algo falló: EACCES: no se puede escribir", "algo falló: sin detalle"])
  })

  test("work waited for no longer than a time: its answer when it comes, late when it does not", async () => {
    expect(await within(Promise.resolve(true), 50)).toBe(true)
    expect(await within(new Promise<boolean>((done) => setTimeout(() => done(false), 5)), 200)).toBe(false)
    expect(await within(new Promise<boolean>(() => {}), 10)).toBe("late")
  })

  test("work asked for twice while it runs is run once", async () => {
    let runs = 0
    let end: () => void = () => {}
    const work = single(async () => {
      runs += 1
      await new Promise<void>((done) => (end = done))
    })
    const first = work()
    const second = work()
    end()
    await Promise.all([first, second])
    expect(runs).toBe(1)
    // Over: the next one runs.
    const third = work()
    end()
    await third
    expect(runs).toBe(2)
  })

  test("work asked for again while it runs is run once more after, however many times it was asked", async () => {
    let runs = 0
    const ends: Array<() => void> = []
    const work = oneAtATime(async () => {
      runs += 1
      await new Promise<void>((done) => ends.push(done))
    })
    const all = [work(), work(), work()]
    expect(runs).toBe(1)
    ends[0]?.()
    await new Promise((done) => setTimeout(done, 5))
    expect(runs).toBe(2)
    ends[1]?.()
    await Promise.all(all)
    expect(runs).toBe(2)
  })

  test("work that fails is over too: the next one runs", async () => {
    let runs = 0
    const work = single(async () => {
      runs += 1
      throw new Error("no")
    })
    await work().catch(() => undefined)
    await work().catch(() => undefined)
    expect(runs).toBe(2)
  })
})
