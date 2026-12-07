# A small dialog for the speedy-code explorer, in the middle of the screen the pointer is on, framed as
# the viewer's popups are: a wide black contour, a blue line, a black band inside it, the title on the top
# line, the move mark and the close mark. Both kinds have one size and the same two buttons, at the same place.
#   SPEEDY_MODE=rename: two fields, the name and the extension of $env:SPEEDY_FILE, and Aceptar / Cancelar.
#     The new name is checked here (not empty, none of \ / : * ? " < > |, not another file of the folder)
#     and the dialog stays open, saying why, until it is right or cancelled.
#     Prints `rename <base64 of the UTF-8 new name>`, or `cancel`.
#   SPEEDY_KIND=dir: a folder; one field for its name, and Borrar says it goes with what it holds.
#   SPEEDY_MODE=delete: asks whether $env:SPEEDY_FILE goes to the Recycle Bin, Si, borrar / Cancelar. Prints `delete` or `cancel`.
#   SPEEDY_MODE=paste: asks whether $env:SPEEDY_FILE is copied or moved into the folder $env:SPEEDY_TARGET,
#     Copiar / Mover / Cancelar, and then whether for sure, Si, copiar / Cancelar. Prints `copy`, `move` or `cancel`.
#     With SPEEDY_ONLY=copy (into the folder it is in, under a new name) it only asks whether for sure. With
#     SPEEDY_NAME it shows that name, the one it is pasted under.
#   SPEEDY_MODE=rename with SPEEDY_TARGET: the paste tool's new name, as a rename asks it, where the name is taken in the
#     folder SPEEDY_TARGET: the fields start at SPEEDY_NAME, the name is checked against that folder, and the
#     button is Seguir. Prints `rename <base64 of the UTF-8 new name>`, or `cancel`.
#   SPEEDY_MODE=mkdir: one field, the name of a folder to make in the folder $env:SPEEDY_FILE (the first free of
#     Nueva carpeta, Nueva carpeta (2)...), and Crear / Cancelar. The name is checked as a rename's is, and no
#     folder or file of that name may be there. Prints `mkdir <base64 of the UTF-8 name>`, or `cancel`.
#   SPEEDY_MODE=info: what the explorer read of $env:SPEEDY_FILE (SPEEDY_INFO: Base64 of UTF-8 lines `label<TAB>value`),
#     each label at the left and its value at its right, a long one on up to three lines, and Copiar / Cerrar.
#     It is wider, and as tall as its rows. Prints `copy` or `cancel`.
# Enter accepts a rename or a new folder (a delete only by its button), and Esc or the close mark cancels. The file stays ASCII: PowerShell 5.1 reads a script
# with no BOM in the system's code page, so its Spanish goes through T, as \u escapes.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

# The terminal this popup belongs to: it stands above that window alone, on its screen (owner.ps1).
. (Join-Path $PSScriptRoot 'owner.ps1')
[System.Windows.Forms.Application]::EnableVisualStyles()

function T([string]$text) { [regex]::Unescape($text) }
function Say($line) { [Console]::Out.WriteLine($line); [Console]::Out.Flush() }

$path = $env:SPEEDY_FILE
$mode = if ($env:SPEEDY_MODE -in @('delete', 'paste', 'mkdir', 'info')) { [string]$env:SPEEDY_MODE } else { 'rename' }
$fileName = [IO.Path]::GetFileName($path)
# A folder (SPEEDY_KIND=dir) is renamed whole, with no extension, and goes to the trash with what it holds.
$isFolder = $env:SPEEDY_KIND -eq 'dir'
$folder = [IO.Path]::GetDirectoryName($path)
# A rename with a folder to paste into (SPEEDY_TARGET): the paste tool's new name, where the file's own is taken there. The
# fields start at SPEEDY_NAME, a free one; the name is checked against that folder, not the file's own.
$isPasteName = $mode -eq 'rename' -and [bool]$env:SPEEDY_TARGET
# A path of another machine (`mac:/Users/ana`) is not looked into here: the explorer says, once asked, whether
# a name is taken there. Join-Path would take `mac:` for a drive of this machine.
$isRemote = $path -match '^[A-Za-z][\w.-]+:[\\/]'

$black = [System.Drawing.Color]::Black
$blue = [System.Drawing.ColorTranslator]::FromHtml('#74c0fc')
$red = [System.Drawing.ColorTranslator]::FromHtml('#ff6b6b')
$paper = [System.Drawing.ColorTranslator]::FromHtml('#16181d')
$field = [System.Drawing.ColorTranslator]::FromHtml('#25282e')
$ink = [System.Drawing.ColorTranslator]::FromHtml('#e9ecef')
$dim = [System.Drawing.ColorTranslator]::FromHtml('#adb5bd')
$font = New-Object System.Drawing.Font('Segoe UI', 11)
$bold = New-Object System.Drawing.Font('Segoe UI', 11, [System.Drawing.FontStyle]::Bold)

$contour = 20
$line = 2
# Inside the line, a black band all round, as the viewer has: the title rides black on both sides of the line.
$margin = 12
$band = 16
# Info is wider: its values are long, a path above all.
$width = $(if ($mode -eq 'info') { 680 } else { 520 }) + 2 * $margin
# The bottom line has room for the signature, however long the terminal's name.
$width = [Math]::Max($width, 2 * $contour + (Get-PopupSignWidth))
# Renombrar and Borrar are one dialog: the same size, the text from the same top, the same two buttons at
# the same place, the one that does it first and Cancelar after it.
$height = 250 + 2 * $band
$buttonWidth = 130
$buttonHeight = 38
$gap = 24

# A text in lines no wider than `room` at the dialog's font, `most` of them at most, the last ending in an
# ellipsis when it is cut: each line the longest start that fits, broken after a space or a slash in it.
function Split-ToFit([string]$text, [int]$room, [int]$most) {
  $flags = [System.Windows.Forms.TextFormatFlags]::NoPadding -bor [System.Windows.Forms.TextFormatFlags]::NoPrefix
  $fits = { param($part) [System.Windows.Forms.TextRenderer]::MeasureText($part, $font, [System.Drawing.Size]::Empty, $flags).Width -le $room }
  $lines = New-Object System.Collections.Generic.List[string]
  $rest = $text
  while ($rest.Length -gt 0) {
    if (& $fits $rest) { $lines.Add($rest); break }
    $cut = $rest.Length - 1
    if ($lines.Count -eq $most - 1) {
      while ($cut -gt 1 -and -not (& $fits ($rest.Substring(0, $cut) + [char]0x2026))) { $cut-- }
      $lines.Add($rest.Substring(0, $cut) + [char]0x2026)
      break
    }
    while ($cut -gt 1 -and -not (& $fits $rest.Substring(0, $cut))) { $cut-- }
    $soft = $rest.Substring(0, $cut).LastIndexOfAny([char[]]' \/')
    if ($soft -gt 0) { $cut = $soft + 1 }
    $lines.Add($rest.Substring(0, $cut).TrimEnd())
    $rest = $rest.Substring($cut).TrimStart(' ')
  }
  , $lines.ToArray()
}

# Info's rows: the label's column as wide as its longest label, the values in the rest, each row as tall as
# its value's lines; the dialog as tall as all of them, with its buttons under them.
$infoLine = 22
$infoRows = @()
$labelWidth = 0
if ($mode -eq 'info') {
  $infoText = try { [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([string]$env:SPEEDY_INFO)) } catch { '' }
  $pairs = @($infoText -split "`n" | Where-Object { $_.Contains("`t") } | ForEach-Object {
    $tab = $_.IndexOf("`t")
    , @($_.Substring(0, $tab), $_.Substring($tab + 1).TrimEnd("`r"))
  })
  foreach ($pair in $pairs) { $labelWidth = [Math]::Max($labelWidth, [System.Windows.Forms.TextRenderer]::MeasureText($pair[0], $font).Width) }
  $labelWidth = [Math]::Min($labelWidth + 14, 200)
  $valueWidth = $width - 2 * ($contour + $line + $margin) - 2 * $gap - $labelWidth
  $y = $gap
  foreach ($pair in $pairs) {
    [string[]]$lines = Split-ToFit $pair[1] $valueWidth 3
    if ($lines.Count -eq 0) { $lines = @('') }
    $infoRows += [pscustomobject]@{ Label = $pair[0]; Lines = $lines; Y = $y }
    $y += $lines.Count * $infoLine + 6
  }
  $height = 2 * ($contour + $line + $band) + $y + 14 + $buttonHeight + $gap
}

$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
Set-PopupOwner $form
$form.ShowInTaskbar = $false
$form.KeyPreview = $true
$form.BackColor = $black
$form.Padding = New-Object System.Windows.Forms.Padding($contour)
$form.ClientSize = New-Object System.Drawing.Size($width, $height)
$area = Get-PopupArea
$form.Location = New-Object System.Drawing.Point(([int]($area.X + ($area.Width - $width) / 2)), ([int]($area.Y + ($area.Height - $height) / 2)))

$frame = New-Object System.Windows.Forms.Panel
$frame.Dock = 'Fill'
$frame.BackColor = $(if ($mode -eq 'delete') { $red } else { $blue })
$frame.Padding = New-Object System.Windows.Forms.Padding($line)
$inside = New-Object System.Windows.Forms.Panel
$inside.Dock = 'Fill'
$inside.BackColor = $black
$inside.Padding = New-Object System.Windows.Forms.Padding($margin, $band, $margin, $band)
$frame.Controls.Add($inside)
# What the dialog says and asks, on the paper inside the black band.
$body = New-Object System.Windows.Forms.Panel
$body.Dock = 'Fill'
$body.BackColor = $paper
$inside.Controls.Add($body)
$form.Controls.Add($frame)

# The title, the move mark and the close mark ride the top line, on black, as the viewer's do.
$title = New-Object System.Windows.Forms.Label
$title.Text = ' ' + $(if ($mode -eq 'delete') { 'Borrar' } elseif ($mode -eq 'paste' -or $isPasteName) { 'Pegar' } elseif ($mode -eq 'mkdir') { 'Nueva carpeta' } elseif ($mode -eq 'info') { 'Info' } else { 'Renombrar' }) + ' '
$title.AutoSize = $true
$title.Font = $bold
$title.ForeColor = $frame.BackColor
$title.BackColor = $black
$close = New-Object System.Windows.Forms.Label
$close.Text = " $([string][char]0x2715) "
$close.AutoSize = $true
$close.Font = $bold
$close.ForeColor = $red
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
# The frame's color is the title's alone: the mark is drawn light, as every mark on a popup's line.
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
$form.Controls.Add($title)
$form.Controls.Add($close)
$form.Controls.Add($move)
$title.BringToFront()
$close.BringToFront()
$move.BringToFront()
$lineMiddle = $contour + [int]($line / 2)
$title.Location = New-Object System.Drawing.Point(([int](($width - $title.PreferredWidth) / 2)), ($lineMiddle - [int]($title.PreferredHeight / 2)))
$close.Location = New-Object System.Drawing.Point(($width - $contour - $close.PreferredWidth - 10), ($lineMiddle - [int]($close.PreferredHeight / 2)))
$move.Location = New-Object System.Drawing.Point(($close.Location.X - $move.PreferredWidth - 2), ($lineMiddle - [int]($move.PreferredHeight / 2)))
# At the right of the bottom line: whose popup it is, and the time.
[void](Add-PopupSign $form $contour $line 10)

function New-Text([string]$text, [int]$x, [int]$y, $color, $face) {
  $label = New-Object System.Windows.Forms.Label
  $label.Text = $text
  $label.AutoSize = $true
  $label.Font = $face
  $label.ForeColor = $color
  $label.BackColor = $paper
  $label.Location = New-Object System.Drawing.Point($x, $y)
  $body.Controls.Add($label)
  $label
}

function New-Box([string]$text, [int]$x, [int]$y, [int]$boxWidth) {
  $box = New-Object System.Windows.Forms.TextBox
  $box.Text = $text
  $box.Font = $font
  $box.BorderStyle = 'FixedSingle'
  $box.BackColor = $field
  $box.ForeColor = $ink
  $box.Location = New-Object System.Drawing.Point($x, $y)
  $box.Width = $boxWidth
  $body.Controls.Add($box)
  $box
}

# A button, all of one size, its text in the middle. `slot` 0 is the one that does it, 1 Cancelar after it:
# both on the bottom row, at the right, in every dialog. Pegar has one more at their left, slot -1.
function New-Action([string]$text, $fill, $color, [int]$slot) {
  $button = New-Object System.Windows.Forms.Label
  $button.Text = $text
  $button.AutoSize = $false
  $button.Size = New-Object System.Drawing.Size($buttonWidth, $buttonHeight)
  $button.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
  $button.Font = $bold
  $button.BackColor = $fill
  $button.ForeColor = $color
  $button.Cursor = [System.Windows.Forms.Cursors]::Hand
  $x = $inner - $gap - $buttonWidth - (1 - $slot) * ($buttonWidth + 12)
  $y = $innerHeight - $gap - $buttonHeight
  $button.Location = New-Object System.Drawing.Point($x, $y)
  $body.Controls.Add($button)
  $button
}

$state = [pscustomobject]@{ Said = $false }
function Finish([string]$answer) {
  if (-not $state.Said) { $state.Said = $true; Say $answer }
  $form.Close()
}

$inner = $width - 2 * ($contour + $line + $margin)
$innerHeight = $height - 2 * ($contour + $line + $band)
if ($mode -eq 'rename') {
  # A dotfile (.gitignore) or a name with no dot is all name; otherwise the last dot parts them. A folder's
  # name is all name: one field, as wide as the two. Pasted under a new name, the fields hold the free one.
  $offeredName = if ($isPasteName -and $env:SPEEDY_NAME) { $env:SPEEDY_NAME } else { $fileName }
  $dot = if ($isFolder) { -1 } else { $offeredName.LastIndexOf('.') }
  $base = if ($dot -gt 0) { $offeredName.Substring(0, $dot) } else { $offeredName }
  $extension = if ($dot -gt 0) { $offeredName.Substring($dot + 1) } else { '' }
  $checkIn = if ($isPasteName) { [string]$env:SPEEDY_TARGET } else { $folder }
  $checkRemote = if ($isPasteName) { $checkIn -match '^[A-Za-z][\w.-]+:[\\/]' } else { $isRemote }
  [void](New-Text 'Nombre' $gap $gap $dim $font)
  if ($isFolder) {
    $nameBox = New-Box $base $gap 52 ($inner - 2 * $gap)
    $extensionBox = $null
  } else {
    [void](New-Text (T 'Extensi\u00f3n') 330 $gap $dim $font)
    $nameBox = New-Box $base $gap 52 290
    [void](New-Text '.' 318 54 $ink $bold)
    $extensionBox = New-Box $extension 330 52 ($inner - 330 - $gap)
  }
  if ($isPasteName) {
    # Why a new name is asked: one of this name is there already.
    $taken = if ($fileName.Length -gt 30) { $fileName.Substring(0, 29) + [char]0x2026 } else { $fileName }
    [void](New-Text ("Ya hay $taken en esa carpeta: " + (T 'cambi\u00e1 el nombre para pegarlo.')) $gap 92 $ink $font)
    $problem = New-Text '' $gap 116 $red $font
    $accept = New-Action 'Seguir' $ink $black 0
  } else {
    $problem = New-Text '' $gap 92 $red $font
    $accept = New-Action 'Aceptar' $ink $black 0
  }
  $cancel = New-Action 'Cancelar' $field $ink 1

  function Try-Accept {
    $name = $nameBox.Text.Trim()
    $ext = if ($extensionBox) { $extensionBox.Text.Trim().TrimStart('.') } else { '' }
    $wanted = if ($ext) { "$name.$ext" } else { $name }
    $why = ''
    if (-not $name) { $why = T 'El nombre est\u00e1 vac\u00edo.' }
    elseif ($wanted -eq '.' -or $wanted -eq '..') { $why = T 'Ese nombre no es v\u00e1lido.' }
    elseif ($wanted.IndexOfAny([char[]]'\/:*?"<>|') -ge 0) { $why = T 'No puede tener \\ / : * ? " < > |' }
    elseif ($isPasteName -and $wanted.ToLowerInvariant() -eq $fileName.ToLowerInvariant()) { $why = "Ya hay $wanted en esa carpeta." }
    elseif (-not $checkRemote -and $wanted -ne $fileName -and $wanted.ToLowerInvariant() -ne $fileName.ToLowerInvariant() -and (Test-Path -LiteralPath (Join-Path $checkIn $wanted))) { $why = "Ya hay $(if ($isFolder) { 'una carpeta o un archivo' } else { 'un archivo' }) $wanted en esa carpeta." }
    if ($why) { $problem.Text = $why; return }
    if ($wanted -eq $fileName) { Finish 'cancel'; return }
    Finish ('rename ' + [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($wanted)))
  }
  $accept.Add_Click({ Try-Accept })
  $cancel.Add_Click({ Finish 'cancel' })
  $form.Add_Shown({ $form.Activate(); [void]$nameBox.Focus(); $nameBox.SelectAll() })
  $form.Add_KeyDown({ if ($_.KeyCode -eq 'Enter') { Try-Accept; $_.Handled = $true; $_.SuppressKeyPress = $true } })
} elseif ($mode -eq 'mkdir') {
  # A folder of another machine is not looked into here ($isRemote).
  function Taken([string]$name) { (-not $isRemote) -and (Test-Path -LiteralPath ([IO.Path]::Combine($path, $name))) }
  # The first name free in the folder is offered, all of it selected, so typing replaces it.
  $offered = 'Nueva carpeta'
  $number = 2
  while (Taken $offered) { $offered = "Nueva carpeta ($number)"; $number++ }
  [void](New-Text 'Nombre de la carpeta nueva' $gap $gap $dim $font)
  $nameBox = New-Box $offered $gap 52 ($inner - 2 * $gap)
  # The folder it is made in, its end kept when it is too long for the line.
  $where = [string]$path
  if ($where.Length -gt 50) { $where = [char]0x2026 + $where.Substring($where.Length - 49) }
  [void](New-Text "en $where" $gap 88 $dim $font)
  $problem = New-Text '' $gap 114 $red $font
  $accept = New-Action 'Crear' $ink $black 0
  $cancel = New-Action 'Cancelar' $field $ink 1

  function Try-Create {
    $wanted = $nameBox.Text.Trim()
    $why = ''
    if (-not $wanted) { $why = T 'El nombre est\u00e1 vac\u00edo.' }
    elseif ($wanted -eq '.' -or $wanted -eq '..') { $why = T 'Ese nombre no es v\u00e1lido.' }
    elseif ($wanted.IndexOfAny([char[]]'\/:*?"<>|') -ge 0) { $why = T 'No puede tener \\ / : * ? " < > |' }
    elseif (Taken $wanted) { $why = "Ya hay una carpeta o un archivo $wanted en esa carpeta." }
    if ($why) { $problem.Text = $why; return }
    Finish ('mkdir ' + [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($wanted)))
  }
  $accept.Add_Click({ Try-Create })
  $cancel.Add_Click({ Finish 'cancel' })
  $form.Add_Shown({ $form.Activate(); [void]$nameBox.Focus(); $nameBox.SelectAll() })
  $form.Add_KeyDown({ if ($_.KeyCode -eq 'Enter') { Try-Create; $_.Handled = $true; $_.SuppressKeyPress = $true } })
} elseif ($mode -eq 'paste') {
  # Copiar or Mover first; the one chosen is then asked again, for sure, and only that answers. A press within
  # half a second of the choice is the same press twice, and is not an answer.
  $asking = New-Text (T '\u00bfCopiar o mover?') $gap $gap $ink $bold
  # Pasted under a new name (SPEEDY_NAME), it is that one that shows.
  $pastedName = if ($env:SPEEDY_NAME) { [string]$env:SPEEDY_NAME } else { $fileName }
  $shown = if ($pastedName.Length -gt 46) { $pastedName.Substring(0, 45) + [char]0x2026 } else { $pastedName }
  [void](New-Text $shown $gap 52 $ink $bold)
  # The folder it goes into, its end kept when it is too long for the line.
  $where = [string]$env:SPEEDY_TARGET
  if ($where.Length -gt 50) { $where = [char]0x2026 + $where.Substring($where.Length - 49) }
  [void](New-Text "a $where" $gap 80 $dim $font)
  $copyIt = New-Action 'Copiar' $ink $black -1
  $accept = New-Action 'Mover' $ink $black 0
  $cancel = New-Action 'Cancelar' $field $ink 1
  $chosen = @{ Verb = ''; Since = [DateTime]::MinValue }
  function Choose([string]$verb) {
    $chosen.Verb = $verb
    $chosen.Since = [DateTime]::Now
    $copyIt.Visible = $false
    $asking.Text = if ($verb -eq 'move') { T '\u00bfSeguro que quer\u00e9s moverlo?' } else { T '\u00bfSeguro que quer\u00e9s copiarlo?' }
    $accept.Text = if ($verb -eq 'move') { T 'S\u00ed, mover' } else { T 'S\u00ed, copiar' }
  }
  $copyIt.Add_Click({ Choose 'copy' })
  $accept.Add_Click({
    if (-not $chosen.Verb) { Choose 'move' }
    elseif (([DateTime]::Now - $chosen.Since).TotalMilliseconds -gt 500) { Finish $chosen.Verb }
  })
  $cancel.Add_Click({ Finish 'cancel' })
  if ($env:SPEEDY_ONLY -eq 'copy') { Choose 'copy'; $chosen.Since = [DateTime]::MinValue }
  $form.Add_Shown({ $form.Activate(); [void]$cancel.Focus() })
} elseif ($mode -eq 'info') {
  # Each label dim at the left, its value at its right, on its lines. Copiar says `copy`: the mod puts it all
  # in the prompt and on the clipboard.
  foreach ($row in $infoRows) {
    (New-Text $row.Label $gap $row.Y $dim $font).UseMnemonic = $false
    for ($at = 0; $at -lt $row.Lines.Count; $at++) {
      (New-Text $row.Lines[$at] ($gap + $labelWidth) ($row.Y + $at * $infoLine) $ink $font).UseMnemonic = $false
    }
  }
  $accept = New-Action 'Copiar' $ink $black 0
  $cancel = New-Action 'Cerrar' $field $ink 1
  $accept.Add_Click({ Finish 'copy' })
  $cancel.Add_Click({ Finish 'cancel' })
  $form.Add_Shown({ $form.Activate(); [void]$cancel.Focus() })
} else {
  [void](New-Text (T '\u00bfMandar a la papelera?') $gap $gap $ink $bold)
  $shown = if ($fileName.Length -gt 46) { $fileName.Substring(0, 45) + [char]0x2026 } else { $fileName }
  [void](New-Text $shown $gap 52 $ink $bold)
  $note = if ($isFolder) { T 'Con todo lo que tiene. Se puede recuperar desde la Papelera.' } else { T 'Se puede recuperar desde la Papelera de reciclaje.' }
  [void](New-Text $note $gap 80 $dim $font)
  $accept = New-Action (T 'S\u00ed, borrar') $red $black 0
  $cancel = New-Action 'Cancelar' $field $ink 1
  $accept.Add_Click({ Finish 'delete' })
  $cancel.Add_Click({ Finish 'cancel' })
  $form.Add_Shown({ $form.Activate(); [void]$cancel.Focus() })
}

$close.Add_Click({ Finish 'cancel' })
$form.Add_KeyDown({ if ($_.KeyCode -eq 'Escape') { Finish 'cancel' } })
$form.Add_FormClosed({ if (-not $state.Said) { $state.Said = $true; Say 'cancel' } })

[System.Windows.Forms.Application]::Run($form)
exit 0
