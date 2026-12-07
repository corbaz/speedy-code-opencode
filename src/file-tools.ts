/**
 * The commands behind each file's tools in the explorer: 📋 puts the file on the clipboard as a file,
 * ✏ and 🗑 ask in a dialog in the middle of the screen, then rename the file or send it to the trash.
 *
 * Every path and name goes in by the environment, never inside a command. Windows runs them in Windows
 * PowerShell by its path; macOS by AppleScript and the shell. A platform with no way to do one gets
 * `undefined`, and the tool says it could not.
 */

import type { DialogMode } from "./explorer"
import { POWERSHELL } from "./powershell"
import { fromBase64Utf8 } from "./viewer"

/** A command to run and the environment it reads. */
export interface FileCommand {
  readonly argv: string[]
  readonly env: Record<string, string>
}

/** 📋: the file to the clipboard as a file, as Explorer's or Finder's Copy leaves it. It says `copied`. */
export function fileCopyCommand(platform: string, native: string): FileCommand | undefined {
  if (platform === "win32") {
    return {
      // The clipboard of Windows Forms needs a single-threaded apartment.
      argv: [
        POWERSHELL,
        "-NoProfile",
        "-NonInteractive",
        "-STA",
        "-Command",
        "Add-Type -AssemblyName System.Windows.Forms; $files = New-Object System.Collections.Specialized.StringCollection; [void]$files.Add($env:SPEEDY_FILE); [System.Windows.Forms.Clipboard]::SetFileDropList($files); 'copied'",
      ],
      env: { SPEEDY_FILE: native },
    }
  }
  if (platform === "darwin") {
    return {
      argv: ["osascript", "-e", "on run argv", "-e", "set the clipboard to (POSIX file (item 1 of argv))", "-e", 'return "copied"', "-e", "end run", native],
      env: {},
    }
  }
  return undefined
}

/**
 * ✏ and 🗑's dialog: the engine's dialog.ps1 on Windows (the new name, or whether the file goes to the
 * Recycle Bin), the engine's dialog.py popup on macOS, drawn the same. Where pywebview is not installed
 * dialog.py says nothing, and an AppleScript dialog asks. It answers `rename <base64 name>` (the
 * AppleScript dialog: `name <name>`), `delete` or `cancel`. `python` is the engine's Python, for macOS.
 * 📥's (`paste`) asks whether the file is copied or moved into the folder `into`, then whether for sure, and
 * answers `copy`, `move` or `cancel`.
 */
export function dialogCommand(
  platform: string,
  mode: DialogMode,
  native: string,
  root: string,
  kind: "file" | "dir" = "file",
  python = "",
  into = "",
  offered = "",
  isCopyOnly = false,
  info = "",
): FileCommand | undefined {
  // The folder a paste goes into, for the dialog to name; a rename with it asks the new name of what is pasted
  // there, its fields at `offered`. A paste with `offered` shows that name, and `isCopyOnly` asks Copiar alone.
  const where: Record<string, string> = {
    ...(mode === "paste" || (mode === "rename" && into) ? { SPEEDY_TARGET: into } : {}),
    ...(offered ? { SPEEDY_NAME: offered } : {}),
    ...(isCopyOnly ? { SPEEDY_ONLY: "copy" } : {}),
    // ℹ's rows, `label<TAB>value` a line each, in Base64 of UTF-8.
    ...(info ? { SPEEDY_INFO: Buffer.from(info, "utf8").toString("base64") } : {}),
  }
  if (platform === "win32") {
    return {
      argv: [POWERSHELL, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", `${root.replace(/\\/g, "/")}/engine/dialog.ps1`],
      // A folder: one name with no extension, and Borrar says it goes with what it holds.
      env: { SPEEDY_FILE: native, SPEEDY_MODE: mode, SPEEDY_KIND: kind, ...where },
    }
  }
  if (platform !== "darwin") return undefined
  const name = mode === "info" ? info.replace(/\t/g, ": ") : offered || (native.split("/").pop() ?? native)
  const script =
    mode === "info"
      ? [
          "on run argv",
          "try",
          'if button returned of (display dialog (item 1 of argv) with title "Info" buttons {"Copiar", "Cerrar"} default button "Cerrar" cancel button "Cerrar") is "Copiar" then return "copy"',
          'return "cancel"',
          "on error",
          'return "cancel"',
          "end try",
          "end run",
        ]
      : mode === "paste"
      ? [
          "on run argv",
          "try",
          'set verb to button returned of (display dialog ("¿Copiar o mover " & (item 1 of argv) & " a " & (item 2 of argv) & "?") with title "Pegar" buttons {"Cancelar", "Mover", "Copiar"} default button "Copiar" cancel button "Cancelar")',
          'display dialog ("¿Seguro? " & verb & " " & (item 1 of argv) & " a " & (item 2 of argv)) with title "Pegar" buttons {"No", "Sí"} default button "No" cancel button "No"',
          'if verb is "Mover" then return "move"',
          'return "copy"',
          "on error",
          'return "cancel"',
          "end try",
          "end run",
        ]
      : mode === "mkdir"
      ? [
          "on run argv",
          "try",
          'set answer to text returned of (display dialog ("Nombre de la carpeta nueva, en " & (item 1 of argv) & ":") default answer "Nueva carpeta" with title "Nueva carpeta" buttons {"Cancelar", "Crear"} default button "Crear" cancel button "Cancelar")',
          'return "name " & answer',
          "on error",
          'return "cancel"',
          "end try",
          "end run",
        ]
      : mode === "rename"
      ? [
          "on run argv",
          "try",
          'set answer to text returned of (display dialog "Nombre nuevo:" default answer (item 1 of argv) with title "Renombrar" buttons {"Cancelar", "Aceptar"} default button "Aceptar" cancel button "Cancelar")',
          'return "name " & answer',
          "on error",
          'return "cancel"',
          "end try",
          "end run",
        ]
      : [
          "on run argv",
          "try",
          'display dialog ("¿Mandar " & (item 1 of argv) & " a la papelera?") with title "Borrar" buttons {"No", "Sí, borrar"} default button "No" cancel button "No"',
          'return "delete"',
          "on error",
          'return "cancel"',
          "end try",
          "end run",
        ]
  // The popup first; what it says is the answer. Saying nothing, the AppleScript dialog after it asks.
  const ask = [
    'answer=$("$SPEEDY_PYTHON" "$SPEEDY_POPUP" 2>/dev/null)',
    `if [ -n "$answer" ]; then printf '%s\\n' "$answer"; exit 0; fi`,
    'exec "$@"',
  ].join("\n")
  return {
    argv: ["/bin/sh", "-c", ask, "sh", "osascript", ...script.flatMap((line) => ["-e", line]), name, ...(mode === "paste" ? [into] : [])],
    env: { SPEEDY_FILE: native, SPEEDY_MODE: mode, SPEEDY_KIND: kind, ...where, SPEEDY_PYTHON: python, SPEEDY_POPUP: `${root}/engine/dialog.py` },
  }
}

/**
 * ℹ: file_info.py reads all that is known of a file, a folder or a disk, and says it in one JSON line. Brief, the
 * viewer's Info: only what a file manager says of it (SPEEDY_BRIEF), its name, when it was modified, its kind, its
 * size and its path.
 */
export function infoCommand(native: string, pluginRoot: string, python: string, isBrief = false): FileCommand {
  return {
    argv: [python, `${pluginRoot.replace(/[\\/]+$/, "")}/engine/file_info.py`],
    env: { SPEEDY_FILE: native, PYTHONIOENCODING: "utf-8", ...(isBrief ? { SPEEDY_BRIEF: "1" } : {}) },
  }
}

/**
 * 📥: paste.py copies or moves a file or a folder to `nativeTarget`, its own name included. It writes over
 * nothing and says `done` when it did.
 */
export function pasteCommand(verb: "copy" | "move", native: string, nativeTarget: string, pluginRoot: string, python: string): FileCommand {
  return {
    argv: [python, `${pluginRoot.replace(/[\\/]+$/, "")}/engine/paste.py`],
    env: { SPEEDY_FILE: native, SPEEDY_TARGET: nativeTarget, SPEEDY_VERB: verb, PYTHONIOENCODING: "utf-8" },
  }
}

/**
 * The explorer's filter: find_files.py searches `root` for the files whose names match `pattern`, `first`
 * before the rest, up to `most`, and says what it finds a JSON line at a time. `pause` is the file it is held
 * by: while that holds `1` the search waits where it is.
 */
export function findCommand(ask: { root: string; first: string; pattern: string; most: number }, pluginRoot: string, python: string, pause = ""): FileCommand {
  return {
    argv: [python, `${pluginRoot.replace(/[\\/]+$/, "")}/engine/find_files.py`],
    env: { SPEEDY_ROOT: ask.root, SPEEDY_FIRST: ask.first, SPEEDY_PATTERN: ask.pattern, SPEEDY_MOST: String(ask.most), ...(pause ? { SPEEDY_PAUSE: pause } : {}) },
  }
}

/** The dialog's answer: its first line that says something; `cancel` when it said nothing. */
export function dialogAnswer(stdout: string): string {
  return stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "cancel"
}

/** The new name a rename dialog, or a new folder's, answered; empty when it was cancelled. */
export function newNameOf(answer: string): string {
  if (answer.startsWith("rename ")) return fromBase64Utf8(answer.slice("rename ".length))
  if (answer.startsWith("mkdir ")) return fromBase64Utf8(answer.slice("mkdir ".length))
  if (answer.startsWith("name ")) return answer.slice("name ".length)
  return ""
}

/** ✏: the file renamed in its folder. Windows by Rename-Item; elsewhere by `mv -n`, which never overwrites. It says `renamed`. */
export function renameCommand(platform: string, native: string, name: string, nativeTarget: string): FileCommand {
  const env = { SPEEDY_FILE: native, SPEEDY_NAME: name, SPEEDY_TARGET: nativeTarget }
  if (platform === "win32") {
    return {
      argv: [POWERSHELL, "-NoProfile", "-NonInteractive", "-Command", "Rename-Item -LiteralPath $env:SPEEDY_FILE -NewName $env:SPEEDY_NAME -ErrorAction Stop; 'renamed'"],
      env,
    }
  }
  return { argv: ["/bin/sh", "-c", 'mv -n -- "$SPEEDY_FILE" "$SPEEDY_TARGET" && echo renamed'], env }
}

/** 📁: the folder made; nothing there is written over. It says `made`. */
export function mkdirCommand(platform: string, nativeTarget: string): FileCommand {
  const env = { SPEEDY_TARGET: nativeTarget }
  if (platform === "win32") {
    return {
      argv: [POWERSHELL, "-NoProfile", "-NonInteractive", "-Command", "if (Test-Path -LiteralPath $env:SPEEDY_TARGET) { 'exists' } else { [void][IO.Directory]::CreateDirectory($env:SPEEDY_TARGET); 'made' }"],
      env,
    }
  }
  return { argv: ["/bin/sh", "-c", 'mkdir -- "$SPEEDY_TARGET" && echo made'], env }
}

/** 🗑: the file to the Recycle Bin, or to the Trash by Finder, where it can be got back. It says `deleted`. */
export function trashCommand(platform: string, native: string): FileCommand | undefined {
  if (platform === "win32") {
    return {
      argv: [
        POWERSHELL,
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        // A folder goes whole, with what it holds. Said deleted only once it is gone: one another program
        // holds (its working folder, a file open in it) stays, and the error alone would not stop the script.
        "Add-Type -AssemblyName Microsoft.VisualBasic; try { if (Test-Path -LiteralPath $env:SPEEDY_FILE -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($env:SPEEDY_FILE, 'OnlyErrorDialogs', 'SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:SPEEDY_FILE, 'OnlyErrorDialogs', 'SendToRecycleBin') } } catch { }; if (Test-Path -LiteralPath $env:SPEEDY_FILE) { 'kept' } else { 'deleted' }",
      ],
      env: { SPEEDY_FILE: native },
    }
  }
  if (platform === "darwin") {
    return {
      argv: ["osascript", "-e", "on run argv", "-e", 'tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)', "-e", 'return "deleted"', "-e", "end run", native],
      env: {},
    }
  }
  return undefined
}
