# speedy-code for OpenCode — working notes

This repository is an independent OpenCode V2 port of the Claude Code
`speedy-code` plugin. It is discovered automatically by OpenCode when cloned
into the global plugin directory.

## Where to work

| What | Where |
| --- | --- |
| This repository (Windows) | `C:\Users\Sancho\.config\opencode\plugins\speedy-code` |
| This repository (macOS clone) | `~/.config/opencode/plugins/speedy-code` |
| Original Claude Code plugin | `C:\Users\Sancho\.claude\local-mods\plugins\speedy-code` |

The engine under `engine/` is a copy of that project's MIT-licensed scripts
(`hooks/` there): a script changed in one is copied to the other, and the two
stay byte-identical (`cmp`), as does `setup/extras.py`. The host code under
`src/` is the rewrite.

## Git

- Branch: `main`, pushed to `origin` (github.com/corbaz/speedy-code-opencode).
- Commit in reviewable work units (about 400 authored changed lines) with
  Conventional Commit messages. Tests and docs travel with the behavior.

## Commands

```bash
bun install     # once, and after dependency changes
bun test        # one suite per module
bun run typecheck
```

Both must pass before a commit. `bun test` is the only runner; there is no
other test framework in the project.

## Layout

| Path | What it is |
| --- | --- |
| `src/index.ts` | The server part of the plugin (`speedy-code.server`) |
| `src/hidden-console.ts` | Windows: gives the console-less service a hidden console, so the programs it starts (git) flash no window |
| `src/clipboard-history.ts` | The clipboard's history `engine/clipboard.py` keeps: its folder, its file read, the thumbs as cells |
| `engine/clipboard.py`, `engine/clipboard.js` | The history's store: the watcher of Windows' clipboard, and macOS' keeper of what 📥 and 🖼️ paste; byte-identical to the Claude Code mod's |
| `engine/copies.ps1`, `engine/copies.py`, `engine/copies.html` | The popup of the images copied (▾ beside 🖼️), as Windows + V shows them: Windows, and macOS with pywebview; byte-identical to the Claude Code mod's |
| `src/tui.tsx` | The terminal part (`speedy-code.tui`): state, engine, actions, slots |
| `src/menus.tsx` | The framed menus: voices, audios, microphone, settings, more |
| `src/voices.ts` | Pure voice list: names, countries, the edge-tts listing, microphones |
| `src/commands.ts` | Pure router for `/speedy <word>` |
| `src/settings.ts` | Durable settings, languages, voices, socials, status-line levels |
| `src/settings-text.ts` | What ⚙ says and offers that no host draws differently: the setup's steps, the fonts, the status line's levels |
| `src/system.ts` | A short command run for what it prints, and the clipboard's text, outside any host |
| `src/footer.ts` | Pure footer layout: controls, cell widths, adaptive fit |
| `src/speech.ts` | The one-sound-at-a-time contract narration and playback share |
| `src/narration.ts` | Reading a reply aloud, saving it, pausing it |
| `src/history.ts` | Each project's folder of kept narrations, listing them and playing one back |
| `src/lines.ts` | A process's output line by whole line |
| `src/queue.ts` | The answers that wait while another audio is made or sounds |
| `src/dictation.ts` | The microphone contract of `engine/listen.py` |
| `src/polish.ts` | The wand contract of `engine/polish.py` |
| `src/socials.ts` | The social table and its link templates |
| `src/statusline.ts` | Pure status line: parts, colors, priority fit |
| `src/engine.ts` | Spawning the engine: errors as `error` lines, stderr drained, Windows tree kill |
| `src/powershell.ts` | Windows PowerShell by its own path, never the bare name |
| `src/icons.ts` | The two icon sets: emojis and Nerd Fonts glyphs, with each control's color |
| `src/focus.ts` | Foco: OpenCode's transcript verbosity read from cli.json, and the levels the menu asks for |
| `src/agents.ts` | The agents a person can pick, as the footer's menu lists them |
| `src/sessions.ts` | The sessions OpenCode keeps, as the footer's menu lists them |
| `src/update.ts` | Updates from GitHub: whether main has new commits, and taking them |
| `src/explorer.ts` | Pure explorer: the disks, the tree, the filter, through the `ExplorerIO` it is given |
| `src/explorer-panel.tsx` | The explorer as the host's side panel draws it |
| `src/file-tools.ts` | The commands behind a file's tools: copy, rename, trash, new folder, paste |
| `src/remote.ts` | Another machine's disk in the explorer, reached by ssh (`engine/remote.py`) |
| `src/viewer.ts` | The popups that show a file or an image, and what they say back |
| `src/commits.ts` | The working folder's commits for 📎: the list, the language they are read in, the audios kept per commit, the relay between a commit's popup and the next one's |
| `src/leave.ts` | Leaving the program: the command that reopens the session (with its folder when it was moved), the screen cleared and the command written and copied as the process ends |
| `src/models.ts` | The notice of new models, shared with the Pi extension: the names a host lists compared with the names seen so far (a file per host), the first list remembered in silence, each new model told once. The model menu itself is always the host's own. |
| `src/shot.ts` | 📸: the capture's command on each system, and what it answers |
| `src/explorer-io.ts` | The explorer's file system and ssh side, shared by the TUI part and by Pi's extension |
| `pi/index.ts`, `pi/app.ts` | Pi's and Gentle Shell's extension: its entry, and the app that wires the bar, the menus and each part |
| `pi/host.ts`, `pi/shell.ts` | What is used of Pi's API, as shapes of our own; what each part asks of the app |
| `pi/bar.ts`, `pi/status.ts`, `pi/paint.ts`, `pi/pointer.ts` | The bar and the status line as Pi's widget draws them, colors as ANSI, the pointer's SGR reports |
| `pi/menu.ts`, `pi/menus.ts`, `pi/settings-menu.ts`, `pi/config.ts` | The framed menus as overlays, each menu's rows, ⚙ and what it checks and runs |
| `pi/voice.ts`, `pi/answer.ts`, `pi/control.ts`, `pi/ear.ts`, `pi/copies.ts`, `pi/viewer.ts` | The narrator, the dictation and the pen, the histories and 📸, the popups |
| `pi/explorer.ts`, `pi/explorer-view.ts`, `pi/canvas.ts`, `pi/keys.ts` | The explorer as an overlay at the screen's right: its place, its drawing, a grid of cells, a key read for its field |
| `pi/workspace.ts`, `pi/draft.ts`, `pi/gentle.ts`, `pi/aside.ts` | The window's work moved to another folder, the prompt's draft kept across Pi's own commands, Gentle Shell's own status row hidden while speedy's is drawn, work a control does not wait for |
| `pi/store.ts`, `pi/env.ts` | What survives a restart in Pi (`~/.pi/speedy-code`), and where speedy's files are |
| `setup/pi_extension.py` | Registers `pi/index.ts` in `extensions` of both homes' settings.json; `--check`, `--remove` |
| `engine/` | The original scripts. `listen.py` differs only in where it finds its model |
| `odd/tasks/opencode-port.md`, `odd/tasks/speedy-pi.md` | The tracking documents: specs, tasks, evidence, log (local only: `odd/` is ignored by git) |
| `tests/` | `bun test` suites, one per module |

## What the host actually gives us

Verified against OpenCode 2.3.0. These are facts, not guesses; do not build on
anything outside this list without checking it first.

- **TUI plugin part**: exported through `./tui` in `package.json`. The server
  part through `.`. Both are auto-discovered under `~/.config/opencode/plugins/`.
- **Slots**: `app`, `home.footer`, `home.footer.status`, `prompt.footer`,
  `prompt.footer.status`, `prompt.footer.file`, `session.composer.top`,
  `sidebar.content`, `sidebar.footer`, `session.panel`.
  - A **bare `<text>` at a slot root takes no room**: wrap slot content in a
    `<box>`.
  - **`<text content={styledText}>` stringifies to `[object Object]`**, and a
    `<span fg>` inside a text is drawn in the text's own color: every color
    needs its own `<text fg>`, laid out in a row box.
  - **An element built once cannot be shown twice.** JSX kept in a constant
    and placed under `<Show>` is gone after its first unmount: build it in a
    function called inside the `<Show>`.
  - **An ancestor replacement beats a descendant one.** Replacing
    `prompt.footer.status` is suppressed by whatever claims `prompt.footer`.
- **Slot content takes clicks.** The mouse is on by default (`cli.json`
  `mouse` defaults to `true`), and a `<box onMouseUp>` inside a slot receives
  the click; verified by driving the real TUI through a pseudo terminal. A
  `<span>` inside a `<text>` does not: give each control its own box.
- **Host commands run by name.** `keymap.dispatch(id)` runs any reachable
  host command: `prompt.paste`, `prompt.clear`, `prompt.submit`, `model.list`,
  `variant.list`, `session.compact`, `session.new`, `location.reload`,
  `app.exit`. `keymap.commands()` lists them. The footer uses these for paste,
  clear, send, the model, the effort, compact, new, reload and exit.
- **What is written after the TUI ends goes straight to the terminal.** A `process.once("exit")` listener
  runs in the TUI's own process, but Bun leaves what `process.stdout` holds unwritten as the process ends:
  `src/leave.ts` writes with `fs.writeSync(1, …)` there, and the clipboard is written before `app.exit` is
  dispatched (a command started in that listener is not waited for).
- **The prompt's text is reachable through the renderer.** While the prompt
  has the focus, `renderer.currentFocusedRenderable` is its text field:
  `plainText` reads the draft, `setText(text)` replaces it and
  `insertText(text)` writes at the cursor. The pen and the dictation use it;
  the clipboard and `prompt.paste` are the fallback.
- **The plan's usage windows**: `client.usage.limits({})` answers
  `data.go.rolling` (the 5-hour window), `weekly` and `monthly`, each with
  `percent` and `resetsAt` in milliseconds. The status line asks every minute.
- **The selection**: `renderer.getSelection()?.getSelectedText()`.
- **Session data**: `data.session.get(id)` (model, cost, tokens, time),
  `data.session.message.list(id)` (each assistant message has `tokens`),
  `data.location.model.list()` (`name`, `limit.context`),
  `data.location.vcs.info()`, `app.version`. The status line is drawn from these.
- **Layout**: `prompt.footer` is one row; a sibling placed `before` it lands in
  the same row. The port replaces `prompt.footer` whole with a column (status
  line, then controls), so nothing of the host is beside it. A menu is drawn
  in `session.composer.top`. On the home screen the prompt is narrow and
  centered, so menu and rows go `before: "home.footer"`. A slot input is
  reactive: read it inside JSX (`<Show when={input.sessionID}>`), never once
  in the render body.
- **Menus are the port's own boxes**, not host dialogs: a bordered `<box>`
  with `title`, and a `<box onMouseUp>` per control. Escape closes the menu
  through a keymap command enabled only while one is open.
- **Available and used**: `storage.store` (durable), `storage.memory`
  (ephemeral), `ui.dialog.select/alert/confirm/prompt`, `ui.toast.show`,
  `ui.model.current()`, `ui.model.variant.list/set`, `ui.router.navigate`,
  `ui.keymap.layer`, `data.on`, `data.session.list`, `renderer.copyToClipboardOSC52`.
- **Not resolvable locally**: `@opencode/client`. Do not build features on it;
  the last reply is tracked from `session.text.ended` for that reason.

## Deliberate differences from the original

- The model and the effort open the host's own lists, which are the only way
  to change the model.
- The original rewrites long or foreign-language replies with Haiku before
  reading them. Here the same rewrite goes through Groq (the pen's key): a
  reply in another language is translated, a long one is told short. Without
  the key the reply is read as written. The reply is read once, when the
  turn ends (`session.execution.succeeded`).
- A pasted image is kept by the port itself, from the clipboard, when a paste
  control is clicked: the host does not list a session's images. An image
  pasted with the keyboard is not kept. An image is shown by the original's
  `engine/view.ps1` popup (on macOS `engine/view.py`, the same popup in HTML;
  Quick Look where pywebview is not installed).
- On first run the voices, the microphone, the networks and the status line
  levels are read from the Claude Code plugin's store, once (`imported`).
- The status line is drawn by the plugin above its controls; its switch in
  the settings hides it. The 5-hour and weekly windows are the OpenCode Go
  plan's, and are absent on another plan.
- A user name is edited in the host's prompt dialog, not in a field of the menu.
- With no environment of its own, the engine runs with the one the Claude
  Code plugin installed (`~/.claude/speedy-code`), Python and dictation model.

- The networks are one footer control, `Redes sociales ▾`, that opens a menu
  of the accounts to click; the original draws a badge per account in the
  footer. The maintainer asked for it, to give the row its room back.
- `📥` pastes the clipboard's text and nothing else; `🖼️` pastes its image
  and nothing else, and says so when it holds none.
- A blank cell drawn with no background lets what is under it show: a text
  that must cover the frame's line takes `context.theme.background.base`.

## Pi and Gentle Shell

`pi/` is the same speedy-code as an extension of Pi (1.9.1) and of Gentle Shell's CLI (5.3.0, Pi with
`gentle-pi`), on the branch `pi` until it equals the other apps. It imports this port's pure modules and the
engine; nothing is copied.

- **Loaded from** `extensions` in `~/.pi/agent/settings.json` and `~/.gentle-shell/agent/settings.json`
  (`setup/pi_extension.py`). An entry is speedy's when it ends with `/speedy-code/pi/index.ts`: a worktree
  must be a folder named `speedy-code` for a later registration to replace it. Pi merges only the fields it
  changed when it saves its settings, so a running Pi does not undo the entry.
- **The bar** is a widget under the editor; Pi's own footer and Gentle's rail are left as they are. A menu
  is an overlay; the pointer is read from the terminal's SGR reports through `tui.inputListeners`, which is
  not public API: a Pi that drops it leaves the bar drawn but deaf, and `pi/app.ts` says so in its debug log
  (`SPEEDY_PI_DEBUG=<file>`).
- **The explorer** is a `nonCapturing` overlay anchored top-right (`pi/explorer.ts`): over Gentle's rail when
  there is one of 30 cells or more, else 42 cells, never over half the screen; in plain Pi it ends above the
  prompt's box, found in `tui.getScreenLines()`.
- **Foco** is `ctx.ui.setToolsExpanded`; the choice lives in `<data>/focus`. Gentle's `pi-pretty` folds the
  tools at `session_start`, after us or before: for the session's first 3 s the kept choice is put back
  (`isFocusHeld`).
- **Modo ▾** shows where `gentle:yolo` is among `pi.getCommands()`: Gentle Shell, and also a Pi with
  `gentle-pi` as a package (the Mac's), which does not set `GENTLE_PI_AGENT_HOME`.
- **Pi's version** is read from the package above `process.argv[1]`, links followed: on macOS `pi` is a link
  in `~/.bun/bin`.
- **Not there, on purpose:** a side panel,
  agents and, in plain Pi, permission modes, the plan's windows in the status line, image chips.
- **Driving the real programs:** a pty with a screen copy (pywinpty and pyte on Windows, ptyprocess on
  macOS), SGR mouse reports written to it, `SPEEDY_PI_HOME` pointing at a scratch folder. The terminal's
  device query (`CSI c`) must be answered or Pi waits. On the Mac a session takes about 4 s to draw the bar.

## Open work

1. **Live checks still owed.** Dictating with a voice into the prompt, and
   pasting a real image from the footer inside the TUI, were not run by the
   agent: only their parts were.
2. **Narration voice report.** The maintainer heard a female English voice
   once while `Victor · ES` was chosen. It did not reproduce; every narration
   now appends its voice to `~/.config/opencode/speedy-code/narrations.log`.

## Verifying in the real TUI

The host can be driven without a person: run `opencode` in a pseudo terminal
(pywinpty on Windows), feed the output to a terminal emulator (pyte) and send
SGR mouse reports (`ESC [ < 0 ; x ; y M` then `m`). Every click described in
the log was verified that way. Editing `src/` reloads the plugin in every
running TUI at once: work in a separate worktree and fast-forward this one
only when typecheck and tests pass.

## Rules for changes here

- Parity: every feature exists and behaves the same in Claude Code's mod, this port and agy's host
  (`~/.claude/local-mods/plugins/speedy-code/agy`), the ⚙ tabs and their buttons included. Check what one
  has and another lacks before calling a change done.
- One version: the status line ends with the newest commit of this clone and Claude Code's, so commit and
  push both repositories to `main` and update both clones on every machine.

- Keep the engine's contract intact; the host-independent half of the original
  is the part that was proven.
- Every behavior change needs a test that fails before the fix and passes
  after.
- Do not fake a capability the host lacks. Document it instead.
- Keep the language of the code, comments, identifiers and docs in English.
