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
  timeoutMs?: number,
  withStderr = false,
): Promise<{ code: number; stdout: string }> {
  return new Promise((done) => {
    let stdout = ""
    try {
      const child = spawn(argv[0] as string, argv.slice(1), {
        env: { ...process.env, PYTHONIOENCODING: "utf-8", ...env },
        stdio: ["ignore", "pipe", withStderr ? "pipe" : "ignore"],
        windowsHide: true,
      })
      // A command that does not answer in time is ended and reported as one that could not run.
      const late = timeoutMs
        ? setTimeout(() => {
            child.kill()
            done({ code: -1, stdout })
          }, timeoutMs)
        : undefined
      child.stdout?.setEncoding("utf8")
      child.stdout?.on("data", (chunk: string) => {
        stdout += chunk
      })
      // What the command says on its error output is read with what it prints, where it is asked for.
      if (withStderr) {
        child.stderr?.setEncoding("utf8")
        child.stderr?.on("data", (chunk: string) => {
          stdout += chunk
        })
      }
      child.on("error", () => {
        clearTimeout(late)
        done({ code: -1, stdout })
      })
      // `close`, not `exit`: the process can end with its last line still unread in the pipe. A child of its
      // own left holding that pipe would keep it open for good, so the end is waited for half a second, no more.
      let ended: ReturnType<typeof setTimeout> | undefined
      child.on("exit", (code) => {
        ended = setTimeout(() => {
          clearTimeout(late)
          done({ code: code ?? -1, stdout })
        }, 500)
      })
      child.on("close", (code) => {
        clearTimeout(late)
        if (ended) clearTimeout(ended)
        done({ code: code ?? -1, stdout })
      })
    } catch {
      done({ code: -1, stdout })
    }
  })
}

/** The command that puts the text of SPEEDY_TEXT on the system clipboard. */
export function clipboardArgv(platform: string = process.platform): readonly string[] {
  return platform === "win32"
    ? [POWERSHELL, "-NoProfile", "-NonInteractive", "-Command", "Set-Clipboard -Value $env:SPEEDY_TEXT"]
    : platform === "darwin"
      ? ["/bin/sh", "-c", 'printf %s "$SPEEDY_TEXT" | pbcopy']
      : ["/bin/sh", "-c", 'printf %s "$SPEEDY_TEXT" | xclip -selection clipboard']
}

/** Puts `text` on the system clipboard; false when the system has no way to. */
export async function writeClipboard(text: string): Promise<boolean> {
  return (await run(clipboardArgv(), { SPEEDY_TEXT: text })).code === 0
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

/**
 * The command that opens a web link in the system's browser; none for what is not one (a program's path, a
 * file, a flag). On Windows the link goes through cmd, which reads it before `start` does: the signs cmd would
 * take for its own (| < > ^ " ( ) and a blank) go as their codes, and & behind a caret, so the link is one word.
 */
export function linkCommand(platform: NodeJS.Platform, url: string): string[] | undefined {
  let link: URL
  try {
    link = new URL(url)
  } catch {
    return undefined
  }
  if (link.protocol !== "https:" && link.protocol !== "http:") return undefined
  if (platform !== "win32") return [platform === "darwin" ? "open" : "xdg-open", link.href]
  const coded = link.href.replace(/[|^<>"\s()]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`)
  return ["cmd", "/c", "start", "", coded.replaceAll("&", "^&")]
}

/** Opens a link in the system's browser; false when the system cannot, or it is no web link. */
export function openLink(url: string): boolean {
  const argv = linkCommand(process.platform, url)
  if (!argv) return false
  try {
    const child = spawn(argv[0] as string, argv.slice(1), { stdio: "ignore", windowsHide: true, detached: true })
    child.on("error", () => {})
    child.unref()
    return true
  } catch {
    return false
  }
}
