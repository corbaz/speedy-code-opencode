# Shows one pasted image in a popup, for the speedy-code images menu: the file named by $env:SPEEDY_IMAGE.
# The popup stands in the middle of the screen the pointer is on, in the picture's own proportions, up to
# 80% of that screen's working area and never larger than the picture: the picture fills its place, never
# deformed. Its frame, from outside in: a wide black contour that hides what is behind, a blue line, and a
# black margin, and at the right of its bottom line whose popup it is and the time (owner.ps1). On the top
# line, as the terminal panel has them: the file's name in the middle and the
# close mark at the right, the move mark at its left: held down, it carries the popup where it is dropped;
# opened again, the popup stands in the middle once more.
# With $env:SPEEDY_SAVE, a capture just taken: that is the name it is saved under, and the title. "Guardar",
# at the move mark's left, copies the picture to the person's pictures, in speedy-code, and says
# "saved <the path, UTF-8 in Base64>"; where it could not, "save-failed". A capture's file is this popup's
# own: it goes as the popup closes. $env:SPEEDY_SHIFT counts the previews already up: this one opens that
# many steps down and to the right of the middle, so each is seen.
# With $env:SPEEDY_HAS_INFO = 1, "Info" at the left of the bottom line says "info <the image's path, UTF-8 in
# Base64>": the mod shows over the popup, in a dialog, its name, date, kind, size and path. The press lets that
# dialog come to the front (AllowSetForegroundWindow: the press was this popup's, not the dialog's).
# The close mark or Esc closes it. It says "shown" once it is up, then "." every tenth of a second, so the
# mod wakes to end it; with no one reading, the write fails and it closes.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

# The terminal this popup belongs to: it stands above that window alone, on its screen (owner.ps1).
. (Join-Path $PSScriptRoot 'owner.ps1')

function Say($line) { [Console]::Out.WriteLine($line); [Console]::Out.Flush() }

# The frame's widths, in pixels. The band under the top line leaves room for the half of the title and
# the close mark that hangs below it.
$contour = 24
$line = 2
$margin = 12
$band = 16
$extraWidth = 2 * ($contour + $line + $margin)
$extraHeight = 2 * ($contour + $line) + $band + $margin

$black = [System.Drawing.Color]::Black
$blue = [System.Drawing.ColorTranslator]::FromHtml('#74c0fc')
# The title and the frame are the popup's color alone; every mark and label on its lines is drawn in $ink, so
# none reads as part of the title.
$ink = [System.Drawing.ColorTranslator]::FromHtml('#e9ecef')

# On the top line, as the terminal panel has them: the file's name in the middle, the close mark at the
# right. Each on black, so it cuts the line. [char] keeps the file ASCII: PowerShell 5.1 reads a script
# with no BOM in the system's code page, which would garble the glyph.
$title = New-Object System.Windows.Forms.Label
$title.Text = " $(if ($env:SPEEDY_SAVE) { $env:SPEEDY_SAVE } else { [IO.Path]::GetFileName($env:SPEEDY_IMAGE) }) "
$title.AutoSize = $true
$title.Font = New-Object System.Drawing.Font('Segoe UI', 11, [System.Drawing.FontStyle]::Bold)
$title.ForeColor = $blue
$title.BackColor = $black

$close = New-Object System.Windows.Forms.Label
$close.Text = " $([string][char]0x2715) "
$close.AutoSize = $true
$close.Font = New-Object System.Drawing.Font('Segoe UI', 12, [System.Drawing.FontStyle]::Bold)
$close.ForeColor = [System.Drawing.ColorTranslator]::FromHtml('#ff6b6b')
$close.BackColor = $black
$close.Cursor = [System.Windows.Forms.Cursors]::Hand

# The move mark, at the close mark's left, as the viewer has it: held down, the popup follows the
# pointer and stays where it is let go. A label pressed keeps the mouse until it is let go, so the
# moves reach it even off the mark.
$drag = @{ At = $null }
$move = New-Object System.Windows.Forms.Label
$move.Text = " $([string][char]0x2725) "
$move.AutoSize = $true
$move.Font = New-Object System.Drawing.Font('Segoe UI Symbol', 12, [System.Drawing.FontStyle]::Bold)
$move.ForeColor = $ink
$move.BackColor = $black
$move.Cursor = [System.Windows.Forms.Cursors]::SizeAll
$move.Add_MouseDown({
  if ($_.Button -ne 'Left') { return }
  $at = [System.Windows.Forms.Cursor]::Position
  $drag.At = @(($at.X - $form.Left), ($at.Y - $form.Top))
})
$move.Add_MouseMove({
  if (-not $drag.At) { return }
  $at = [System.Windows.Forms.Cursor]::Position
  $form.Location = New-Object System.Drawing.Point(($at.X - $drag.At[0]), ($at.Y - $drag.At[1]))
})
$move.Add_MouseUp({ $drag.At = $null })

# Guardar, for a capture: as the viewer's Copiar, light on black, and filled once it is done.
$save = $null
if ($env:SPEEDY_SAVE) {
  $save = New-Object System.Windows.Forms.Label
  $save.Text = ' Guardar '
  $save.AutoSize = $true
  $save.Font = New-Object System.Drawing.Font('Segoe UI', 11, [System.Drawing.FontStyle]::Bold)
  $save.ForeColor = $ink
  $save.BackColor = $black
  $save.Cursor = [System.Windows.Forms.Cursors]::Hand
  $save.Add_Click({
    try {
      $folder = Join-Path ([Environment]::GetFolderPath('MyPictures')) 'speedy-code'
      New-Item -ItemType Directory -Force -Path $folder | Out-Null
      $to = Join-Path $folder $env:SPEEDY_SAVE
      Copy-Item -LiteralPath $env:SPEEDY_IMAGE -Destination $to -Force
      $save.Text = ' Guardada '
      $save.BackColor = $ink
      $save.ForeColor = $black
      Say ('saved ' + [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($to)))
    } catch {
      $save.Text = ' No se pudo guardar '
      $save.BackColor = $black
      $save.ForeColor = [System.Drawing.ColorTranslator]::FromHtml('#ff6b6b')
      try { Say 'save-failed' } catch { }
    }
  })
}
$saveWidth = if ($save) { $save.PreferredWidth + 6 } else { 0 }

# Info, at the left of the bottom line, as the file viewer has it: light on black.
$info = $null
if ($env:SPEEDY_HAS_INFO -eq '1') {
  $info = New-Object System.Windows.Forms.Label
  $info.Text = ' Info '
  $info.AutoSize = $true
  $info.Font = New-Object System.Drawing.Font('Segoe UI', 10, [System.Drawing.FontStyle]::Bold)
  $info.ForeColor = $ink
  $info.BackColor = $black
  $info.Cursor = [System.Windows.Forms.Cursors]::Hand
  # Its text in the label's middle, as the signature beside it: drawn at the top, "Info", with no letter below
  # the line, sat higher than the rest on the frame's line. Placed one lower, its letters stand where the
  # signature's do.
  $info.Size = $info.PreferredSize
  $info.AutoSize = $false
  $info.TextAlign = [System.Drawing.ContentAlignment]::MiddleLeft
  $infoTip = New-Object System.Windows.Forms.ToolTip
  $infoTip.SetToolTip($info, "Nombre, fecha, tipo, tama$([char]0xF1)o y path")
  $info.Add_Click({
    try {
      try { [void]$ownerNative::AllowSetForegroundWindow(-1) } catch { }
      Say ('info ' + [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes([IO.Path]::GetFullPath($env:SPEEDY_IMAGE))))
    } catch { }
  })
}

# Read into memory, not with FromFile, which holds the file till the popup closes: clearing the history
# could not delete the image shown.
$image = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream(, [System.IO.File]::ReadAllBytes($env:SPEEDY_IMAGE))))
$area = Get-PopupArea
# The picture's scale: what leaves the whole popup within 80% of the screen, never above its own size.
$scale = [Math]::Min(1.0, [Math]::Min(($area.Width * 0.8 - $extraWidth) / $image.Width, ($area.Height * 0.8 - $extraHeight) / $image.Height))
$width = [int][Math]::Round($image.Width * $scale)
$height = [int][Math]::Round($image.Height * $scale)
# A small picture still leaves the top line room for its title and close mark: the picture stays its
# size, centered, with black beside it.
# Each side as wide as the marks at the right.
$popupWidth = [Math]::Max($width + $extraWidth, 2 * $contour + $title.PreferredWidth + 2 * ($close.PreferredWidth + $move.PreferredWidth + 2 + 24 + $saveWidth))
# The bottom line has room for the signature, and Info at its left.
$popupWidth = [Math]::Max($popupWidth, 2 * $contour + (Get-PopupSignWidth) + $(if ($info) { $info.Width + 16 } else { 0 }))
$popupHeight = $height + $extraHeight
$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
Set-PopupOwner $form
$form.ShowInTaskbar = $false
$form.KeyPreview = $true
$form.BackColor = $black
$form.Padding = New-Object System.Windows.Forms.Padding($contour)
$form.ClientSize = New-Object System.Drawing.Size($popupWidth, $popupHeight)
$form.Location = New-Object System.Drawing.Point(([int]($area.X + ($area.Width - $popupWidth) / 2)), ([int]($area.Y + ($area.Height - $popupHeight) / 2)))
# A capture beside the ones before: a step aside for each, never off its screen.
if ($env:SPEEDY_SHIFT -match '^\d+$') {
  $step = 32 * [int]$env:SPEEDY_SHIFT
  $form.Location = New-Object System.Drawing.Point(
    ([int][Math]::Max($area.X, [Math]::Min($form.Location.X + $step, $area.X + $area.Width - $popupWidth))),
    ([int][Math]::Max($area.Y, [Math]::Min($form.Location.Y + $step, $area.Y + $area.Height - $popupHeight))))
}

# The blue line: a panel of that color, as wide as the line around what it holds.
$frame = New-Object System.Windows.Forms.Panel
$frame.Dock = 'Fill'
$frame.BackColor = $blue
$frame.Padding = New-Object System.Windows.Forms.Padding($line)

# Inside the line: black, the band on top under the title, the margin around the picture.
$inside = New-Object System.Windows.Forms.Panel
$inside.Dock = 'Fill'
$inside.BackColor = $black
$inside.Padding = New-Object System.Windows.Forms.Padding($margin, $band, $margin, $margin)

$box = New-Object System.Windows.Forms.PictureBox
$box.Dock = 'Fill'
$box.SizeMode = 'Zoom'
$box.BackColor = $black
$box.Image = $image

$inside.Controls.Add($box)
$frame.Controls.Add($inside)
$form.Controls.Add($frame)

# The title and the close mark ride the top line, their middle on it, drawn over the frame.
$lineMiddle = $contour + [int]($line / 2)
$form.Controls.Add($title)
$form.Controls.Add($close)
$form.Controls.Add($move)
$title.BringToFront()
$close.BringToFront()
$move.BringToFront()
if ($save) { $form.Controls.Add($save); $save.BringToFront() }
$title.Location = New-Object System.Drawing.Point(([int](($popupWidth - $title.PreferredWidth) / 2)), ($lineMiddle - [int]($title.PreferredHeight / 2)))
$close.Location = New-Object System.Drawing.Point(($popupWidth - $contour - $close.PreferredWidth - 12), ($lineMiddle - [int]($close.PreferredHeight / 2)))
$move.Location = New-Object System.Drawing.Point(($close.Location.X - $move.PreferredWidth - 2), ($lineMiddle - [int]($move.PreferredHeight / 2)))
if ($save) { $save.Location = New-Object System.Drawing.Point(($move.Location.X - $save.PreferredWidth - 6), ($lineMiddle - [int]($save.PreferredHeight / 2))) }
# At the right of the bottom line: whose popup it is, and the time. Info at its left.
[void](Add-PopupSign $form $contour $line)
if ($info) {
  $form.Controls.Add($info)
  $info.BringToFront()
  $info.Location = New-Object System.Drawing.Point(($contour + 12), ($popupHeight - $lineMiddle - [int]($info.Height / 2) + 1))
}
$close.Add_Click({ $form.Close() })

$form.Add_KeyDown({ if ($_.KeyCode -eq 'Escape') { $form.Close() } })

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$timer.Add_Tick({ try { Say '.' } catch { $form.Close() } })
$form.Add_Shown({ $form.Activate(); Say 'shown'; $timer.Start() })

try {
  [System.Windows.Forms.Application]::Run($form)
} finally {
  $timer.Stop()
  $image.Dispose()
  # A capture's file was kept for this preview alone.
  if ($env:SPEEDY_SAVE) { Remove-Item -LiteralPath $env:SPEEDY_IMAGE -Force -ErrorAction SilentlyContinue }
}
exit 0
