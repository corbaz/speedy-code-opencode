import { describe, expect, test } from "bun:test"

import { cells } from "../src/footer"
import { DEFAULT_SETTINGS, cloneSettings, movePart } from "../src/settings"
import { PI_SETUP_STEPS, beside, settingsMenu, socialsMenu, wrapItems, type SettingsMenuInput } from "../pi/settings-menu"

const line = (row: { spans: readonly { text: string }[] }) => row.spans.map((span) => span.text).join("")

const input = (over: Partial<SettingsMenuInput> = {}, said: string[] = []): SettingsMenuInput => ({
  tab: "bar",
  settings: cloneSettings(DEFAULT_SETTINGS),
  checks: {},
  installing: false,
  setupLog: [],
  note: "",
  hostName: "Pi",
  on: {
    tab: (tab) => said.push(`tab ${tab}`),
    runSetup: (what = "all") => said.push(`setup ${what}`),
    toggleBar: () => said.push("bar"),
    toggleIcons: () => said.push("icons"),
    stepCommits: (delta) => said.push(`commits ${delta}`),
    toggleLabels: () => said.push("labels"),
    setFont: (family, size) => said.push(`font ${family} ${size}`),
    adjustLevel: (key, delta) => said.push(`level ${key} ${delta}`),
    movePart: (key, delta) => said.push(`move ${key} ${delta}`),
    resetBar: () => said.push("reset"),
    editSocial: (key) => said.push(`edit ${key}`),
    addAccount: (id) => said.push(`add ${id}`),
    removeAccount: (key) => said.push(`remove ${key}`),
    hostConfig: () => said.push("config"),
    copyDesktopFont: () => said.push("copy font"),
  },
  ...over,
})
const press = (rows: ReturnType<ReturnType<typeof settingsMenu>["build"]>, text: string): void => {
  for (const row of rows) {
    const span = row.spans.find((one) => one.text === text && one.action)
    if (span) return span.action?.()
  }
  throw new Error(`no button ${text}`)
}

describe("the settings menu", () => {
  test("opens with the four tabs, the open one marked, the host's own named after it", () => {
    const said: string[] = []
    const rows = settingsMenu(() => input({ hostName: "Gentle Shell" }, said)).build(160)
    expect(line(rows[0] as never)).toBe(" Instalación    ▸ Barra de Estado    Redes Sociales    Gentle Shell   ")
    rows[0]?.spans[0]?.action?.()
    expect(said).toEqual(["tab setup"])
  })

  test("Instalación lists Pi's steps with what each found, and runs the setup three ways", () => {
    const said: string[] = []
    const rows = settingsMenu(() => input({ tab: "setup", checks: { uv: { state: "ok", detail: "listo" }, model: { state: "fail", detail: "falta" } }, setupLog: ["bajando"] }, said)).build(160)
    expect(PI_SETUP_STEPS.some(([name]) => name === "sidebar")).toBe(false)
    // Where OpenCode hides its side panel, Pi says whether speedy is in each home's list of extensions.
    expect(PI_SETUP_STEPS.find(([name]) => name === "pi")?.[1]).toBe("speedy-code en Pi y Gentle Shell")
    expect(PI_SETUP_STEPS.findIndex(([name]) => name === "pi")).toBe(PI_SETUP_STEPS.findIndex(([name]) => name === "voices") + 1)
    expect(rows.filter((row) => /^ [·…✔✘] /.test(line(row))).length).toBe(PI_SETUP_STEPS.length)
    expect(line(rows[2] as never)).toMatch(/^ ✔  uv, el administrador de Python\s+listo$/)
    expect(rows.some((row) => /^ ✘  Modelo de dictado.*falta$/.test(line(row)))).toBe(true)
    press(rows, " Instalar / reparar todo ")
    press(rows, " Instalar sin dictado (750 MB menos) ")
    press(rows, " Desinstalar ")
    expect(said).toEqual(["setup all", "setup lean", "setup remove"])
    expect(line(rows.at(-1) as never)).toBe("   bajando")
    expect(settingsMenu(() => input({ tab: "setup", installing: true })).build(160).some((row) => line(row).includes(" Instalando… "))).toBe(true)
  })

  test("Barra de Estado shows what is in use and changes it: the line, the icons, the labels, the font, the levels, the order", () => {
    const said: string[] = []
    const rows = settingsMenu(() => input({}, said)).build(160)
    expect(rows.some((row) => line(row).startsWith(" ▤  Barra speedy-code       ● activa"))).toBe(true)
    expect(rows.some((row) => line(row).includes("○ emojis"))).toBe(true)
    press(rows, " Ocultar la barra ")
    press(rows, " Usar Nerd Fonts ")
    press(rows, " Ocultar labels ")
    press(rows, " Meslo ")
    press(rows, " 14 ")
    press(rows, " Restaurar los valores por defecto ")
    rows.find((row) => line(row).startsWith("Contexto usado · rojo desde"))?.spans.find((span) => span.text === " + ")?.action?.()
    rows.find((row) => line(row).includes(" 2 "))?.spans.find((span) => span.text === " ▲ ")?.action?.()
    expect(said.slice(0, 6)).toEqual(["bar", "icons", "labels", "font meslo 12", "font jetbrains 14", "reset"])
    expect(said[6]).toBe("level contextRed 5")
    expect(said[7]).toMatch(/^move \w+ -1$/)
    // The first part cannot go up: its ▲ does nothing.
    expect(rows.find((row) => line(row).includes(" 1 "))?.spans.find((span) => span.text === " ▲ ")?.action).toBeUndefined()
  })

  test("the plan's windows have their place and their colors, as in OpenCode; the line's first part is the program's version", () => {
    const text = settingsMenu(() => input()).build(160).map(line).join("\n")
    for (const name of ["Límite de 5 horas", "Límite semanal", "Límite mensual"]) expect(text).toContain(name)
    expect(text).toContain("Límite usado · amarillo desde")
    expect(text).toContain("Versión de Pi")
    expect(text).not.toContain("OpenCode")
    expect(text).toContain("Contexto usado · rojo desde")
    const inGentle = settingsMenu(() => input({ hostName: "Gentle Shell" })).build(160).map(line).join("\n")
    expect(inGentle).toContain("Versión de Gentle Shell")
    expect(inGentle).not.toContain("Versión de Pi")
  })

  test("every part of the line has its row in the priorities, in the saved order, and its arrows move that part", () => {
    const said: string[] = []
    const rows = settingsMenu(() => input({}, said)).build(160)
    const order = DEFAULT_SETTINGS.barOrder
    for (let place = 1; place <= order.length; place++) expect(rows.some((row) => new RegExp(`(^|\\s)${place} \\S`).test(line(row)))).toBe(true)
    rows.find((row) => line(row).includes("Límite semanal"))?.spans.find((span) => span.text === " ▼ ")?.action?.()
    expect(said).toEqual(["move seven_day 1"])
  })

  test("no row is wider than the menu, wide or narrow, on any tab", () => {
    for (const tab of ["setup", "bar", "socials", "host"] as const) {
      for (const width of [40, 60, 80, 120, 200]) {
        for (const row of settingsMenu(() => input({ tab })).build(width)) expect(row.spans.reduce((sum, span) => sum + cells(span.text), 0)).toBeLessThanOrEqual(width)
      }
    }
  })

  test("Redes Sociales has a row per account: its name edits it, + adds another, − takes an added one away", () => {
    const said: string[] = []
    const settings = cloneSettings(DEFAULT_SETTINGS)
    settings.socials = { ...settings.socials, github: "corbaz", "github#2": "otra" }
    const rows = settingsMenu(() => input({ tab: "socials", settings }, said)).build(90)
    const first = rows.find((row) => line(row).includes("GitHub"))
    expect(line(first as never)).toContain("https://github.com/corbaz")
    first?.spans[0]?.action?.()
    first?.spans.find((span) => span.text.startsWith("corbaz"))?.action?.()
    rows.find((row) => line(row).includes("cuenta 2"))?.spans[0]?.action?.()
    expect(said).toEqual(["add github", "edit github", "remove github#2"])
  })

  test("the host's tab opens its own settings and copies the font Claude Desktop needs", () => {
    const said: string[] = []
    const rows = settingsMenu(() => input({ tab: "host" }, said)).build(120)
    press(rows, " 🔧 Configuración de Pi ")
    press(rows, " Copiar ")
    expect(said).toEqual(["config", "copy font"])
  })

  test("what a button just did is said under the open tab, and nothing is there otherwise", () => {
    const rows = settingsMenu(() => input({ tab: "host", note: "«JetBrainsMono NF» copiado" })).build(120)
    expect(line(rows.at(-1) as never)).toBe(" «JetBrainsMono NF» copiado")
    expect(line(settingsMenu(() => input({ tab: "host" })).build(120).at(-1) as never)).not.toContain("copiado")
  })
})

describe("the networks of the bar", () => {
  test("lists the accounts that build a link, a press opening one; with none it says where to add them", () => {
    const opened: string[] = []
    const rows = socialsMenu(() => ({ socials: { github: "corbaz", x: "" }, open: (key) => opened.push(key) })).build(100)
    expect(rows.length).toBe(1)
    expect(line(rows[0] as never)).toContain("GitHub")
    rows[0]?.spans[2]?.action?.()
    expect(opened).toEqual(["github"])
    expect(line(socialsMenu(() => ({ socials: {}, open: () => {} })).build(100)[0] as never)).toContain("Todavía no hay redes")
  })
})

describe("the rows' layout", () => {
  test("items go on to a next line where the room ends, a blank between two on a line", () => {
    const items = ["aaaa", "bbbb", "cccc"].map((text) => ({ text }))
    expect(wrapItems(items, 9).map((one) => one.map((span) => span.text).join(""))).toEqual(["aaaa bbbb", "cccc"])
    expect(wrapItems(items, 100).length).toBe(1)
  })

  test("two tables stand side by side, the left one's rows made one width", () => {
    const rows = beside([{ spans: [{ text: "ab" }] }], [{ spans: [{ text: "x" }] }, { spans: [{ text: "y" }] }], 4, 2)
    expect(rows.map(line)).toEqual(["ab    x", "      y"])
  })
})

describe("the Commits setting (S7)", () => {
  test("sits right after Iconos, says Narrador by default or the language's Spanish name, and its two buttons step it", () => {
    const said: string[] = []
    const rows = settingsMenu(() => input({}, said)).build(160)
    const lines = rows.map(line)
    const icons = lines.findIndex((text) => text.includes("Iconos"))
    expect(lines[icons + 1]).toContain("Commits")
    expect(lines[icons + 1]).toContain("○ Narrador")
    expect(lines[icons + 1]).toContain("idioma en que se leen los commits")
    press(rows, " ‹ ")
    press(rows, " › ")
    expect(said).toEqual(["commits -1", "commits 1"])
    const set = cloneSettings(DEFAULT_SETTINGS)
    set.commits = "en"
    const named = settingsMenu(() => input({ settings: set }, said)).build(160).map(line)
    expect(named.find((text) => text.includes("Commits"))).toContain("● Inglés")
  })
})
