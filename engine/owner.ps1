# The terminal a popup belongs to, for the speedy-code mod's popups (view_file.ps1, view.ps1, dialog.ps1): they
# dot-source this file. A popup owned by the terminal's window stands above that window and no other: another
# program in front covers it, and it goes and comes back with the terminal when that is minimized and
# restored. It opens on the terminal's screen, and its bottom line says whose it is and the time.
#
# The window is the one of the console the mod runs in, the popup's parent: the popup lets go of its own
# console and takes the parent's for a moment (AttachConsole), reads its window and lets go of it again, so
# a Ctrl+C there never reaches the popup. In Windows Terminal that window is a pseudo one that the terminal's
# own window owns (GetAncestor GA_ROOTOWNER); in the old console it is the console window itself. One that
# cannot be found, or is not shown, leaves the popup as before: above every window, on the pointer's screen.
#
# The P/Invoke is emitted at run time, which costs nothing, where Add-Type would start the C# compiler.

$terminalWindow = [IntPtr]::Zero
try {
  $ownerAssembly = [AppDomain]::CurrentDomain.DefineDynamicAssembly((New-Object System.Reflection.AssemblyName('SpeedyOwnerNative')), [System.Reflection.Emit.AssemblyBuilderAccess]::Run)
  $ownerType = $ownerAssembly.DefineDynamicModule('SpeedyOwnerNative').DefineType('SpeedyOwnerNative.Calls', [System.Reflection.TypeAttributes]'Public, Class')
  $ownerCalls = @(
    @('FreeConsole', 'kernel32.dll', [bool], [Type[]]@()),
    @('AttachConsole', 'kernel32.dll', [bool], [Type[]]@([int])),
    @('GetConsoleWindow', 'kernel32.dll', [IntPtr], [Type[]]@()),
    @('GetAncestor', 'user32.dll', [IntPtr], [Type[]]@([IntPtr], [int])),
    @('IsWindowVisible', 'user32.dll', [bool], [Type[]]@([IntPtr])),
    @('SetWindowLongPtrW', 'user32.dll', [IntPtr], [Type[]]@([IntPtr], [int], [IntPtr])),
    @('SetForegroundWindow', 'user32.dll', [bool], [Type[]]@([IntPtr])),
    @('AllowSetForegroundWindow', 'user32.dll', [bool], [Type[]]@([int])),
    @('GetWindowThreadProcessId', 'user32.dll', [uint32], [Type[]]@([IntPtr], [uint32].MakeByRefType()))
  )
  foreach ($call in $ownerCalls) {
    $method = $ownerType.DefinePInvokeMethod($call[0], $call[1], [System.Reflection.MethodAttributes]'Public, Static, PinvokeImpl', [System.Reflection.CallingConventions]::Standard, $call[2], $call[3], [System.Runtime.InteropServices.CallingConvention]::Winapi, [System.Runtime.InteropServices.CharSet]::Unicode)
    # What each call answers is its own, not an HRESULT to turn into an exception.
    $method.SetImplementationFlags([System.Reflection.MethodImplAttributes]::PreserveSig)
  }
  $ownerNative = $ownerType.CreateType()
  # The window shown for the console of process `id` (-1, ATTACH_PARENT_PROCESS: the one that started this
  # one), or zero. GA_ROOTOWNER: the window that owns the console's, all the way up; the console's own when
  # none does. A console with no window shown (one a program started hidden) is no terminal.
  function Get-ConsoleTerminal([int]$id) {
    [void]$ownerNative::FreeConsole()
    if (-not $ownerNative::AttachConsole($id)) { return [IntPtr]::Zero }
    $console = $ownerNative::GetConsoleWindow()
    [void]$ownerNative::FreeConsole()
    if ($console -eq [IntPtr]::Zero) { return [IntPtr]::Zero }
    $root = $ownerNative::GetAncestor($console, 3)
    if ($root -ne [IntPtr]::Zero -and $ownerNative::IsWindowVisible($root)) { return $root }
    [IntPtr]::Zero
  }
  # The mod's console first, the popup's parent; else, past a hidden one between them, up the line of
  # processes to the first whose console is shown.
  $terminalWindow = Get-ConsoleTerminal -1
  if ($terminalWindow -eq [IntPtr]::Zero) {
    $parents = @{}
    foreach ($one in Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId) { $parents[[int]$one.ProcessId] = [int]$one.ParentProcessId }
    $id = $parents[$PID]
    for ($step = 0; $step -lt 8 -and $id -and $terminalWindow -eq [IntPtr]::Zero; $step++) {
      $terminalWindow = Get-ConsoleTerminal $id
      $id = $parents[$id]
    }
  }
} catch {
  $terminalWindow = [IntPtr]::Zero
}

# The terminal's name, as its program calls itself (Windows Terminal), for a popup's signature;
# empty with no terminal found.
$terminalName = ''
if ($terminalWindow -ne [IntPtr]::Zero) {
  try {
    $terminalPid = [uint32]0
    [void]$ownerNative::GetWindowThreadProcessId($terminalWindow, [ref]$terminalPid)
    $terminalProcess = Get-Process -Id $terminalPid -ErrorAction Stop
    $terminalName = if ($terminalProcess.Description) { [string]$terminalProcess.Description } else { [string]$terminalProcess.ProcessName }
    # Windows Terminal calls itself its host; the old console's window is its host's, a console all the same.
    if ($terminalProcess.ProcessName -eq 'WindowsTerminal') { $terminalName = 'Windows Terminal' }
    if ($terminalProcess.ProcessName -eq 'conhost') { $terminalName = 'Consola' }
  } catch { $terminalName = '' }
}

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

# The screen's working area a popup opens on: the terminal's, else the pointer's.
function Get-PopupArea {
  if ($terminalWindow -ne [IntPtr]::Zero) { return [System.Windows.Forms.Screen]::FromHandle($terminalWindow).WorkingArea }
  [System.Windows.Forms.Screen]::FromPoint([System.Windows.Forms.Cursor]::Position).WorkingArea
}

# A form owned by the terminal's window (GWLP_HWNDPARENT), now and whenever its handle is made again; with no
# terminal found, above every window, as before.
function Set-PopupOwner($form) {
  if ($terminalWindow -eq [IntPtr]::Zero) { $form.TopMost = $true; return }
  $form.TopMost = $false
  # WinForms gives a form out of the taskbar a hidden owner of its own as it is shown: the terminal takes its
  # place once the form is up, and again whenever it is shown anew.
  $form.Add_HandleCreated({ [void]$ownerNative::SetWindowLongPtrW($this.Handle, -8, $terminalWindow) })
  $form.Add_VisibleChanged({ if ($this.Visible) { [void]$ownerNative::SetWindowLongPtrW($this.Handle, -8, $terminalWindow) } })
  if ($form.IsHandleCreated) { [void]$ownerNative::SetWindowLongPtrW($form.Handle, -8, $terminalWindow) }
}
