import { describe, expect, test } from "bun:test"
import { join } from "node:path"

import { DEFAULT_PICKS } from "../src/settings"
import {
  countryOf,
  distinctVoices,
  guessLanguage,
  micName,
  narrationRequest,
  cutWhole,
  WHOLE_READ,
  nameOf,
  parseMics,
  parseVoices,
  voiceSample,
  voicesDir,
  voiceTitle,
} from "../src/voices"

const listing = [
  "Name                               Gender    ContentCategories      VoicePersonalities",
  "---------------------------------  --------  ---------------------  ------------------",
  "es-PR-VictorNeural                 Male      General                Friendly, Positive",
  "es-AR-ElenaNeural                  Female    General                Friendly, Positive",
  "en-US-AndrewNeural                 Male      General                Warm",
  "en-US-AndrewMultilingualNeural     Male      General                Warm",
  "de-DE-KatjaNeural                  Female    General                Friendly",
  "zh-CN-liaoning-XiaobeiNeural       Female    Dialect                Humorous",
].join("\r\n")

describe("voice names", () => {
  test("a voice is named by its own name, with what sets it apart", () => {
    expect(nameOf("es-PR-VictorNeural")).toEqual({ name: "Victor", tag: "" })
    expect(nameOf("en-US-AvaMultilingualNeural")).toEqual({ name: "Ava", tag: "✦ multi" })
    expect(nameOf("zh-CN-liaoning-XiaobeiNeural")).toEqual({ name: "Xiaobei", tag: "Liaoning" })
  })

  test("a country is said in Spanish, short where the column is narrow", () => {
    expect(countryOf("es-PR-VictorNeural")).toBe("Puerto Rico")
    expect(countryOf("en-US-AriaNeural")).toBe("EE. UU.")
  })
})

describe("parseVoices", () => {
  test("keeps the neural voices of the menu's languages, by country and name", () => {
    const voices = parseVoices(listing)
    expect(voices.map((voice) => voice.value)).toEqual([
      "es-AR-ElenaNeural",
      "zh-CN-liaoning-XiaobeiNeural",
      "en-US-AndrewNeural",
      "en-US-AndrewMultilingualNeural",
      "es-PR-VictorNeural",
    ])
    expect(voices.find((voice) => voice.value === "es-PR-VictorNeural")).toEqual({
      value: "es-PR-VictorNeural",
      lang: "es",
      name: "Victor",
      tag: "",
      country: "Puerto Rico",
      gender: "Male",
    })
  })

  test("nothing usable is an empty list", () => {
    expect(parseVoices("")).toEqual([])
  })
})

describe("distinctVoices", () => {
  const andrews = parseVoices(listing).filter((voice) => voice.name === "Andrew")

  test("lists a name once, the multilingual one", () => {
    expect(distinctVoices(andrews, "").map((voice) => voice.value)).toEqual(["en-US-AndrewMultilingualNeural"])
  })

  test("the voice in use stays", () => {
    expect(distinctVoices(andrews, "en-US-AndrewNeural").map((voice) => voice.value)).toEqual(["en-US-AndrewNeural"])
  })
})

describe("voiceTitle", () => {
  test("says the voice narrating now", () => {
    expect(voiceTitle({ ...DEFAULT_PICKS, es: "es-PR-VictorNeural", active: "es" })).toBe(
      "Voz: Victor (Español - Puerto Rico)",
    )
  })
})

describe("microphones", () => {
  test("a microphone is named by its device", () => {
    expect(micName("Auriculares con micrófono (2- JBL Tune 520BT)")).toBe("JBL Tune 520BT")
    expect(micName("Micrófono")).toBe("Micrófono")
  })

  test("reads the lines the engine lists", () => {
    expect(parseMics("info x\r\nmic Micrófono (USB)\r\nmic  Otro \r\n")).toEqual(["Micrófono (USB)", "Otro"])
  })
})

describe("guessLanguage", () => {
  test("tells Spanish from English, and says nothing when it cannot tell", () => {
    expect(guessLanguage("el perro que está en la casa de los vecinos")).toBe("es")
    expect(guessLanguage("the dog is in the house and it is with you")).toBe("en")
    expect(guessLanguage("ok")).toBe("")
  })
})

describe("cutWhole", () => {
  test("a text longer than a 📎 row reads is cut at the sentence end before the limit", () => {
    expect(cutWhole("Corto.")).toBe("Corto.")
    expect(WHOLE_READ).toBe(8000)
    const cut = cutWhole("Esta es una oración del texto largo. ".repeat(300))
    expect(cut.length).toBeLessThanOrEqual(WHOLE_READ)
    expect(cut.endsWith("largo.")).toBe(true)
    // With no sentence end in its second half, at the limit.
    expect(cutWhole("a".repeat(9000)).length).toBe(WHOLE_READ)
  })
})

describe("narrationRequest by mode", () => {
  const spanish = "Este es el texto que quiero escuchar, con las palabras de siempre para que se sepa que es español. "
  const english = "This is the text that I want to hear, with the words of the language so that it is known it is English. "
  test("a whole text in the language narrated in is read as it is, however long; in another it is translated whole", () => {
    expect(narrationRequest(spanish.repeat(40), "es", "Spanish")?.text).toContain("two to four short sentences")
    expect(narrationRequest(spanish.repeat(40), "es", "Spanish", "whole")).toBeUndefined()
    expect(narrationRequest(english.repeat(40), "es", "Spanish", "whole")?.text).toContain("Translate this reply into Spanish, faithfully and completely")
  })
  test("a summary is always asked for, even of a short text", () => {
    expect(narrationRequest(spanish, "es", "Spanish")).toBeUndefined()
    expect(narrationRequest(spanish, "es", "Spanish", "summary")?.text).toContain("two to four short sentences")
  })
})

describe("narrationRequest", () => {
  const spanish = "el perro que está en la casa de los vecinos es de la familia"
  const english = "the dog is in the house and it is with you for this week"

  test("a short reply in the language narrated in is read as it is", () => {
    expect(narrationRequest(spanish, "es", "Spanish")).toBeUndefined()
  })

  test("a short text whose language cannot be told is read as it is, never sent to be translated", () => {
    // Too few common words to tell: a model asked to translate it answers about it instead of reading it.
    expect(narrationRequest("Al terminar el audio vuelve a play.", "es", "Spanish")).toBeUndefined()
  })

  test("a reply in another language is translated, whole", () => {
    expect(narrationRequest(english, "es", "Spanish")?.text).toBe(
      `Translate this reply into Spanish, faithfully and completely. If it is already in Spanish, answer with it unchanged:\n\n${english}`,
    )
  })

  test("a long reply is told in a few sentences", () => {
    const long = `${spanish}. `.repeat(80)
    expect(narrationRequest(long, "es", "Spanish")?.text).toStartWith(
      "Say what this reply tells, in Spanish, in two to four short sentences",
    )
  })

  test("nothing to read asks nothing", () => {
    expect(narrationRequest("  ", "es", "Spanish")).toBeUndefined()
  })
})

describe("voiceSample", () => {
  test("each voice says who it is, in its language, as the narrator it will be", () => {
    expect(voiceSample({ lang: "es", name: "Jorge", gender: "Male" })).toBe("Hola, soy la voz de Jorge y seré tu narrador.")
    expect(voiceSample({ lang: "es", name: "Elena", gender: "Female" })).toBe("Hola, soy la voz de Elena y seré tu narradora.")
    expect(voiceSample({ lang: "en", name: "Guy", gender: "Male" })).toBe("Hello, I'm the voice of Guy, and I'll be your narrator.")
    expect(voiceSample({ lang: "it", name: "Elsa", gender: "Female" })).toBe("Ciao, sono la voce di Elsa e sarò la tua narratrice.")
    // A language it has no sentence for says the Spanish one.
    expect(voiceSample({ lang: "xx", name: "Ana", gender: "Female" })).toBe("Hola, soy la voz de Ana y seré tu narradora.")
  })

  test("the samples are kept beside the clipboard's history, where Claude Code's mod keeps them too", () => {
    expect(voicesDir("win32", "C:/Users/ana", "C:/Users/ana/AppData/Local")).toBe(join("C:/Users/ana/AppData/Local", "speedy-code", "voices"))
    expect(voicesDir("darwin", "/Users/ana")).toBe(join("/Users/ana", "Library", "Application Support", "speedy-code", "voices"))
  })
})
