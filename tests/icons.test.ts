import { describe, expect, test } from "bun:test"

import { cells, footerControls } from "../src/footer"
import { NERD_COLORS, NERD_ICONS, fontFolders, iconText, isNerdFontFile, nerdText, startIcons } from "../src/icons"

describe("the Nerd Fonts icons", () => {
  test("every glyph is one character of the basic private use area", () => {
    for (const glyph of Object.values(NERD_ICONS)) {
      expect(glyph).toHaveLength(1)
      const code = glyph.codePointAt(0) ?? 0
      expect(code >= 0xe000 && code <= 0xf8ff).toBe(true)
    }
  })

  test("an emoji gives way to its glyph, and the label keeps its width", () => {
    expect(nerdText(" 📋 ")).toBe("   ")
    expect(nerdText(" 🖼️ imagen ")).toBe("   imagen ")
    expect(nerdText(" ⚙️ ")).toBe("   ")
    for (const label of [" 📋 ", " 🖼️ imagen ", " ⚙️ ", " 🗣  Victor · ES ▾", " 👁️ "]) {
      expect(cells(nerdText(label))).toBe(cells(label))
    }
  })

  test("a one-cell sign's glyph brings the cell it spills over", () => {
    // The commits row's sign has its glyph too: with glyphs its name starts where the rows of ▶ and ✦ start theirs.
    expect(nerdText(" ≡ ")).toBe(nerdText(" ▶ ").replace("\uf04b", "\uf03a"))
    for (const sign of [" ▶ ", " ✦ "]) expect(cells(nerdText(" ≡ "))).toBe(cells(nerdText(sign)))
    expect(nerdText(" × ")).toBe(" \uea76 ")
    expect(nerdText(" ⏸\ufe0e ")).toBe(" \uf04c  ")
    expect(nerdText("✔ listo · ⚠  compactar")).toBe("\uf00c  listo · \uf071   compactar")
    // The settings' signs grow alike, so their names stay in one column: ▤, ◈ and ⓘ.
    for (const label of [" ⏳ ", " ✔ ", " ▤  Barra speedy-code ", " ◈  Iconos ", " ⓘ  Ver labels "]) expect(cells(nerdText(label))).toBe(cells(label) + 1)
  })

  test("text without emojis is left as it is, and so is everything with the emoji set", () => {
    expect(nerdText(" Redes Sociales ▾ ")).toBe(" Redes Sociales ▾ ")
    expect(iconText(" 📋 ", "emoji")).toBe(" 📋 ")
    expect(iconText(" 📋 ", "nerd")).toBe("   ")
  })
})

describe("the footer with each icon set", () => {
  const base = { narrator: true, speech: "idle", listening: "off" } as const
  const named = (icons: "emoji" | "nerd" | undefined, name: string) =>
    footerControls({ ...base, icons }).find((control) => control.name === name)

  test("emojis by default, with the exit as ×", () => {
    expect(named(undefined, "copy")?.text).toBe(" 📋 ")
    expect(named(undefined, "exit")?.text).toBe(" × ")
    expect(named("emoji", "copy")?.color).toBe("#adb5bd")
  })

  test("with Nerd Fonts every tool is a glyph in its own color, as wide as it is drawn", () => {
    const emoji = footerControls({ ...base, icons: "emoji" })
    const nerd = footerControls({ ...base, icons: "nerd" })
    expect(nerd.map((control) => control.name)).toEqual(emoji.map((control) => control.name))
    for (const control of nerd) expect(control.width).toBe(cells(control.text))
    expect(named("nerd", "copy")?.width).toBe(named("emoji", "copy")?.width)
    expect(named("nerd", "copy")?.text).toBe("   ")
    expect(named("nerd", "copy")?.color).toBe(NERD_COLORS.copy)
    expect(named("nerd", "exit")?.text).toBe(" \uea76 ")
    // 🧹 as a broom, in its own color, as Claude Code draws it.
    expect(named("nerd", "closeall")?.text).toBe(" \uede4  ")
    expect(named("nerd", "closeall")?.color).toBe("#ffa94d")
    expect(named("nerd", "copy")?.panel).toBe("   Copiar Selección ")
    // No emoji is left in what the footer draws.
    for (const control of nerd) expect(/[\u{1f000}-\u{1ffff}]/u.test(control.text)).toBe(false)
  })

  test("the microphone keeps its glyph and says its state by its color", () => {
    const on = footerControls({ ...base, listening: "on", icons: "nerd" }).find((control) => control.name === "mic")
    expect(on?.text).toBe("  ")
    expect(on?.color).toBe("#ff6b6b")
  })
})

describe("the icons a session starts with", () => {
  test("Nerd Fonts glyphs whenever a Nerd Font is installed, whatever was chosen before; else as chosen", () => {
    expect(startIcons("emoji", true)).toBe("nerd")
    expect(startIcons(undefined, true)).toBe("nerd")
    expect(startIcons(undefined, false)).toBe("emoji")
    expect(startIcons("emoji", false)).toBe("emoji")
    // A terminal whose own font is a Nerd Font, with none installed apart.
    expect(startIcons("nerd", false)).toBe("nerd")
  })

  test("a Nerd Font is looked for in the user's fonts and in the system's", () => {
    expect(fontFolders("win32", "C:/Users/me", "C:/Users/me/AppData/Local")).toEqual([
      "C:/Users/me/AppData/Local/Microsoft/Windows/Fonts",
      "C:/Windows/Fonts",
    ])
    expect(fontFolders("darwin", "/Users/me")).toEqual(["/Users/me/Library/Fonts", "/Library/Fonts"])
    expect(isNerdFontFile("SymbolsNerdFontMono-Regular.ttf")).toBe(true)
    expect(isNerdFontFile("JetBrainsMonoNerdFont-Bold.ttf")).toBe(true)
    expect(isNerdFontFile("consola.ttf")).toBe(false)
  })
})
