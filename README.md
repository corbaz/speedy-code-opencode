# speedy-code for OpenCode

**Hablale a OpenCode y escuchalo responder.** Un plugin de OpenCode para Windows y macOS: lee las
respuestas en voz alta con las voces neurales de Microsoft Edge, convierte tu voz en el prompt mientras
hablás, con un modelo que corre en tu máquina, y suma al pie de la pantalla una línea de estado a color y
una barra de atajos (copiar, pegar texto o imagen, corregir el prompt con IA, enviar, sesión nueva, tus
redes, salir).

*Talk to OpenCode and hear it answer: Edge neural voices, local dictation streamed as you speak, a colored
status line and a footer of shortcuts. Windows and macOS.*

---

An OpenCode V2 port of [speedy-code](https://github.com/corbaz/speedy-code), the Claude Code plugin. This repository is independent from the
Claude Code plugin and is discovered automatically when cloned into:

- Windows: `%USERPROFILE%\.config\opencode\plugins\speedy-code`
- macOS: `~/.config/opencode/plugins/speedy-code`

The narration, playback, dictation, polishing, history and setup engine is the
original one, unchanged: the same PowerShell and Python scripts, run by the
same commands, with the same output contract.

## Commands

The footer's controls take clicks, as the original's do. Each one is also
reached by name, through `/speedy <word>` or the palette. Both Spanish and English words work.

| Command | What it does |
| --- | --- |
| `/speedy` or `/speedy ajustes` | Settings menu: installer, status bar, networks, and OpenCode's own tab |
| `/speedy on` / `/speedy off` | Turns narration on or off |
| `/speedy stop` | Stops whatever is playing and ends a dictation |
| `/speedy pausa` / `/speedy seguir` | Pauses and resumes the sound under way |
| `/speedy voces` | Voice menu: a tab per language, women or men, every voice; ▶ left of a voice says a sample with it ("Hola, soy la voz de Jorge y seré tu narrador.", in its language), with no popup, nothing kept in the history, the voice picked unchanged; ▶ is green, and a yellow ⏸ from the press until it ends, which ends it; once made, a sample is kept in `speedy-code/voices` beside the clipboard's history, shared with Claude Code's mod, and said from there at once |
| `/speedy historial` | Audio menu: read the selection, play a kept narration, clear |
| `/speedy dictado` | Starts and closes the microphone |
| `/speedy copiar` | Copies the last reply |
| `/speedy pulir` | Corrects what is written in the prompt, with Groq |
| `/speedy modelo` | Opens the model list |
| `/speedy sesiones` | Switches to another session |
| `/speedy redes` | Networks menu: a click opens a profile |

Palette commands mirror the main ones: `speedy-code: configuración`, `voces`,
`alternar narrador`, `dictado`, `audios guardados`, `copiar la respuesta`,
`corregir lo escrito` and `detener la narración`. Escape closes a menu.

## What the port does

- Two rows under the prompt, and nothing of the host beside them: the status
  line (OpenCode's version, time, tokens, context, the plan's 5-hour,
  weekly and monthly windows and speedy-code's version) and the controls, in the
  original's order. Both shed what does not fit as the terminal narrows; the
  controls left out go to the `⋯` menu.
- Every control takes a click. Menus open framed above the prompt, their
  title and their close mark on the border: voices, kept audios, images,
  microphones, networks and settings. A network takes several accounts
  (`GH`, `GH2`); one footer control opens them all.
- The reply of the session on screen is read aloud when the narrator is on,
  through the original engine, with pause and resume. On Windows a narration kept (a row of the audio
  menu, or ⏵ once the reply was read) plays in the viewer's popup, with its bar to seek back and forth. With the narrator on, an answer's narration is made whole first and then plays in that popup by itself, as soon as it is ready; the popup of a sound or a video has a switch for the speed, x0.5 x0.75 x1 x1.25 x1.5 x2; a narration's popup has **Resumen** after x2: Groq (the system's `GROQ_API_KEY`) sums the narrated text up as a list of points, shown in a popup of its own over the player, drawn as a Markdown preview, with **Escuchar**, Copiar (the clipboard and the prompt), the move mark and the close mark; pressed again, it shows the same points at once. **Escuchar** reads those points aloud with the narrator's voice: they are made into one more narration, kept in the 📎 history, and play in the player in the narration's place; pressed again, it plays them again at once.
  The popup and the footer follow each other: ⏸ on the footer or on the row pauses the popup, and a pause
  pressed in the popup shows on both. Every narration is kept under
  `~/.config/opencode/speedy-code/audio` from the moment it starts, whole even when it is stopped halfway,
  and the same text read again is kept once. The history is each project's own (the git repository the session
  works in, a worktree's being its repository's, else its folder): the last 10 of each are kept, in a folder
  named as its path and a sum of it, and the audio menu lists and clears that project's alone. The audios kept before this, in
  `audio` itself, say no project: they stay on disk and are not listed. A short text whose language cannot be told is read as it is,
  never sent to be translated.
- A reply that ends while another audio is being made, sounds or is paused does not cut it: it waits, and is read
  once that one ends or its popup is closed. Several wait in order. ⏸ on one being made skips it, and what is
  pressed by hand (⏵, a row of the audio menu, a voice's ▶) sounds at once, the ones waiting after it. A
  sound or a video opened from the explorer counts as one: the replies wait for its end, or for its popup to be
  closed. A reply that ends, or whose audio is ready, while you are elsewhere (another terminal, another tab, a
  browser, its terminal minimized) never sounds there: its popup waits in its own terminal, paused, and is there when you come back, for you
  to press play. A reply that ends with you present takes the place of one that came late and nobody played; that one
  stays in the audio menu. The narrator off, 🧹, the stop command and the session's end forget the ones waiting. Pi and Gentle Shell alike.
- The audio menu has **≡ leer los últimos commits** after the rows that read: it shows the working folder's last 20
  commits instead of the audios, newest first, each with ▶, its subject, its short hash and its date;
  **‹ volver al historial** goes back. ▶ (or a press on the row) reads the whole message, subject then body, in
  the narrator's language: a commit written in another is translated first, a short subject included, and the
  reading is kept in the history.
  The reading is the message alone, with no remark about the language it was written in. ⚙ → Barra de
  Estado has **≡ Commits**, the language commits are read in: **Narrador** (the narrator's own, the default) or
  one of its languages, changed with **‹** and **›**. While a commit plays, the player shows its hash and
  subject as the title, and its arrows (or the keys ← →) read the commit after or before it in the list, going
  round past the ends; the title says **⏳ Preparando el audio…** while that one is made.
  Closing the popup while it waits cancels that reading (nothing more is made, the mark clears), and a commit
  already read in the session, in the same language, plays its kept audio again at once.
- In OpenCode, Pi and Gentle Shell alike, a microphone picked in 🎙's menu while the dictation is on is used at once: the capture ends, writing what
  it heard, and starts again with the picked device.
- Pi and Gentle Shell: a session moved to another folder with 📍's **Seguir esta** goes on in a copy there (a Pi
  session keeps its folder for good). The extension records the copy (`moves.json` in its data folder), and the
  original, when opened again (`pi -c` in the old folder), switches by itself to its copy, with the notice
  **esta conversación sigue en \<folder\>**. In OpenCode `opencode -s <id>` opens a moved session in its new
  folder from any terminal.
- The narrator is on at a first start (OpenCode, Pi and Gentle Shell), as in Claude Code and agy; one saved off
  stays off.
- The audio menu has three rows that read. **leer selección** reads whole the text selected with the mouse
  when the menu opened, else the clipboard's; **leer portapapeles** reads whole what was last copied, by any
  means, as the clipboard holds it when pressed; **✦ resumir selección** tells what was selected (else the
  clipboard) in two to four sentences. Read whole means not told short: a text in the narrator's language is
  read as it is, one in another is translated whole, and past 8000 characters it is cut at the sentence end
  before. With ⚙ → Ver labels on, the pointer on a row shows what it does. From the press its sign is a yellow ⏸ while the text is read and its audio made, and its row in the history shows ⏸ while the audio is made; ⏸ pressed then ends it, and nothing more is made or played.
  Where there is the viewer's popup it is made whole first and plays there, with its bar, its speeds and
  Resumen, as an answer does.
  What it reads is in the history at once, and that row is the one playing (⏸ while it sounds, ⏵ paused);
  the rows that read stay ready for the next text. A row's text takes the press as its ▶ does: the whole row plays, pauses and goes on. Clearing the history blanks them too, and passes over
  the text the clipboard and the selection held then.
- The narrator off (🔇) only keeps the replies from being read on their own: reading again, the selection
  and the kept audios work all the same.
- Dictation runs the original streaming model on this machine: nothing is sent
  anywhere. What it hears is written into the prompt.
- The pen corrects what is written in the prompt.
- Two icon sets for the footer, the menus and the status line: emojis, which every terminal has, and Nerd Fonts glyphs, one color each and all
  the same width. A session starts with the glyphs whenever a Nerd Font is installed (for the user or for
  all); with none, as last chosen. ⚙️ → **Barra de Estado** → **Usar Nerd Fonts** switches; the row shows five glyphs
  to tell whether the terminal draws them. The setup installs Symbols Nerd Font Mono in the user's
  fonts; a terminal whose font is not a Nerd Font, and that does not fall back to the fonts
  installed, needs a Nerd Font picked in its settings.
- **Ver labels** (on by default): the pointer on a footer control shows what it does just above it,
  dark on yellow (`Copiar Selección`, `Pegar Imagen`, `Salir`, and over the folder and the branch `Abrir Explorador`, `Cerrar Explorador` while it is open, and `Abrir Repo`). ⚙️ → **Barra de Estado** →
  **Ocultar labels** turns them off, and the choice is kept.
- The terminal's font, from the same tab: **Fuente de la terminal** puts JetBrains Mono or Meslo
  (their Nerd Fonts builds, so the icons are in them) at 8 to 16 points in Windows Terminal, macOS Terminal (while
  open), Ghostty, kitty, the terminal of VS Code, Kiro, Cursor, Windsurf, Antigravity or Zed (their own settings, when TERM_PROGRAM says it runs there) and iTerm2 (a profile of its own, `speedy-code`, that the tab is put on and whose new windows open maximized; set it as the default for new tabs), by `setup/terminal_font.py`. A program in a terminal has no font of its
  own: the terminal's settings change, and each file keeps a copy as it first was
  (`.speedy-font.bak`). Warp, WezTerm, Alacritty and editors take the font,
  `JetBrainsMono NF` or `MesloLGS Nerd Font`, in their own settings. The setup installs both, and
  ⚙ → Instalación says whether they are there.
- Claude Desktop (Claude's desktop app) has a terminal of its own, xterm.js inside the app: it takes no
  terminal settings file, so the font above does not reach it, and its default font has no Nerd Fonts icons
  (they show as empty boxes). In Claude Desktop: Settings → Appearance → **Code font family**:
  `JetBrainsMono NF`, and the size in **Code font size**. speedy cannot set it: Desktop keeps it in its own storage.
- ⚙ → **OpenCode**, the settings' fourth tab, as Claude Code's and agy's have theirs: **🔧 Configuración de
  OpenCode** closes the settings and opens OpenCode's own (`/settings`), as 🔧 on the footer does; then Claude
  Desktop's terminal, the font it needs and where Desktop sets it, and a click on the name or on **Copiar** puts
  `JetBrainsMono NF` on the clipboard.
- The version that closes the status line, `vyy.mmdd(hhmm)`, is the moment of the newest commit of this clone
  and Claude Code's (`~/.claude/local-mods`), in Buenos Aires time, so OpenCode, Claude Code and agy show the
  same one, on Windows and on macOS once both are updated.
- After 🖋️ (**Corregir Prompt**): ⏎ (**Enviar Prompt**), ☰ (**Historial de Chats**), 🗜️ (compactar) and + (**Nuevo Chat**), in that order.
- Every label (⚙ → Ver labels), every name in the ⋯ panel and every menu's title has each word starting with a capital, but for the small words after the first (de, del, el, la, las, los, lo, y, o, en, con, a, al, por, para): **Repetir Audio**, **Compactar Chat**, **Copiar Selección**, **Pegar del Portapapeles**, **Historial de Textos**, **Historial de Imágenes**, **Historial de Audios** (📎), **Recargar Plugins** (🔄), **Enviar Prompt**, **Historial de Chats**, **Nuevo Chat**, **Corregir Prompt**. Each menu is titled as its control's label reads (📎 **Historial de Audios**, **Micrófono**, **Redes Sociales**, **Modo de Permisos**), and so is the popup of the images copied (**Historial de Imágenes**).
- A dim bar `│` sets the footer's parts off: before the model, between the agent and the narrator, between the microphone
  and 🖋️, between + and 🔄, and between × and the folder; each goes with the control after it, shed with it.
- After the exit, the footer shows the folder, home as `~`, and its git branch. A click on the
  branch opens the repository's page in the browser: of the remote the branch follows, of `origin`, or of any other, the first that has a page (GitHub, GitLab, Bitbucket, Azure or a server of one's own, by https or by ssh); the second click of a double
  click opens it no more, and with no page (no remote, a folder, a name of ssh's settings) a notice says so. Pi and Gentle Shell alike. A click on the folder
  opens the explorer in OpenCode's side panel, beside the chat, and another click closes it. On top
  are the disks (each lettered drive on Windows; `/` and each mounted volume on macOS); under them the
  chosen disk's tree, open down to the session's folder, which is marked `●` and put in the middle. A
  folder opens or closes on a click and is read afresh; links show `↪` and are not followed; a folder
  lists at most 500 entries, then `… y N más`. Each disk keeps the folders open in it.
  On the home screen, where OpenCode has no side panel, the mod draws the same explorer at the right
  of the screen, over it, above the footer; a session opened from there takes it to the side panel.
  The explorer is open from the start (the keys stay in the prompt), and each session shown (a new one, another one, or one moved
  by 📍's **Seguir esta**) opens it again on that session's folder.
  Under the disks, the path: each folder from the disk down to the row selected, or to the session's folder while none is, the last one in bold; where they do not all fit, the disk, `…` and the last ones that do. A folder of the path pressed is gone to. Under the path, one field, marked with a yellow magnifier; a press on the magnifier or anywhere on its line gives it the keys: it takes a path pasted (`D:\Excel\rand.xlsx`, quoted or not; one not absolute, as `src/app.ts`,
  is taken from the session's folder) and, on Enter, opens the tree down to it and marks it in yellow
  until the next press; anything with no folder separator that is not a disk (`D:`) is a filter's pattern (`*.pdf`, `a*.docx`; `*` is any text, `?` one character, the case does not matter, and a pattern with neither is a part of the name) and, on Enter, the folder the path's row shows is searched with all under it (the one selected, a file's the folder it is in, or the session's while none is; with the disk there, the whole disk, the session's folder and the person's own first), and the tree starts at that folder and holds only the files found, and the folders whose names match, under their folders, as they are found; the rule under it says how many of each (`boca: 3 archivos y 1 carpeta`), and that it still searches. A folder found shows closed; pressed, it opens there with all it holds, and the filter stays on. What of each name the pattern matched is drawn white and bold (`.pdf` for `*.pdf`). `*.imagenes`, `*.videos` and `*.audios` (`*.imagen`, `*.fotos`, `*.video`, `*.audio`, `*.musica` too, whatever the case or the accents) find every picture, video or sound by its extension, and no folder; the extension is what is marked, and a TypeScript declaration (`.d.mts`) is no video. Patterns join with `&&`, all of which a name must match, and `||`, either of which it may, `&&` first, as in a shell: `boca && *.videos || gol/` finds the videos with boca in their names and the folders named gol. `&&` and `||`, right after `⏎`, put themselves at the end of the field's text, a space at each side, and the field keeps the keys, its cursor at the end, for the next pattern; typed by hand they do the same. One name with `/` or `\` before or after it (`\videos`, `videos\`, `/videos`, `videos/`) filters folders instead, on Windows and on a Mac alike (`/videos` is not a path there): the tree holds the folders by that name, the rule counts them (`videos/: 3 carpetas`), what matched of each name is marked, and a folder found that holds no other one found, pressed, opens there with all it holds, the filter staying on. `⏎`, right after the field's text, searches for what the field holds, as Enter does: the one mark of the line that says so, with no word beside it. With a filter on, `×` at the line's end ends the search and brings the whole tree back. A filter shows 1000 files at most, and leaves out every `node_modules` and `.git`, Windows' own folder, the Recycle Bin and, on a Mac, the system's folders and each person's Library. Another machine reached by ssh has a disk of its own after this machine's: `mac` and `windows`, when `~/.ssh/config` has a `Host` of that name (a machine with Windows holds its disks under its root, `windows:/C:/Users/ana`, and its filter, at that root, searches the system's disk) (or the names in `SPEEDY_REMOTES`, apart by commas), with paths written `mac:/Users/ana`. Its folders are read there, the filter searches the folder shown there, and a file pressed is copied to the temporary folder and shown; 📋 copies that copy and 🔗 the path as that machine writes it. ✏ renames its files and folders there and 🗑 sends them to that machine's Recycle Bin or Trash, where they can be got back, once the same dialogs asked. ssh must reach it without asking anything (a key, no password), and it needs Python (`python3`, or `python` on Windows); nothing is installed on it. A machine's disk opens down to its person's folder, marked and in the middle; one with Windows at its root, where its disks are. A presentation (pptx, ppt) opens as its slides and a Word document (docx, doc) as its pages, under the bar a PDF has (go to a page, zoom, fit the width, the whole page), with Texto beside them: on Windows the pages are PowerPoint's and Word's own where they are installed, and without them Edge prints the popup's own drawing of a .pptx or a .docx. A presentation's bar has `Run` (F5): it plays the slides one at a time, each whole over the entire screen; the arrows, Space, Enter, the page keys or a click go on and back, and Esc ends it. The disks are tabs, the one shown filled; at their row's end, two icons alone: `↗` (Abrir con Explorer, or Abrir con Finder on a Mac) opens in the system's file manager the folder the path under the disks shows, where the person stands in the explorer: the row selected, a file's the folder it is in, and the session's folder while none is; `×`, on a row of its own over them, closes the panel; and `⊟` collapses every disk: the session's stays open down to its folder, the others close to their
  first level, and the disk shown stays shown. Every file is drawn yellow, its name cut
  with `…` to its row. A click selects a file or a folder, its row filled and `⋯` at its end, and a double
  click opens it: a folder open or closed, which one click on its `▸` or `▾` does too, and a file in a
  popup in the middle of the screen with dark scroll
  bars (`engine/view_file.ps1`; on macOS `engine/view_file.py`, the same popup in HTML): text and code selectable, with Copiar; md, html
  and svg drawn, with a switch to their source; minified code laid out; pdf (its pages, and its text by
  `pdfminer.six`), pictures, spreadsheets and documents; sound and video, played; databases as tables;
  shortcuts with their target; any other file read as text when it is text and described when it is
  not. Copiar's text goes to the clipboard and into the prompt, on a line of its own; a picture it takes
  is attached to the prompt as `@path`. `✥` beside the popup's `×`, held down with the mouse, carries the
  popup elsewhere to read what is behind it; opened again, it stands in the middle. The image popup and
  the rename and delete dialogs have it too, in one style. A picture, a sound or a video of this machine opened from the explorer has `‹` and `›` at each side of its title (and the keys ← and →): they show the one before or after it among the pictures, sounds and videos of its folder, all together, by name as the explorer lists them, going round past the last and the first, with no trip back to the explorer: one of the same kind in the same popup, one of another kind in a popup of its kind, which comes up over this one before this one closes; the one shown is the one marked green in the tree. A file a filter found goes through the others it found in its folder alone, not all the folder holds; one in a folder opened by hand, through all of them. At the left of the bottom line of the popup of a file of the explorer's, **Info** shows over the popup, in a dialog in the middle of the screen, what a file manager says of the file shown, a row each: its name (Nombre), when it was modified (Fecha de modificación), its kind (Tipo), its size (Tamaño) and its path (Path); **Copiar** puts them in the prompt, on lines of their own, and on the clipboard, `Nombre: a.png` a line; **Cerrar** closes it. Of another machine's file it is the file there, its path as the explorer writes it (`mac:/Users/ana/a.png`). A video or a sound of this machine opened from the explorer that the popup had to convert ("Convirtiéndolo para verlo…") takes the old one's place in its folder once converted: the converted one goes there as an .mp4 (a sound as an .m4a) of the same name and the old one to the Recycle Bin (the Trash on a Mac), where it can be got back, so it plays at once from then on; the explorer reads the folder again and marks the new one. A picture the system does not read (WebP, AVIF, HEIC) is converted by ffmpeg to a PNG and shown; opened from the explorer, a still one takes the old one's place the same way, as a .png (one that moves stays as it is). Where a file of the new name is another one, both stay. The popups' title and frame alone are in the popup's color; every other mark, label and button on them is light grey (Borrar's Sí, borrar stays red, and ✕ too). While the pointer is on a file's row, the row keeps a yellow
  fill; a folder's, a blue fill; and so while it is the one selected. The tools of a file or a folder are its menu, which opens inside the explorer, under the row (over it where the room under is short): with the right button on the row, with Ctrl and a click, or with a press on `⋯` at the end of the row selected. Its tools stand one under the other, each with what it does at its right; a press on one does it, and a press anywhere else closes the menu, as moving the tree does. Escape closes it too. While a dialog of the explorer is up (rename, delete, paste, new folder, info), the explorer holds still: no row fills under the pointer, none is selected or opened, no menu opens, and its header and the wheel move nothing, so the one row filled is the one the popup is about; the dialog closed, it is as before. The viewer's popup does not hold it. There are two kinds of popup, one of each at a time: the one that sounds (a narration, a sound, a video) and the one that shows (a text, a page, a picture). Another of its kind takes its place, and one of the other kind leaves it: a file looked at does not stop what is sounding. `📋` puts the file on the clipboard (to paste in a folder) and
  attaches it to the prompt as `@path`; `🔗` puts its path on the clipboard and in the prompt; `✏`
  asks the new name in a dialog in the middle of the screen (`engine/dialog.ps1`; on macOS
  `engine/dialog.py`, the same popup drawn in HTML) and renames it, refusing an empty name, `\ / : * ? " < > |` or another file's name; `🗑` asks
  and sends it to the Recycle Bin, or the Trash. Once it went, its row is gone, the tree stays where it was, and the folder that held it is the row selected, the one the path's row shows; renamed, the row selected is the file under its new name. 📥, right after 📋, pastes what 📋 took, a file or a folder: it is grey until 📋 took one, and 📋 and 📥 go one right after the other: any other tool of the explorer, or a control of the footer, lets go of what 📋 took. In a folder's menu (a file's has no 📥), it asks whether to copy or to move it there and, once chosen, whether for sure. With a filter on, a file pasted shows in the filter's tree when its name matches the pattern. Where its name is taken (the folder it is in, or another that has one of that name) it first says so and asks a new name, a free one offered (`informe (2).txt`, `fotos (2)`), name and extension apart for a file; into the folder it is in it is then copied alone, as moved there it would only be renamed. The tools stand in this order: 📁 crear carpeta, 📋 copiar, 📥 pegar carpeta, 🔗 copiar path, ✏ renombrar, 🗑 borrar, 📍 espacio de trabajo, ℹ info. A file's menu starts with 📂 abrir archivo, which opens it in the viewer as a double click on its name does; then 📋, 🔗, ✏, 🗑 and ℹ. ℹ, the last tool of every menu, a file's, a folder's or a disk's, on this machine or on another one reached by ssh, shows all that is known of it in a dialog in the middle of the screen, a row each: its name, kind, extension and MIME type, where it is and its whole path, its size (a folder's, all it holds, counted for three seconds at most: how many files and folders, and their bytes), the free space of its disk, when it was created, modified and last opened (each with how long ago), its attributes (hidden, read only, of the system...; on a Mac its permissions and owner too), a disk's name and file system; a picture's size in pixels, a sound's or a video's length, resolution, streams and bitrate (by ffmpeg), a sound's title, artist and album, and a text's lines, encoding and line ends. **Copiar** puts it all in the prompt, on lines of its own, and on the clipboard; **Cerrar** closes it. On another machine its first row is the machine's name. Nothing is written over, a folder does not go into itself, and what was moved is taken no more. 📥 goes across machines as well, copied or moved: what 📋 took on another machine comes here, what it took here goes there, and within that machine too (a folder with its files and folders, by tar over ssh; links are left out); not from one machine to another one. 📁, the first tool, makes a folder, on this machine or on another one reached by ssh: a dialog in the middle of the screen asks its name (the first free of `Nueva carpeta`, `Nueva carpeta (2)`…, all selected) and says where it goes, with **Crear** and **Cancelar**; it goes inside the folder of the row (a file's menu has no 📁). A name the system does not take, or one already there, is refused and nothing is written over; the folder it went into is read again and opened to show it. 📍 is on the folders of this machine alone: it opens the `+` menu for that folder, which says `Trabajar en:` and the folder and names the session after it. **Nueva sesión** makes a session in that folder; **Seguir esta** moves the session open there (OpenCode's own session move; with none open, it makes one); **Cancelar** leaves everything as it was. The session's own folder opens nothing. A disk's root has the eight tools as well, to make a folder or paste into it; 📋, ✏ and 🗑 are grey there, and say why. A file's name pressed is green until its popup is up, and stays green while the popup shows it, as the file being looked at, until another press; the popup closed, the folder it is in is the row selected, and a filter stays on. A tool of the menu acts on one press. What 📋 and 🔗 put into the prompt (a file's mention, a path) goes there once: pressed again, they write nothing that is there already. The menu says what each tool does: Crear carpeta, Copiar archivo or Copiar carpeta, Copiar path, Renombrar and Borrar the file or the folder, Pegar archivo or Pegar carpeta for what 📋 took, Cambiar espacio de trabajo, Info del archivo, Info de la carpeta or Info del disco; a grey one says why (`Pegar: primero copiá algo`, `Borrar: no se hace con un disco`). Before the filter's ×, `‖` holds a search that runs, the tree keeping what it found, and `▸` lets it go on from where it was; with ⚙ → Ver labels the pointer on one of the header's icons shows its name (colapsar, Abrir con Explorer or Abrir con Finder, pausar or seguir, limpiar filtro); a search goes on up to 50,000 files. The panel draws the first 300 rows of a filter's tree and says how many files more were found: thousands of rows stall it. An empty cell parts the rows from the scroll bar. With ⚙'s Nerd Fonts icons the tools are glyphs in their
  colors; the row whose `📋`, `🔗`, `📁` or `📍` was pressed is green for a second. One
  popup of each kind at a time, the one that sounds and the one that shows: another of its kind closes it. In the status line, a click on `opencode:v…` opens that version's
  release notes and one on `5hs`, `semana` or `mes` the console of the workspace the host names: the links are in Claude's orange. speedy-code's version,
  `vyy.mmdd(hhmm)` (the moment of the newest commit of its two clones, this one and Claude Code's
  `~/.claude/local-mods`, in Buenos Aires time, so OpenCode, Claude Code and agy show the same version), closes the
  status line; it is asked of git every minute. Every hour the plugin asks GitHub (a `git fetch`,
  which changes no file) whether main has commits the clone lacks: then a yellow `↓` follows the
  version, and 🔄 takes them (a fast-forward that never overwrites a change of your own, then
  `bun install` when the packages changed) before it reloads.
- `Agente ▾`, beside the voice, opens the menu of the agents a person picks: OpenCode has no permission
  modes, what runs without asking is the agent's. Each one with the host's description; a button goes
  to the next one, as Tab, and another opens the host's own list. The host tells no plugin which agent is picked, so the control names none.
- `Foco: on ▾` / `Foco: off ▾`, right of `Agente ▾`, as Claude Code's Foco is right of the mode: Foco in light
  blue, `on` green, `off` red, `medio` yellow. It is OpenCode's transcript verbosity (`session.verbosity` in
  `cli.json`): on is `low` (the steps folded into one row), off is `high` (every tool call and thought), medio is
  `medium`. Its **Modo Foco** menu lists **Foco desactivado (off)** and **Foco activado (on)**; a click runs
  OpenCode's own verbosity cycle until cli.json holds the level, inside a session (the home screen has no such
  command, and says so). Off by default, as in Claude Code: the setup sets `session.verbosity` to `high` where
  none was chosen; a level picked here or in OpenCode's settings is kept.
- `☰`, after `+`, opens the menu of the sessions OpenCode keeps of the project worked in (its git repository,
  the folders inside it and its worktrees; else the folder), newest first, each with its folder and when it last
  changed; the list scrolls, and a click goes to one. Those of other projects are in OpenCode's own list
  (`/sessions`). In Pi and Gentle Shell `☰` opens their own `/resume`, which lists the folder's.
- The texts and images copied (`📥 ▾`, `🖼️ ▾`) are one history for every project and every program.
- `+` asks for the new session's name and opens it under that title; an
  empty name leaves the title to OpenCode, and `esc` starts nothing.
- A reply in another language is translated before it is read, and a long
  one is told in a few sentences, with the voice chosen.
- An image pasted from the footer is kept: a chip over the prompt shows it. **Info**, at the left of the image popup's bottom line (a chip's, a capture's), shows over it that image's name (Nombre), date (Fecha de modificación), kind (Tipo), size (Tamaño) and path (Path), a row each; **Copiar** puts them in the prompt and on the clipboard.
- 🔧, right of ⚙️, opens OpenCode's own settings (its `/settings`), as 🔧 opens `/config` in Claude Code and
  agy. In the ⋯ panel as **🔧 Configuración de OpenCode**.
- 🧹, left of ×, closes every popup and panel at once (the menus above the prompt, the popup of images copied,
  the previews of 📸, the narrator's window), all but the explorer. In the ⋯ panel as **🧹 cerrar ventanas** when
  the footer is narrow.
- Paste, clear, send, new conversation, compact, reload, exit, the model and
  the effort run the host's own commands.
- New models (OpenCode, Pi and Gentle Shell): the model menu is the host's own, so it has a model the day the
  host offers it; the plugin adds the notice. When the host lists a model it did not list before, a toast says
  so once, for 20 seconds: **speedy-code: hay modelos nuevos: Claude Opus 5.6 · Claude Sonnet 5.6. Están en el menú del
  modelo.** (three named at most, then `(+N más)`; a model listed by several providers is named once).
  OpenCode's list is looked at every minute; the names seen are kept in
  `~/.config/opencode/speedy-code/model-names.json`, and read again before telling: with several windows open
  the first to see a model tells it, the others do not. The first list ever is remembered in silence: with
  nothing to compare it with, nothing is new.
- Leaving with × (OpenCode, Pi and Gentle Shell; in Pi any way of quitting): as the process ends the terminal's
  screen is cleared, the command back to the session is written under **Para volver a esta conversación:**
  (`opencode -s <id>`, `pi --session <id>`, `gentle-shell --session <id>`) and put on the clipboard, and the
  shell's prompt comes below it, free. A session 📍 moved to another folder than the terminal's is reopened
  there: the command starts with `cd <folder>; `. With no session to reopen the screen is cleared and nothing
  is written or copied. Gentle Shell adds its own `To resume in gentle-shell:` line below.
- Preferences survive a restart in one durable store entry.
- On Windows, OpenCode's service, which has no console of its own, no longer flashes a terminal window each time it runs git or another console program: the plugin gives it a console with no window as it loads, and the programs it starts share it.
- The popups (the viewer, the player and its Resumen, the image, the dialogs of ✏ 🗑 📥 📁 ℹ) belong to the terminal they were opened from: they stand above its window and no other, open on its screen, and another program in front covers them. On Windows they are owned by the terminal's window, so they go and come back with it when it is minimized and restored; on macOS they hide while another program is in front and come back with the terminal. A terminal inside another program's window (herdr, VS Code) counts by that window, the one its session is in when the program has several. Where no terminal is found (over ssh, under tmux's server) they stay above every window, as before. Several sessions open at once, each in its terminal or its terminal's tab, keep their popups apart: a popup is seen, and sounds, only while the person is in the terminal it belongs to. Going to another terminal hides it and pauses what it plays; coming back shows it again, and what was sounding goes on. The terminal minimized, or on another virtual desktop (another space on macOS), does the same, and so does herdr's window closed for an answer that comes meanwhile: its popup waits, paused, until the window is open again. A program that is no terminal (a browser, an editor) in front leaves a sound that was already playing go on. The program tells which terminal has the focus as the terminal itself reports it; one that never reports it (an old terminal, tmux without `focus-events on`), or reports its tabs but not its window (herdr), is told by the popup itself, which sees whether its terminal's window is the one in front. At the right of its bottom line each popup says whose it is and the time: the program (`OpenCode`), the session's folder with its git branch as the footer has them, the terminal's name and the hour and minutes, by the system's clock: `OpenCode - ~\.claude\local-mods ⎇ main - Windows Terminal - 08:50`. Each part in its color: the program in orange, the folder in cyan and the branch in purple, as the footer has them, the terminal and the time in grey.

## Known limitations

- In VS Code (and its forks) the window's zoom must be a whole level (`window.zoomLevel` 0, 1, 2…): at a fractional one the terminal places the clicks in the wrong cells, and the footer's controls do not answer or answer for their neighbor. A terminal opened before the zoom changed keeps the old measures: open a new one.
- Only an image pasted with the 🖼️ or 📥 control gets a chip over the prompt; one
  pasted with the keyboard does not.
- ▾ beside 📥 and ▾ beside 🖼️, as the microphone has its own (each right after its icon, as Windows Terminal draws
  + ▾; with Nerd Fonts a thin chevron), open the last 15 texts and the last 12 images
  copied to the clipboard, newest first, numbered from 01: the texts a line each, in a grid: their number, when and how many lines, then the text (its lines joined by ⏎, cut
  with … where the row ends), last so a sign the terminal draws wider than counted never moves the columns; the images in a popup, as
  Windows + V shows its history (`engine/copies.ps1` on Windows, `engine/copies.py` on macOS), in 3 columns of
  4 rows, a card each with the picture itself, its number, when and its size. A press pastes the one picked as 📥 and 🖼️ paste; **🗑️
  Borrar Historial** under the texts, and **🗑️ Borrar Historial** on the popup's top line, forget them all; **⟳ Recargar Imágenes** beside it reads the history again; the popup does so by itself too, once the history holds other images, so an image copied (or a capture of 📸) while it is up comes in. Each card has a box and a 🗑️ under its picture: a box checked pastes that image at once and leaves the popup up, so each box checked adds one more image to the prompt; unchecked, it takes that image out of the prompt again, and the rest of the prompt stays as it was. The popup opens with the boxes of the images still in the prompt checked. An image pasted from the history is not kept in it again: the popup does not reorder or redraw its cards. 🗑️ forgets that one image and its file. **ⓘ**, at the 🗑️'s left, shows that image's name, date, kind, size and path in the Info dialog over the popup, which stays up; **Copiar** puts them in the prompt and on the clipboard. Where the
  popup cannot come up (macOS with no pywebview), the images show above the prompt as small previews drawn in
  the terminal's cells. The popup is started ahead, unseen, as the session opens: ▾ only wakes it, so it comes up in about a fifth of a second instead of two, and another starts to stand by for the next time. A second ▾ while it is coming up does nothing.
  They live in `%LOCALAPPDATA%\speedy-code\clipboard` (`~/Library/Application Support/speedy-code/clipboard` on
  macOS), shared by every session of OpenCode and Claude Code with speedy-code. A copy equal to one kept goes back
  to the top; one with text and an image is kept as text; files copied and what a password manager marks as not
  for the history are not kept, but an image copied with the file it was saved to (as the snipping tool copies
  it) is, and so is one `.gif` file.
  - A `.gif` file copied in the Explorer or Finder (one alone, up to 32 MB) is kept as it is, `images/<n>.gif`, so
    it still moves on its card and in the image popup. 🖼️ pastes it from the history: OpenCode takes a still of its
    first frame, and the chip opens the GIF; Pi and Gentle Shell get the path of the `.gif` itself. Pasted from the
    history, its file goes on the clipboard beside the still. A browser's "Copy image" puts only a still on the
    clipboard: to keep the movement, save the picture ("Save image as…") and copy the file.
  - On Windows `engine/clipboard.py` watches the clipboard while a session is open, as Windows + V does; one
    writes the folder at a time and another takes over when it ends; one of a newer version takes
    it at once from an older one. A copy the program that made it still holds
    is tried again for five seconds; what could not be kept, and why, goes to `watch.log` there (the kinds the
    clipboard held, never what it held). What is copied with no session open is not seen.
  - On macOS no watcher runs all the time (endpoint security, CrowdStrike Falcon on a company Mac, ends one):
    `engine/clipboard.js` keeps what 📥 and 🖼️ paste, a capture of 📸, what the clipboard holds as a ▼ opens or ⟳
    is pressed, and, while a ▼ menu or the popup of images is open, each copy made meanwhile (once, when the
    clipboard's change count moved). An image pasted from the history goes on the clipboard marked
    `org.nspasteboard.TransientType`, so it is not kept again.
- 📸, first of the tools at the left of 📋, takes a capture of the screen with the system's own tool: Windows' snipping bar
  (`engine/shot.ps1`), macOS' `screencapture`. You go to the screen you want and mark what to take; Escape
  takes nothing. The image is left on the clipboard, pasted in the prompt as 🖼️ pastes one, and shown in the image popup, where **Guardar** saves it as
  `captura_<date>_<time>.png` in `Pictures\speedy-code` and says where. With the popup of images copied up, no preview opens: the capture comes into it as its newest card. Otherwise each capture keeps its own preview: another
  one closes none, so all of them stay on the screen until you close each. On Windows it opens a step aside
  from the one before; on macOS over it, and ✥ carries it elsewhere. The control shows ⏳ while it waits, with no name over it: the pointer stays on it, and the name would be taken in the capture.
- Translating a reply and telling a long one short need `GROQ_API_KEY`;
  without it the reply is read as written.
- The 5-hour and weekly windows are the OpenCode Go plan's; another plan shows none.
- Another machine's disk in the explorer is reached by ssh (a `Host mac` or `Host windows` in `~/.ssh/config`, with a key that asks no password, and a Python there; `remote.py`). A connection cut at once, as on a network that falters, is tried again twice before the explorer says there is none. On a Mac, a folder that is that machine's disk mounted over the network (`/Volumes/share`) is left out of the disks: the disk shows once, under its machine.

## Install

Requirements: [OpenCode](https://opencode.ai) 2.3 or later, git and [bun](https://bun.sh). Nothing needs
administrator rights; everything else (uv, Python 3.12, the voices, the dictation and its model, about
750 MB) is installed under the user's own folders.

Office is not needed on Windows: with none, Office's old files are read by the readers the setup adds (`msdoc2docx`, `sharepoint-to-text`): a .doc with its headings, bold and tables, an .xls as its sheets, and of a .ppt the words of each slide, not its drawing. With Office they open through it, as before; `SPEEDY_NO_OFFICE=1` in the environment shows them as on a machine with none.

The setup also looks for what the mod uses beside its own Python (`setup/extras.py`), and ⚙️ → Instalación shows each: ffmpeg, which on Windows it downloads when there is none (gyan.dev's release build, about 120 MB, into the mod's own folder; on macOS it only says how to get it); git and bun; the other machines the explorer reaches by ssh, each tried; and on macOS the Accessibility permission, whose settings' pane it opens when the terminal does not have it.

⚙️ → Instalación has two buttons more: **Instalar sin dictado** installs all but the dictation's model (750 MB less; `SPEEDY_NO_DICTATION`), and **Desinstalar**, pressed twice, takes away what the setup put in the mod's own folder (the Python environment, the model and its own ffmpeg; `setup/uninstall.ps1`, `uninstall.sh`) and keeps the audios, images, history and settings, the fonts and uv.

### Windows

```powershell
git clone https://github.com/corbaz/speedy-code-opencode "$HOME\.config\opencode\plugins\speedy-code"
Set-Location "$HOME\.config\opencode\plugins\speedy-code"
bun install
powershell -NoProfile -ExecutionPolicy Bypass -File .\setup\install.ps1
```

Option: `-GroqKey <key>` (saves the key the 🖋️ button and the translated narration use).

### macOS

```bash
git clone https://github.com/corbaz/speedy-code-opencode ~/.config/opencode/plugins/speedy-code
cd ~/.config/opencode/plugins/speedy-code
bun install
bash setup/install.sh
```

For 🖋️ and the translated narration, export `GROQ_API_KEY` in `~/.zshrc`.

OpenCode finds the plugin by its folder: no marketplace and no config entry. Restart OpenCode: the
status line and the footer show under the prompt, and `opencode plugin list` names `speedy-code`.
⚙️ → **Instalación** → **Instalar / reparar todo** runs the same setup again at any time. The setup keeps
its Python environment and model under `~/.config/opencode/speedy-code`.

The setup also sets `session.sidebar` to `hide` in `~/.config/opencode/cli.json`, so OpenCode's
session sidebar stays out of the way, and `session.verbosity` to `high` where none was chosen (Foco off) (a copy of the file as it was is kept as `cli.json.bak`).
`ctrl+x` then `b` shows it again.

### Update

```bash
cd ~/.config/opencode/plugins/speedy-code     # Windows: cd $HOME\.config\opencode\plugins\speedy-code
git pull
bun install
```

Then restart OpenCode (or 🔄 in the footer). With a yellow `↓` after the version, 🔄 does all of
this by itself. Run the setup script again only when the engine's
dependencies change.

### For an AI agent installing it

[INSTALL-AI.md](INSTALL-AI.md) has the whole suite's steps (OpenCode, Claude Code, agy, Pi and Gentle Shell), the same version
check and what is left to the person. For OpenCode alone, do these steps in order, without asking; each is safe
to run again.

1. Check that `opencode --version`, `git --version` and `bun --version` work. If `opencode` is missing or
   older than 2.3, stop and tell the user. If `bun` is missing, install it with its official installer
   (`curl -fsSL https://bun.sh/install | bash` on macOS, `irm bun.sh/install.ps1 | iex` on Windows).
2. Detect the system: Windows (PowerShell, `$env:OS -eq 'Windows_NT'`) or macOS (`uname` prints `Darwin`).
3. If `~/.config/opencode/plugins/speedy-code/.git` exists, run `git pull` in it; otherwise clone as above.
   Do not clone anywhere else: OpenCode discovers the plugin by this folder.
4. Run `bun install` in the clone.
5. Run the setup for the system (`setup/install.ps1` on Windows, `bash setup/install.sh` on macOS) and read
   its output: every line starting with `fail` is a step that failed, with the reason after it. The
   Groq key failing is optional (only 🖋️ and the translated narration need it); any other `fail` needs
   fixing before you finish.
6. Run `opencode plugin list` and check that `speedy-code` is listed and not marked `failed`.
7. Tell the user to restart OpenCode. Never ask for or print the Groq key yourself.

## Pi and Gentle Shell

The same clone carries speedy-code for the Pi coding agent (`pi`, `@earendil-works/pi-coding-agent`) and for
Gentle Shell's CLI (`gentle-shell`: Pi with the `gentle-pi` package and a home of its own; not its desktop app).
It is one extension, `pi/index.ts`, drawn through Pi's own extension API, and it reuses this port's modules and
the same engine: the bar, the status line, the narrator, the dictation, the histories of texts and images, 📸,
⚙ and the explorer are the ones OpenCode has, with the same names and colors. Tested with Pi 1.10.0 and Gentle
Shell 5.3.0, on Windows and macOS.

### Install

1. Clone and set up this repository as above (`bun install`, then the setup): Pi runs the engine with the
   environment that setup makes (`~/.config/opencode/speedy-code`).
2. Register the extension, with any Python 3 (the setup's own is under `~/.config/opencode/speedy-code/venv`):

   ```bash
   python setup/pi_extension.py            # adds pi/index.ts to both homes
   python setup/pi_extension.py --check    # ok Pi, Gentle Shell  /  fail falta en …
   python setup/pi_extension.py --remove   # takes it out again
   ```

   It writes the extension's path into `extensions` of `~/.pi/agent/settings.json` and of
   `~/.gentle-shell/agent/settings.json`, and nothing else there; a copy of each file as it was is kept beside
   it as `settings.json.speedy.bak`. A home that is not on the machine is left out (`no está instalado`).
3. Start `pi` or `gentle-shell` again: the status line and the bar show under the prompt.

⚙ → **Instalación** has the row **speedy-code en Pi y Gentle Shell**, and **Instalar / reparar todo** registers
it after the setup. **Desinstalar** does not take the entry out: `--remove` does. To try the extension without
registering it: `pi -e <clone>/pi/index.ts`.

Update as OpenCode's port (`git pull`, `bun install`, or 🔄 with a yellow `↓` after the version), then start Pi
again. In Pi 🔄 always loads the extensions again: an update that cannot be taken (no network, a clone with
changes) says why and the reload still runs, and packages that could not be installed are said with the
`bun install` to run by hand. Pi clears its notices as it reloads, so either one is said again once the bar
is back. speedy keeps its own data for Pi in `~/.pi/speedy-code` (settings, audios, images, captures, the Foco
chosen), the same folder for `pi` and for Gentle Shell; `SPEEDY_PI_HOME` moves it.

### What differs from the other apps

Pi gives an extension less than OpenCode gives a plugin, and nothing is faked:

- **New models** are told as in OpenCode (see above), with Pi's notice (`speedy: hay un modelo nuevo: …`): the
  models are those `/model` offers (the providers Pi has a key or a sign-in for), looked at four seconds after
  a session comes, a model is picked or an answer ends: Pi clears what is said while it starts. Pi and Gentle Shell keep the names seen each in a file of its
  own (`~/.pi/speedy-code/model-names-pi.json`, `model-names-gentle-shell.json`): their providers differ.
- **Leaving** works as in OpenCode (see above), and with any way of quitting Pi, not × alone: Pi tells the
  extension that it is ending. Pi's own `To resume this session:` line is cleared with the screen; Gentle
  Shell's launcher writes its `To resume in gentle-shell:` line after its Pi has ended, so it stays below ours.
- **The explorer is laid over the right of the screen**, not beside the conversation: Pi has no side panel.
  In Gentle Shell it stands over Gentle's own rail, as wide as it (53 cells), and the conversation keeps its
  whole width; in plain Pi it is 42 cells over the end of the conversation's lines, and ends above the prompt.
  It is open from the start, and again with each session, as in OpenCode.
- **📍 Cambiar espacio de trabajo** opens **Trabajar en \<folder\>**, as in OpenCode: **Nuevo Chat** starts a
  session in that folder, **Seguir esta** takes this conversation there. Pi keeps a session's folder for
  good, so the window is given a session of that folder: a new one, or a copy of this conversation (the one
  of the folder left stays as it is). Only a command can put another session in the window, so the menu runs
  `/speedy-carpeta`, which also takes a folder typed after it (`/speedy-carpeta ../other`). A folder the
  session already works in is said, and a new chat nothing is said in leaves no session behind.
- **Foco** is how much of each tool's output shows, Pi's own ctrl+o: off shows it whole, on folds it. Pi has no
  way for an extension to hide the thinking or the steps. Off by default, as in the other apps; the choice is
  kept and each session starts with it, also where another extension (Gentle's) folds the output as it starts.
- **Modo ▾**, right before Foco, is there only where Gentle is loaded (Gentle Shell, or a Pi with `gentle-pi`
  as a package): it opens Gentle's own picker of the session's permissions (`/gentle:yolo`). Plain Pi has
  neither permission modes nor agents, and shows nothing there.
- The status line opens with the program it runs in and that program's own version, a link to its notes:
  `pi:v1.10.0 »` in Pi, `gentle-shell:v5.3.0 »` in Gentle Shell (the version its home was set up with).
- **The 5-hour, weekly and monthly windows are OpenCode Go's.** Pi tells no plan's use, so they are asked of
  OpenCode Go itself (`https://opencode.ai/zen/go/v1/usage`, what OpenCode asks) with the key Pi already uses
  that provider with, as a session starts, after each turn and when the model changes. They show only while
  the session's model is OpenCode Go's: with another provider's model no key is read, nothing is asked, and
  the line has no windows.
- **Gentle's own bar is not drawn while speedy's status line is.** Gentle draws a row over the conversation
  with the folder, the mode, the model, the context and the cost, in Gentle Shell and in a Pi that has
  `gentle-pi` as a package, and has no setting that takes it away. speedy's line says the same, so one of the
  two is drawn: ⚙ → Barra de Estado → **Ocultar la barra** brings Gentle's back. This goes through the state
  Gentle keeps on the terminal for its bars, which is its experiment and not an API: if a Gentle update
  changes it, nothing breaks and its bar simply stays.
- A pasted image gets no chip over the prompt, and agy's ▣ Avisos is agy's alone. Pi's prompt holds an image
  as the path of its file, and that file is the history's own (`…/speedy-code/clipboard/images/<n>.png`, or `.gif` for a GIF file copied)
  whichever control puts it there: 🖼️, 📸, a card of the popup of images or a row of its menu. So an image has
  one path, the one its preview and its ⓘ show, and its box in the popup is checked; unchecked, the path
  leaves the prompt. Only an image the history cannot keep (no Python yet, a kind of image the engine does not
  read) gets a copy of Pi's own in `~/.pi/speedy-code/images`.

## Development

```bash
bun test
bun run typecheck
```

The engine scripts under `engine/` come from the original speedy-code plugin and
keep its MIT license; see `LICENSE`.
