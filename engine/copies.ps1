# The images copied, as Windows + V shows its history: a card each, newest first, in 3 columns of 4 rows, the
# picture itself made to fit the card, its number, when it was copied and its size under it. For the ▾ beside
# 🖼️.
# $env:SPEEDY_COPIES is the history's folder (history.json, as clipboard.py keeps it).
# The popup is framed as the others (owner.ps1, view.ps1): a wide black contour, a line in the menu's purple, a
# black margin; on the top line the title in the middle, the close mark at the right and the move mark at its
# left, "🗑 Borrar Historial" and "⟳ Recargar Imágenes" at the left; on the bottom line whose popup it is and the
# time.
# A card pressed says "pick <id>" and the popup closes: the mod pastes that image as 🖼️ pastes. A card's box
# checked gives the keys back to the terminal and says "paste <id>": the mod pastes it, the popup stays up, and
# each box checked pastes one more; unchecked, it says "unpaste <id>" and the mod takes that image out of the
# prompt. $env:SPEEDY_CHECKED names the ids already in the prompt: their boxes open checked. A card's 🗑 says
# "delete <id>" and the card goes. Its info mark, at the 🗑's left, says "info <id>": the mod shows over the
# popup, in a dialog, that image's name, date, kind, size and path, the popup still up. "Borrar
# historial" says "clear" and the list empties. The refresh mark reads the history again, and so does the popup
# by itself once the history holds other images, so an image copied (or a capture of 📸) while it is up comes
# in. The close mark or Esc closes it. It says "shown" once it is up, then "." every tenth of a second, so the
# mod wakes to end it; with no one reading, the write fails and it closes.
# With $env:SPEEDY_STANDBY (a file's path) it gets everything ready and waits, unseen, until the mod writes
# that file: its lines `checked <ids>`, `place <folder>` and `branch <branch>` stand for SPEEDY_CHECKED,
# SPEEDY_PLACE and SPEEDY_BRANCH. It then deletes the file and comes up at once, the history read again if it
# changed meanwhile. While it waits it says "." once a second, so it ends with the mod.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

. (Join-Path $PSScriptRoot 'owner.ps1')

function Say($line) { [Console]::Out.WriteLine($line); [Console]::Out.Flush() }

# [char] keeps the file ASCII: PowerShell 5.1 reads a script with no BOM in the system's code page.
$dot = [string][char]0xB7
$times = [string][char]0xD7

# The frame's widths, in pixels, as view.ps1 has them.
$contour = 24
$line = 2
$margin = 12
$band = 16

# The cards: 3 columns of 4 rows, each at most this wide and its picture at most this tall, smaller when the
# screen asks for it; the caption under the picture. 12 is what clipboard.py keeps.
$columns = 3
$rows = 4
$cardWidth = 300
$pictureHeight = 150
$captionHeight = 48
$gap = 10

# The scroll bar dark, as the rest: Windows' own dark theme for a window's scroll bars.
Add-Type -Namespace Speedy -Name Theme -MemberDefinition '[DllImport("uxtheme.dll", CharSet = CharSet.Unicode)] public static extern int SetWindowTheme(IntPtr hwnd, string app, string idList);'

$black = [System.Drawing.Color]::Black
$purple = [System.Drawing.ColorTranslator]::FromHtml('#b197fc')
# The title and the frame are the popup's color alone; every mark and label on its lines is drawn in $ink, so
# none reads as part of the title.
$ink = [System.Drawing.ColorTranslator]::FromHtml('#e9ecef')
$cardColor = [System.Drawing.ColorTranslator]::FromHtml('#2b2b2b')
$cardHover = [System.Drawing.ColorTranslator]::FromHtml('#3a3a3a')
$dim = [System.Drawing.ColorTranslator]::FromHtml('#adb5bd')
$red = [System.Drawing.ColorTranslator]::FromHtml('#ff6b6b')
$yellow = [System.Drawing.ColorTranslator]::FromHtml('#ffd43b')

# The copies kept, newest first; their pictures read into memory, so clearing the history can delete them.
$folder = $env:SPEEDY_COPIES
$historyPath = Join-Path $folder 'history.json'

# history.json's images: only that part of it is read, the last one (clipboard.py and clipboard.js write
# next, texts, images, in that order). Texts as long as a megabyte would otherwise hold the popup still while
# the whole of it is read. A quote inside a text is written \", so '"images":' is found only as the key.
function Read-HistoryImages {
  $all = [System.IO.File]::ReadAllText($historyPath, [System.Text.Encoding]::UTF8)
  $at = $all.LastIndexOf('"images":', [System.StringComparison]::Ordinal)
  if ($at -lt 0) { return @() }
  @(('{' + $all.Substring($at)) | ConvertFrom-Json).images
}

function Read-Images {
  $found = New-Object System.Collections.ArrayList
  try {
    foreach ($one in @(Read-HistoryImages)) {
      if ($found.Count -ge $columns * $rows) { break }
      $path = Join-Path $folder $one.file
      if (-not (Test-Path -LiteralPath $path)) { continue }
      $picture = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream(, [System.IO.File]::ReadAllBytes($path))))
      [void]$found.Add([pscustomobject]@{ Id = $one.id; At = [string]$one.at; Picture = $picture })
    }
  } catch { }
  , $found
}

# What history.json says of its images: their ids, newest first ($null while it cannot be read). The popup
# follows a change of it: a text copied writes the file too, but leaves this as it was.
function Get-ImageMark {
  try {
    (@(Read-HistoryImages) | Select-Object -First ($columns * $rows) | ForEach-Object { $_.id }) -join ','
  } catch { $null }
}
function Get-Written {
  try { [System.IO.File]::GetLastWriteTimeUtc($historyPath).Ticks } catch { 0 }
}

# What a press picked, the images shown (the refresh mark, or a change of the history, puts others in their
# place), what the history said of them and when it was written.
$state = @{ Picked = $null; Written = (Get-Written); Mark = (Get-ImageMark); Images = (Read-Images); Ticks = 0; Checked = @{}; CheckMarks = @{} }
function Set-Checked([string]$ids) {
  $state.Checked = @{}
  foreach ($id in $ids.Split(',')) { if ($id -match '^\d+$') { $state.Checked[$id] = $true } }
}
Set-Checked "$env:SPEEDY_CHECKED"

# The keys back to the terminal, the popup still up over it: what is pasted goes to its prompt.
function Send-KeysBack {
  if ($terminalWindow -ne [IntPtr]::Zero) { [void]$ownerNative::SetForegroundWindow($terminalWindow) }
}
$unchecked = [string][char]0x2610
$checkedMark = [string][char]0x2611
$bin = [char]::ConvertFromUtf32(0x1F5D1)
# The info mark (a circled i), in the color the explorer's info has.
$about = [string][char]0x24D8
$aboutColor = [System.Drawing.ColorTranslator]::FromHtml('#a5d8ff')

function New-Mark($text, $color, $font = 'Segoe UI', [float]$size = 11) {
  $mark = New-Object System.Windows.Forms.Label
  $mark.Text = $text
  $mark.AutoSize = $true
  $mark.Font = New-Object System.Drawing.Font($font, $size, [System.Drawing.FontStyle]::Bold)
  $mark.ForeColor = $color
  $mark.BackColor = $black
  $mark
}

$title = New-Mark " Historial de Im$([char]0xE1)genes " $purple
$close = New-Mark " $([string][char]0x2715) " $red 'Segoe UI' 12
$close.Cursor = [System.Windows.Forms.Cursors]::Hand
$move = New-Mark " $([string][char]0x2725) " $ink 'Segoe UI Symbol' 12
$move.Cursor = [System.Windows.Forms.Cursors]::SizeAll
# The wastebasket (U+1F5D1) and the clockwise arrow (U+27F3) in Segoe UI Symbol, drawn in the mark's color.
$clear = New-Mark " $([char]::ConvertFromUtf32(0x1F5D1)) Borrar Historial " $red 'Segoe UI Symbol'
$clear.Cursor = [System.Windows.Forms.Cursors]::Hand
$refresh = New-Mark " $([string][char]0x27F3) Recargar Im$([char]0xE1)genes " $ink 'Segoe UI Symbol'
$refresh.Cursor = [System.Windows.Forms.Cursors]::Hand
$tips = New-Object System.Windows.Forms.ToolTip
$tips.SetToolTip($refresh, "Recargar Im$([char]0xE1)genes")
$tips.SetToolTip($clear, 'Borrar Historial')

# The move mark, held down, carries the popup where it is let go.
$drag = @{ At = $null }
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

# The list: the cards in rows of 3, left to right.
$list = New-Object System.Windows.Forms.FlowLayoutPanel
$list.Dock = 'Fill'
$list.FlowDirection = 'LeftToRight'
$list.WrapContents = $true
$list.AutoScroll = $true
$list.BackColor = $black
$list.Add_HandleCreated({ [void][Speedy.Theme]::SetWindowTheme($this.Handle, 'DarkMode_Explorer', $null) })

function Add-Empty {
  $none = New-Object System.Windows.Forms.Label
  $none.Text = "Todav$([char]0xED)a no copiaste ninguna imagen."
  $none.AutoSize = $true
  $none.Font = New-Object System.Drawing.Font('Segoe UI', 10)
  $none.ForeColor = $dim
  $none.Margin = New-Object System.Windows.Forms.Padding(4, 8, 4, 8)
  $list.Controls.Add($none)
}

# The popup's size: 3 cards wide and as many rows tall as there are, the whole grid within 80% of the screen
# (the cards made smaller when it is not), and never narrower than its top line. The grid in the middle.
$area = Get-PopupArea
$extraWidth = 2 * ($contour + $line + $margin)
$extraHeight = 2 * ($contour + $line) + $band + $margin
$cardWidth = [int][Math]::Min($cardWidth, ($area.Width * 0.8 - $extraWidth - ($columns - 1) * $gap) / $columns)
$pictureHeight = [int][Math]::Min($pictureHeight, ($area.Height * 0.8 - $extraHeight - ($rows - 1) * $gap) / $rows - $captionHeight)
$gridWidth = $columns * $cardWidth + ($columns - 1) * $gap
$popupWidth = [Math]::Max($gridWidth + $extraWidth, 2 * $contour + $title.PreferredWidth + 2 * ($close.PreferredWidth + $move.PreferredWidth + $clear.PreferredWidth + $refresh.PreferredWidth + 32))
$popupWidth = [Math]::Max($popupWidth, 2 * $contour + (Get-PopupSignWidth))
$aside = [int](($popupWidth - $extraWidth - $gridWidth) / 2)
$list.Padding = New-Object System.Windows.Forms.Padding($aside, 0, 0, 0)

# The popup's height for `count` cards: as many rows as they fill.
function Get-PopupHeight([int]$count) {
  $filled = [int][Math]::Ceiling($count / $columns)
  $listHeight = if ($filled -eq 0) { 60 } else { $filled * ($pictureHeight + $captionHeight) + ($filled - 1) * $gap }
  $listHeight + $extraHeight
}

function Add-Cards {
  $images = $state.Images
  $state.CheckMarks = @{}
  $filled = [int][Math]::Ceiling($images.Count / $columns)
  $index = 0
  foreach ($one in $images) {
    $index += 1
    # The card's edge: black, purple under the pointer; inside it the card's own gray.
    $edge = New-Object System.Windows.Forms.Panel
    $edge.Size = New-Object System.Drawing.Size($cardWidth, ($pictureHeight + $captionHeight))
    $edge.Padding = New-Object System.Windows.Forms.Padding(2)
    # A gap at the right of each card but the last of its row, and under each row but the last.
    $right = if ($index % $columns -eq 0) { 0 } else { $gap }
    $under = if ($index -gt ($filled - 1) * $columns) { 0 } else { $gap }
    $edge.Margin = New-Object System.Windows.Forms.Padding(0, 0, $right, $under)
    $edge.BackColor = $black
    $edge.Cursor = [System.Windows.Forms.Cursors]::Hand
    $edge.Tag = $one.Id
    $card = New-Object System.Windows.Forms.Panel
    $card.Dock = 'Fill'
    $card.BackColor = $cardColor
    $card.Padding = New-Object System.Windows.Forms.Padding(8, 8, 8, 4)
    $box = New-Object System.Windows.Forms.PictureBox
    $box.Dock = 'Fill'
    # Its own size when it fits, sharp; made smaller to fit when it does not, never larger.
    $box.SizeMode = if ($one.Picture.Width -le ($cardWidth - 20) -and $one.Picture.Height -le ($pictureHeight - 10)) { 'CenterImage' } else { 'Zoom' }
    $box.BackColor = $cardColor
    $box.Image = $one.Picture
    # Under the picture: the box that pastes it and keeps the popup up, its number, time and size, and its 🗑.
    $caption = New-Object System.Windows.Forms.Panel
    $caption.Dock = 'Bottom'
    $caption.Height = 30
    $caption.BackColor = $cardColor
    # The box large enough to hit at once.
    $check = New-Object System.Windows.Forms.Label
    $check.Dock = 'Left'
    $check.AutoSize = $false
    $check.Width = 34
    $check.Font = New-Object System.Drawing.Font('Segoe UI Symbol', 18)
    $check.ForeColor = $ink
    $check.BackColor = $cardColor
    $check.TextAlign = 'MiddleLeft'
    $check.Text = if ($state.Checked.ContainsKey([string]$one.Id)) { $checkedMark } else { $unchecked }
    $state.CheckMarks[[string]$one.Id] = $check
    $info = New-Object System.Windows.Forms.Label
    $info.Dock = 'Fill'
    $info.Font = New-Object System.Drawing.Font('Segoe UI', 9.5)
    $info.ForeColor = $dim
    $info.BackColor = $cardColor
    # The time and the size in the middle, between the number and the 🗑.
    $info.TextAlign = 'MiddleCenter'
    $clock = if ($one.At.Length -ge 16) { $one.At.Substring(11, 5) } else { $one.At }
    $info.Text = "$clock  $dot  $($one.Picture.Width) $times $($one.Picture.Height)"
    # The image's number, in its own color: the one to tell the images apart by.
    $number = New-Object System.Windows.Forms.Label
    $number.Dock = 'Left'
    $number.AutoSize = $false
    $number.Width = 34
    $number.Font = New-Object System.Drawing.Font('Segoe UI', 12, [System.Drawing.FontStyle]::Bold)
    $number.ForeColor = $yellow
    $number.BackColor = $cardColor
    $number.TextAlign = 'MiddleLeft'
    $number.Text = '{0:D2}' -f $index
    $trash = New-Object System.Windows.Forms.Label
    $trash.Dock = 'Right'
    $trash.AutoSize = $false
    $trash.Width = 34
    $trash.Font = New-Object System.Drawing.Font('Segoe UI Symbol', 16)
    $trash.ForeColor = $red
    $trash.BackColor = $cardColor
    $trash.TextAlign = 'MiddleRight'
    $trash.Text = $bin
    # The info mark, at the trash's left: added before it, it is docked after it, so it stands at its left.
    $aboutMark = New-Object System.Windows.Forms.Label
    $aboutMark.Dock = 'Right'
    $aboutMark.AutoSize = $false
    $aboutMark.Width = 30
    $aboutMark.Font = New-Object System.Drawing.Font('Segoe UI Symbol', 15, [System.Drawing.FontStyle]::Bold)
    $aboutMark.ForeColor = $aboutColor
    $aboutMark.BackColor = $cardColor
    $aboutMark.TextAlign = 'MiddleRight'
    $aboutMark.Text = $about
    $caption.Controls.Add($info)
    $caption.Controls.Add($number)
    $caption.Controls.Add($check)
    $caption.Controls.Add($aboutMark)
    $caption.Controls.Add($trash)
    $tips.SetToolTip($check, 'Pegar sin cerrar')
    $tips.SetToolTip($aboutMark, "Info: nombre, fecha, tipo, tama$([char]0xF1)o y path")
    $tips.SetToolTip($trash, 'Borrar esta imagen')
    $card.Controls.Add($box)
    $card.Controls.Add($caption)
    $edge.Controls.Add($card)
    foreach ($part in @($edge, $card, $box, $caption, $info, $number, $check, $aboutMark, $trash)) {
      $part.Tag = $one.Id
      $part.Cursor = [System.Windows.Forms.Cursors]::Hand
      $part.Add_MouseEnter({ Set-Hover $this.Tag $true })
      $part.Add_MouseLeave({ Set-Hover $this.Tag $false })
    }
    foreach ($part in @($edge, $card, $box, $caption, $info, $number)) {
      $part.Add_Click({ $state.Picked = $this.Tag; $form.Close() })
    }
    # Checked: pasted at once, the popup up. Unchecked: taken out of the prompt again.
    $check.Add_Click({
      $id = [string]$this.Tag
      if ($state.Checked.ContainsKey($id)) {
        $state.Checked.Remove($id)
        $this.Text = $unchecked
        Say "unpaste $id"
        return
      }
      # No terminal found to give the keys back to: Alt+V would land on the popup itself, so it is pasted as a
      # card pressed is, the popup gone first.
      if ($terminalWindow -eq [IntPtr]::Zero) { $state.Picked = $this.Tag; $form.Close(); return }
      $state.Checked[$id] = $true
      $this.Text = $checkedMark
      $this.Refresh()
      Send-KeysBack
      Say "paste $id"
    })
    $trash.Add_Click({ Remove-Card $this.Tag })
    # The popup stays up; the dialog the mod opens may come to the front over it.
    $aboutMark.Add_Click({
      try { [void]$ownerNative::AllowSetForegroundWindow(-1) } catch { }
      Say "info $($this.Tag)"
    })
    $list.Controls.Add($edge)
  }
  if ($images.Count -eq 0) { Add-Empty }
}

function Set-Hover($id, [bool]$on) {
  foreach ($edge in $list.Controls) {
    if ($edge -isnot [System.Windows.Forms.Panel]) { continue }
    $here = $on -and $edge.Tag -eq $id
    $edge.BackColor = if ($here) { $purple } else { $black }
    $inner = $edge.Controls[0]
    $color = if ($here) { $cardHover } else { $cardColor }
    $inner.BackColor = $color
    foreach ($part in $inner.Controls) {
      $part.BackColor = $color
      foreach ($piece in $part.Controls) { $piece.BackColor = $color }
    }
  }
}

# 🗑 on a card: the mod forgets that image; its card goes at once, the others close up, the popup as tall as
# their rows.
function Remove-Card($id) {
  Say "delete $id"
  $state.Checked.Remove([string]$id)
  $state.Mark = (@($state.Mark -split ',') | Where-Object { $_ -and $_ -ne [string]$id }) -join ','
  $kept = New-Object System.Collections.ArrayList
  foreach ($one in $state.Images) {
    if ($one.Id -eq $id) { try { $one.Picture.Dispose() } catch { } } else { [void]$kept.Add($one) }
  }
  $list.SuspendLayout()
  $gone = @($list.Controls)
  $list.Controls.Clear()
  foreach ($control in $gone) { $control.Dispose() }
  $state.Images = $kept
  Add-Cards
  $list.ResumeLayout()
  $form.ClientSize = New-Object System.Drawing.Size($popupWidth, (Get-PopupHeight $state.Images.Count))
  Set-LeftMarks
}

# The list's cards taken away, their pictures let go.
function Remove-Cards {
  $gone = @($list.Controls)
  $list.Controls.Clear()
  foreach ($control in $gone) { $control.Dispose() }
  foreach ($one in $state.Images) { try { $one.Picture.Dispose() } catch { } }
}

# The marks at the left of the top line: "Borrar Historial" while there is something to clear, the refresh mark
# beside it (in its place when it is hidden).
function Set-LeftMarks {
  # Read from the history, not from $clear.Visible: before the form is up every control says it is hidden,
  # and ⟳ went over Borrar Historial.
  $hasImages = $state.Images.Count -gt 0
  $clear.Visible = $hasImages
  $lineMiddle = $contour + [int]($line / 2)
  $left = if ($hasImages) { $clear.Location.X + $clear.PreferredWidth + 2 } else { $contour + 12 }
  $refresh.Location = New-Object System.Drawing.Point($left, ($lineMiddle - [int]($refresh.PreferredHeight / 2)))
}

$clear.Add_Click({
  Say 'clear'
  Remove-Cards
  $state.Images = New-Object System.Collections.ArrayList
  $state.Mark = ''
  $state.Checked = @{}
  Add-Empty
  Set-LeftMarks
})

# The history read again: the cards made anew and the popup as tall as their rows, its top where it was. It
# stays where it is among the windows: a capture's preview opened over it stays in front.
function Update-Cards {
  $state.Written = Get-Written
  $state.Mark = Get-ImageMark
  $list.SuspendLayout()
  Remove-Cards
  $state.Images = Read-Images
  Add-Cards
  $list.ResumeLayout()
  $form.ClientSize = New-Object System.Drawing.Size($popupWidth, (Get-PopupHeight $state.Images.Count))
  Set-LeftMarks
}
$refresh.Add_Click({ Update-Cards })

# Every half second: the history written again with other images (one copied, a capture taken with 📸) is
# shown at once, as the refresh mark would.
function Test-History {
  $written = Get-Written
  if ($written -eq $state.Written) { return }
  $mark = Get-ImageMark
  # Being replaced: tried again at the next look.
  if ($null -eq $mark) { return }
  $state.Written = $written
  if ($mark -ne $state.Mark) { Update-Cards }
}

$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
Set-PopupOwner $form
$form.ShowInTaskbar = $false
$form.KeyPreview = $true
$form.BackColor = $black
$form.Padding = New-Object System.Windows.Forms.Padding($contour)
$popupHeight = Get-PopupHeight $state.Images.Count
$form.ClientSize = New-Object System.Drawing.Size($popupWidth, $popupHeight)
$form.Location = New-Object System.Drawing.Point(([int]($area.X + ($area.Width - $popupWidth) / 2)), ([int]($area.Y + ($area.Height - $popupHeight) / 2)))

Add-Cards

$frame = New-Object System.Windows.Forms.Panel
$frame.Dock = 'Fill'
$frame.BackColor = $purple
$frame.Padding = New-Object System.Windows.Forms.Padding($line)
$inside = New-Object System.Windows.Forms.Panel
$inside.Dock = 'Fill'
$inside.BackColor = $black
$inside.Padding = New-Object System.Windows.Forms.Padding($margin, $band, $margin, $margin)
$inside.Controls.Add($list)
$frame.Controls.Add($inside)
$form.Controls.Add($frame)

$lineMiddle = $contour + [int]($line / 2)
foreach ($mark in @($title, $close, $move, $clear, $refresh)) { $form.Controls.Add($mark); $mark.BringToFront() }
$title.Location = New-Object System.Drawing.Point(([int](($popupWidth - $title.PreferredWidth) / 2)), ($lineMiddle - [int]($title.PreferredHeight / 2)))
$close.Location = New-Object System.Drawing.Point(($popupWidth - $contour - $close.PreferredWidth - 12), ($lineMiddle - [int]($close.PreferredHeight / 2)))
$move.Location = New-Object System.Drawing.Point(($close.Location.X - $move.PreferredWidth - 2), ($lineMiddle - [int]($move.PreferredHeight / 2)))
$clear.Location = New-Object System.Drawing.Point(($contour + 12), ($lineMiddle - [int]($clear.PreferredHeight / 2)))
Set-LeftMarks
[void](Add-PopupSign $form $contour $line)
$close.Add_Click({ $form.Close() })
$form.Add_KeyDown({ if ($_.KeyCode -eq 'Escape') { $form.Close() } })

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$timer.Add_Tick({
  try { Say '.' } catch { $form.Close(); return }
  $state.Ticks += 1
  if ($state.Ticks % 5 -eq 0) { Test-History }
})
# In the middle of the screen the terminal is on now.
function Set-PopupPlace {
  $now = Get-PopupArea
  $form.Location = New-Object System.Drawing.Point(([int]($now.X + ($now.Width - $form.Width) / 2)), ([int]($now.Y + ($now.Height - $form.Height) / 2)))
}

# Standing by: ready and unseen until the mod writes $env:SPEEDY_STANDBY, then as SPEEDY_CHECKED, SPEEDY_PLACE
# and SPEEDY_BRANCH would have it at the start. With no one reading, the "." fails and it ends.
function Wait-Wake([string]$wake) {
  $looks = 0
  while (-not [System.IO.File]::Exists($wake)) {
    Start-Sleep -Milliseconds 40
    $looks += 1
    if ($looks % 25 -eq 0) {
      try { Say '.' } catch { exit 0 }
      Test-History
    }
  }
  # Read once the mod is through writing it.
  $said = $null
  for ($try = 0; $try -lt 20 -and $null -eq $said; $try++) {
    try { $said = [System.IO.File]::ReadAllText($wake, [System.Text.Encoding]::UTF8) } catch { Start-Sleep -Milliseconds 20 }
  }
  try { [System.IO.File]::Delete($wake) } catch { }
  foreach ($row in "$said" -split '\r?\n') {
    if ($row.StartsWith('checked ')) { Set-Checked $row.Substring(8) }
    elseif ($row.StartsWith('place ')) { $env:SPEEDY_PLACE = $row.Substring(6) }
    elseif ($row.StartsWith('branch ')) { $env:SPEEDY_BRANCH = $row.Substring(7) }
  }
  Test-History
  foreach ($id in @($state.CheckMarks.Keys)) { $state.CheckMarks[$id].Text = if ($state.Checked.ContainsKey($id)) { $checkedMark } else { $unchecked } }
  foreach ($one in $form.Controls) { if ($one.Name -eq 'speedy-sign') { $one.Text = Get-PopupSignText; Set-PopupSign $form $one $one.Tag.Reserve } }
  Set-PopupPlace
}

# The list takes the focus, so the wheel scrolls it at once.
$form.Add_Shown({ $form.Activate(); $list.Focus(); Say 'shown'; $timer.Start() })

if ($env:SPEEDY_STANDBY) { Wait-Wake $env:SPEEDY_STANDBY }

try {
  [System.Windows.Forms.Application]::Run($form)
} finally {
  $timer.Stop()
  foreach ($one in $state.Images) { try { $one.Picture.Dispose() } catch { } }
}
# Said once the window is gone: the terminal is in front again when the image is pasted into it.
if ($null -ne $state.Picked) { try { Say "pick $($state.Picked)" } catch { } }
exit 0
