import { describe, expect, test } from "bun:test"

import { correct, isTyped, systemName } from "../pi/ear"

describe("what is heard, into Pi's prompt", () => {
  test("a piece that starts like a path is typed, so Pi's paste leaves no space before a phrase's period", () => {
    expect(isTyped(". Quiero")).toBe(true)
    expect(isTyped("/tmp")).toBe(true)
    expect(isTyped("~ casa")).toBe(true)
    expect(isTyped(" Quiero")).toBe(false)
    expect(isTyped("Hola")).toBe(false)
  })

  test("the microphone menu names the system", () => {
    expect([systemName("win32"), systemName("darwin"), systemName("linux")]).toEqual(["Windows", "macOS", "Linux"])
  })

  test("the pen puts the corrected text in the prompt; a prompt changed while it waited is left as it is", async () => {
    const said: string[] = []
    const prompt = (text: string) => ({ now: text, text() { return this.now }, set(next: string) { this.now = next }, paste() {} })
    const say = (message: string) => said.push(message)

    const still = prompt("  ola mundo ")
    await correct(still, async (text) => ({ text: text.replace("ola", "Hola") }), say)
    expect(still.now).toBe("Hola mundo")

    const changed = prompt("ola mundo")
    await correct(changed, async () => ((changed.now = "ola mundo, y algo más"), { text: "Hola mundo" }), say)
    expect(changed.now).toBe("ola mundo, y algo más")

    const failed = prompt("ola")
    await correct(failed, async () => ({ error: "sin clave de Groq" }), say)
    expect(failed.now).toBe("ola")

    const empty = prompt("   ")
    await correct(empty, async () => ({ text: "never" }), say)
    expect(empty.now).toBe("   ")
    expect(said).toEqual(["el prompt cambió mientras corregía: lo dejé como está", "sin clave de Groq", "escribí algo en el prompt para corregirlo"])
  })
})
