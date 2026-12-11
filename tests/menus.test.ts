import { describe, expect, test } from "bun:test"

import { DESKTOP_FONT, DESKTOP_FONT_COPIED, DESKTOP_FONT_LINES, DESKTOP_FONT_WHERE, INITIAL_MENU, SETUP_STEPS, folderName, menuHeading } from "../src/menus"
import { DEFAULT_SETTINGS, cloneSettings, settingsFromSaved } from "../src/settings"

describe("menuHeading", () => {
  const settings = cloneSettings(DEFAULT_SETTINGS)

  test("the voice menu is titled with the voice narrating now, in its language color", () => {
    expect(menuHeading("voices", settings)).toEqual({ title: "Voz: Victor (Español - Puerto Rico)", color: "#ff6b6b" })
  })

  test("every other menu has its own title", () => {
    expect(menuHeading("history", settings).title).toBe("📎 Historial de Audios")
    expect(menuHeading("mic", settings).title).toBe("Micrófono")
    expect(menuHeading("texts", settings)).toEqual({ title: "📥 Historial de Textos", color: "#63e6be" })
    expect(menuHeading("copied", settings)).toEqual({ title: "🖼️ Historial de Imágenes", color: "#b197fc" })
    expect(menuHeading("more", settings).title).toBe("Más")
    expect(menuHeading("settings", settings).title).toBe("Configuración")
    expect(menuHeading("socials", settings).title).toBe("Redes Sociales")
    expect(menuHeading("new", settings)).toEqual({ title: "+ Nuevo Chat", color: "#51cf66" })
  })
})

describe("menu state", () => {
  test("starts closed, on the networks tab", () => {
    expect(INITIAL_MENU.open).toBe("")
    expect(INITIAL_MENU.settingsTab).toBe("socials")
  })

  test("the installer steps are the ones the installer reports", () => {
    expect(SETUP_STEPS.map(([name]) => name)).toEqual(["uv", "python", "packages", "model", "mics", "voices", "sidebar", "font", "fonts", "ffmpeg", "git", "bun", "remotes", "access", "groq"])
  })
})

describe("the status line switch", () => {
  test("is on unless it was switched off", () => {
    expect(DEFAULT_SETTINGS.statusBar).toBe(true)
    expect(settingsFromSaved({ statusBar: false }).statusBar).toBe(false)
    expect(settingsFromSaved({ statusBar: "no" }).statusBar).toBe(true)
  })
})

describe("folderName", () => {
  test("the + menu opened by 📍 names the session after the folder: its last part, a disk by its letter", () => {
    expect(folderName("C:\\www\\alfajor")).toBe("alfajor")
    expect(folderName("C:\\www\\alfajor\\")).toBe("alfajor")
    expect(folderName("/Users/ana/proyecto con espacio")).toBe("proyecto con espacio")
    expect(folderName("C:\\")).toBe("C")
    expect(folderName("")).toBe("")
    expect(INITIAL_MENU.newFolder).toBe("")
  })
})

test("DESKTOP_FONT_LINES: ⚙ → OpenCode says the Nerd Font Claude Desktop's terminal needs and where Desktop sets it", () => {
  expect(DESKTOP_FONT).toBe("JetBrainsMono NF")
  expect(DESKTOP_FONT_LINES.join("\n")).toContain("Configuración → Apariencia → Code font family: JetBrainsMono NF")
  expect(DESKTOP_FONT_LINES.join("\n")).toContain("Code font size")
  // The name stands alone after where it goes, so a click on it (or on Copiar) copies the name and nothing else.
  expect(DESKTOP_FONT_LINES[1]).toBe(DESKTOP_FONT_WHERE + DESKTOP_FONT)
  expect(DESKTOP_FONT_COPIED).toContain("«JetBrainsMono NF» copiado")
})
