# The terminal a popup belongs to, for the speedy-code mod's popups (view_file.ps1, view.ps1, dialog.ps1): they
# dot-source this file. A popup owned by the terminal's window stands above that window and no other: another
# program in front covers it, and it goes and comes back with the terminal when that is minimized and
# restored. It opens on the terminal's screen, and its bottom line says whose it is and the time.
#
# The tabs of a terminal share its window, and two terminals can both be in sight: so a popup also shows only
# while the person is in its own session (see "Whether the person is in the popup's terminal").
#
# The window is the one of the console the mod runs in, the popup's parent: the popup lets go of its own
# console and takes the parent's for a moment (AttachConsole), reads its window and lets go of it again, so
# a Ctrl+C there never reaches the popup. In Windows Terminal that window is a pseudo one that the terminal's
# own window owns (GetAncestor GA_ROOTOWNER); in the old console it is the console window itself. Other terminals
# (herdr, VS Code, Alacritty) give their consoles no window: theirs is the one of the first program up the line of
# processes that has one. One that cannot be found leaves the popup as before: above every window, on the
# pointer's screen.
#
# The P/Invoke is emitted at run time, which costs nothing, where Add-Type would start the C# compiler.

$terminalWindow = [IntPtr]::Zero
# The programs whose windows are terminals, by their process; the old console's, by its window's class.
$terminalPrograms = @('WindowsTerminal', 'conhost', 'OpenConsole', 'herdr-app', 'alacritty', 'wezterm-gui', 'mintty', 'ghostty', 'kitty', 'rio', 'warp', 'Hyper', 'Tabby', 'ConEmu', 'ConEmu64', 'putty', 'MobaXterm', 'FluentTerminal.App')

# The window of the terminal that process `id` runs in, up the line of processes: the one shown for its console
# (`console` gives it: zero when it shows none, nothing when the program has no console), else the program's own, of
# `windows`. A program in a console is no terminal, whatever windows it has (PowerShell can have one of no size),
# nor is the desktop, where the line ends.
function Find-TerminalWindow([int]$id, $processes, $windows, [scriptblock]$console) {
  $child = $null
  for ($step = 0; $step -lt 16; $step++) {
    $one = $processes[$id]
    # One started after its child only has the number of the parent that ended.
    if (-not $one -or $one.Name -eq 'explorer.exe' -or ($child -and $one.CreationDate -gt $child.CreationDate)) { break }
    $own = $windows[$id]
    if ($own -and $terminalPrograms -contains [IO.Path]::GetFileNameWithoutExtension($one.Name)) { return $own }
    $shown = & $console $id
    if ($null -ne $shown -and $shown -ne [IntPtr]::Zero) { return $shown }
    if ($null -eq $shown -and $own) { return $own }
    $child = $one
    $id = [int]$one.ParentProcessId
  }
  [IntPtr]::Zero
}

# Whether herdr is shown on this computer in a terminal no window is found of (`hc attach` in a multiplexer): its own
# program, started by one that is still there and is not herdr's. Its server is none, nor is an `hc` run in one of its
# terminals, nor another computer's herdr, over ssh.
function Test-HerdrAttached($processes) {
  foreach ($one in @($processes.Values)) {
    if ($one.Name -notin @('hc.exe', 'herdr-core.exe')) { continue }
    $isClient = $false
    $child = $one
    for ($step = 0; $step -lt 16; $step++) {
      $parent = $processes[[int]$child.ParentProcessId]
      if (-not $parent -or $parent.CreationDate -gt $child.CreationDate) { break }
      $isClient = $parent.Name -notin @('hc.exe', 'herdr-core.exe', 'herdr-app.exe') -and $parent.Name -notlike 'sshd*'
      if (-not $isClient) { break }
      $child = $parent
    }
    if ($isClient) { return $true }
  }
  $false
}

# A session of herdr's whose window is closed: it is looked for until it is back (Find-LostTerminal).
$terminalLost = $false
try {
  $ownerAssembly = [AppDomain]::CurrentDomain.DefineDynamicAssembly((New-Object System.Reflection.AssemblyName('SpeedyOwnerNative')), [System.Reflection.Emit.AssemblyBuilderAccess]::Run)
  $ownerModule = $ownerAssembly.DefineDynamicModule('SpeedyOwnerNative')
  $ownerType = $ownerModule.DefineType('SpeedyOwnerNative.Calls', [System.Reflection.TypeAttributes]'Public, Class')
  $ownerCalls = @(
    @('FreeConsole', 'kernel32.dll', [bool], [Type[]]@()),
    @('AttachConsole', 'kernel32.dll', [bool], [Type[]]@([int])),
    @('GetConsoleWindow', 'kernel32.dll', [IntPtr], [Type[]]@()),
    @('GetAncestor', 'user32.dll', [IntPtr], [Type[]]@([IntPtr], [int])),
    @('IsWindowVisible', 'user32.dll', [bool], [Type[]]@([IntPtr])),
    @('SetWindowLongPtrW', 'user32.dll', [IntPtr], [Type[]]@([IntPtr], [int], [IntPtr])),
    @('SetForegroundWindow', 'user32.dll', [bool], [Type[]]@([IntPtr])),
    @('AllowSetForegroundWindow', 'user32.dll', [bool], [Type[]]@([int])),
    @('GetWindowThreadProcessId', 'user32.dll', [uint32], [Type[]]@([IntPtr], [uint32].MakeByRefType())),
    @('GetForegroundWindow', 'user32.dll', [IntPtr], [Type[]]@()),
    @('GetClassNameW', 'user32.dll', [int], [Type[]]@([IntPtr], [System.Text.StringBuilder], [int])),
    @('ShowWindow', 'user32.dll', [bool], [Type[]]@([IntPtr], [int])),
    @('IsIconic', 'user32.dll', [bool], [Type[]]@([IntPtr])),
    @('IsWindow', 'user32.dll', [bool], [Type[]]@([IntPtr])),
    @('GetWindowLongPtrW', 'user32.dll', [IntPtr], [Type[]]@([IntPtr], [int])),
    @('GetTopWindow', 'user32.dll', [IntPtr], [Type[]]@([IntPtr])),
    @('GetWindow', 'user32.dll', [IntPtr], [Type[]]@([IntPtr], [int])),
    @('GetWindowRect', 'user32.dll', [bool], [Type[]]@([IntPtr], [int[]])),
    @('DwmGetWindowAttribute', 'dwmapi.dll', [int], [Type[]]@([IntPtr], [int], [int].MakeByRefType(), [int])),
    @('DwmSetWindowAttribute', 'dwmapi.dll', [int], [Type[]]@([IntPtr], [int], [int].MakeByRefType(), [int]))
  )
  foreach ($call in $ownerCalls) {
    $method = $ownerType.DefinePInvokeMethod($call[0], $call[1], [System.Reflection.MethodAttributes]'Public, Static, PinvokeImpl', [System.Reflection.CallingConventions]::Standard, $call[2], $call[3], [System.Runtime.InteropServices.CallingConvention]::Winapi, [System.Runtime.InteropServices.CharSet]::Unicode)
    # What each call answers is its own, not an HRESULT to turn into an exception.
    $method.SetImplementationFlags([System.Reflection.MethodImplAttributes]::PreserveSig)
  }
  $ownerNative = $ownerType.CreateType()
  # The window shown for the console of process `id` (-1, ATTACH_PARENT_PROCESS: the one that started this
  # one), or zero; nothing when it has no console. GA_ROOTOWNER: the window that owns the console's, all the way up;
  # the console's own when none does. A console with no window shown (one a program started hidden) is no terminal.
  function Get-ConsoleTerminal([int]$id) {
    [void]$ownerNative::FreeConsole()
    if (-not $ownerNative::AttachConsole($id)) { return }
    $console = $ownerNative::GetConsoleWindow()
    [void]$ownerNative::FreeConsole()
    if ($console -eq [IntPtr]::Zero) { return [IntPtr]::Zero }
    $root = $ownerNative::GetAncestor($console, 3)
    if ($root -ne [IntPtr]::Zero -and $ownerNative::IsWindowVisible($root)) { return $root }
    [IntPtr]::Zero
  }
  function Get-ProcessTable {
    $all = @{}
    foreach ($one in Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, CreationDate) { $all[[int]$one.ProcessId] = $one }
    $all
  }
  # Each program's window, by its process: the first of its own from the front back that is shown (a minimized one
  # is), has a size, belongs to no other window and is no tool's (WS_EX_TOOLWINDOW).
  function Get-ProgramWindows {
    $found = @{}
    $id = [uint32]0
    $edges = New-Object 'int[]' 4
    $one = $ownerNative::GetTopWindow([IntPtr]::Zero)
    for ($count = 0; $count -lt 5000 -and $one -ne [IntPtr]::Zero; $count++) {
      if ($ownerNative::IsWindowVisible($one) -and $ownerNative::GetWindow($one, 4) -eq [IntPtr]::Zero -and
          ($ownerNative::GetWindowLongPtrW($one, -20).ToInt64() -band 0x80) -eq 0 -and $ownerNative::GetWindowRect($one, $edges) -and $edges[2] -gt $edges[0] -and $edges[3] -gt $edges[1]) {
        [void]$ownerNative::GetWindowThreadProcessId($one, [ref]$id)
        if (-not $found.ContainsKey([int]$id)) { $found[[int]$id] = $one }
      }
      $one = $ownerNative::GetWindow($one, 2)
    }
    $found
  }
  # herdr keeps its terminals in a server that outlives its window, so the line of processes can end before it: its
  # app's window then, else the console one of its terminals is shown in (`hc attach`).
  function Find-HerdrWindow($windows) {
    foreach ($one in @(Get-Process -Name 'herdr-app' -ErrorAction SilentlyContinue)) { if ($windows[$one.Id]) { return $windows[$one.Id] } }
    foreach ($one in @(Get-Process -Name 'hc', 'herdr-core' -ErrorAction SilentlyContinue)) {
      $shown = Get-ConsoleTerminal $one.Id
      if ($null -ne $shown -and $shown -ne [IntPtr]::Zero) { return $shown }
    }
    [IntPtr]::Zero
  }
  # The mod's console first, the popup's parent; else up the line of processes.
  $shown = Get-ConsoleTerminal -1
  if ($null -ne $shown) { $terminalWindow = $shown }
  if ($terminalWindow -eq [IntPtr]::Zero) {
    $processes = Get-ProcessTable
    $windows = Get-ProgramWindows
    $terminalWindow = Find-TerminalWindow ([int]$processes[$PID].ParentProcessId) $processes $windows { param($id) Get-ConsoleTerminal $id }
    if ($terminalWindow -eq [IntPtr]::Zero -and $env:HC_TERMINAL_ID) {
      $terminalWindow = Find-HerdrWindow $windows
      $terminalLost = $terminalWindow -eq [IntPtr]::Zero -and -not (Test-HerdrAttached $processes)
    }
  }
} catch {
  $terminalWindow = [IntPtr]::Zero
}

# The program a window is of, by its process.
function Get-WindowProgram([IntPtr]$window) {
  $id = [uint32]0
  [void]$ownerNative::GetWindowThreadProcessId($window, [ref]$id)
  [int]$id
}
$terminalId = if ($terminalWindow -ne [IntPtr]::Zero) { Get-WindowProgram $terminalWindow } else { 0 }

# Whether a window is Windows Terminal's or the old console's.
function Test-ConsoleWindow([IntPtr]$window) {
  $class = New-Object System.Text.StringBuilder 128
  [void]$ownerNative::GetClassNameW($window, $class, 128)
  $class.ToString() -in @('ConsoleWindowClass', 'CASCADIA_HOSTING_WINDOW_CLASS')
}

# The terminal's name, as its program calls itself (Windows Terminal), for a popup's signature;
# empty with no terminal found.
function Get-TerminalName {
  if ($terminalWindow -eq [IntPtr]::Zero) { return '' }
  try {
    $id = [uint32]0
    [void]$ownerNative::GetWindowThreadProcessId($terminalWindow, [ref]$id)
    $program = Get-Process -Id $id -ErrorAction Stop
    # Windows Terminal calls itself its host; the old console's window is its host's, a console all the same.
    switch ($program.ProcessName) {
      'WindowsTerminal' { return 'Windows Terminal' }
      'conhost' { return 'Consola' }
      'herdr-app' { return 'Herdr' }
    }
    if ($program.Description) { [string]$program.Description } else { [string]$program.ProcessName }
  } catch { '' }
}
$terminalName = Get-TerminalName

# A popup's signature, at the right of its bottom line: the program it belongs to (Claude Code, OpenCode:
# $env:SPEEDY_APP), the session's folder with its git branch after the branch mark, as the footer has them
# ($env:SPEEDY_PLACE, $env:SPEEDY_BRANCH), the terminal's name and the time, hours and minutes. What is not
# known is left out. Its runs, each with its color: the program in orange, the folder and the branch in the
# footer's colors, the rest in grey. [char] keeps the file ASCII.
$popupSignColors = @{ App = '#ffa94d'; Place = '#5fd7ff'; Branch = '#d787ff'; Rest = '#868e96' }
function Get-PopupSignRuns {
  $run = { param($text, $color) [pscustomobject]@{ Text = [string]$text; Color = $popupSignColors[$color] } }
  $parts = New-Object System.Collections.Generic.List[object]
  if ($env:SPEEDY_APP) { $parts.Add(@(& $run $env:SPEEDY_APP 'App')) }
  if ($env:SPEEDY_PLACE) {
    $place = @(& $run $env:SPEEDY_PLACE 'Place')
    if ($env:SPEEDY_BRANCH) { $place += & $run " $([char]0x2387) $($env:SPEEDY_BRANCH)" 'Branch' }
    $parts.Add($place)
  }
  if ($terminalName) { $parts.Add(@(& $run $terminalName 'Rest')) }
  $parts.Add(@(& $run (Get-Date).ToString('HH:mm') 'Rest'))
  & $run ' ' 'Rest'
  for ($at = 0; $at -lt $parts.Count; $at++) {
    if ($at -gt 0) { & $run ' - ' 'Rest' }
    $parts[$at]
  }
  & $run ' ' 'Rest'
}

function Get-PopupSignText {
  -join @(Get-PopupSignRuns | ForEach-Object { $_.Text })
}

# The signature's font, made once: measured with and drawn with.
$popupSignFont = $null
function Get-PopupSignFont {
  if (-not $script:popupSignFont) { $script:popupSignFont = New-Object System.Drawing.Font('Segoe UI', 9) }
  $script:popupSignFont
}

# The room the signature takes on the bottom line, with a gap at each side.
function Get-PopupSignWidth {
  [System.Windows.Forms.TextRenderer]::MeasureText((Get-PopupSignText), (Get-PopupSignFont)).Width + 24
}

# Puts the signature where it goes: its right end `reserve` pixels before the bottom line's free end (what a
# popup draws there itself, as the viewer's second close mark), its middle on the line.
function Set-PopupSign($form, $sign, [int]$reserve = 0) {
  if (-not $sign) { return }
  $at = $sign.Tag
  $at.Reserve = $reserve
  $middle = $form.ClientSize.Height - $at.Contour - [int]($at.Line / 2)
  $sign.Location = New-Object System.Drawing.Point(($form.ClientSize.Width - $at.Contour - $at.Inset - $reserve - $sign.PreferredWidth), ($middle - [int]($sign.PreferredHeight / 2)))
}

# Draws the signature's runs on its label, one after another, each in its color, the whole in its middle.
function Show-PopupSignRuns($label, $graphics) {
  $flags = [System.Windows.Forms.TextFormatFlags]'NoPadding, NoPrefix, SingleLine, VerticalCenter, PreserveGraphicsClipping'
  $runs = @(Get-PopupSignRuns)
  $font = Get-PopupSignFont
  $tall = New-Object System.Drawing.Size([int]::MaxValue, $label.Height)
  $widths = @($runs | ForEach-Object { [System.Windows.Forms.TextRenderer]::MeasureText($graphics, $_.Text, $font, $tall, $flags).Width })
  $x = [int][Math]::Max(0, ($label.Width - ($widths | Measure-Object -Sum).Sum) / 2)
  for ($at = 0; $at -lt $runs.Count; $at++) {
    $room = New-Object System.Drawing.Rectangle($x, 0, ($widths[$at] + 2), $label.Height)
    [System.Windows.Forms.TextRenderer]::DrawText($graphics, $runs[$at].Text, $font, $room, [System.Drawing.ColorTranslator]::FromHtml($runs[$at].Color), $flags)
    $x += $widths[$at]
  }
}

# The signature on a popup's bottom line, on black, cutting it as the title cuts the top one. `contour` and
# `line` are the frame's widths, `inset` the gap kept from the corner. Its time follows the clock, and its
# place the popup's size: one sized after this, or by hand, keeps it on its line.
function Add-PopupSign($form, [int]$contour, [int]$line, [int]$inset = 12) {
  $sign = New-Object System.Windows.Forms.Label
  $sign.Text = Get-PopupSignText
  $sign.AutoSize = $true
  $sign.Name = 'speedy-sign'
  $sign.Font = Get-PopupSignFont
  # The label's own text goes unseen, black on black: it sizes the label, and its runs are drawn over it.
  $sign.ForeColor = [System.Drawing.Color]::Black
  $sign.BackColor = [System.Drawing.Color]::Black
  $sign.Add_Paint({ param($label, $e) Show-PopupSignRuns $label $e.Graphics })
  $sign.Tag = @{ Contour = $contour; Line = $line; Inset = $inset; Reserve = 0; Form = $form }
  $form.Controls.Add($sign)
  $sign.BringToFront()
  Set-PopupSign $form $sign
  $form.Add_SizeChanged({ foreach ($one in $this.Controls) { if ($one.Name -eq 'speedy-sign') { Set-PopupSign $this $one $one.Tag.Reserve } } })
  $clock = New-Object System.Windows.Forms.Timer
  $clock.Interval = 5000
  $clock.Tag = $sign
  $clock.Add_Tick({
    $shown = $this.Tag
    $now = Get-PopupSignText
    if ($shown.Text -ne $now) { $shown.Text = $now; Set-PopupSign $shown.Tag.Form $shown $shown.Tag.Reserve }
  })
  $form.Add_FormClosed({ $clock.Stop() }.GetNewClosure())
  $clock.Start()
  $sign
}

# The screen's working area a popup opens on: the terminal's (minimized, the one it goes back to), else the pointer's.
$popupArea = $null
function Get-PopupArea {
  $screen = if ($terminalWindow -ne [IntPtr]::Zero) { [System.Windows.Forms.Screen]::FromHandle($terminalWindow) }
            else { [System.Windows.Forms.Screen]::FromPoint([System.Windows.Forms.Cursor]::Position) }
  $script:popupArea = $screen.WorkingArea
  $script:popupArea
}

# A popup from one screen's area to another's, at the same place of it.
function Move-ToArea($form, $was, $now) {
  $along = { param([int]$at, [int]$start, [int]$room, [int]$newStart, [int]$newRoom) $newStart + [int][Math]::Max(0, ($at - $start) * $newRoom / [Math]::Max(1, $room)) }
  $form.Location = New-Object System.Drawing.Point(
    (& $along $form.Left $was.Left ($was.Width - $form.Width) $now.Left ($now.Width - $form.Width)),
    (& $along $form.Top $was.Top ($was.Height - $form.Height) $now.Top ($now.Height - $form.Height)))
}

# Whether the person is in the popup's terminal. Its session keeps a small file ($env:SPEEDY_HERE) that says
# `here` or `away`, as its terminal gets and loses the focus; a terminal that does not tell it leaves the file
# out, and its popups are as before. The terminal loses the focus to its own popups too: the one in front
# writes its process beside the file (`.front`), and takes it back once it is not.
#
# While the session says `away` and what is in front is a terminal (its own, on another tab; another one), its
# popups are out of sight and their sound waits; they are back, and it goes on, as soon as the person is. Any
# other program in front leaves them as they are: a sound goes on under a browser. With its terminal minimized (or on
# another virtual desktop) a popup is out of sight and waits too. One opened while the person
# is in another terminal starts out of sight, takes nothing, and does not sound: it is there, paused, when they
# come. One that comes by itself, an answer read ($env:SPEEDY_CAME), does so too while they are in any other program.
#
# Some terminals (herdr) tell a session that its tab was left, but not that their window was: the popup sees that by
# itself (Get-PopupSaid), and tells its session (`OnPlace`, with whether the person is out of the terminal's window).
function New-PopupWatch { @{ Hidden = $false; Count = 0; Arrived = $false; Place = ''; Front = ''; OnHide = $null; OnShow = $null; OnPlace = $null; IsOut = $null; OutCount = 0; Looks = 0; Clients = $null; NextTable = 0; OtherCount = 0; IsUnseen = $false; Timer = $null; Moved = @{} } }
$popupWatch = New-PopupWatch

# Whether the popup can tell its terminal's window from the others. One closed since the popup was made is waited for
# (its number is kept); one closed before, by what came by itself.
function Test-TerminalKnown { $terminalWindow -ne [IntPtr]::Zero -or ($terminalLost -and [bool]$env:SPEEDY_CAME) }

# What counts as said by the session: `away` too when its terminal's window is not the one in front.
function Get-PopupSaid([string]$said, [string]$place, [bool]$isKnown) {
  if ($said -eq 'here' -and $isKnown -and $place -notin @('own', 'terminal')) { return 'away' }
  $said
}

# One look, ten times a second: what the session says, the process of its popup in front, and whose window is
# in front: `own` (this popup), `terminal` (its terminal's), `other` (another terminal's) or '' (no terminal's);
# `gone` when its terminal's is not on the screen. Another tab or terminal is seen at the second look. A terminal just come back in front is given eight: the
# word that the person is in this session, and not in another tab of it, is on its way.
function Step-PopupWatch($watch, [string]$said, [string]$front, [string]$place) {
  if (($place -eq 'terminal' -and $watch.Place -ne 'terminal') -or ($watch.Front -and -not $front)) { $watch.Arrived = $true }
  $watch.Place = $place
  $watch.Front = $front
  if ($said -ne 'away' -or $front) {
    $watch.Count = 0
    if ($said -ne 'away') { $watch.Arrived = $false }
    $watch.Hidden = $false
    return
  }
  if ($place -notin @('terminal', 'other', 'gone')) { $watch.Count = 0; return }
  $watch.Count++
  if ($watch.Count -ge $(if ($watch.Arrived) { 8 } else { 2 })) { $watch.Hidden = $true }
}

# What a small file says, '' when there is none. Its session writes it at any moment: it is read with the file open
# to whoever writes it (File.ReadAllText refuses them, and a pause or a focus said right then would be lost).
function Read-PopupWord([string]$file) {
  if (-not $file) { return '' }
  try {
    $stream = New-Object IO.FileStream $file, 'Open', 'Read', 'ReadWrite, Delete'
    try { (New-Object IO.StreamReader $stream).ReadToEnd().Trim() } finally { $stream.Dispose() }
  } catch { '' }
}

# The process of the session's popup in front, '' with none: one that ended there left its own behind.
function Read-PopupFront {
  $front = Read-PopupWord "$($env:SPEEDY_HERE).front"
  if ($front -and $front -ne "$PID" -and -not (Get-Process -Id $front -ErrorAction SilentlyContinue)) { return '' }
  $front
}

# Whether a popup made now is for a person who is elsewhere.
function Test-PopupAway {
  if (-not $env:SPEEDY_HERE -or (Read-PopupFront)) { return $false }
  # From one window to another there is none in front for a moment.
  for ($try = 0; $try -lt 5 -and $ownerNative -and (Get-FrontWindow) -eq [IntPtr]::Zero; $try++) { Start-Sleep -Milliseconds 20 }
  $said = Read-PopupWord $env:SPEEDY_HERE
  $place = try { Update-TerminalWindow $said 1; Get-PopupPlace } catch { '' }
  if ((Get-PopupSaid $said $place (Test-TerminalKnown)) -ne 'away') { return $false }
  [bool]$env:SPEEDY_CAME -or $place -in @('terminal', 'other', 'gone')
}

# How the sound of a popup starts, by what its control file says ($word): `pause`, for the person to press play, when
# they were not there for it; `late`, the same where its session did not know it; `wait` while they are elsewhere: it
# goes on by itself once they are back; else `play`.
function Get-PopupStart([string]$word) {
  if ($word -eq 'pause') { return 'pause' }
  $isAway = Test-PopupAway
  if (-not $popupWatch.Hidden -and -not $isAway) { return 'play' }
  # Gone since the popup's form was made: out of sight from the first look on, until they are back.
  $popupWatch.Hidden = $true
  if ($isAway -and $env:SPEEDY_CAME -and (Read-PopupWord $env:SPEEDY_HERE) -eq 'here') { return 'late' }
  'wait'
}

# Whether the terminal's window is on the screen: neither minimized, nor closed, nor on another virtual desktop
# (DWMWA_CLOAKED).
function Test-TerminalShown {
  if ($ownerNative::IsIconic($terminalWindow) -or -not $ownerNative::IsWindowVisible($terminalWindow)) { return $false }
  $cloaked = 0
  try { [void]$ownerNative::DwmGetWindowAttribute($terminalWindow, 14, [ref]$cloaked, 4) } catch { }
  $cloaked -eq 0
}

function Get-FrontWindow { $ownerNative::GetForegroundWindow() }
# The window in front, or the one that owns it, all the way up.
function Get-FrontRoot { $ownerNative::GetAncestor((Get-FrontWindow), 3) }
$popupRoots = @{}
# Whose window is in front (Step-PopupWatch).
function Get-PopupPlace {
  if ((Test-TerminalKnown) -and ($terminalLost -or -not (Test-TerminalShown))) { return 'gone' }
  $front = Get-FrontWindow
  if ($front -eq [IntPtr]::Zero) { return '' }
  $id = [uint32]0
  [void]$ownerNative::GetWindowThreadProcessId($front, [ref]$id)
  if ([int]$id -eq $PID) { return 'own' }
  # Another popup is its terminal's window's, as this one is.
  $root = Get-FrontRoot
  if ($terminalWindow -ne [IntPtr]::Zero -and $root -eq $terminalWindow) { return 'terminal' }
  if (-not $popupRoots.ContainsKey($root)) {
    # Another window of its terminal's program (VS Code) has terminals of its own.
    $id = Get-WindowProgram $root
    $program = try { (Get-Process -Id $id -ErrorAction Stop).ProcessName } catch { '' }
    $popupRoots[$root] = if (($id -and $id -eq $terminalId) -or (Test-ConsoleWindow $root) -or $program -in $terminalPrograms) { 'other' } else { '' }
  }
  $popupRoots[$root]
}

# This process's popups out of sight, or back, with no one's focus taken. A presentation is put off the screen:
# hidden, it would end.
function Hide-Popups {
  foreach ($one in @([System.Windows.Forms.Application]::OpenForms)) {
    if (-not $one.Visible) { continue }
    $isOff = $popupWatch.Moved.ContainsKey($one)
    if (-not $isOff) { $popupWatch.Moved[$one] = $one.Location }
    if (-not $one.Modal) { [void]$ownerNative::ShowWindow($one.Handle, 0) }
    elseif (-not $isOff) { $one.Location = New-Object System.Drawing.Point(-32000, -32000) }
  }
}
function Show-Popups {
  # The ones no one saw yet come up on their terminal's screen, which can be another one since they were made.
  $was = $popupArea
  $now = if ($popupWatch.IsUnseen -and $was -and $terminalWindow -ne [IntPtr]::Zero) { Get-PopupArea } else { $was }
  foreach ($one in @($popupWatch.Moved.Keys)) {
    if ($one.IsDisposed) { continue }
    if ($one.Modal) { $one.Location = $popupWatch.Moved[$one] }
    if ($now -ne $was) { Move-ToArea $one $was $now }
    if (-not $one.Modal) { [void]$ownerNative::ShowWindow($one.Handle, 8) }
  }
  $popupWatch.Moved = @{}
  $popupWatch.IsUnseen = $false
}

# The popups are of this window from now on.
function Set-TerminalWindow([IntPtr]$window) {
  $script:terminalWindow = $window
  $script:terminalId = Get-WindowProgram $window
  $script:terminalLost = $false
  $script:terminalName = Get-TerminalName
  $popupRoots.Clear()
  foreach ($one in @([System.Windows.Forms.Application]::OpenForms)) {
    $one.TopMost = $false
    if ($one.IsHandleCreated) { [void]$ownerNative::SetWindowLongPtrW($one.Handle, -8, $terminalWindow) }
  }
}

# A program can have several windows, each with terminals of its own (VS Code, WezTerm), and the line of processes says
# only which program it is: the session's window is the one in front while the session says `here`. It is taken at the
# eighth look, as the word that the person left for another of its windows is on its way. The console says which window
# of Windows Terminal's it is.
function Update-TerminalWindow([string]$said, [int]$looks = 8) {
  $isOther = $false
  if ($said -eq 'here' -and $terminalId) {
    $front = Get-FrontRoot
    $isOther = $front -ne [IntPtr]::Zero -and $front -ne $terminalWindow -and (Get-WindowProgram $front) -eq $terminalId -and -not (Test-ConsoleWindow $front)
  }
  $popupWatch.OtherCount = if ($isOther) { $popupWatch.OtherCount + 1 } else { 0 }
  if ($popupWatch.OtherCount -ge $looks) { Set-TerminalWindow $front; $popupWatch.OtherCount = 0 }
}

# herdr's window open again: the popups are its own from now on. herdr shown where no window is found: they are as any
# other's there. That one is a process of herdr's started since: the line of every process, slow to read, is read again
# then, and else twice a minute.
function Find-LostTerminal {
  $clients = @(Get-Process -Name 'hc', 'herdr-core' -ErrorAction SilentlyContinue | ForEach-Object { $_.Id } | Sort-Object) -join ' '
  $isSame = $clients -eq $popupWatch.Clients -and $popupWatch.Looks -lt $popupWatch.NextTable
  if ($isSame -and -not (Get-Process -Name 'herdr-app', 'hc' -ErrorAction SilentlyContinue)) { return }
  $found = Find-HerdrWindow (Get-ProgramWindows)
  if ($found -ne [IntPtr]::Zero) { Set-TerminalWindow $found; return }
  if ($isSame) { return }
  $isAttached = Test-HerdrAttached (Get-ProcessTable)
  $popupWatch.Clients = $clients
  $popupWatch.NextTable = $popupWatch.Looks + 300
  if (-not $isAttached) { return }
  $script:terminalWindow = [IntPtr]::Zero
  $script:terminalId = 0
  $script:terminalLost = $false
  foreach ($one in @([System.Windows.Forms.Application]::OpenForms)) { $one.TopMost = $true }
}

function Update-PopupWatch {
  if ($env:HC_TERMINAL_ID -and $terminalWindow -ne [IntPtr]::Zero -and -not $ownerNative::IsWindow($terminalWindow)) { $script:terminalLost = $true }
  if ($terminalLost -and $popupWatch.Looks++ % 10 -eq 0) { Find-LostTerminal }
  $said = Read-PopupWord $env:SPEEDY_HERE
  Update-TerminalWindow $said
  # Not known yet whose the window in front is: all stays as it was until then, less than a second.
  if ($popupWatch.OtherCount) { return }
  $file = "$($env:SPEEDY_HERE).front"
  $place = Get-PopupPlace
  $front = Read-PopupFront
  if ($place -eq 'own' -and $front -ne "$PID") { [IO.File]::WriteAllText($file, "$PID"); $front = "$PID" }
  elseif ($place -ne 'own' -and $front -eq "$PID") { [IO.File]::WriteAllText($file, ''); $front = '' }
  $before = $popupWatch.Hidden
  $isKnown = Test-TerminalKnown
  # Told at the second look, the first time too.
  $isOut = $isKnown -and $place -notin @('own', 'terminal')
  $popupWatch.OutCount = if ($isOut -eq $popupWatch.IsOut) { 0 } else { $popupWatch.OutCount + 1 }
  if ($popupWatch.OutCount -ge 2) {
    $popupWatch.IsOut = $isOut
    if ($popupWatch.OnPlace) { & $popupWatch.OnPlace $isOut }
  }
  Step-PopupWatch $popupWatch (Get-PopupSaid $said $place $isKnown) $front $place
  if ($popupWatch.Hidden) {
    # At every look: a terminal minimized and back brings its popups with it.
    Hide-Popups
    if (-not $before -and $popupWatch.OnHide) { & $popupWatch.OnHide }
  } elseif ($before) {
    Show-Popups
    if ($popupWatch.OnShow) { & $popupWatch.OnShow }
  }
}

# The form a popup that comes by itself, or takes a while, is made on. One made while the person is elsewhere never takes the focus as it is shown
# (Form.ShowWithoutActivation, which only a class made from Form can say).
$quietForm = $null
function New-PopupForm {
  if (-not (Test-PopupAway)) { return New-Object System.Windows.Forms.Form }
  try {
    if (-not $script:quietForm) {
      $type = $ownerModule.DefineType('SpeedyOwnerNative.QuietForm', [System.Reflection.TypeAttributes]'Public, Class', [System.Windows.Forms.Form])
      $said = $type.DefineMethod('get_ShowWithoutActivation', [System.Reflection.MethodAttributes]'Family, Virtual, HideBySig, SpecialName', [bool], [Type[]]@())
      $code = $said.GetILGenerator()
      $code.Emit([System.Reflection.Emit.OpCodes]::Ldc_I4_1)
      $code.Emit([System.Reflection.Emit.OpCodes]::Ret)
      $script:quietForm = $type.CreateType()
    }
    [Activator]::CreateInstance($script:quietForm)
  } catch { New-Object System.Windows.Forms.Form }
}

# A popup just shown takes the keys, but for one shown while the person is elsewhere.
function Enter-Popup($form) {
  if (-not $popupWatch.Hidden) { $form.Activate() }
}

# The look at the person's terminal, from the first form of this process on, while its session tells of it.
function Start-PopupWatch($form) {
  if (-not $env:SPEEDY_HERE -or -not $ownerNative) { return }
  if ($form.GetType().Name -eq 'QuietForm') {
    # Not painted until it is out of sight (DWMWA_CLOAK): the form's first show is only for its own sake.
    $popupWatch.Hidden = $true
    $popupWatch.IsUnseen = $true
    $form.Add_HandleCreated({ $on = 1; try { [void]$ownerNative::DwmSetWindowAttribute($this.Handle, 13, [ref]$on, 4) } catch { } })
    $form.Add_Shown({
      Hide-Popups
      $off = 0
      try { [void]$ownerNative::DwmSetWindowAttribute($this.Handle, 13, [ref]$off, 4) } catch { }
      if ($popupWatch.OnHide) { & $popupWatch.OnHide }
    })
  }
  if ($popupWatch.Timer) { return }
  $popupWatch.Timer = New-Object System.Windows.Forms.Timer
  $popupWatch.Timer.Interval = 100
  $popupWatch.Timer.Add_Tick({
    try { Update-PopupWatch } catch { }
    if ($popupWatch.IsSwept) { return }
    $popupWatch.IsSwept = $true
    try { Clear-StaleFiles (Split-Path $env:SPEEDY_HERE) } catch { }
  })
  $popupWatch.Timer.Start()
}

# The files the sessions left beside this one's, of sounds and terminals long gone (a program that was killed
# removes none): the ones with a name of the mod's own, a week old. Looked for once, with the popup already up.
function Clear-StaleFiles([string]$folder) {
  $before = [DateTime]::UtcNow.AddDays(-7)
  foreach ($path in [IO.Directory]::GetFiles($folder, '*-*.txt*')) {
    if ([IO.Path]::GetFileName($path) -notmatch '^(here|popup|clip|control|listen)-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.txt(\.front)?$') { continue }
    try { if ([IO.File]::GetLastWriteTimeUtc($path) -lt $before) { [IO.File]::Delete($path) } } catch { }
  }
}

# A form owned by the terminal's window (GWLP_HWNDPARENT), now and whenever its handle is made again; with no
# terminal found, above every window, as before. It goes and comes with the person, too.
function Set-PopupOwner($form) {
  Start-PopupWatch $form
  $form.TopMost = $terminalWindow -eq [IntPtr]::Zero
  if ($form.TopMost -and -not $terminalLost) { return }
  # WinForms gives a form out of the taskbar a hidden owner of its own as it is shown: the terminal takes its
  # place once the form is up, and again whenever it is shown anew.
  $form.Add_HandleCreated({ if ($terminalWindow -ne [IntPtr]::Zero) { [void]$ownerNative::SetWindowLongPtrW($this.Handle, -8, $terminalWindow) } })
  $form.Add_VisibleChanged({ if ($this.Visible -and $terminalWindow -ne [IntPtr]::Zero) { [void]$ownerNative::SetWindowLongPtrW($this.Handle, -8, $terminalWindow) } })
  if ($form.IsHandleCreated -and $terminalWindow -ne [IntPtr]::Zero) { [void]$ownerNative::SetWindowLongPtrW($form.Handle, -8, $terminalWindow) }
}
