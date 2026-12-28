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
    { name: "its terminal minimized: gone, until it is back", looks: [["here", "", "terminal"], ["away", "", "gone"], ["away", "", "gone"], ["away", "", ""], ["here", "", "terminal"]], hidden: [false, false, true, true, false] },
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

  /** What the session's file says, whose window is in front, whether the popup knows its terminal's: what counts as said. */
  const SAID: [word: string, place: string, isKnown: boolean, said: string][] = [
    ["here", "terminal", true, "here"],
    ["here", "own", true, "here"],
    // herdr tells its sessions of a change of tab, not that its window is left: the popup sees it.
    ["here", "", true, "away"],
    ["here", "other", true, "away"],
    ["here", "gone", true, "away"],
    ["here", "", false, "here"],
    ["here", "other", false, "here"],
    ["away", "terminal", true, "away"],
    ["", "other", true, ""],
  ]

  test.skipIf(process.platform !== "win32")("a Windows popup whose terminal's window is not in front takes the person for gone, whatever the session says", () => {
    const said = Bun.spawnSync(
      [POWERSHELL, "-NoProfile", "-NonInteractive", "-Command", `. '${join(engine, "owner.ps1")}'; foreach ($one in (ConvertFrom-Json $env:SAID)) { "[$(Get-PopupSaid $one[0] $one[1] $one[2])]" }`],
      { env: { ...process.env, SAID: JSON.stringify(SAID) } },
    )
    expect(said.stdout.toString().split(/\r?\n/).filter(Boolean)).toEqual(SAID.map((one) => `[${one[3]}]`))
  })

  test("a macOS popup, the same of its terminal's window", () => {
    const said = Bun.spawnSync(
      [python ?? "python", "-c", "import json, os, sys; sys.path.insert(0, sys.argv[1]); import popup\nfor word, place, known, _ in json.loads(os.environ['SAID']): print('[%s]' % popup.said_now(word, place, known))", engine],
      { env: { ...process.env, SAID: JSON.stringify(SAID) } },
    )
    expect(said.stdout.toString().split(/\r?\n/).filter(Boolean)).toEqual(SAID.map((one) => `[${one[3]}]`))
  })

  test.skipIf(process.platform !== "win32")("a Windows popup finds the window its session runs in, up the line of processes", () => {
    // Each process: its number, its parent's, its program, when it started; `console` the window of its console (0: none
    // shown; left out: it has no console), `window` the program's own window in front.
    type Process = [id: number, parent: number, program: string, born: number, windows?: { console?: number; window?: number }]
    const herdr: Process[] = [
      [10, 9, "claude.exe", 7, { console: 0 }],
      // PowerShell with a window of its own: it runs in a console, so that is not a terminal's.
      [9, 8, "pwsh.exe", 6, { console: 0, window: 901 }],
      [8, 7, "herdr-core.exe", 5, { console: 0 }],
      [7, 6, "herdr-core.exe", 4, { console: 0 }],
      [6, 1, "herdr-app.exe", 3, { window: 600 }],
      [1, 0, "explorer.exe", 1, { window: 100 }],
    ]
    const cases: { name: string; processes: Process[]; found: number }[] = [
      { name: "a console with a window", processes: [[10, 9, "claude.exe", 7, { console: 500 }], [9, 1, "WindowsTerminal.exe", 2, { window: 500 }]], found: 500 },
      { name: "herdr", processes: herdr, found: 600 },
      { name: "herdr, started from a console", processes: [...herdr.filter(([id]) => id !== 1), [1, 0, "pwsh.exe", 1, { console: 700 }]], found: 600 },
      { name: "a terminal that took the console it was started from", processes: [[10, 9, "claude.exe", 7, { console: 0 }], [9, 1, "alacritty.exe", 2, { console: 700, window: 800 }]], found: 800 },
      { name: "nothing but the desktop", processes: [[10, 9, "claude.exe", 7, { console: 0 }], [9, 1, "pwsh.exe", 2, { console: 0 }], [1, 0, "explorer.exe", 1, { window: 100 }]], found: 0 },
      { name: "a parent that ended, its number taken by another program", processes: [[10, 9, "claude.exe", 7, { console: 0 }], [9, 1, "chrome.exe", 8, { window: 300 }]], found: 0 },
    ]
    const said = Bun.spawnSync(
      [
        POWERSHELL,
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `. '${join(engine, "owner.ps1")}'; foreach ($case in (ConvertFrom-Json $env:CASES)) {
          $processes = @{}; $windows = @{}; $consoles = @{}
          foreach ($one in $case.processes) {
            $processes[[int]$one[0]] = [pscustomobject]@{ ProcessId = $one[0]; ParentProcessId = $one[1]; Name = $one[2]; CreationDate = [datetime]::new(2026, 1, $one[3]) }
            if ($one[4].window) { $windows[[int]$one[0]] = [IntPtr][int]$one[4].window }
            if ($null -ne $one[4].console) { $consoles[[int]$one[0]] = [IntPtr][int]$one[4].console }
          }
          [string](Find-TerminalWindow 10 $processes $windows { param($id) $consoles[$id] })
        }`,
      ],
      { env: { ...process.env, CASES: JSON.stringify(cases) } },
    )
    const lines = said.stdout.toString().split(/\r?\n/).filter(Boolean)
    expect(cases.map((one, at) => `${one.name}: ${lines[at]}`)).toEqual(cases.map((one) => `${one.name}: ${one.found}`))
  }, 20000)

  test.skipIf(process.platform !== "win32")("a program with several windows: the popup is of the one in front while its session says `here`", () => {
    // Windows 11 and 12 are of one program (7), 13 of another; `looks` in a row at the window in front.
    const cases: { name: string; said: string; front: number; looks: number; isConsole?: boolean; owner: number }[] = [
      { name: "the session's other window in front", said: "here", front: 12, looks: 8, owner: 12 },
      { name: "the word that they left is on its way", said: "here", front: 12, looks: 7, owner: 11 },
      { name: "they are in another session's window", said: "away", front: 12, looks: 20, owner: 11 },
      { name: "another program", said: "here", front: 13, looks: 20, owner: 11 },
      { name: "none in front", said: "here", front: 0, looks: 20, owner: 11 },
      { name: "the console told the window for sure", said: "here", front: 12, looks: 20, isConsole: true, owner: 11 },
    ]
    const said = Bun.spawnSync(
      [
        POWERSHELL,
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `. '${join(engine, "owner.ps1")}'; Add-Type -AssemblyName System.Windows.Forms
        function Get-FrontRoot { [IntPtr]$case.front }
        function Get-WindowProgram($window) { switch ([int]$window) { 0 { 0 } 13 { 9 } default { 7 } } }
        function Test-ConsoleWindow { [bool]$case.isConsole }
        foreach ($case in (ConvertFrom-Json $env:CASES)) {
          $terminalWindow = [IntPtr]11; $terminalId = 7; $popupWatch = New-PopupWatch
          for ($look = 0; $look -lt $case.looks; $look++) { Update-TerminalWindow $case.said }
          "$($case.name): $terminalWindow"
        }
        # As a popup is made there is one look: the window in front is the session's.
        $case = @{ front = 12 }; $terminalWindow = [IntPtr]11; Update-TerminalWindow 'here' 1; "made: $terminalWindow"`,
      ],
      { env: { ...process.env, CASES: JSON.stringify(cases) } },
    )
    expect(said.stdout.toString().split(/\r?\n/).filter(Boolean)).toEqual([...cases.map((one) => `${one.name}: ${one.owner}`), "made: 12"])
  }, 20000)

  test.skipIf(process.platform !== "win32")("herdr attached where no window is found is told from its server, and from an `hc` run in one of its terminals", () => {
    type Process = [id: number, parent: number, program: string, born: number]
    const server: Process[] = [
      // Started by an `hc` that ended: its number is another program's by now.
      [100, 50, "herdr-core.exe", 3],
      [50, 1, "chrome.exe", 9],
      [101, 100, "herdr-core.exe", 4],
      [102, 101, "pwsh.exe", 5],
      [103, 102, "hc.exe", 6],
    ]
    const app: Process[] = [[60, 1, "herdr-app.exe", 2], [61, 60, "herdr-core.exe", 3]]
    const attached: Process[] = [[70, 1, "wezterm-mux-server.exe", 2], [71, 70, "pwsh.exe", 3], [72, 71, "hc.exe", 4]]
    // The herdr of another computer, over ssh: no one sees it on this one's screen.
    const remote: Process[] = [[80, 1, "sshd.exe", 2], [81, 80, "cmd.exe", 3], [82, 81, "herdr-core.exe", 4]]
    const cases = [server, [...server, ...app], [...server, ...attached], [...server, ...remote]]
    const said = Bun.spawnSync(
      [
        POWERSHELL,
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `. '${join(engine, "owner.ps1")}'; foreach ($case in (ConvertFrom-Json $env:CASES)) {
          $processes = @{ 1 = [pscustomobject]@{ ProcessId = 1; ParentProcessId = 0; Name = 'explorer.exe'; CreationDate = [datetime]::new(2026, 1, 1) } }
          foreach ($one in $case) { $processes[[int]$one[0]] = [pscustomobject]@{ ProcessId = $one[0]; ParentProcessId = $one[1]; Name = $one[2]; CreationDate = [datetime]::new(2026, 1, $one[3]) } }
          [string](Test-HerdrAttached $processes)
        }`,
      ],
      { env: { ...process.env, CASES: JSON.stringify(cases) } },
    )
    expect(said.stdout.toString().split(/\r?\n/).filter(Boolean)).toEqual(["False", "False", "True", "False"])
  }, 20000)

  test.skipIf(process.platform !== "win32")("herdr's window closed with its popup up: it waits, its session told, until herdr is open again", () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-closed-"))
    try {
      // The session is told nothing: it goes on saying that they are here.
      writeFileSync(join(folder, "here.txt"), "here")
      const said = Bun.spawnSync(
        [
          POWERSHELL,
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          // The windows are real ones, never shown.
          `. '${join(engine, "owner.ps1")}'; Add-Type -AssemblyName System.Windows.Forms
          $first = New-Object System.Windows.Forms.Form; $second = New-Object System.Windows.Forms.Form
          $terminalWindow = $first.Handle; $terminalLost = $false; $open = $first.Handle; $places = @()
          function Test-TerminalShown { $true }
          function Get-FrontWindow { $terminalWindow }
          function Get-FrontRoot { $terminalWindow }
          function Get-ProgramWindows { @{} }
          function Find-HerdrWindow { $open }
          function Get-Process { [pscustomobject]@{ Id = 7; ProcessName = 'herdr-app' } }
          function Test-HerdrAttached { $false }
          function Get-ProcessTable { @{} }
          $popupWatch.OnPlace = { param($isOut) $script:places += $isOut }
          function Show-Looks([int]$count) { for ($i = 0; $i -lt $count; $i++) { Update-PopupWatch }; "$($popupWatch.Hidden) $terminalLost $places" }
          Show-Looks 5
          $first.Dispose(); $open = [IntPtr]::Zero; Show-Looks 15
          $open = $second.Handle; Show-Looks 15
          "$($terminalWindow -eq $second.Handle)"`,
        ],
        { env: { ...process.env, HC_TERMINAL_ID: "t1", SPEEDY_CAME: "", SPEEDY_HERE: join(folder, "here.txt") } },
      )
      expect([said.stderr.toString(), ...said.stdout.toString().split(/\r?\n/).filter(Boolean)]).toEqual(["", "False False False", "True True False True", "False False False True False", "True"])
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 20000)

  test.skipIf(process.platform !== "win32")("with herdr closed the line of every process is read again as a process of herdr's starts, by either name, and else twice a minute", () => {
    const said = Bun.spawnSync([
      POWERSHELL,
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `. '${join(engine, "owner.ps1")}'; Add-Type -AssemblyName System.Windows.Forms
      $running = @(@(7, 'hc'), @(8, 'herdr-core')); $tables = 0; $isAttached = $false; $terminalLost = $true
      function Get-Process([string[]]$Name) { foreach ($one in $running) { if ($one[1] -in $Name) { [pscustomobject]@{ Id = $one[0] } } } }
      function Get-ProgramWindows { @{} }
      function Find-HerdrWindow { [IntPtr]::Zero }
      function Get-ProcessTable { $script:tables++; @{} }
      function Test-HerdrAttached { $isAttached }
      function Show-Looks { for ($i = 0; $i -lt 5; $i++) { if ($terminalLost) { Find-LostTerminal } }; $popupWatch.Looks += 50; "$tables $terminalLost" }
      Show-Looks
      $running = @(, @(8, 'herdr-core')); Show-Looks
      # Half a minute later, 300 looks: one not known as attached at first is.
      foreach ($time in 1..6) { Show-Looks }
      # Attached by herdr-core alone, with no hc.
      $isAttached = $true; $running = @(@(8, 'herdr-core'), @(9, 'herdr-core')); Show-Looks`,
    ])
    expect([said.stderr.toString(), ...said.stdout.toString().split(/\r?\n/).filter(Boolean)]).toEqual(["", "1 True", "2 True", ...Array(5).fill("2 True"), "3 True", "4 False"])
  }, 20000)

  test.skipIf(process.platform !== "win32")("the popups no one saw yet come up on their terminal's screen, every one of them, each in its place", () => {
    const said = Bun.spawnSync([
      POWERSHELL,
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `. '${join(engine, "owner.ps1")}'; Add-Type -AssemblyName System.Windows.Forms, System.Drawing
      $terminalWindow = [IntPtr]11; $popupArea = New-Object System.Drawing.Rectangle(0, 0, 1000, 800); $popupWatch.IsUnseen = $true
      function Get-PopupArea { $script:popupArea = New-Object System.Drawing.Rectangle(2000, 0, 500, 400); $script:popupArea }
      $forms = foreach ($at in 100, 400) { [pscustomobject]@{ Left = $at; Top = 100; Width = 200; Height = 100; Modal = $true; IsDisposed = $false; Location = $null } }
      foreach ($form in $forms) { $popupWatch.Moved[$form] = New-Object System.Drawing.Point($form.Left, $form.Top) }
      Show-Popups; foreach ($form in $forms) { "$($form.Location.X),$($form.Location.Y)" }`,
    ])
    expect(said.stdout.toString().split(/\r?\n/).filter(Boolean)).toEqual(["2038,43", "2150,43"])
  }, 20000)

  test.skipIf(process.platform !== "win32")("until it is known whose another window of the program is, its popup stays as it was and tells nothing", () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-doubt-"))
    try {
      const said = Bun.spawnSync(
        [
          POWERSHELL,
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          // Windows 11 and 12 are of one program (7).
          `. '${join(engine, "owner.ps1")}'; Add-Type -AssemblyName System.Windows.Forms
          function Test-TerminalShown { $true }; function Get-FrontWindow { [IntPtr]$front }; function Get-FrontRoot { [IntPtr]$front }; function Get-WindowProgram { 7 }
          function Show-Looks([int]$window, [string]$word, [int]$count) {
            $script:front = $window; [IO.File]::WriteAllText($env:SPEEDY_HERE, $word)
            for ($i = 0; $i -lt $count; $i++) { Update-PopupWatch }; "$word $window $($popupWatch.Hidden) of $terminalWindow $places"
          }
          foreach ($isLeft in $false, $true) {
            Set-TerminalWindow ([IntPtr]11); $popupWatch = New-PopupWatch; $places = @(); $popupWatch.OnPlace = { param($isOut) $script:places += $isOut }
            Show-Looks 11 'here' 3; Show-Looks 12 'here' 7
            if ($isLeft) { Show-Looks 12 'away' 3; Show-Looks 11 'here' 1 } else { Show-Looks 12 'here' 3 }
          }`,
        ],
        { env: { ...process.env, HC_TERMINAL_ID: "", SPEEDY_CAME: "", SPEEDY_HERE: join(folder, "here.txt") } },
      )
      expect([said.stderr.toString(), ...said.stdout.toString().split(/\r?\n/).filter(Boolean)]).toEqual([
        "",
        // The session goes on in that window: the popup goes with it.
        ...["here 11 False of 11 False", "here 12 False of 11 False", "here 12 False of 12 False"],
        // The word that they left it was on its way.
        ...["here 11 False of 11 False", "here 12 False of 11 False", "away 12 True of 11 False True", "here 11 False of 11 False True"],
      ])
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 20000)

  test.skipIf(process.platform !== "win32")("another terminal of the same program, in its window or in another one, is another terminal, in an editor (VS Code) too: the popup waits", () => {
    const said = Bun.spawnSync([
      POWERSHELL,
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `. '${join(engine, "owner.ps1")}'
      # Windows 11 and 12 are of one program (7), 13 of another (9).
      function Test-TerminalShown { $true }; function Get-FrontWindow { [IntPtr]$front }; function Get-FrontRoot { [IntPtr]$front }
      function Get-WindowProgram($window) { if ([int]$window -eq 13) { 9 } else { 7 } }
      function Get-Process($Id) { [pscustomobject]@{ Id = $Id; ProcessName = $(if ($Id -eq 9) { 'chrome' } else { $program }) } }
      foreach ($program in 'WindowsTerminal', 'Code') { foreach ($left in 11, 12, 13) {
        Set-TerminalWindow ([IntPtr]11); $watch = New-PopupWatch
        "$program $left $(@(foreach ($said in 'here', 'away', 'away', 'here') { $front = if ($said -eq 'here') { 11 } else { $left }; Step-PopupWatch $watch $said '' (Get-PopupPlace); [int]$watch.Hidden }))"
      } }
      # The terminal's window is now of another program: what was told of the others is told again.
      function Get-WindowProgram($window) { if ([int]$window -eq 14) { 5 } else { 7 } }
      Set-TerminalWindow ([IntPtr]14); $front = 12; "[$(Get-PopupPlace)]"`,
    ])
    expect(said.stdout.toString().split(/\r?\n/).filter(Boolean)).toEqual([...["WindowsTerminal", "Code"].flatMap((program) => [`${program} 11 0 0 1 0`, `${program} 12 0 0 1 0`, `${program} 13 0 0 0 0`]), "[]"])
  }, 20000)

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
      const start = (here: string, word: string, place = "terminal", came = "1") => {
        writeFileSync(join(folder, "here.txt"), here)
        const said = Bun.spawnSync(
          [POWERSHELL, "-NoProfile", "-NonInteractive", "-Command", `. '${join(engine, "owner.ps1")}'; $terminalWindow = [IntPtr]1; $terminalId = 0; function Get-PopupPlace { '${place}' }; "$(Get-PopupStart '${word}') $($popupWatch.Hidden)"; $popupWatch.Hidden = $true; Get-PopupStart '${word}'`],
          { env: { ...process.env, SPEEDY_HERE: join(folder, "here.txt"), SPEEDY_CAME: came } },
        )
        return said.stdout.toString().split(/\r?\n/).filter(Boolean)
      }
      // The second of each: its form was made for a person elsewhere, who may be back by now.
      expect(start("here", "play")).toEqual(["play False", "wait"])
      expect(start("away", "play")).toEqual(["wait True", "wait"])
      expect(start("away", "pause")).toEqual(["pause False", "pause"])
      expect(start("here", "pause")).toEqual(["pause False", "pause"])
      // The session took the person for present, but its terminal's window is not in front: it came late.
      expect(start("here", "play", "")).toEqual(["late True", "late"])
      expect(start("here", "play", "gone")).toEqual(["late True", "late"])
      // One the person asked for sounds under another program; with its terminal minimized it waits for it.
      expect(start("here", "play", "", "")).toEqual(["play False", "wait"])
      expect(start("here", "play", "gone", "")).toEqual(["wait True", "wait"])
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 40000)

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
herdr = types.SimpleNamespace(processIdentifier=lambda: 111, isTerminated=lambda: False)
popup.terminal_app = lambda: herdr
popup.screen_windows = lambda: []
popup.popups_wanted = lambda *all: popup.front_place() in ('own', 'terminal')
popup.front_place = lambda *all: 'terminal'
told = []
popup.on_away.append(told.append)
out = []
popup.on_place.append(out.append)
said('away'); popup.veil(types.SimpleNamespace(uid='u'))
if back != 'after': said('here')
popup.follow_terminal(); time.sleep(0.5)
if back == 'after':
    print(window.alpha, window.visible, told); said('here'); time.sleep(0.5)
print(window.alpha, window.visible, told)
if back == 'minimized':
    # The session goes on saying that the person is there, as herdr's do.
    popup.front_place = lambda *all: 'gone'; time.sleep(0.5); print(window.visible, told, out)
    popup.front_place = lambda *all: ''; time.sleep(0.5); print(window.visible, told, out)
    popup.front_place = lambda *all: 'terminal'; time.sleep(0.5); print(window.visible, told, out)
if back == 'other':
    # Another terminal in front: its sound waits; under a browser it goes on, out of sight.
    popup.front_place = lambda *all: 'other'; said('away'); time.sleep(0.5); print(window.visible, told)
    popup.front_place = lambda *all: 'terminal'; said('here'); time.sleep(0.5); print(window.visible, told)
    popup.front_place = lambda *all: ''; said('away'); time.sleep(0.5); print(window.visible, told)
if back == 'closed':
    # herdr's app closed with the popup up, and open again: another process of it.
    os.environ['HC_TERMINAL_ID'] = 't1'; opened = []
    popup.herdr_app = lambda: opened[0] if opened else None
    herdr.isTerminated = lambda: True; time.sleep(0.5); print(window.visible, told, out)
    opened.append(types.SimpleNamespace(processIdentifier=lambda: 222, isTerminated=lambda: False)); time.sleep(1.5); print(window.visible, told, out)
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
      // Its terminal minimized, it is gone and its sound waits, whatever is in front meanwhile; back, it goes on.
      expect(run("minimized")).toEqual(["", "1 True [False]", "False [False, True] [False, True]", "False [False, True] [False, True]", "True [False, True, False] [False, True, False]"])
      expect(run("other")).toEqual(["", "1 True [False]", "False [False, True]", "True [False, True, False]", "False [False, True, False]"])
      expect(run("closed")).toEqual(["", "1 True [False]", "False [False, True] [False, True]", "True [False, True, False] [False, True, False]"])
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 20000)

  test("on macOS a terminal none of whose windows is on the screen is gone; herdr's, closed, is waited for by what comes by itself", () => {
    const window = (pid: number, name: string, width = 800) => ({ kCGWindowOwnerPID: pid, kCGWindowOwnerName: name, kCGWindowLayer: 0, kCGWindowAlpha: 1, kCGWindowBounds: { X: 0, Y: 0, Width: width, Height: 600 } })
    const lists = [
      [window(100, "Herdr"), window(300, "Safari")],
      [window(300, "Safari"), window(100, "Herdr")],
      [window(400, "Ghostty"), window(100, "Herdr")],
      [window(300, "Safari")],
      // Minimized, an app can keep a tiny window of its own.
      [window(300, "Safari"), window(100, "Herdr", 10)],
    ]
    const script = `
import json, os, sys
sys.path.insert(0, sys.argv[1]); import popup
print([popup.front_place(windows, 100, 200, False) for windows in json.loads(sys.argv[2])], popup.front_place(json.loads(sys.argv[2])[1], 0, 200, False))
os.environ.pop('SPEEDY_CAME', None); popup.screen_windows = lambda: json.loads(sys.argv[2])[3]
for herdr, came in (('', '1'), ('t6', ''), ('t6', '1')):
    os.environ.update(HC_TERMINAL_ID=herdr, SPEEDY_CAME=came)
    print(popup.is_lost(None), popup.is_known(None), [popup.place_now(None)])
print(popup.along(100, 0, 1000, 2000, 500), popup.along(-50, 0, 1000, 2000, 500), popup.along(10, 0, 0, 5, 100))`
    const said = Bun.spawnSync([python ?? "python", "-c", script, engine, JSON.stringify(lists)])
    expect([said.stderr.toString(), ...said.stdout.toString().split(/\r?\n/).filter(Boolean)]).toEqual([
      "",
      "['terminal', '', 'other', 'gone', 'gone'] ",
      "False False ['']",
      "True False ['']",
      "True True ['gone']",
      "2050.0 2000 1005.0",
    ])
  })

  test("on macOS herdr attached in another terminal is that terminal's; attached where no window is found, the popup is as before", () => {
    const ps = [
      "    1     0 /sbin/launchd",
      // The server and what it holds: no one is attached by them, nor by an `hc` run in one of its terminals.
      "  100     1 /Users/me/.local/bin/herdr-core",
      "  101   100 /Users/me/.local/share/herdr-core/active/Herdr Core.app/Contents/MacOS/herdr-core",
      "  102   101 -zsh",
      "  103   102 /Users/me/.local/bin/hc",
    ]
    const attached = ["  200     1 /Applications/Ghostty.app/Contents/MacOS/ghostty", "  201   200 -zsh", "  202   201 /Users/me/.local/bin/hc"]
    // The herdr of another computer, over ssh: no one sees it on this one's screen.
    const remote = ["  300     1 /usr/sbin/sshd", "  301   300 /usr/libexec/sshd-session", "  302   301 -zsh", "  303   302 /Users/me/.local/bin/herdr-core"]
    const script = `
import json, os, sys, types
sys.path.insert(0, sys.argv[1]); import popup
class Nowhere:
    @staticmethod
    def runningApplicationsWithBundleIdentifier_(name): return []
sys.modules['AppKit'] = types.SimpleNamespace(NSRunningApplication=Nowhere)
os.environ.update(HC_TERMINAL_ID='t6', SPEEDY_CAME='1')
for lines, found in json.loads(sys.argv[2]):
    popup.subprocess.run = lambda *all, **more: types.SimpleNamespace(stdout='\\n'.join(lines) + '\\n')
    popup.terminal_app = lambda start=None: 'the app of %d' % start if found else None
    print(popup.herdr_clients(), popup.herdr_app(), popup.is_lost(popup.herdr_app()))`
    const said = Bun.spawnSync([python ?? "python", "-c", script, engine, JSON.stringify([[ps, true], [[...ps, ...attached], true], [[...ps, ...attached], false], [[...ps, ...remote], false]])])
    expect([said.stderr.toString(), ...said.stdout.toString().split(/\r?\n/).filter(Boolean)]).toEqual(["", "[] None True", "[202] the app of 202 False", "[202] None False", "[] None True"])
  })

  test("a macOS popup's sound: it waits for a person who left as it opened, and goes on by itself; one that came late waits for their press", () => {
    const folder = mkdtempSync(join(tmpdir(), "speedy-start-"))
    try {
      const script = `
import os, sys, types
sys.path.insert(0, sys.argv[1])
import popup, view_file
os.environ.update(SPEEDY_HERE=os.path.join(sys.argv[2], 'here.txt'), SPEEDY_CONTROL=os.path.join(sys.argv[2], 'control.txt'), SPEEDY_CAME='1')
popup.terminal_app = lambda: types.SimpleNamespace(processIdentifier=lambda: 111)
popup.screen_windows = lambda: []
for here, word, place in (('here', 'play', 'terminal'), ('away', 'play', 'terminal'), ('away', 'pause', 'terminal'), ('here', 'play', ''), ('here', 'play', 'gone')):
    popup.front_place = lambda *all: place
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
        // The session took the person for present, but its terminal's window is not in front: it came late, and says so.
        "media late",
        "(True, True) (False, []) [{'away': True}]",
        "media late",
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
