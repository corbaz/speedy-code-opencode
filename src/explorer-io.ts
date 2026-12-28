/**
 * The explorer's hands: this machine's files (read, copied, renamed, sent to the trash, searched) and the
 * other machines' reached by ssh, as src/explorer.ts asks for them. What belongs to the program it runs in
 * (the viewer's popup, the prompt, the notices) is told by that program: OpenCode's port and Pi's share the rest.
 */

import { spawn } from "node:child_process"
import { readdir, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { infoRows, type ExplorerIO } from "./explorer"
import { dialogAnswer, dialogCommand, fileCopyCommand, findCommand, infoCommand, mkdirCommand, pasteCommand, renameCommand, trashCommand } from "./file-tools"
import { folderCommand, opensFolder } from "./footer"
import { remoteAnswer, remoteCommand, withRemotes } from "./remote"
import { run } from "./system"
import { isInDraft } from "./viewer"

/** What the explorer needs of the program it is drawn in. */
export interface ExplorerHost {
  /** The plugin's folder: the engine's scripts are under it. */
  readonly root: string
  /** The Python that runs them, as it is now. */
  python(): string
  /** Shows a file in the viewer's popup. */
  readonly view: ExplorerIO["view"]
  /** Puts a text on the clipboard; whether it went. */
  copyText(text: string): Promise<boolean>
  /** What the prompt holds now. */
  draft(): string
  /** Writes into the prompt at the cursor. */
  insert(text: string, separator: " " | "\n"): Promise<void>
  /** Writes into the prompt on lines of its own, as a popup's Copiar does. */
  putApart(text: string): Promise<void>
  toast(message: string, isError?: boolean): void
  /** Says where the program's window is, for a dialog about to open over it. */
  tellPlace(): void
}

/** A program that says lines until it ends: each whole line is heard, and what is given back stops it. */
export function spawnLines(command: { argv: string[]; env: Record<string, string> }, onLine: (line: string) => void, onEnd: () => void): () => void {
  try {
    const child = spawn(command.argv[0] as string, command.argv.slice(1), {
      env: { ...process.env, ...command.env },
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    })
    // What it says comes in pieces: a line is heard once it is whole.
    let pending = ""
    child.stdout?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => {
      pending += chunk
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() ?? ""
      for (const line of lines) onLine(line)
    })
    // Its end is told once, though a program that never started says it twice (its error, then its close); what
    // it said last, with no line end after it, is a line too.
    let isOver = false
    const over = (): void => {
      if (isOver) return
      isOver = true
      if (pending) onLine(pending)
      pending = ""
      onEnd()
    }
    child.on("error", over)
    child.on("close", over)
    return () => {
      try {
        child.kill()
      } catch {
        // Already gone.
      }
    }
  } catch {
    onEnd()
    return () => {}
  }
}

export function explorerIO(host: ExplorerHost, platform: NodeJS.Platform = process.platform): ExplorerIO {
  // Opens a folder in the system's file manager, its window in front: see folderCommand.
  const openFolder = (folder: string): void => {
    const { argv, env } = folderCommand(platform, folder, host.root)
    try {
      // Not detached: Windows PowerShell started with no console at all ends at once, its script unread.
      const child = spawn(argv[0] as string, argv.slice(1), {
        stdio: "ignore",
        windowsHide: true,
        env: { ...process.env, ...env },
      })
      child.on("error", () => {})
      child.unref()
    } catch {
      // No file manager to run: nothing opens.
    }
  }
  // When a folder was last opened: see opensFolder.
  let folderOpened = 0
  /** A folder in the system's file manager, once per pause however often it is asked. */
  const openSystemFolder = (folder: string): void => {
    if (!opensFolder(folderOpened, Date.now())) return
    folderOpened = Date.now()
    openFolder(folder)
  }
  // The file the filter's search running is held by.
  let findPause = ""
  let findCount = 0
  const own: ExplorerIO = {
    list: async (path) =>
      (await readdir(path, { withFileTypes: true })).map((entry) => ({
        name: entry.name,
        kind: entry.isDirectory() ? "dir" : entry.isFile() ? "file" : "other",
        isLink: entry.isSymbolicLink(),
      })),
    isDir: async (path) => (await stat(path)).isDirectory(),
    openFolder: openSystemFolder,
    view: host.view,
    copyFile: async (native) => {
      const command = fileCopyCommand(platform, native)
      return command !== undefined && (await run(command.argv, command.env)).stdout.trim() === "copied"
    },
    copyText: (text) => host.copyText(text),
    // A file's mention never goes through the clipboard: it holds the file 📋 just put there.
    // 📋 and 🔗 put a file's mention or path into the prompt once, however many times they are pressed.
    insert: async (text, separator) => {
      if (!isInDraft(host.draft(), text)) await host.insert(text, separator)
    },
    ask: async (mode, native, kind, into, offered, isCopyOnly, info) => {
      host.tellPlace()
      const command = dialogCommand(platform, mode, native, host.root, kind, host.python(), into, offered, isCopyOnly, info)
      return command ? dialogAnswer((await run(command.argv, command.env)).stdout) : "cancel"
    },
    info: async (native, isBrief) => {
      const command = infoCommand(native, host.root, host.python(), isBrief)
      return infoRows(remoteAnswer((await run(command.argv, command.env)).stdout))
    },
    putApart: (text) => host.putApart(text),
    paste: async (verb, native, target) => {
      const command = pasteCommand(verb, native, target, host.root, host.python())
      return (await run(command.argv, command.env)).stdout.trim() === "done"
    },
    rename: async (native, name, target) => {
      const command = renameCommand(platform, native, name, target)
      return (await run(command.argv, command.env)).stdout.trim() === "renamed"
    },
    mkdir: async (target) => {
      const command = mkdirCommand(platform, target)
      return (await run(command.argv, command.env)).stdout.trim() === "made"
    },
    trash: async (native) => {
      const command = trashCommand(platform, native)
      return command !== undefined && (await run(command.argv, command.env)).stdout.trim() === "deleted"
    },
    exists: (native) =>
      stat(native).then(
        () => true,
        () => false,
      ),
    toast: (message, isError) => host.toast(message, isError),
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
    // Each search has a file of its own it is held by: `1` in it, and it waits where it is.
    find: (ask, onLine, onEnd) => {
      findPause = join(tmpdir(), `speedy-find-${Date.now().toString(36)}-${process.pid}-${++findCount}.pause`)
      return spawnLines(findCommand(ask, host.root, host.python(), findPause), onLine, onEnd)
    },
    hold: (isHeld) => {
      if (findPause) void writeFile(findPause, isHeld ? "1" : "0").catch(() => undefined)
    },
  }
  // The other machines' disks, reached by ssh: the engine's remote.py asks them.
  return withRemotes(
    own,
    {
      ask: async (mode, remote, path) => {
        const command = remoteCommand(mode, host.root, host.python(), { SPEEDY_HOST: remote, SPEEDY_PATH: path })
        return remoteAnswer((await run(command.argv, command.env)).stdout)
      },
      run: async (mode, env) => {
        const command = remoteCommand(mode, host.root, host.python(), env)
        return remoteAnswer((await run(command.argv, { ...command.env, PYTHONIOENCODING: "utf-8" })).stdout)
      },
      find: (remote, root, pattern, most, token, onLine, onEnd) =>
        spawnLines(remoteCommand("find", host.root, host.python(), { SPEEDY_HOST: remote, SPEEDY_ROOT: root, SPEEDY_PATTERN: pattern, SPEEDY_MOST: String(most), SPEEDY_TOKEN: token }), onLine, onEnd),
    },
    platform,
  )
}
