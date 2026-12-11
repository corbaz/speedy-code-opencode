import { describe, expect, test } from "bun:test"

import { spawnLines } from "../src/explorer-io"

const run = (argv: string[]) =>
  new Promise<{ lines: string[]; ends: number }>((done) => {
    const heard = { lines: [] as string[], ends: 0 }
    spawnLines({ argv, env: {} }, (line) => heard.lines.push(line), () => {
      heard.ends += 1
      // A second end, were there one, comes right after the first.
      if (heard.ends === 1) setTimeout(() => done(heard), 50)
    })
  })

describe("a program that says lines until it ends", () => {
  test("each whole line is heard, the last one too though no line end follows it, and its end once", async () => {
    const heard = await run([process.execPath, "-e", "process.stdout.write('uno\\ndos\\r\\ntres')"])
    expect(heard).toEqual({ lines: ["uno", "dos", "tres"], ends: 1 })
  })

  test("one that cannot be started ends, once, with nothing heard", async () => {
    expect(await run(["speedy-no-such-program-000"])).toEqual({ lines: [], ends: 1 })
  })
})
