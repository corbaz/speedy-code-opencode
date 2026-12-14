import { describe, expect, test } from "bun:test"

import { cells } from "../src/footer"
import { EFFORT_TONES } from "../src/footer"
import { answerText } from "../pi/answer"
import { DEFAULT_PICKS } from "../src/settings"
import type { Voice } from "../src/voices"
import { EFFORT_LEVELS, copiedMenu, effortMenu, focusMenu, historyMenu, micMenu, textsMenu, voiceMenu, workMenu, type VoiceMenuInput } from "../pi/menus"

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
    expect(answerText(undefined)).toBe("")
  })

  test("an assistant's message whose content is a plain text is that text", () => {
    expect(answerText({ role: "assistant", content: "texto suelto" })).toBe("texto suelto")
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

describe("the menu 📍 opens for a folder", () => {
  test("names the folder, and offers a new chat there or this conversation there; a click says which", () => {
    const picked: string[] = []
    const menu = workMenu({ folder: "C:\\www\\alfajor", pick: (kind) => picked.push(kind) })
    expect(menu.title).toBe("Trabajar en alfajor")
    const rows = menu.build(70)
    const text = rows.map((row) => row.spans.map((span) => span.text).join("")).join("\n")
    expect(text).toContain("C:\\www\\alfajor")
    const choices = rows.filter((row) => row.spans[1]?.bold)
    expect(choices.map((row) => row.spans[1]?.text)).toEqual(["Nuevo Chat", "Seguir esta"])
    choices[0]?.action?.()
    choices[1]?.action?.()
    expect(picked).toEqual(["new", "keep"])
    // The line under a choice says what it does, and picks it too.
    rows.find((row) => row.spans.some((span) => span.text.includes("copia")))?.action?.()
    expect(picked).toEqual(["new", "keep", "keep"])
  })

  test("a folder of a Unix path is named by its last part, and no row is wider than the room", () => {
    const menu = workMenu({ folder: "/Users/ana/mis docs/", pick: () => {} })
    expect(menu.title).toBe("Trabajar en mis docs")
    for (const row of menu.build(30)) expect(cells(row.spans.map((span) => span.text).join(""))).toBeLessThanOrEqual(30)
  })
})

const voice = (value: string, lang: string, name: string, gender: "Female" | "Male"): Voice => ({ value, lang, name, tag: "", country: "España", gender })
const VOICES = [
  voice("es-ES-ElviraNeural", "es", "Elvira", "Female"),
  voice("es-ES-AlvaroNeural", "es", "Alvaro", "Male"),
  voice("en-US-AvaNeural", "en", "Ava", "Female"),
]
const texts = (rows: ReturnType<ReturnType<typeof voiceMenu>["build"]>) => rows.map((row) => row.spans.map((span) => span.text).join(""))

describe("the voices menu", () => {
  const input = (over: Partial<VoiceMenuInput> = {}, said: string[] = []): VoiceMenuInput => ({
    voices: VOICES,
    picks: { ...DEFAULT_PICKS, es: "es-ES-AlvaroNeural", active: "es" },
    tab: "es",
    gender: "Male",
    page: 0,
    sampling: "",
    on: {
      tab: (code) => said.push(`tab ${code}`),
      gender: (kind) => said.push(`gender ${kind}`),
      page: (to) => said.push(`page ${to}`),
      sample: (one) => said.push(`sample ${one.name}`),
      pick: (one) => said.push(`pick ${one.name}`),
    },
    ...over,
  })

  test("has a tab per language with ▶ on the one narrated in, the open one filled", () => {
    const rows = voiceMenu(() => input()).build(200)
    const tabs = rows[0]?.spans ?? []
    expect(tabs.find((span) => span.text.includes("Español"))?.text).toBe(" Español ▶ ")
    expect(tabs.find((span) => span.text.includes("Español"))?.fill).toBeDefined()
    expect(tabs.find((span) => span.text.includes("Inglés"))?.fill).toBeUndefined()
  })

  test("counts the tab's voices by gender and lists the gender shown, the one in use marked ● on green", () => {
    const said: string[] = []
    const rows = voiceMenu(() => input({}, said)).build(120)
    expect(texts(rows)[1]).toContain("Mujeres  1")
    expect(texts(rows)[1]).toContain("Hombres  1")
    const alvaro = rows.find((row) => row.spans.some((span) => span.text.includes("Alvaro")))
    expect(alvaro?.spans[1]?.text.startsWith(" ● Alvaro  España")).toBe(true)
    expect(alvaro?.spans[1]?.fill).toBe("#2b8a3e")
    expect(texts(rows).some((line) => line.includes("Elvira"))).toBe(false)
    alvaro?.spans[0]?.action?.()
    alvaro?.spans[1]?.action?.()
    rows[1]?.spans[0]?.action?.()
    rows[0]?.spans.find((span) => span.text.includes("Inglés"))?.action?.()
    expect(said).toEqual(["sample Alvaro", "pick Alvaro", "gender Female", "tab en"])
  })

  test("shows ⏸ on the voice whose sample sounds, says it while the voices load, and names the voice in its title", () => {
    const rows = voiceMenu(() => input({ sampling: "es-ES-AlvaroNeural" })).build(120)
    expect(rows.find((row) => row.spans.some((span) => span.text.includes("Alvaro")))?.spans[0]?.text).toBe(" ⏸︎ ")
    expect(texts(voiceMenu(() => input({ voices: undefined })).build(120)).at(-1)).toBe("Cargando voces…")
    expect(voiceMenu(() => input()).title).toBe("Voz: Alvaro (Español - España)")
  })

  test("turns pages when a gender has more voices than fit", () => {
    const said: string[] = []
    const many = Array.from({ length: 20 }, (_, index) => voice(`es-ES-V${index}Neural`, "es", `V${index}`, "Male"))
    const rows = voiceMenu(() => input({ voices: many }, said)).build(60)
    // Narrow, the tabs take several rows: the switch is the row after them.
    const switches = rows.find((row) => row.spans.some((span) => span.text.includes("Mujeres")))
    expect(switches?.spans.map((span) => span.text).join("")).toContain("1/2")
    switches?.spans.find((span) => span.text === " ▶ ")?.action?.()
    expect(said).toEqual(["page 1"])
    expect(rows.filter((row) => row.spans.some((span) => /V\d+/.test(span.text))).length).toBe(8)
  })
})

describe("the audio history menu", () => {
  const clip = { path: "/a/hola-11-12-26_10-00-00.mp3", name: "hola-11-12-26_10-00-00" }
  const none = { read: () => {}, press: () => {}, clear: () => {}, openCommits: () => {}, closeCommits: () => {}, pressCommit: () => {} }
  const view = { commitsOpen: false, commits: undefined }
  test("reads the clipboard whole or short, lists the narrations kept, and forgets them", () => {
    const said: string[] = []
    const menu = historyMenu(() => ({ ...view, clips: [clip], source: "", speech: "idle", on: { ...none, read: (row) => said.push(row), press: (one) => said.push(one.name), clear: () => said.push("clear") } }))
    const rows = menu.build(80)
    expect(texts(rows).slice(0, 3)).toEqual([" ▶  leer portapapeles", " ✦  resumir portapapeles", " ≡  leer los últimos commits"])
    expect(texts(rows)[3]).toContain("hola")
    expect(texts(rows)[3]).toContain("11-12-26_10-00-00")
    rows[0]?.action?.()
    rows[1]?.action?.()
    rows[3]?.action?.()
    rows.at(-1)?.spans[0]?.action?.()
    expect(said).toEqual(["clipboard", "summary", "hola-11-12-26_10-00-00", "clear"])
  })

  test("marks the row that sounds with ⏸ in yellow and ⏵ once paused, and says so when nothing is kept", () => {
    const playing = historyMenu(() => ({ ...view, clips: [clip], source: clip.path, speech: "playing", on: none })).build(80)
    expect(playing[3]?.spans[0]).toMatchObject({ text: " ⏸︎ ", color: "#ffd43b" })
    expect(playing[0]?.spans[0]?.text).toBe(" ▶ ")
    const paused = historyMenu(() => ({ ...view, clips: [clip], source: "summary", speech: "paused", on: none })).build(80)
    expect(paused[1]?.spans[0]?.text).toBe(" ⏵ ")
    expect(texts(historyMenu(() => ({ ...view, clips: [], source: "", speech: "idle", on: none })).build(120))[3]).toContain("Todavía no hay audios")
  })

  test("the commits row opens the commits' view: back, a row each with ▶, subject, hash and date, newest first", () => {
    const said: string[] = []
    const commits = [
      { hash: "abc1234", subject: "fix: second", message: "fix: second", at: new Date(2026, 11, 14, 9, 4, 7).getTime() },
      { hash: "def5678", subject: "feat: first", message: "feat: first\n\nwhy", at: new Date(2026, 11, 13, 8, 0, 0).getTime() },
    ]
    const on = { ...none, openCommits: () => said.push("open"), closeCommits: () => said.push("back"), pressCommit: (one: { hash: string }) => said.push(one.hash) }
    const closed = historyMenu(() => ({ ...view, clips: [], source: "", speech: "idle", on })).build(80)
    closed[2]?.action?.()
    expect(said).toEqual(["open"])

    const open = historyMenu(() => ({ clips: [clip], source: "", speech: "idle", commitsOpen: true, commits: { kind: "commits", commits }, on })).build(80)
    expect(texts(open)[0]).toBe(" ‹ volver al historial")
    expect(texts(open)[1]).toContain("▶")
    expect(texts(open)[1]).toContain("fix: second")
    expect(texts(open)[1]).toContain("abc1234 26-12-14_09-04-07")
    expect(texts(open)[2]).toContain("def5678 26-12-13_08-00-00")
    expect(texts(open).join("")).not.toContain("hola")
    open[0]?.action?.()
    open[1]?.action?.()
    open[2]?.action?.()
    expect(said).toEqual(["open", "back", "abc1234", "def5678"])
  })

  test("the commit that sounds shows ⏸ in yellow, and the empty views say why", () => {
    const commit = { hash: "abc1234", subject: "fix", message: "fix", at: 0 }
    const playing = historyMenu(() => ({ clips: [], source: "commit:abc1234", speech: "playing", commitsOpen: true, commits: { kind: "commits", commits: [commit] }, on: none })).build(80)
    expect(playing[1]?.spans[0]).toMatchObject({ text: " ⏸︎ ", color: "#ffd43b" })
    const notRepo = historyMenu(() => ({ clips: [], source: "", speech: "idle", commitsOpen: true, commits: { kind: "not-repo" }, on: none })).build(80)
    expect(texts(notRepo)[1]).toBe("  Esta carpeta no es un repositorio git.")
    const empty = historyMenu(() => ({ clips: [], source: "", speech: "idle", commitsOpen: true, commits: { kind: "empty" }, on: none })).build(80)
    expect(texts(empty)[1]).toBe("  Esta carpeta no tiene commits.")
    const failed = historyMenu(() => ({ clips: [], source: "", speech: "idle", commitsOpen: true, commits: { kind: "failed" }, on: none })).build(80)
    expect(texts(failed)[1]).toBe("  No se pudieron leer los commits de esta carpeta.")
  })
})

describe("the microphone menu", () => {
  test("lists the system's default and each microphone by its device, the one in use marked", () => {
    const picked: string[] = []
    const rows = micMenu(() => ({ mics: ["Micrófono (2- JBL Tune)"], mic: "Micrófono (2- JBL Tune)", systemName: "Windows", pick: (name) => picked.push(name) })).build(80)
    expect(texts(rows)).toEqual([" ○ Predeterminado de Windows ", " ● JBL Tune "])
    rows[0]?.action?.()
    expect(picked).toEqual([""])
    expect(texts(micMenu(() => ({ mics: undefined, mic: "", systemName: "Windows", pick: () => {} })).build(80))).toEqual(["Buscando micrófonos…"])
  })
})

describe("the menus of what was copied", () => {
  test("the texts: a row each with its number, its time and its lines, a press pastes it, and 🗑 forgets them", () => {
    const said: string[] = []
    const texts = [
      { id: 2, text: "hola\nmundo", at: "2026-12-11 10:31" },
      { id: 1, text: "uno", at: "2026-12-11 10:30" },
    ]
    const rows = textsMenu(() => ({ texts, systemName: "Windows", paste: (one) => said.push(`paste ${one.id}`), clear: () => said.push("clear") })).build(80)
    const lines = rows.map((row) => row.spans.map((span) => span.text).join(""))
    expect(lines[0]).toBe("01 10:31 · 2 líneas hola ⏎ mundo")
    expect(lines[1]).toBe("02 10:30            uno")
    rows[1]?.action?.()
    rows.at(-1)?.spans[0]?.action?.()
    expect(said).toEqual(["paste 1", "clear"])
    expect(textsMenu(() => ({ texts: [], systemName: "Windows", paste: () => {}, clear: () => {} })).build(80)[0]?.spans[0]?.text).toContain("Todavía no copiaste ningún texto")
    expect(textsMenu(() => ({ texts: [], systemName: "macOS", paste: () => {}, clear: () => {} })).build(80)[0]?.spans[0]?.text).toContain("con este menú abierto")
  })

  test("the images: each picture made small, two pixels a cell, over its number and time; a press pastes it", () => {
    const said: number[] = []
    const image = (id: number, pixels: string[]) => ({ id, path: `/x/${id}.png`, at: "2026-12-11 10:31", width: 2, height: 2, thumb: { width: 2, height: 2, pixels } })
    const images = [image(7, ["ff0000", "ff0000", "0000ff", "0000ff"]), image(6, ["00ff00", "00ff00", "00ff00", "00ff00"])]
    const rows = copiedMenu(() => ({ images, systemName: "Windows", paste: (one) => said.push(one.id), clear: () => said.push(0) })).build(100)
    // One line of cells: red over blue, two cells, then the second image's green over green.
    expect(rows[0]?.spans[0]).toMatchObject({ text: "▀▀", color: "#ff0000", fill: "#0000ff" })
    expect(rows[0]?.spans[2]).toMatchObject({ text: "▀▀", color: "#00ff00", fill: "#00ff00" })
    expect(rows[1]?.spans.map((span) => span.text).join("")).toContain("01 · 10:31")
    expect(rows[1]?.spans.map((span) => span.text).join("")).toContain("02 · 10:31")
    rows[0]?.spans[2]?.action?.()
    rows[1]?.spans[0]?.action?.()
    rows.at(-1)?.spans[0]?.action?.()
    expect(said).toEqual([6, 7, 0])
    expect(copiedMenu(() => ({ images: [], systemName: "Windows", paste: () => {}, clear: () => {} })).build(100)[0]?.spans[0]?.text).toContain("Todavía no copiaste ninguna imagen")
  })
})

describe("the menus' own measures", () => {
  test("the effort menu's title has the color of the level in use, thinking off too", () => {
    const off = effortMenu({ current: "off", pick: () => {} })
    const row = off.build(80).find((one) => one.spans.some((span) => span.text === "off"))
    expect(off.color).toBe(row?.spans.find((span) => span.text === "off")?.color as string)
    expect(effortMenu({ current: "high", pick: () => {} }).color).not.toBe(off.color)
  })

  test("Foco's lines fit the room they are given, narrow too, and count cells, not letters", () => {
    for (const width of [6, 14, 30, 60]) {
      // What each state shows, and the note under them: one span a row. The choices are as long as their names.
      const told = focusMenu({ current: "off", pick: () => {} }).build(width).filter((row) => row.spans.length === 1)
      expect(told.length).toBeGreaterThan(2)
      for (const row of told) expect(cells(row.spans[0]?.text ?? "")).toBeLessThanOrEqual(width)
    }
  })
})
