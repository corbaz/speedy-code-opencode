import { describe, expect, test } from "bun:test"
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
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

  /** What a session says of its terminal's focus, whether a popup of its own is in front, and whose window is. */
  const LOOKS: { name: string; looks: [said: string, front: string, place: string][]; hidden: boolean[] }[] = [
    { name: "a session that says nothing keeps its popups shown, whatever is in front", looks: [["", "", "terminal"], ["", "", "other"], ["", "", "other"], ["", "", "other"]], hidden: [false, false, false, false] },
    { name: "another tab of the same window: gone at the second look", looks: [["here", "", "terminal"], ["away", "", "terminal"], ["away", "", "terminal"], ["here", "", "terminal"]], hidden: [false, false, true, false] },
    { name: "another terminal's window: the same", looks: [["here", "", "terminal"], ["away", "", "other"], ["away", "", "other"], ["away", "", "other"]], hidden: [false, false, true, true] },
    { name: "a program that is no terminal hides nothing", looks: [["here", "", "terminal"], ["away", "", ""], ["away", "", ""], ["away", "", ""], ["away", "", ""]], hidden: [false, false, false, false, false] },
    { name: "from the other terminal to a browser it stays away", looks: [["here", "", "terminal"], ["away", "", "other"], ["away", "", "other"], ["away", "", ""], ["here", "", "terminal"]], hidden: [false, false, true, true, false] },
    { name: "the popup itself in front, or another of its session's", looks: [["away", "77", "own"], ["away", "78", "terminal"], ["away", "78", "terminal"], ["away", "78", "terminal"]], hidden: [false, false, false, false] },
    {
      name: "from the popup back to its terminal: the word that the person is there is waited for",
      looks: [["away", "77", "own"], ["away", "", "terminal"], ["away", "", "terminal"], ["away", "", "terminal"], ["here", "", "terminal"], ["away", "", "terminal"], ["away", "", "terminal"]],
      hidden: [false, false, false, false, false, false, true],
    },
    {
      name: "from another popup of its session back to the terminal, the same",
      looks: [["here", "", "terminal"], ["away", "78", "terminal"], ["away", "", "terminal"], ["away", "", "terminal"], ["here", "", "terminal"]],
      hidden: [false, false, false, false, false],
    },
    {
      name: "the terminal in front, but on another tab: gone once the wait is over",
      looks: [["here", "", "terminal"], ["away", "", ""], ...Array.from({ length: 8 }, (): [string, string, string] => ["away", "", "terminal"])],
      hidden: [false, false, false, false, false, false, false, false, false, true],
    },
  ]

  test.skipIf(process.platform !== "win32")("a Windows popup shows only while the person is in its terminal, or in no terminal at all", () => {
    const said = Bun.spawnSync(
      [
        POWERSHELL,
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `. '${join(engine, "owner.ps1")}'; $cases = ConvertFrom-Json $env:LOOKS; foreach ($case in $cases) { $watch = New-PopupWatch; -join @(foreach ($look in $case.looks) { Step-PopupWatch $watch $look[0] $look[1] $look[2]; [int]$watch.Hidden }) }`,
      ],
      { env: { ...process.env, LOOKS: JSON.stringify(LOOKS) } },
    )
    const lines = said.stdout.toString().split(/\r?\n/).filter(Boolean)
    expect(LOOKS.map((one, at) => `${one.name}: ${lines[at]}`)).toEqual(LOOKS.map(one => `${one.name}: ${one.hidden.map(Number).join("")}`))
  })

  test("a macOS popup, the same", () => {
    const said = Bun.spawnSync(
      [
        python ?? "python",
        "-c",
        "import json, os, sys; sys.path.insert(0, sys.argv[1]); import popup\nfor case in json.loads(os.environ['LOOKS']):\n  watch = popup.Watch()\n  print(''.join(str(int(watch.step(*look))) for look in case['looks']))",
        engine,
      ],
      { env: { ...process.env, LOOKS: JSON.stringify(LOOKS) } },
    )
    const lines = said.stdout.toString().split(/\r?\n/).filter(Boolean)
    expect(LOOKS.map((one, at) => `${one.name}: ${lines[at]}`)).toEqual(LOOKS.map(one => `${one.name}: ${one.hidden.map(Number).join("")}`))
  })

  test("a popup opened while the person is elsewhere takes nothing and starts out of sight, on both systems", async () => {
    for (const script of ["view_file.ps1", "view.ps1", "dialog.ps1"]) {
      const text = await Bun.file(join(engine, script)).text()
      expect(text).toContain("$form = New-PopupForm")
      expect(text).not.toMatch(/Add_Shown\(\{\s*\$form\.Activate\(\)/)
    }
  })

  test.skipIf(process.platform !== "win32")("a Windows popup's sound: it waits for a person who left as it opened, and goes on by itself; one that came late waits for their press", () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-start-"))
    try {
      const start = (here: string, word: string) => {
        writeFileSync(join(folder, "here.txt"), here)
        const said = Bun.spawnSync(
          [POWERSHELL, "-NoProfile", "-NonInteractive", "-Command", `. '${join(engine, "owner.ps1")}'; "$(Get-PopupStart '${word}') $($popupWatch.Hidden)"; $popupWatch.Hidden = $true; Get-PopupStart '${word}'`],
          { env: { ...process.env, SPEEDY_HERE: join(folder, "here.txt"), SPEEDY_CAME: "1" } },
        )
        return said.stdout.toString().split(/\r?\n/).filter(Boolean)
      }
      // The second of each: its form was made for a person elsewhere, who may be back by now.
      expect(start("here", "play")).toEqual(["play False", "wait"])
      expect(start("away", "play")).toEqual(["wait True", "wait"])
      expect(start("away", "pause")).toEqual(["pause False", "pause"])
      expect(start("here", "pause")).toEqual(["pause False", "pause"])
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 20000)

  test("a popup that ended in front, its process left beside the session's file, holds no other one in sight", () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-front-"))
    try {
      const here = join(folder, "here.txt")
      const read = (front: number) => {
        writeFileSync(`${here}.front`, String(front))
        const argv = process.platform === "win32"
          ? [POWERSHELL, "-NoProfile", "-NonInteractive", "-Command", `. '${join(engine, "owner.ps1")}'; "[$(Read-PopupFront)]"`]
          : [python ?? "python", "-c", "import sys; sys.path.insert(0, sys.argv[1]); import popup; print('[%s]' % popup.read_front())", engine]
        const said = Bun.spawnSync(argv, { env: { ...process.env, SPEEDY_HERE: here } })
        return said.stdout.toString().trim() + said.stderr.toString()
      }
      expect(read(process.pid)).toBe(`[${process.pid}]`)
      expect(read(Bun.spawnSync([process.execPath, "--version"]).pid)).toBe("[]")
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 20000)

  test.skipIf(process.platform !== "win32")("a Windows popup that reads its session's file never keeps the session from writing it", async () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-read-"))
    const here = join(folder, "here.txt")
    writeFileSync(here, "here")
    const reader = Bun.spawn(
      [POWERSHELL, "-NoProfile", "-NonInteractive", "-Command", `. '${join(engine, "owner.ps1")}'; 'up'; while (-not (Test-Path '${folder}\\over')) { [void](Read-PopupWord '${here}') }`],
      { stdout: "pipe" },
    )
    try {
      await reader.stdout.getReader().read()
      let refused = 0
      for (let times = 0; times < 5000; times += 1) {
        try {
          writeFileSync(here, times % 2 ? "here" : "away")
        } catch {
          refused += 1
        }
      }
      expect(refused).toBe(0)
    } finally {
      writeFileSync(join(folder, "over"), "")
      await reader.exited
      rmSync(folder, { recursive: true, force: true })
    }
  }, 20000)

  /** popup.py's watch over a window of the test's: its terminal is in front, `back` says when the person is back in it. */
  const MAC_WATCH = `
import os, sys, time, types
sys.path.insert(0, sys.argv[1])
folder, back = sys.argv[2], sys.argv[3]
here = os.path.join(folder, 'here.txt'); os.environ['SPEEDY_HERE'] = here
def said(word):
    with open(here, 'w') as file: file.write(word)
class Window:
    alpha, visible = 1, True
    def setAlphaValue_(self, alpha): self.alpha = alpha
    def isVisible(self): return self.visible
    def setAnimationBehavior_(self, how): pass
    def orderOut_(self, by): self.visible = False
    def orderFrontRegardless(self): self.visible = True
window = Window()
def module(name, **all):
    one = types.ModuleType(name); one.__dict__.update(all); sys.modules[name] = one
module('AppKit', NSApp=types.SimpleNamespace(isActive=lambda: False))
module('PyObjCTools', AppHelper=types.SimpleNamespace(callAfter=lambda work, *all: work(*all)))
module('webview'); module('webview.platforms')
module('webview.platforms.cocoa', BrowserView=types.SimpleNamespace(instances={'u': types.SimpleNamespace(window=window)}))
import popup
popup.terminal_app = lambda: types.SimpleNamespace(processIdentifier=lambda: 111)
popup.screen_windows = lambda: []
popup.popups_wanted = lambda *all: True
popup.front_place = lambda *all: 'terminal'
told = []
popup.on_away.append(told.append)
said('away'); popup.veil(types.SimpleNamespace(uid='u'))
if back == 'before': said('here')
popup.follow_terminal(); time.sleep(0.5)
if back == 'after':
    print(window.alpha, window.visible, told); said('here'); time.sleep(0.5)
print(window.alpha, window.visible, told)
`
  test("a macOS popup made while the person was elsewhere is seen as they are back, before its first look too", () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-veil-"))
    try {
      const run = (back: string) => {
        const said = Bun.spawnSync([python ?? "python", "-c", MAC_WATCH, engine, folder, back])
        return [said.stderr.toString(), ...said.stdout.toString().split(/\r?\n/).filter(Boolean)]
      }
      expect(run("before")).toEqual(["", "1 True [False]"])
      expect(run("after")).toEqual(["", "1 False [True]", "1 True [True, False]"])
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 20000)

  test("a macOS popup's sound: it waits for a person who left as it opened, and goes on by itself; one that came late waits for their press", () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-start-"))
    try {
      const script = `
import os, sys
sys.path.insert(0, sys.argv[1])
import popup, view_file
os.environ.update(SPEEDY_HERE=os.path.join(sys.argv[2], 'here.txt'), SPEEDY_CONTROL=os.path.join(sys.argv[2], 'control.txt'), SPEEDY_CAME='1')
for here, word in (('here', 'play'), ('away', 'play'), ('away', 'pause')):
    for name, text in (('here.txt', here), ('control.txt', word)):
        with open(os.path.join(sys.argv[2], name), 'w') as file: file.write(text)
    one = view_file.Popup.__new__(view_file.Popup)
    one._doc, one._window, news = {'kind': 'audio'}, None, []
    one._news = news.append
    popup.on_away.clear(); one._start()
    started = (one._doc['paused'], one._doc['away'])
    # Told before the page asked, it finds it in what it asks for; after, it is told.
    popup.on_away[0](not one._doc['away']); before = (one.asked()['away'], list(news))
    popup.on_away[0](not one._doc['away']); print(started, before, news)
`
      const said = Bun.spawnSync([python ?? "python", "-c", script, engine, folder])
      expect([said.stderr.toString(), ...said.stdout.toString().split(/\r?\n/).filter(Boolean)]).toEqual([
        "",
        "(False, False) (True, []) [{'away': False}]",
        "(False, True) (False, []) [{'away': True}]",
        "(True, True) (False, []) [{'away': True}]",
      ])
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 20000)

  test("the first popup up sweeps what killed sessions left beside its own file: the mod's own names, a week old, and nothing else", () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-sweep-"))
    const id = "0a1b2c3d-1111-2222-3333-444455556666"
    const old = [`here-${id}.txt`, `here-${id}.txt.front`, `popup-${id}.txt`, `clip-${id}.txt`, `control-${id}.txt`, `listen-${id}.txt`]
    const kept = [`popup-${id.replace("0a", "1a")}.txt`, "levels.json", "popup-notes.txt", `popup-${id}.txt.bak`, `other-${id}.txt`]
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 3600 * 1000)
    const fill = () => {
      for (const name of [...old, ...kept]) {
        writeFileSync(join(folder, name), "play")
        if (name !== kept[0]) utimesSync(join(folder, name), eightDaysAgo, eightDaysAgo)
      }
    }
    try {
      fill()
      const said = Bun.spawnSync([python ?? "python", "-c", "import sys; sys.path.insert(0, sys.argv[1]); import popup; popup.clear_stale_files(sys.argv[2])", engine, folder])
      expect([said.stderr.toString(), readdirSync(folder).sort()]).toEqual(["", [...kept].sort()])
      if (process.platform !== "win32") return
      fill()
      Bun.spawnSync([POWERSHELL, "-NoProfile", "-NonInteractive", "-Command", `. '${join(engine, "owner.ps1")}'; Clear-StaleFiles '${folder}'`])
      expect(readdirSync(folder).sort()).toEqual([...kept].sort())
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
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
