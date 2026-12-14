import { describe, expect, test } from "bun:test"

import { run } from "../src/system"

describe("run", () => {
  test("a command that outlasts its timeout is ended and answers -1 long before it would have ended", async () => {
    const started = Date.now()
    const result = await run([process.execPath, "-e", "setTimeout(() => {}, 5000)"], {}, 200)
    expect(result.code).toBe(-1)
    expect(Date.now() - started).toBeLessThan(3000)
  })

  test("a command that ends in time answers as it always did, timeout or none", async () => {
    for (const timeout of [undefined, 10000]) {
      const result = await run([process.execPath, "-e", "console.log('hola')"], {}, timeout)
      expect(result).toEqual({ code: 0, stdout: "hola\n" })
    }
  })
})
