/** The files a sound obeys while it plays: `pause` or `play` written in one, read by the engine's player. */

import { randomUUID } from "node:crypto"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import { DATA_ROOT } from "./store"

/** A new control file of a kind (`control` a narration, `clip` one kept, `popup` one in the viewer, `listen` the dictation). */
export function controlFile(kind: string, root = DATA_ROOT): string {
  return join(root, "control", `${kind}-${randomUUID()}.txt`)
}

export async function writeControl(path: string, asked: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, asked, "utf8")
}

export async function removeControl(path: string): Promise<void> {
  await rm(path, { force: true })
}
