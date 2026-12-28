/**
 * What shows a file in a popup in the middle of the screen: the engine's PowerShell popup on Windows; on
 * macOS the engine's Python popups, drawn the same (view.py a pasted image, view_file.py a file), and Quick
 * Look where they do not come up; the default program elsewhere. One popup at a time is the host's part.
 *
 * While it is up, the file popup speaks on stdout: `shown`, then a dot ten times a second, and, when its
 * Copiar is pressed, `copied <base64>` (the text taken) or `attach <base64>` (a picture file to attach).
 * `createViewerReader` turns those lines into what goes into the prompt.
 */

import { POWERSHELL } from "./powershell"

/** `view.ps1` shows a pasted image; `view_file.ps1` a file the explorer lists: text, PDF or picture. */
export type ViewerScript = "view.ps1" | "view_file.ps1"

/** The files the viewer plays, as view_file.ps1 and view_readers.py list them. */
const PLAYED_EXTENSIONS = new Set([
  // Sound.
  "mp3", "mpa", "mp2", "wav", "m4a", "aac", "wma", "ogg", "oga", "opus", "flac", "aif", "aiff", "mid", "midi",
  "m4b", "mka", "weba", "ac3", "eac3", "dts", "amr", "ape", "wv", "tta", "mpc", "spx", "caf", "au", "aifc", "ra",
  // Video.
  "mp4", "m4v", "mov", "avi", "wmv", "mkv", "webm", "mpg", "mpeg", "3gp",
  "flv", "f4v", "ogv", "ogm", "m2ts", "mts", "m2v", "mpe", "vob", "divx", "xvid", "asf", "rm", "rmvb", "3g2", "mxf", "dv", "wtv",
])

/**
 * The kind of popup a file opens in: `sound` for a narration (`control`), a sound or a video; else `page`, which
 * shows a text, a page or a picture. One popup of each kind at a time: another of its kind closes it, and one
 * of the other kind leaves it, so a file looked at does not stop what is sounding.
 */
export function popupKind(path: string, control = ""): "sound" | "page" {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1)
  const dot = name.lastIndexOf(".")
  // A TypeScript declaration, `.d.mts`, is code though its extension is a video's.
  const isPlayed = dot > 0 && PLAYED_EXTENSIONS.has(name.slice(dot + 1).toLowerCase()) && !name.toLowerCase().endsWith(".d.mts")
  return control || isPlayed ? "sound" : "page"
}

/**
 * The command that shows `path`, and the environment it runs with. The path goes in by the environment
 * on Windows, never in a command: view.ps1 reads SPEEDY_IMAGE, view_file.ps1 SPEEDY_FILE, and reads a
 * PDF's text and lays out minified code with the engine's Python, SPEEDY_PYTHON. With `narrator`, a
 * narration's Resumen there reads its points aloud (Escuchar) with that voice, SPEEDY_VOICE, at that speed,
 * SPEEDY_SPEED. With `saveAs`, a capture: the image popup has Guardar, which saves it under that name,
 * SPEEDY_SAVE.
 */
export function viewerCommand(
  platform: string,
  script: ViewerScript,
  path: string,
  root: string,
  python: string,
  narrator?: { voice: string; speed: number },
  saveAs = "",
  commit?: { title: string },
): { argv: string[]; env: Record<string, string> } {
  const voice: Record<string, string> = {
    ...(narrator?.voice ? { SPEEDY_VOICE: narrator.voice, SPEEDY_SPEED: String(narrator.speed) } : {}),
    ...(saveAs ? { SPEEDY_SAVE: saveAs } : {}),
    // A commit's popup: its title in place of the audio's name (Base64 of UTF-8), and arrows of its own list.
    ...(commit ? { SPEEDY_TITLE: Buffer.from(commit.title, "utf8").toString("base64"), SPEEDY_STEPS: "1" } : {}),
  }
  if (platform === "win32") {
    const native = path.replace(/\//g, "\\")
    return {
      argv: [
        POWERSHELL,
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        `${root.replace(/\\/g, "/")}/engine/${script}`,
      ],
      env: { SPEEDY_FILE: native, SPEEDY_IMAGE: native, SPEEDY_PYTHON: python, ...voice },
    }
  }
  // macOS: view.py and view_file.py draw the popups view.ps1 and view_file.ps1 draw on Windows. Where the
  // popup does not come up (pywebview is not installed, or it failed), Quick Look shows the file as before.
  if (platform === "darwin") {
    const show = [
      '"$SPEEDY_PYTHON" "$SPEEDY_POPUP" & viewer=$!',
      "trap 'kill $viewer 2>/dev/null' EXIT",
      "trap 'exit 0' HUP INT TERM PIPE",
      "wait $viewer && exit 0",
      'qlmanage -p "$SPEEDY_FILE" >/dev/null 2>&1 & viewer=$!',
      "wait $viewer",
    ].join("\n")
    const popup = `${root}/engine/${script === "view.ps1" ? "view.py" : "view_file.py"}`
    return { argv: ["/bin/sh", "-c", show], env: { SPEEDY_FILE: path, SPEEDY_IMAGE: path, SPEEDY_PYTHON: python, SPEEDY_POPUP: popup, ...voice } }
  }
  return { argv: ["xdg-open", path], env: {} }
}

/** Whether the engine's Python has pywebview, which the macOS popups are drawn with: it exits 0 when it does. */
export function popupCheckCommand(python: string): string[] {
  return [python, "-c", 'import importlib.util, sys; sys.exit(0 if importlib.util.find_spec("webview") else 1)']
}

/** UTF-8 text from Base64, as the viewer and the dialog write it; empty for what is not Base64. */
export function fromBase64Utf8(base64: string): string {
  const clean = base64.trim().replace(/=+$/, "")
  if (!/^[A-Za-z0-9+/]*$/.test(clean)) return ""
  return Buffer.from(clean, "base64").toString("utf8")
}

/** What a popup's Copiar puts into the prompt: a line break, the text without its own trailing ones, a line break. */
export function popupPaste(text: string): string {
  return `\n${text.replace(/\n+$/, "")}\n`
}

/** A file as a prompt mentions it: `@path`, quoted when it holds a space. */
export function fileMention(path: string): string {
  return /\s/.test(path) ? `@"${path}"` : `@${path}`
}

/**
 * What goes into the prompt at the cursor for `text`, as typed there: `separator` first unless the text
 * before the cursor is empty or already ends apart; after a space-separated text, a space.
 */
export function promptInsertion(before: string, text: string, separator: " " | "\n"): string {
  const lead = before === "" || /\s$/.test(before) ? "" : separator
  return `${lead}${text}${separator === " " ? " " : ""}`
}

/**
 * What one of the viewer's lines tells: a text pasted on its own line of the prompt, a file mentioned there,
 * what a capture's Guardar did (where it wrote it, or that it could not), or the file an arrow showed in its
 * place, another of its folder's.
 */
export type ViewerSaid =
  | { kind: "paste"; text: string }
  | { kind: "mention"; text: string }
  | { kind: "saved"; path: string }
  | { kind: "save-failed" }
  | { kind: "viewing"; path: string; was?: string }
  | { kind: "next"; path: string }
  | { kind: "step"; by: 1 | -1 }
  | { kind: "info"; path: string }

/**
 * One line the viewer said, read: `copied` and `attach` ask something of the prompt, `saved` and `save-failed`
 * tell of Guardar, `viewing` of the file an arrow showed, `next` of one of another kind it came to (for a popup of
 * that kind to show), `replaced` of a file made again in place of the one it could not show (the old path, then the
 * new one: `was` and `path`), the rest nothing.
 */
export function viewerSaid(line: string): ViewerSaid | undefined {
  // `next`: an arrow came to a file of another kind, for a popup of its own to show.
  if (line.startsWith("next ")) {
    const path = fromBase64Utf8(line.slice("next ".length))
    return path ? { kind: "next", path } : undefined
  }
  // `step`: an arrow of a commit's popup, whose list is the opener's.
  if (line === "step 1" || line === "step -1") return { kind: "step", by: line === "step 1" ? 1 : -1 }
  if (line.startsWith("replaced ")) {
    const [was, path] = line.slice("replaced ".length).trim().split(" ").map(fromBase64Utf8)
    return was && path ? { kind: "viewing", path, was } : undefined
  }
  if (line.startsWith("viewing ")) {
    const path = fromBase64Utf8(line.slice("viewing ".length))
    return path ? { kind: "viewing", path } : undefined
  }
  if (line.startsWith("saved ")) {
    const path = fromBase64Utf8(line.slice("saved ".length))
    return path ? { kind: "saved", path } : undefined
  }
  if (line === "save-failed") return { kind: "save-failed" }
  // `info`: Info pressed at the left of the bottom line, on the file shown.
  if (line.startsWith("info ")) {
    const path = fromBase64Utf8(line.slice("info ".length))
    return path ? { kind: "info", path } : undefined
  }
  if (line.startsWith("attach ")) {
    const file = fromBase64Utf8(line.slice("attach ".length))
    return file ? { kind: "mention", text: fileMention(file) } : undefined
  }
  if (line.startsWith("copied ")) {
    const copied = fromBase64Utf8(line.slice("copied ".length))
    return copied ? { kind: "paste", text: popupPaste(copied) } : undefined
  }
  return undefined
}

/** Reads the viewer's stdout in whatever chunks it comes, a line at a time, and hands on what asks something. */
export function createViewerReader(onSaid: (said: ViewerSaid) => void): { push(chunk: string): void } {
  let pending = ""
  return {
    push(chunk) {
      pending += chunk
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() ?? ""
      for (const line of lines) {
        const said = viewerSaid(line.trim())
        if (said) onSaid(said)
      }
    },
  }
}

export type MediaSaid = "playing" | "paused" | "ended" | "back" | "late"

/**
 * What a popup said of its sound in a piece of its output: `playing`, `paused`, `ended`, or `back` as it goes on by
 * itself with the person back in this terminal, or `late` when it opened paused, as it saw by itself that the person
 * was not there for the answer it reads; in order. A whole line each (`media playing`), so a line cut
 * between two pieces is missed, as a dot is.
 */
export function mediaSaid(chunk: string): MediaSaid[] {
  return chunk
    .split(/\r?\n/)
    .map((line) => /^media (playing|paused|ended|back|late)$/.exec(line.trim())?.[1])
    .filter((said): said is MediaSaid => said !== undefined)
}

/**
 * Whether the person is out of the terminal's window, when a popup's line tells it: `terminal away`, `terminal here`;
 * `media late`, said as it opens, tells it first.
 */
export function placeSaid(line: string): boolean | undefined {
  const said = /^(terminal away|terminal here|media late)$/.exec(line.trim())?.[1]
  return said === undefined ? undefined : said !== "terminal here"
}

/**
 * Whether the prompt's draft holds `text` already, as a word of its own: the explorer's 📋 and 🔗 put a file's
 * mention or path there once, however many times they are pressed. A path inside a mention (`@path`) is not it.
 */
export function isInDraft(draft: string, text: string): boolean {
  const isEdge = (char: string | undefined) => char === undefined || /\s/.test(char)
  for (let at = draft.indexOf(text); at >= 0; at = draft.indexOf(text, at + 1)) {
    if (isEdge(draft[at - 1]) && isEdge(draft[at + text.length])) return true
  }
  return false
}
