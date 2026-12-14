# Installing speedy-code — instructions for an AI agent

This file is written for an AI agent asked to install, update or check speedy-code on a person's machine.
Follow it in order, without asking between steps; every step is safe to run again. The same file is in both
repositories:

| App | Repository | Clone folder (the only one allowed) |
| --- | --- | --- |
| Claude Code (and agy, the Antigravity CLI) | https://github.com/corbaz/speedy-code | `~/.claude/local-mods` |
| OpenCode | https://github.com/corbaz/speedy-code-opencode | `~/.config/opencode/plugins/speedy-code` |
| Pi and Gentle Shell (the CLI) | the OpenCode repository | the OpenCode clone |

Install the apps the person uses. Claude Code's clone also carries agy's host, and OpenCode's clone carries the
extension of Pi and Gentle Shell. Each clone's setup installs
what it needs (uv, Python 3.12, the voices, the dictation and its model, about 750 MB) under the person's own
folders. Windows (PowerShell) and macOS are supported; Linux is not. Nothing needs administrator rights.

## 0. Before starting

1. Detect the system: Windows when `$env:OS -eq 'Windows_NT'` in PowerShell, macOS when `uname` prints `Darwin`.
2. Check the tools each app needs and stop, telling the person, when one is missing:
   - Claude Code: `claude --version` and `git --version`.
   - OpenCode: `opencode --version` (2.3 or later), `git --version` and `bun --version`. A missing bun may be
     installed with its official installer (`irm bun.sh/install.ps1 | iex` on Windows,
     `curl -fsSL https://bun.sh/install | bash` on macOS).
   - agy: `agy --version` (installed with Google's own installer). Without agy, skip its step; the rest works.
   - Pi and Gentle Shell: `pi --version` (1.9 or later), `gentle-shell --version`. Either may be missing: the
     one that is there is set up. Both need OpenCode's clone and its setup (step 2), with or without OpenCode.
3. Never ask for, print or write the person's Groq key yourself. The installers take it as an option
   (`-GroqKey <key>` on Windows) or from `GROQ_API_KEY`; it is optional.

## 1. Claude Code (and agy)

1. If `~/.claude/local-mods/.git` exists, run `git -C ~/.claude/local-mods pull`; otherwise clone it there:
   `git clone https://github.com/corbaz/speedy-code ~/.claude/local-mods` (on Windows
   `"$HOME\.claude\local-mods"`). Never clone it anywhere else.
2. Run the installer from the clone and read its whole output:
   - Windows: `powershell -NoProfile -ExecutionPolicy Bypass -File "$HOME\.claude\local-mods\install.ps1"`
   - macOS: `bash ~/.claude/local-mods/install.sh`
3. Every output line marked `✘` is a step that failed, with the reason after it. `Clave de Groq` failing is
   optional; any other `✘` must be fixed (or reported to the person) before you finish.
4. With agy installed, the installer's last step (**Creando el comando agy**) makes `agy` open agy with
   speedy's bar. To run only that step again, use the mod's Python:
   - Windows: `& "$HOME\.claude\speedy-code\venv\Scripts\python.exe" "$HOME\.claude\local-mods\plugins\speedy-code\setup\agy_command.py" install`
   - macOS: `~/.claude/speedy-code/venv/bin/python ~/.claude/local-mods/plugins/speedy-code/setup/agy_command.py install`

## 2. OpenCode

1. If `~/.config/opencode/plugins/speedy-code/.git` exists, run `git pull` in it; otherwise clone
   `https://github.com/corbaz/speedy-code-opencode` there. OpenCode discovers the plugin by that folder alone.
2. Run `bun install` in the clone.
3. Run the setup and read its output: `powershell -NoProfile -ExecutionPolicy Bypass -File .\setup\install.ps1`
   on Windows, `bash setup/install.sh` on macOS, from the clone. Every line starting with `fail` is a step
   that failed; the Groq key is optional, any other `fail` must be fixed or reported.
4. Run `opencode plugin list` and check that `speedy-code` is listed and not marked `failed`.

## 3. Pi and Gentle Shell

Their extension is `pi/index.ts` in OpenCode's clone, and it runs the engine with the environment step 2 makes:
do step 2 first (all of it but `opencode plugin list` where OpenCode is not installed).

1. Register it, from OpenCode's clone, with any Python 3:
   - Windows: `& "$HOME\.config\opencode\speedy-code\venv\Scripts\python.exe" .\setup\pi_extension.py`
   - macOS: `~/.config/opencode/speedy-code/venv/bin/python setup/pi_extension.py`

   It adds the extension's path to `extensions` in `~/.pi/agent/settings.json` and in
   `~/.gentle-shell/agent/settings.json` and changes nothing else there; each file as it was is kept beside it
   as `settings.json.speedy.bak`. It answers per home: `registrado`, `ya estaba`, or `no está instalado` for
   a home that is not on the machine.
2. Run it again with `--check`: `ok Pi, Gentle Shell` names the homes that load it; a line starting with
   `fail` names the ones that do not.
3. Never write those settings files by hand, and never register a path outside OpenCode's clone.

## 4. Check that every app shows the same version

speedy-code shows one version, `vyy.mmdd(hhmm)`, at the end of the status line of Claude Code, OpenCode, agy,
Pi and Gentle Shell: the moment of the newest commit of the two clones, in Buenos Aires time (UTC−3). After installing or
updating, both clones must be on the latest `main`, so the version is the same in every app and on every
machine. Compare the two clones' last commits:

```bash
git -C ~/.claude/local-mods log -1 --format=%ct
git -C ~/.config/opencode/plugins/speedy-code log -1 --format=%ct
```

Each must match `git ls-remote <repository> refs/heads/main` after a `git fetch`; pull the one behind.

## 5. Tell the person what is left to them

- Restart Claude Code and OpenCode (or press 🔄 in their footers); for agy, open a new terminal and type `agy`;
  start `pi` and `gentle-shell` again.
- macOS: allow the terminal in System Settings → Privacy & Security → Accessibility (🖼️ and ⏎ press keys).
- Claude Desktop's built-in terminal (Claude's desktop app, not Windows Terminal) does not take the font
  speedy sets for other terminals, so the Nerd Fonts icons show as empty boxes there. In Claude Desktop:
  Settings → Appearance → **Code font family**: `JetBrainsMono NF` (the setup installs it), and the size in
  **Code font size**. Each app's ⚙ (its own tab: Claude Code, OpenCode, agy) says the same and copies the name.
  An agent cannot set it: Claude Desktop keeps it in its own storage.

## Updating later

Run steps 1, 2 and 3 again (each pulls and repairs), then step 4. ⚙ → **Instalación** → **Instalar / reparar
todo**, in any of the apps, runs the same setup from inside the app.

On macOS one command does it: `sc`. It runs `setup/sc.sh` (the same file in both clones; in Claude Code's it is
`plugins/speedy-code/setup/sc.sh`), which looks for each harness on the machine (Claude Code, OpenCode, agy, Pi,
Gentle Shell), brings speedy-code up to date in the ones that are installed (it pulls their clone, or clones
and installs it where it is missing), skips the ones that are not, and ends with the list: each harness, the
command that opens it, and how its update went. `sc claude`, `sc opencode`, `sc agy`, `sc pi` and
`sc gentle-shell` do only the ones named. The command is this function in `~/.zshrc`; add it once, keeping a
copy of the file first:

```sh
# speedy-code's update: every harness installed here, or only the ones named (sc claude, sc pi, ...).
sc() {
  local script code
  for script in ~/.claude/local-mods/plugins/speedy-code/setup/sc.sh ~/.config/opencode/plugins/speedy-code/setup/sc.sh; do
    [ -f "$script" ] || continue
    bash "$script" "$@"
    code=$?
    # agy's launcher, made by a first install, goes first on this shell's PATH too.
    if [ -d ~/.claude/speedy-code/command ] && [[ ":$PATH:" != *":$HOME/.claude/speedy-code/command:"* ]]; then
      export PATH="$HOME/.claude/speedy-code/command:$PATH"
    fi
    rehash
    return $code
  done
  echo 'speedy-code no está en esta Mac: ver INSTALL-AI.md'
  return 1
}
```

A new harness is one line in `HARNESSES` of `setup/sc.sh`, with its `installed_` and its `update_`; the file is
kept byte for byte the same in both repositories (`bash setup/test_sc.sh` tests it).

## Uninstalling

⚙ → **Instalación** → **Desinstalar** (pressed twice), or `plugins/speedy-code/setup/uninstall.ps1`
(`uninstall.sh` on macOS) in Claude Code's clone and `setup/uninstall.ps1` (`uninstall.sh`) in OpenCode's.
It removes what the setup installed (the Python environment, the dictation model, its own ffmpeg, the `agy`
command) and keeps the person's audios, images, history and settings. It leaves Pi's and Gentle Shell's
`extensions` entry: `setup/pi_extension.py --remove`, from OpenCode's clone, takes it out.
