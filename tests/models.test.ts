import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterAll, describe, expect, test } from "bun:test"

import { loadModels, modelNames, newModelsNote, saveModels, watchModels } from "../src/models"

const scratch = mkdtempSync(join(tmpdir(), "speedy-models-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

describe("the notice of new models", () => {
  test("a host's list is named once each, as plain text, in its order", () => {
    expect(modelNames(["Claude Opus 5.6", "GPT-5.5 Codex", "Claude Opus 5.6", "  Kimi K3 (free)  "])).toEqual(["Claude Opus 5.6", "GPT-5.5 Codex", "Kimi K3 (free)"])
    // What is no name is none; a name's control characters never reach a notice, and it is sixty characters at most.
    expect(modelNames([undefined, 7, "", "   ", { name: "x" }])).toEqual([])
    expect(modelNames(["Evil\u001b[2J\u0007 Model", "x".repeat(90)])).toEqual(["Evil[2J Model", "x".repeat(60)])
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
