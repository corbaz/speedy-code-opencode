import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterAll, describe, expect, test } from "bun:test"

import { keptModels, loadModels, modelNames, newModelsNote, saveModels, watchModels } from "../src/models"

const scratch = mkdtempSync(join(tmpdir(), "speedy-models-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

describe("the notice of new models", () => {
  test("a host's list is named once each, as plain text, in its order", () => {
    expect(modelNames(["Claude Opus 5.6", "GPT-5.5 Codex", "Claude Opus 5.6", "  Kimi K3 (free)  "])).toEqual(["Claude Opus 5.6", "GPT-5.5 Codex", "Kimi K3 (free)"])
    // What is no name is none; a name's control characters never reach a notice, and it is sixty characters at most.
    expect(modelNames([undefined, 7, "", "   ", { name: "x" }])).toEqual([])
    expect(modelNames(["Evil\u001b[2J\u0007 Model", "x".repeat(90)])).toEqual(["Evil[2J Model", "x".repeat(60)])
    // Nor what turns the text around or breaks the line: a notice is one line, read left to right.
    expect(modelNames(["Claude\u202e Opus\u2028 5.6\u200f", "GPT\u2066 9\u2069"])).toEqual(["Claude Opus 5.6", "GPT 9"])
  })

  test("the note names three models at most, and says nothing with none", () => {
    expect(newModelsNote([])).toBe("")
    expect(newModelsNote(["Claude Opus 5.6"])).toBe("hay un modelo nuevo: Claude Opus 5.6. Está en el menú del modelo.")
    expect(newModelsNote(["Claude Opus 5.6", "Claude Sonnet 5.6"])).toBe("hay modelos nuevos: Claude Opus 5.6 · Claude Sonnet 5.6. Están en el menú del modelo.")
    expect(newModelsNote(["A", "B", "C", "D", "E"])).toBe("hay modelos nuevos: A · B · C (+2 más). Están en el menú del modelo.")
  })

  test("the names seen are kept merged with the file's, and a file never written is not an empty one", () => {
    const file = join(scratch, "kept", "model-names.json")
    expect(loadModels(file)).toBeUndefined()
    expect(saveModels(["Gemini Neon", "Claude Opus 5.5"], file)).toBe(true)
    expect(loadModels(file)).toEqual(["Gemini Neon", "Claude Opus 5.5"])
    // What another window kept meanwhile stays.
    expect(saveModels(["Claude Opus 5.5", "Claude Opus 5.6"], file)).toBe(true)
    expect(loadModels(file)).toEqual(["Gemini Neon", "Claude Opus 5.5", "Claude Opus 5.6"])
    writeFileSync(file, '{"not": "a list"}', "utf8")
    expect(loadModels(file)).toBeUndefined()
    writeFileSync(file, JSON.stringify(["Gemini Neon", 7, "Evil\u001b[2J"]), "utf8")
    expect(loadModels(file)).toEqual(["Gemini Neon", "Evil[2J"])
    // A place that cannot be written says so.
    expect(saveModels(["A"], join(file, "under-a-file", "model-names.json"))).toBe(false)
  })

  test("a file that is there and cannot be read is not written over", () => {
    // A folder where the file should be: it is there, and reading it fails with something else than "no file".
    const held = join(scratch, "held", "model-names.json")
    mkdirSync(held, { recursive: true })
    expect(loadModels(held)).toBeUndefined()
    // No file is "nothing kept"; a file that cannot be read is an error, never an empty list to write over.
    expect(keptModels(join(scratch, "held", "none.json"))).toBeUndefined()
    expect(() => keptModels(held)).toThrow()
    expect(saveModels(["Claude Opus 5.6"], held)).toBe(false)
    expect(readdirSync(join(scratch, "held"))).toEqual(["model-names.json"])
    expect(readdirSync(held)).toEqual([])
  })

  test("a model another window told is not told again by this one", () => {
    const file = join(scratch, "two", "model-names.json")
    const first = watchModels(file)
    const second = watchModels(file)
    // Both are open and know the host's list.
    expect(first(["Gemini Neon"])).toBe("")
    expect(second(["Gemini Neon"])).toBe("")
    expect(first(["Gemini Neon", "Claude Opus 5.6"])).toBe("hay un modelo nuevo: Claude Opus 5.6. Está en el menú del modelo.")
    expect(second(["Gemini Neon", "Claude Opus 5.6"])).toBe("")
    // What neither has told is told by the first to see it.
    expect(second(["Gemini Neon", "Claude Opus 5.6", "Kimi K3"])).toBe("hay un modelo nuevo: Kimi K3. Está en el menú del modelo.")
    expect(first(["Gemini Neon", "Claude Opus 5.6", "Kimi K3"])).toBe("")
  })

  test("the first list ever is remembered in silence; a model added later is told once", () => {
    const file = join(scratch, "watch", "model-names.json")
    const look = watchModels(file)
    // A list not loaded yet is no list: nothing is remembered from it.
    expect(look([])).toBe("")
    expect(loadModels(file)).toBeUndefined()
    expect(look(["Gemini Neon", "Claude Opus 5.5"])).toBe("")
    expect(loadModels(file)).toEqual(["Gemini Neon", "Claude Opus 5.5"])
    expect(look(["Gemini Neon", "Claude Opus 5.5", "Claude Opus 5.6", "Claude Opus 5.6"])).toBe("hay un modelo nuevo: Claude Opus 5.6. Está en el menú del modelo.")
    expect(look(["Gemini Neon", "Claude Opus 5.5", "Claude Opus 5.6"])).toBe("")
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(["Gemini Neon", "Claude Opus 5.5", "Claude Opus 5.6"])
    // A model that leaves the list and comes back was offered before.
    expect(look(["Gemini Neon"])).toBe("")
    expect(look(["Gemini Neon", "Claude Opus 5.6"])).toBe("")
    // A window opened after it was kept has nothing new to tell.
    expect(watchModels(file)(["Gemini Neon", "Claude Opus 5.5", "Claude Opus 5.6"])).toBe("")
    // And one opened when the host lists more tells what the file lacks.
    expect(watchModels(file)(["Claude Sonnet 5.6", "Claude Haiku 6", "Gemini Neon"])).toBe("hay modelos nuevos: Claude Sonnet 5.6 · Claude Haiku 6. Están en el menú del modelo.")
  })
})
