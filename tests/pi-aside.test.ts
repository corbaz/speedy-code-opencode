import { describe, expect, test } from "bun:test"

import { aside } from "../pi/aside"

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
})
