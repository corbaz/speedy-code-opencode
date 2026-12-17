import { describe, expect, test } from "bun:test"

import { farewell, fromFolder, leave, leaveOnExit, resumeCommand } from "../src/leave"
import { clipboardArgv } from "../src/system"

describe("leaving the program", () => {
  test("each program's command reopens the session by its id", () => {
    expect(resumeCommand("opencode", "ses_0a1B")).toBe("opencode -s ses_0a1B")
    expect(resumeCommand("pi", "019f-ab")).toBe("pi --session 019f-ab")
    expect(resumeCommand("gentle-shell", "019f-ab")).toBe("gentle-shell --session 019f-ab")
  })

  test("no id, or one a shell would read, gives no command", () => {
    expect(resumeCommand("opencode", undefined)).toBe("")
    expect(resumeCommand("pi", "")).toBe("")
    expect(resumeCommand("pi", "a; rm x")).toBe("")
  })

  test("a session still in the terminal's folder is reopened by its command alone", () => {
    expect(fromFolder("pi --session a1", "C:/A", "c:\\a\\", "win32")).toBe("pi --session a1")
    expect(fromFolder("pi --session a1", "/Users/me/a", "/Users/me/a", "darwin")).toBe("pi --session a1")
    expect(fromFolder("pi --session a1", undefined, "C:\\A", "win32")).toBe("pi --session a1")
  })

  test("a session moved to another folder goes there first", () => {
    expect(fromFolder("opencode -s ses_1", "C:/B", "C:\\A", "win32")).toBe("cd C:\\B; opencode -s ses_1")
    expect(fromFolder("pi --session a1", "/Users/me/b", "/Users/me/a", "darwin")).toBe("cd /Users/me/b; pi --session a1")
    // Capitals part folders outside Windows.
    expect(fromFolder("pi --session a1", "/Users/me/A", "/Users/me/a", "darwin")).toBe("cd /Users/me/A; pi --session a1")
  })

  test("a folder a shell would read in parts is quoted", () => {
    expect(fromFolder("pi --session a1", "C:/Mis cosas/it's", "C:\\A", "win32")).toBe("cd 'C:\\Mis cosas\\it''s'; pi --session a1")
    expect(fromFolder("pi --session a1", "/tmp/my dir/it's", "/tmp", "darwin")).toBe("cd '/tmp/my dir/it'\\''s'; pi --session a1")
  })

  test("PowerShell's typographic quotes are doubled as the plain one, and a bare backslash is quoted for a POSIX shell", () => {
    expect(fromFolder("pi --session a1", "C:/x\u2019; calc; \u2019", "C:\\A", "win32")).toBe("cd 'C:\\x\u2019\u2019; calc; \u2019\u2019'; pi --session a1")
    expect(fromFolder("pi --session a1", "/tmp/a\\b", "/tmp", "darwin")).toBe("cd '/tmp/a\\b'; pi --session a1")
  })

  test("a folder whose name holds an escape sequence is never written", () => {
    expect(fromFolder("pi --session a1", "/tmp/a\u001b[2Jb", "/tmp", "darwin")).toBe("pi --session a1")
  })

  test("no command stays none, whatever the folder", () => {
    expect(fromFolder("", "C:/B", "C:\\A", "win32")).toBe("")
  })

  test("the screen is cleared and the command written below how to come back", () => {
    const said = farewell("opencode -s ses_1")
    expect(said).toContain("\x1b[2J\x1b[H")
    expect(said).toContain("Para volver a esta conversación:")
    expect(said.indexOf("opencode -s ses_1")).toBeGreaterThan(said.indexOf("\x1b[2J"))
    expect(said.endsWith("\r\n\r\n")).toBe(true)
  })

  test("the command is written and put on the clipboard", () => {
    const done: string[] = []
    leave("pi --session a1", { write: (text) => done.push(`write ${text.includes("pi --session a1")}`), copy: (text) => done.push(`copy ${text}`) })
    expect(done).toEqual(["write true", "copy pi --session a1"])
  })

  test("with no session the screen is cleared and nothing is copied", () => {
    const done: string[] = []
    leave("", { write: (text) => done.push(text), copy: () => done.push("copy") })
    expect(done).toEqual([farewell("")])
    expect(done[0]).not.toContain("Para volver")
  })

  test("a terminal that is gone does not keep the command from the clipboard", () => {
    const done: string[] = []
    leave("pi --session a1", { write: () => { throw new Error("EPIPE") }, copy: (text) => done.push(text) })
    expect(done).toEqual(["pi --session a1"])
  })

  test("nothing is done until the process ends", () => {
    const done: string[] = []
    let ending = () => {}
    leaveOnExit("opencode -s ses_1", { once: (_event, listener) => { ending = listener } }, { write: () => done.push("write"), copy: () => done.push("copy") })
    expect(done).toEqual([])
    ending()
    expect(done).toEqual(["write", "copy"])
  })

  test("the clipboard's command reads the text from SPEEDY_TEXT on each system", () => {
    expect(clipboardArgv("win32").at(-1)).toBe("Set-Clipboard -Value $env:SPEEDY_TEXT")
    expect(clipboardArgv("darwin").at(-1)).toContain("pbcopy")
    expect(clipboardArgv("linux").at(-1)).toContain("xclip")
  })
})
