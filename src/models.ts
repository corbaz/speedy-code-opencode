/**
 * The notice of new models. The model menu is the host's own (OpenCode's list, Pi's `/model`) and has a model
 * the day the host offers it: speedy only says that one is there, by comparing the names the host lists with
 * the names seen so far, which a file keeps for every window of that host.
 */

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

/** The names kept as seen, the newest: a host with several providers lists hundreds. */
export const MODELS_KEPT = 2000
/** A name's length at most, as a notice writes it. */
const NAME_MOST = 60

/**
 * A model's name as a notice can write it: without control characters, nor those that turn the text around or
 * break the line, sixty characters at most; "" for none.
 */
function modelName(name: unknown): string {
  if (typeof name !== "string") return ""
  return name.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, "").replace(/ {2,}/g, " ").trim().slice(0, NAME_MOST)
}

/** The names of a host's list (each model's name, or its id where it has none), each once, in the list's order. */
export function modelNames(listed: readonly unknown[]): string[] {
  const names = new Set<string>()
  for (const one of listed) {
    const name = modelName(one)
    if (name) names.add(name)
  }
  return [...names]
}

/**
 * The names `file` holds; undefined with no file, or one that is no list of names. A file that is there and
 * cannot be read throws: it is not an empty one, and must not be written over as one.
 */
export function keptModels(file: string): string[] | undefined {
  let text: string
  try {
    text = readFileSync(file, "utf8")
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return undefined
    throw error
  }
  try {
    const kept: unknown = JSON.parse(text)
    return Array.isArray(kept) ? modelNames(kept) : undefined
  } catch {
    return undefined
  }
}

/**
 * The names seen so far, as `file` keeps them; undefined when none were kept yet or they cannot be read, which
 * is not an empty list: with nothing to compare with, nothing is new.
 */
export function loadModels(file: string): string[] | undefined {
  try {
    return keptModels(file)
  } catch {
    return undefined
  }
}

/**
 * Adds `names` to the names `file` keeps, the newest MODELS_KEPT of them: what another window kept meanwhile
 * stays. Written whole beside the file, then put in its place. False when it could not be written, or when
 * the file is there and could not be read: writing then would lose the names it holds, and each would be told
 * as new again.
 */
export function saveModels(names: readonly string[], file: string): boolean {
  // A name of this process's own: two windows writing at once never share a file.
  const temporary = `${file}.${process.pid}.tmp`
  try {
    const kept = modelNames([...(keptModels(file) ?? []), ...names]).slice(-MODELS_KEPT)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(temporary, `${JSON.stringify(kept)}\n`, "utf8")
    renameSync(temporary, file)
    return true
  } catch {
    try {
      rmSync(temporary, { force: true })
    } catch {
      // Nothing was written.
    }
    return false
  }
}

/** The notice of the models named in `names`, three named at most, as every speedy words it; "" with none. */
export function newModelsNote(names: readonly string[]): string {
  if (!names.length) return ""
  const shown = `${names.slice(0, 3).join(" · ")}${names.length > 3 ? ` (+${names.length - 3} más)` : ""}`
  return names.length === 1
    ? `hay un modelo nuevo: ${shown}. Está en el menú del modelo.`
    : `hay modelos nuevos: ${shown}. Están en el menú del modelo.`
}

/**
 * A watch of one host's models over `file`. Each look takes the names the host lists now and answers the
 * notice of those never seen, "" with none; they are kept at once, so each is told one time, and the file is
 * read again before telling: a model another window told is not told here. The first list ever is remembered
 * in silence, and an empty list (the host has not loaded its own yet) is no list.
 */
export function watchModels(file: string): (listed: readonly unknown[]) => string {
  let known: Set<string> | undefined
  return (listed) => {
    const names = modelNames(listed)
    if (!names.length) return ""
    if (!known) {
      const kept = loadModels(file)
      if (!kept) {
        known = new Set(names)
        saveModels(names, file)
        return ""
      }
      known = new Set(kept)
    }
    const seen = known
    if (names.every((name) => seen.has(name))) return ""
    // Something this window has not seen: what the other windows kept meanwhile counts as seen.
    for (const name of loadModels(file) ?? []) seen.add(name)
    const fresh = names.filter((name) => !seen.has(name))
    if (!fresh.length) return ""
    for (const name of fresh) seen.add(name)
    saveModels(fresh, file)
    return newModelsNote(fresh)
  }
}
