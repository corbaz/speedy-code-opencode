import { describe, expect, test } from "bun:test"

import { EFFORT_TONES } from "../src/footer"
import { answerText } from "../pi/answer"
import { EFFORT_LEVELS, effortMenu } from "../pi/menus"

describe("the answer Pi's assistant ended", () => {
  test("is the text of its message, its blocks joined, its thinking and its tool calls left out", () => {
    const message = {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "pienso" },
        { type: "text", text: "Hola." },
        { type: "toolCall", name: "bash" },
        { type: "text", text: "Listo." },
      ],
    }
    expect(answerText(message)).toBe("Hola.\n\nListo.")
  })

  test("is nothing for a user's message, a tool's result, or a message without text", () => {
    expect(answerText({ role: "user", content: [{ type: "text", text: "hola" }] })).toBe("")
    expect(answerText({ role: "toolResult", content: [{ type: "text", text: "salida" }] })).toBe("")
    expect(answerText({ role: "assistant", content: [{ type: "toolCall", name: "bash" }] })).toBe("")
    expect(answerText({ role: "assistant", content: "texto suelto" })).toBe("texto suelto")
    expect(answerText(undefined)).toBe("")
  })
})

describe("the effort menu", () => {
  test("lists Pi's thinking levels from none to the most, each in its color, ● on the one in use", () => {
    const picked: string[] = []
    const rows = effortMenu({ current: "high", pick: (level) => picked.push(level) }).build(80)
    const levels = rows.filter((row) => row.action)
    expect(levels.map((row) => row.spans[1]?.text)).toEqual(["off", "minimal", "low", "medium", "high", "xhigh", "max"])
    expect(EFFORT_LEVELS.length).toBe(7)
    const high = levels[4]
    expect(high?.spans[0]?.text).toBe("● ")
    expect(high?.spans[1]?.color).toBe(EFFORT_TONES.high)
    expect(high?.spans[2]?.text).toContain("(en uso)")
    expect(levels[0]?.spans[0]?.text).toBe("○ ")
    levels[2]?.action?.()
    expect(picked).toEqual(["low"])
  })
})
