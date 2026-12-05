import { describe, expect, test } from "bun:test"
import { join } from "node:path"

import { POWERSHELL } from "../src/powershell"

const python = Bun.which("python3") ?? Bun.which("python")
const engine = join(import.meta.dir, "..", "engine")

describe("the popups belong to the terminal they were opened from", () => {
  test("each Windows popup takes the terminal's window as its owner, and opens on its screen", async () => {
    for (const script of ["view_file.ps1", "view.ps1", "dialog.ps1"]) {
      const text = await Bun.file(join(engine, script)).text()
      expect(text).toContain(". (Join-Path $PSScriptRoot 'owner.ps1')")
      expect(text).toContain("Set-PopupOwner $form")
      expect(text).toContain("$area = Get-PopupArea")
      expect(text).not.toContain("$form.TopMost = $true")
      // Whose popup it is and the time, at the right of the bottom line.
      expect(text).toContain("Add-PopupSign")
      expect(text).not.toContain("Add-TerminalLabel")
    }
    // The Mac pages sign themselves the same: the program, the terminal when one is found, and a clock.
    const said = Bun.spawnSync(
      [
        python ?? "python",
        "-c",
        "import sys; sys.path.insert(0, sys.argv[1]); import popup; popup.terminal_name = lambda: ''; print(popup.sign_name()); popup.terminal_name = lambda: 'iTerm2 <x>'; print(popup.sign_name()); text = popup.page('dialog.html'); print(text.count('<span id=\"popup-sign-name\"><span class=\"sign-app\">OpenCode</span> - <span class=\"sign-place\">~/proyectos</span><span class=\"sign-branch\"> ⎇ main</span> - iTerm2 &lt;x&gt;</span>'), text.count('id=\"popup-sign-time\"'), 'terminal-name' in text); import os; del os.environ['SPEEDY_BRANCH']; print(popup.sign_name()); print(popup.sign_html())",
        engine,
      ],
      // The program, the session's folder and its branch after the branch mark, as the footer has them.
      { env: { ...process.env, PYTHONIOENCODING: "utf-8", SPEEDY_APP: "OpenCode", SPEEDY_PLACE: "~/proyectos", SPEEDY_BRANCH: "main" } },
    )
    expect(said.stdout.toString().trim().split(/\r?\n/)).toEqual([
      "OpenCode - ~/proyectos ⎇ main",
      "OpenCode - ~/proyectos ⎇ main - iTerm2 <x>",
      "1 1 False",
      "OpenCode - ~/proyectos - iTerm2 <x>",
      '<span class="sign-app">OpenCode</span> - <span class="sign-place">~/proyectos</span> - iTerm2 &lt;x&gt;',
    ])
    // Each part in its color: the program in orange, the folder and the branch as the footer has them.
    const style = await Bun.file(join(engine, "popup.css")).text()
    expect(style).toContain("#popup-sign .sign-app { color: #ffa94d; }")
    expect(style).toContain("#popup-sign .sign-place { color: #5fd7ff; }")
    expect(style).toContain("#popup-sign .sign-branch { color: #d787ff; }")
    // owner.ps1 reads the window of the mod's console, and lets go of that console at once.
    const owner = await Bun.file(join(engine, "owner.ps1")).text()
    expect(owner).toContain("AttachConsole($id)")
    expect(owner).toContain("GetAncestor($console, 3)")
    expect(owner).toContain("SetWindowLongPtrW")
  })

  test.skipIf(process.platform !== "win32")("a Windows popup's signature is drawn in parts, each in its color, as the footer has them", () => {
    const said = Bun.spawnSync(
      [
        POWERSHELL,
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `[Console]::OutputEncoding = [Text.Encoding]::UTF8; . '${join(engine, "owner.ps1")}'; $terminalName = 'Windows Terminal'; @(Get-PopupSignRuns) | ForEach-Object { $_.Text + '|' + $_.Color }; '=' + (Get-PopupSignText)`,
      ],
      { env: { ...process.env, SPEEDY_APP: "OpenCode", SPEEDY_PLACE: "~\\proyectos", SPEEDY_BRANCH: "main" } },
    )
    const lines = said.stdout.toString().replace(/\d\d:\d\d/g, "HH:mm").split(/\r?\n/).filter(Boolean)
    expect(lines).toEqual([
      " |#868e96",
      "OpenCode|#ffa94d",
      " - |#868e96",
      "~\\proyectos|#5fd7ff",
      " \u2387 main|#d787ff",
      " - |#868e96",
      "Windows Terminal|#868e96",
      " - |#868e96",
      "HH:mm|#868e96",
      " |#868e96",
      "= OpenCode - ~\\proyectos \u2387 main - Windows Terminal - HH:mm ",
    ])
  })

  test("on macOS a popup with no terminal found (no AppKit here, over ssh, under tmux) shows whatever is in front, as before", () => {
    const said = Bun.spawnSync([
      python ?? "python",
      "-c",
      "import sys; sys.path.insert(0, sys.argv[1]); import popup; print(popup.terminal_app() is None, popup.belongs_in_front())",
      engine,
    ])
    expect(said.stdout.toString().trim()).toBe("True True")
  })

  test("on macOS the popups show while the window in front is their terminal's, from the screen's windows front to back", () => {
    // The window server's list, front to back: the menu bar and a popup float above the normal layer; a window
    // too small or clear to be seen is not the one in front.
    const TERMINAL = 100
    const OWN = 200
    const window = (pid: number, layer = 0, width = 800, alpha = 1) => ({ kCGWindowOwnerPID: pid, kCGWindowLayer: layer, kCGWindowAlpha: alpha, kCGWindowBounds: { X: 0, Y: 0, Width: width, Height: 600 } })
    const cases = {
      terminalInFront: [window(1, 24), window(OWN, 3), window(TERMINAL), window(300)],
      otherInFront: [window(OWN, 3), window(300), window(TERMINAL)],
      // Minimized, hidden or on another space: none of its windows is on the screen.
      terminalGone: [window(300)],
      tinyOrClearFirst: [window(400, 0, 10), window(500, 0, 800, 0), window(TERMINAL)],
      nothing: [],
    }
    const said = Bun.spawnSync([
      python ?? "python",
      "-c",
      "import json, sys; sys.path.insert(0, sys.argv[1]); import popup; cases = json.loads(sys.argv[2]); print(json.dumps({name: [popup.front_owner(windows), popup.popups_wanted(windows, 100, 200)] for name, windows in cases.items()}))",
      engine,
      JSON.stringify(cases),
    ])
    expect(JSON.parse(said.stdout.toString())).toEqual({
      terminalInFront: [TERMINAL, true],
      otherInFront: [300, false],
      terminalGone: [300, false],
      tinyOrClearFirst: [TERMINAL, true],
      nothing: [0, false],
    })
  })
})
