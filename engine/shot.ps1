# The capture button on Windows: a capture taken with Windows' own snipping bar, kept as a PNG.
#
# `ms-screenclip:` dims every screen and lets the person go to the one they want and mark a rectangle, a
# window or the whole screen; Windows itself leaves the image on the clipboard. This script waits for that
# image and writes it to SPEEDY_SHOT, so it can be saved later whatever the clipboard holds by then.
# The bar leaves no window in front when it goes: the one in front before it (the terminal, just clicked)
# is given the keys back.
#
# With SPEEDY_ATTACH=1 the image is then pasted in the prompt, as the image button does it: Alt+V pressed,
# and only when the window in front is the terminal this script was started from (owner.ps1), whatever was
# in front by the time PowerShell had started.
#
# Prints one line: `shot <width>x<height>` when a capture was taken, with ` attached` after it when it was
# pasted in the prompt too; `none` when none was taken (Escape, or nothing within SPEEDY_WAIT seconds);
# `error <why>` when the bar could not be opened or the image could not be kept.
#
# SPEEDY_SHOT: the PNG to write. SPEEDY_WAIT: how many seconds to wait (60 when not given).
# SPEEDY_DRY=1: the bar is not opened, for a test that puts an image on the clipboard itself.

$ErrorActionPreference = 'Stop'
# Whatever fails says why on the line the mod reads, in place of ending with nothing said.
trap { [Console]::Out.WriteLine("error $($_.Exception.Message)"); exit 1 }
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace Speedy -Name Shot -MemberDefinition @'
[DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr window, out uint process);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr window);
'@

# The program whose window is in front: the snipping bar's, while it is up.
function Front-Program {
  $id = 0
  [void][Speedy.Shot]::GetWindowThreadProcessId([Speedy.Shot]::GetForegroundWindow(), [ref]$id)
  try { (Get-Process -Id $id -ErrorAction Stop).ProcessName } catch { '' }
}

$target = $env:SPEEDY_SHOT
if (-not $target) { 'error falta SPEEDY_SHOT'; exit 1 }
$wait = 60
if ($env:SPEEDY_WAIT -match '^\d+$') { $wait = [int]$env:SPEEDY_WAIT }
# The bar's window belongs to one of these, by the Windows version.
$bar = '^(ScreenClippingHost|SnippingTool|ScreenSketch)$'

# What a preview closed by force left behind goes, a day later: each capture's file is its preview's own.
try {
  Get-ChildItem -LiteralPath (Split-Path -Parent $target) -Filter 'captura_*.png' -File -ErrorAction Stop |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-1) } | Remove-Item -Force -ErrorAction SilentlyContinue
} catch { }

$before = [Speedy.Shot]::GetClipboardSequenceNumber()
# The terminal the capture was asked from: the keys go back to it, and the paste to it alone. With none found,
# the window in front now.
. (Join-Path $PSScriptRoot 'owner.ps1')
$front = if ($terminalWindow -ne [IntPtr]::Zero) { $terminalWindow } else { [Speedy.Shot]::GetForegroundWindow() }

# Says how it ended and gives the keys back, only where the bar left nobody with them. A capture is pasted
# in the prompt when asked, once the terminal is in front again: the keys go to no other window.
function Finish($said, $attach = $false) {
  $until = (Get-Date).AddMilliseconds(600)
  while ((Get-Date) -lt $until -and (Front-Program) -match $bar) { Start-Sleep -Milliseconds 50 }
  if ($front -ne [IntPtr]::Zero -and [Speedy.Shot]::GetForegroundWindow() -eq [IntPtr]::Zero) { [void][Speedy.Shot]::SetForegroundWindow($front) }
  if ($attach -and $front -ne [IntPtr]::Zero) {
    $until = (Get-Date).AddMilliseconds(1000)
    while ((Get-Date) -lt $until -and [Speedy.Shot]::GetForegroundWindow() -ne $front) { Start-Sleep -Milliseconds 50 }
    # The capture is taken and kept whatever the paste does: a paste that fails is only not said.
    if ([Speedy.Shot]::GetForegroundWindow() -eq $front) {
      try { [System.Windows.Forms.SendKeys]::SendWait('%v'); $said = "$said attached" } catch { }
    }
  }
  $said
  exit 0
}

if ($env:SPEEDY_DRY -ne '1') {
  try { Start-Process 'ms-screenclip:' } catch { "error no pude abrir el recorte de Windows: $($_.Exception.Message)"; exit 1 }
}

$until = (Get-Date).AddSeconds($wait)
$wasUp = $false
$goneAt = $null
while ((Get-Date) -lt $until) {
  Start-Sleep -Milliseconds 150
  # The clipboard held by another program for a moment: looked at again at the next turn.
  $image = $null
  try {
    if ([Speedy.Shot]::GetClipboardSequenceNumber() -ne $before -and [System.Windows.Forms.Clipboard]::ContainsImage()) { $image = [System.Windows.Forms.Clipboard]::GetImage() }
  } catch { $image = $null }
  if ($image) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) | Out-Null
    $image.Save($target, [System.Drawing.Imaging.ImageFormat]::Png)
    $size = "$($image.Width)x$($image.Height)"
    $image.Dispose()
    Finish "shot $size" ($env:SPEEDY_ATTACH -eq '1')
  }
  # The bar closed with nothing taken (Escape): the image, if one comes, is on the clipboard a moment
  # after the bar goes, so it is waited for a little and no longer.
  $isUp = (Front-Program) -match $bar
  if ($isUp) { $wasUp = $true; $goneAt = $null }
  elseif ($wasUp -and -not $goneAt) { $goneAt = Get-Date }
  elseif ($goneAt -and ((Get-Date) - $goneAt).TotalMilliseconds -gt 2500) { break }
}
Finish 'none'
