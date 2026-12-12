import { describe, expect, test } from "bun:test"
import { join } from "node:path"

import { GENTLE_NOTES, GO_USAGE, PI_NOTES, askGoLimits, gentleVersion, goLimits, hostLine, lastUsage, linkAt, piVersion, startedAt, statusView, usageOf } from "../pi/status"
import { plainOf } from "../pi/paint"

describe("what Pi's session tells the status line", () => {
  const entries = [
    { type: "message", timestamp: "2026-12-11T10:00:00.000Z", message: { role: "user", content: "hola" } },
    { type: "message", timestamp: "2026-12-11T10:00:02.000Z", message: { role: "assistant", usage: { input: 10, output: 20, cacheRead: 300, cacheWrite: 4 } } },
    { type: "message", timestamp: "2026-12-11T10:00:03.000Z", message: { role: "toolResult" } },
  ]

  test("the tokens are the last answer's, and the session started with its first entry", () => {
    expect(lastUsage(entries)).toEqual({ input: 10, output: 20, cacheRead: 300, cacheWrite: 4 })
    expect(startedAt(entries)).toBe(Date.parse("2026-12-11T10:00:00.000Z"))
    expect(lastUsage([entries[0]])).toBeUndefined()
    expect(startedAt([])).toBeUndefined()
  })

  test("a message that just ended tells its own cost, before the session has it; only an assistant's has one", () => {
    expect(usageOf({ role: "assistant", usage: { input: 789, output: 16, cacheRead: 4352, cacheWrite: 0 } })).toEqual({ input: 789, output: 16, cacheRead: 4352, cacheWrite: 0 })
    expect(usageOf({ role: "user", usage: { input: 1 } })).toBeUndefined()
    expect(usageOf({ role: "assistant" })).toBeUndefined()
    expect(usageOf(undefined)).toBeUndefined()
  })

  test("Pi's version is its package's, found above the script that runs; empty where it is not", () => {
    const root = join("x", "pi-coding-agent")
    const files: Record<string, string> = {
      [join(root, "package.json")]: JSON.stringify({ name: "@earendil-works/pi-coding-agent", version: "1.9.1" }),
      [join(root, "dist", "package.json")]: JSON.stringify({ name: "other", version: "9.9.9" }),
    }
    expect(piVersion(join(root, "dist", "bundle", "cli.js"), (path) => files[path])).toBe("1.9.1")
    expect(piVersion(join("y", "cli.js"), () => undefined)).toBe("")
    expect(piVersion(undefined, () => undefined)).toBe("")
  })
})

describe("the status line drawn", () => {
  const runs = [
    { text: "pi:", color: "#d77757", bold: true, link: "https://example.test/v1" },
    { text: "v1.9.1", color: "#d77757", bold: true, link: "https://example.test/v1" },
    { text: " » ", color: "#585858" },
    { text: "v26.1211", color: "#afafff" },
  ]

  test("is centered, and a click on a stretch that is a link opens it", () => {
    const view = statusView(runs, 40)
    expect(plainOf(view.line)).toBe(`${" ".repeat(10)}pi:v1.9.1 » v26.1211`)
    expect(view.left).toBe(10)
    expect(linkAt(view, 10)).toBe("https://example.test/v1")
    expect(linkAt(view, 18)).toBe("https://example.test/v1")
    expect(linkAt(view, 19)).toBeUndefined()
    expect(linkAt(view, 2)).toBeUndefined()
  })

  test("is moved with blanks alone, so a control's name drawn over it lands on its own column, and never passes its width", () => {
    // A jump to a column would move whatever Pi lays over the line (the name of the control under the pointer).
    expect(statusView(runs, 40).line).not.toMatch(/\x1b\[\d+G/)
    expect(statusView(runs, 40).line.startsWith(" ".repeat(10))).toBe(true)
    expect(plainOf(statusView(runs, 9).line)).toBe("pi:v1.9.1")
  })

  test("Pi started through a link (macOS: ~/.bun/bin/pi) is looked for where the link leads", () => {
    const files: Record<string, string> = { "/opt/pi/package.json": JSON.stringify({ name: "@earendil-works/pi-coding-agent", version: "1.9.1" }) }
    const read = (path: string) => files[path.replace(/\\/g, "/")]
    const real = (path: string) => (path === "/home/ana/.bun/bin/pi" ? "/opt/pi/dist/bundle/cli.js" : path)
    expect(piVersion("/home/ana/.bun/bin/pi", read, real)).toBe("1.9.1")
    // A link that leads nowhere is read as it is: no version, and nothing thrown.
    expect(
      piVersion("/home/ana/.bun/bin/pi", read, () => {
        throw new Error("gone")
      }),
    ).toBe("")
  })
})

describe("the program the line opens with", () => {
  const home = "C:\\Users\\ana\\.gentle-shell\\agent"
  const config = JSON.stringify({ provisioned: { [home]: { gentleAi: "5.3.0", gentlePi: "5.3.1", at: "2026-12-11T16:57:58.721Z" } } })
  // The file system finds the file whatever the case it is asked with, as Windows' and macOS' do.
  const read = (path: string) => (path.replace(/\\/g, "/").toLowerCase() === "c:/users/ana/.gentle-shell/config.json" ? config : undefined)

  test("Gentle Shell's version is the one it set its home up with, whatever the case and slashes its home is named with", () => {
    expect(gentleVersion(home, read)).toBe("5.3.1")
    expect(gentleVersion("c:/users/ana/.gentle-shell/agent/", read)).toBe("5.3.1")
  })

  test("with no home told, no file, a file that is not JSON or another home in it, there is no version", () => {
    expect(gentleVersion(undefined, read)).toBe("")
    expect(gentleVersion(home, () => undefined)).toBe("")
    expect(gentleVersion(home, () => "{ not json")).toBe("")
    expect(gentleVersion("C:\\Users\\otra\\.gentle-shell\\agent", () => config)).toBe("")
    expect(gentleVersion(home, () => JSON.stringify({ provisioned: { [home]: { gentlePi: 5 } } }))).toBe("")
  })

  test("in Gentle Shell the line opens with Gentle Shell's name, version and notes; in Pi, with Pi's", () => {
    expect(hostLine({ GENTLE_PI_AGENT_HOME: home }, () => "1.10.0", () => "5.3.1")).toEqual({ name: "gentle-shell", version: "5.3.1", notes: GENTLE_NOTES })
    expect(hostLine({}, () => "1.10.0", () => "5.3.1")).toEqual({ name: "pi", version: "1.10.0", notes: PI_NOTES })
  })
})

describe("the plan's windows, asked of OpenCode Go", () => {
  const answer = {
    usage: {
      rolling: { status: "ok", percent: 6, resetsAt: "2026-12-12T14:13:17.000Z" },
      weekly: { status: "ok", percent: 0, resetsAt: "2026-12-14T00:00:00.000Z" },
      monthly: { status: "rate-limited", percent: 100, resetsAt: "2027-01-09T20:30:48.000Z" },
    },
  }

  test("the rolling window is the 5-hour one; 0% is a window too; a reset is a moment", () => {
    expect(goLimits(answer)).toEqual({
      five_hour: { percent: 6, resetsAt: Date.parse("2026-12-12T14:13:17.000Z") },
      seven_day: { percent: 0, resetsAt: Date.parse("2026-12-14T00:00:00.000Z") },
      monthly: { percent: 100, resetsAt: Date.parse("2027-01-09T20:30:48.000Z") },
    })
  })

  test("a window with no number is none, one with no reset has none, and an answer of another shape has no window", () => {
    expect(goLimits({ usage: { rolling: { percent: "6" }, weekly: { percent: 4 }, monthly: null } })).toEqual({ five_hour: undefined, seven_day: { percent: 4, resetsAt: undefined }, monthly: undefined })
    expect(goLimits({ usage: { weekly: { percent: 4, resetsAt: "soon" } } }).seven_day).toEqual({ percent: 4, resetsAt: undefined })
    for (const other of [undefined, null, "no", 7, {}, { usage: "x" }]) expect(goLimits(other)).toEqual({ five_hour: undefined, seven_day: undefined, monthly: undefined })
  })

  test("it is asked with the provider's own key, and of its own address alone", async () => {
    const asked: Array<{ url: string; authorization: string }> = []
    const windows = await askGoLimits("the-key", async (url, init) => {
      asked.push({ url: String(url), authorization: new Headers(init?.headers).get("authorization") ?? "" })
      return new Response(JSON.stringify(answer), { status: 200 })
    })
    expect(asked).toEqual([{ url: GO_USAGE, authorization: "Bearer the-key" }])
    expect(GO_USAGE).toBe("https://opencode.ai/zen/go/v1/usage")
    expect(windows?.five_hour?.percent).toBe(6)
  })

  test("an answer that is no answer (refused, not JSON, the network down) gives none, and throws nothing", async () => {
    expect(await askGoLimits("k", async () => new Response("no", { status: 403 }))).toBeUndefined()
    expect(await askGoLimits("k", async () => new Response("<html>", { status: 200 }))).toBeUndefined()
    expect(
      await askGoLimits("k", async () => {
        throw new Error("offline")
      }),
    ).toBeUndefined()
  })
})
