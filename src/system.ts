/**
 * What the port asks of the system outside any host: a short command run for what it prints, and the
 * clipboard's text. OpenCode's TUI and Pi's extension both use these.
 */

import { spawn } from "node:child_process"

import { CLIPBOARD_READ, POWERSHELL } from "./powershell"

/** Runs one short command and gives what it printed; a command that cannot start exits with -1. */
export function run(
  argv: readonly string[],
  env: Record<string, string> = {},
): Promise<{ code: number; stdout: string }> {
  return new Promise((done) => {
    let stdout = ""
    try {
      const child = spawn(argv[0] as string, argv.slice(1), {
        env: { ...process.env, PYTHONIOENCODING: "utf-8", ...env },
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
      })
      child.stdout?.setEncoding("utf8")
      child.stdout?.on("data", (chunk: string) => {
        stdout += chunk
      })
      child.on("error", () => done({ code: -1, stdout }))
      // `close`, not `exit`: the process can end with its last line still unread in the pipe. A child of its
      // own left holding that pipe would keep it open for good, so the end is waited for half a second, no more.
      let ended: ReturnType<typeof setTimeout> | undefined
      child.on("exit", (code) => {
        ended = setTimeout(() => done({ code: code ?? -1, stdout }), 500)
      })
      child.on("close", (code) => {
        if (ended) clearTimeout(ended)
        done({ code: code ?? -1, stdout })
      })
    } catch {
      done({ code: -1, stdout })
    }
  })
}

/** Puts `text` on the system clipboard; false when the system has no way to. */
export async function writeClipboard(text: string): Promise<boolean> {
  const argv =
    process.platform === "win32"
      ? [POWERSHELL, "-NoProfile", "-NonInteractive", "-Command", "Set-Clipboard -Value $env:SPEEDY_TEXT"]
      : process.platform === "darwin"
        ? ["/bin/sh", "-c", 'printf %s "$SPEEDY_TEXT" | pbcopy']
        : ["/bin/sh", "-c", 'printf %s "$SPEEDY_TEXT" | xclip -selection clipboard']
  return (await run(argv, { SPEEDY_TEXT: text })).code === 0
}

/** The system clipboard's text; empty when it holds none. */
export async function readClipboard(): Promise<string> {
  const argv =
    process.platform === "win32"
      ? [
          POWERSHELL,
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          CLIPBOARD_READ,
        ]
      : process.platform === "darwin"
        ? ["pbpaste"]
        : ["xclip", "-selection", "clipboard", "-o"]
  const result = await run(argv)
  return result.code === 0 ? result.stdout.trim() : ""
}

/** Opens a link in the system's browser; false when the system cannot. */
export function openLink(url: string): boolean {
  const argv =
    process.platform === "win32"
      ? ["cmd", "/c", "start", "", url.replaceAll("&", "^&")]
      : [process.platform === "darwin" ? "open" : "xdg-open", url]
  try {
    const child = spawn(argv[0] as string, argv.slice(1), { stdio: "ignore", windowsHide: true, detached: true })
    child.on("error", () => {})
    child.unref()
    return true
  } catch {
    return false
  }
}
