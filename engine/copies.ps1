# The images copied, as Windows + V shows its history: a card each, newest first, the picture itself made to
# fit the card, its number, when it was copied and its size under it; the list scrolls. For the ▾ beside 🖼️.
# $env:SPEEDY_COPIES is the history's folder (history.json, as clipboard.py keeps it).
# The popup is framed as the others (owner.ps1, view.ps1): a wide black contour, a line in the menu's purple, a
# black margin; on the top line the title in the middle, the close mark at the right and the move mark at its
# left, "Borrar historial" at the left; on the bottom line whose popup it is and the time.
# A card pressed says "pick <id>" and the popup closes: the mod pastes that image as 🖼️ pastes. "Borrar
# historial" says "clear" and the list empties. The close mark or Esc closes it. It says "shown" once it is
# up, then "." every tenth of a second, so the mod wakes to end it; with no one reading, the write fails and
# it closes.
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

# A card: at least this wide, as wide as the list once the top line asks for more; the picture fits its width
# and this height, its caption under it.
$cardWidth = 340
$pictureHeight = 170
$gap = 10

# The scroll bar dark, as the rest: Windows' own dark theme for a window's scroll bars.
Add-Type -Namespace Speedy -Name Theme -MemberDefinition '[DllImport("uxtheme.dll", CharSet = CharSet.Unicode)] public static extern int SetWindowTheme(IntPtr hwnd, string app, string idList);'

$black = [System.Drawing.Color]::Black
$purple = [System.Drawing.ColorTranslator]::FromHtml('#b197fc')
$cardColor = [System.Drawing.ColorTranslator]::FromHtml('#2b2b2b')
$cardHover = [System.Drawing.ColorTranslator]::FromHtml('#3a3a3a')
$dim = [System.Drawing.ColorTranslator]::FromHtml('#adb5bd')
$red = [System.Drawing.ColorTranslator]::FromHtml('#ff6b6b')

# The copies kept, newest first; their pictures read into memory, so clearing the history can delete them.
$folder = $env:SPEEDY_COPIES
$images = @()
try {
  $data = [System.IO.File]::ReadAllText((Join-Path $folder 'history.json'), [System.Text.Encoding]::UTF8) | ConvertFrom-Json
  foreach ($one in @($data.images)) {
    $path = Join-Path $folder $one.file
    if (-not (Test-Path -LiteralPath $path)) { continue }
    $picture = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream(, [System.IO.File]::ReadAllBytes($path))))
    $images += [pscustomobject]@{ Id = $one.id; At = [string]$one.at; Picture = $picture }
  }
} catch { }

function New-Mark($text, $color, $font = 'Segoe UI', [float]$size = 11) {
  $mark = New-Object System.Windows.Forms.Label
  $mark.Text = $text
  $mark.AutoSize = $true
  $mark.Font = New-Object System.Drawing.Font($font, $size, [System.Drawing.FontStyle]::Bold)
  $mark.ForeColor = $color
  $mark.BackColor = $black
  $mark
}

$title = New-Mark " Im$([char]0xE1)genes copiadas " $purple
$close = New-Mark " $([string][char]0x2715) " $red 'Segoe UI' 12
$close.Cursor = [System.Windows.Forms.Cursors]::Hand
$move = New-Mark " $([string][char]0x2725) " $purple 'Segoe UI Symbol' 12
$move.Cursor = [System.Windows.Forms.Cursors]::SizeAll
$clear = New-Mark " Borrar historial " $red
$clear.Cursor = [System.Windows.Forms.Cursors]::Hand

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

# The list: the cards one under the other, a scroll bar once they do not fit.
$list = New-Object System.Windows.Forms.FlowLayoutPanel
$list.Dock = 'Fill'
$list.FlowDirection = 'TopDown'
$list.WrapContents = $false
$list.AutoScroll = $true
$list.BackColor = $black
$list.Add_HandleCreated({ [void][Speedy.Theme]::SetWindowTheme($this.Handle, 'DarkMode_Explorer', $null) })

$state = @{ Picked = $null }

function Add-Empty {
  $none = New-Object System.Windows.Forms.Label
  $none.Text = "Todav$([char]0xED)a no copiaste ninguna imagen."
  $none.AutoSize = $true
  $none.Font = New-Object System.Drawing.Font('Segoe UI', 10)
  $none.ForeColor = $dim
  $none.Margin = New-Object System.Windows.Forms.Padding(4, 8, 4, 8)
  $list.Controls.Add($none)
}

# The popup's size: the cards' width with the scroll bar's, as tall as they are, never above 80% of the screen.
# The cards then take the whole width the top line leaves them.
$area = Get-PopupArea
$scroll = [System.Windows.Forms.SystemInformation]::VerticalScrollBarWidth
$extraWidth = 2 * ($contour + $line + $margin)
$extraHeight = 2 * ($contour + $line) + $band + $margin
$popupWidth = [Math]::Max($cardWidth + $scroll + 4 + $extraWidth, 2 * $contour + $title.PreferredWidth + 2 * ($close.PreferredWidth + $move.PreferredWidth + $clear.PreferredWidth + 32))
$popupWidth = [Math]::Max($popupWidth, 2 * $contour + (Get-PopupSignWidth))
$cardWidth = $popupWidth - $extraWidth - $scroll - 4
$listHeight = [Math]::Max(60, [Math]::Max(1, $images.Count) * ($pictureHeight + 40 + $gap))
$popupHeight = [int][Math]::Min($area.Height * 0.8, $listHeight + $extraHeight)

$index = 0
foreach ($one in $images) {
  $index += 1
  # The card's edge: black, purple under the pointer; inside it the card's own gray.
  $edge = New-Object System.Windows.Forms.Panel
  $edge.Size = New-Object System.Drawing.Size($cardWidth, ($pictureHeight + 40))
  $edge.Padding = New-Object System.Windows.Forms.Padding(2)
  $edge.Margin = New-Object System.Windows.Forms.Padding(0, 0, 0, $gap)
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
  $caption = New-Object System.Windows.Forms.Label
  $caption.Dock = 'Bottom'
  $caption.Height = 22
  $caption.Font = New-Object System.Drawing.Font('Segoe UI', 9.5)
  $caption.ForeColor = $dim
  $caption.BackColor = $cardColor
  $caption.TextAlign = 'MiddleLeft'
  $clock = if ($one.At.Length -ge 16) { $one.At.Substring(11, 5) } else { $one.At }
  $caption.Text = ('{0:D2}' -f $index) + "  $dot  $clock  $dot  $($one.Picture.Width) $times $($one.Picture.Height)"
  $card.Controls.Add($box)
  $card.Controls.Add($caption)
  $edge.Controls.Add($card)
  foreach ($part in @($edge, $card, $box, $caption)) {
    $part.Tag = $one.Id
    $part.Cursor = [System.Windows.Forms.Cursors]::Hand
    $part.Add_Click({ $state.Picked = $this.Tag; $form.Close() })
    $part.Add_MouseEnter({ Set-Hover $this.Tag $true })
    $part.Add_MouseLeave({ Set-Hover $this.Tag $false })
  }
  $list.Controls.Add($edge)
}
if ($images.Count -eq 0) { Add-Empty }

function Set-Hover($id, [bool]$on) {
  foreach ($edge in $list.Controls) {
    if ($edge -isnot [System.Windows.Forms.Panel]) { continue }
    $here = $on -and $edge.Tag -eq $id
    $edge.BackColor = if ($here) { $purple } else { $black }
    $inner = $edge.Controls[0]
    $color = if ($here) { $cardHover } else { $cardColor }
    $inner.BackColor = $color
    foreach ($part in $inner.Controls) { $part.BackColor = $color }
  }
}

$clear.Add_Click({
  Say 'clear'
  foreach ($one in $images) { $one.Picture.Dispose() }
  $list.Controls.Clear()
  Add-Empty
})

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
foreach ($mark in @($title, $close, $move, $clear)) { $form.Controls.Add($mark); $mark.BringToFront() }
$title.Location = New-Object System.Drawing.Point(([int](($popupWidth - $title.PreferredWidth) / 2)), ($lineMiddle - [int]($title.PreferredHeight / 2)))
$close.Location = New-Object System.Drawing.Point(($popupWidth - $contour - $close.PreferredWidth - 12), ($lineMiddle - [int]($close.PreferredHeight / 2)))
$move.Location = New-Object System.Drawing.Point(($close.Location.X - $move.PreferredWidth - 2), ($lineMiddle - [int]($move.PreferredHeight / 2)))
$clear.Location = New-Object System.Drawing.Point(($contour + 12), ($lineMiddle - [int]($clear.PreferredHeight / 2)))
if ($images.Count -eq 0) { $clear.Visible = $false }
[void](Add-PopupSign $form $contour $line)
$close.Add_Click({ $form.Close() })
$form.Add_KeyDown({ if ($_.KeyCode -eq 'Escape') { $form.Close() } })

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$timer.Add_Tick({ try { Say '.' } catch { $form.Close() } })
# The list takes the focus, so the wheel scrolls it at once.
$form.Add_Shown({ $form.Activate(); $list.Focus(); Say 'shown'; $timer.Start() })

try {
  [System.Windows.Forms.Application]::Run($form)
} finally {
  $timer.Stop()
  foreach ($one in $images) { try { $one.Picture.Dispose() } catch { } }
}
# Said once the window is gone: the terminal is in front again when the image is pasted into it.
if ($null -ne $state.Picked) { try { Say "pick $($state.Picked)" } catch { } }
exit 0
