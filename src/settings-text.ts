/**
 * What ⚙ says and offers that no host draws differently: the setup's steps, the font Claude Desktop needs, the
 * status line's levels and the terminal font's sizes. OpenCode's menus (menus.tsx) and Pi's read it from here.
 */

import type { LevelKey } from "./settings"

/** The setup's steps, each a name the installer reports by and what ⚙ → Instalación calls it. */
export const SETUP_STEPS: ReadonlyArray<readonly [string, string]> = [
  ["uv", "uv, el administrador de Python"],
  ["python", "Entorno de Python 3.12"],
  ["packages", "Voces y dictado (edge-tts, transcribe-cpp)"],
  ["model", "Modelo de dictado Nemotron (~750 MB, local)"],
  ["mics", "Micrófonos"],
  ["voices", "Voces de Edge (internet)"],
  ["sidebar", "Barra lateral de OpenCode, oculta"],
  ["font", "Fuente de iconos (Symbols Nerd Font)"],
  ["fonts", "Fuentes de texto (JetBrains Mono, Meslo)"],
  ["ffmpeg", "ffmpeg (videos que el sistema no reproduce)"],
  ["git", "git (la rama y la actualización)"],
  ["bun", "bun (arma el plugin)"],
  ["remotes", "Otras máquinas por ssh (opcional)"],
  ["access", "Accesibilidad (macOS: pegar imágenes y enviar)"],
  ["groq", "Clave de Groq (la pluma, opcional)"],
]

/**
 * The font Claude Desktop's terminal needs for the Nerd Fonts icons, and where Desktop sets it: Desktop keeps its
 * font in its own storage, which speedy cannot write, so ⚙ says it (OpenCode's, Claude Code's and agy's tab alike).
 */
export const DESKTOP_FONT = "JetBrainsMono NF"
/** What goes before the font's name on its line: the name and " Copiar " after it put it on the clipboard. */
export const DESKTOP_FONT_WHERE = "  Configuración → Apariencia → Code font family: "
/** What a click on the font's name or on " Copiar " says. */
export const DESKTOP_FONT_COPIED = `«${DESKTOP_FONT}» copiado; pegalo en Claude Desktop, en Configuración → Apariencia → Code font family.`
export const DESKTOP_FONT_LINES: readonly string[] = [
  "  Para ver los iconos Nerd Fonts en la terminal de Claude Desktop, en Desktop:",
  `${DESKTOP_FONT_WHERE}${DESKTOP_FONT}`,
  "  El tamaño de letra se cambia ahí, en Code font size: los tamaños de speedy no llegan a Desktop.",
]

/** The color of each level of the status line: where it turns yellow, where red. */
export const LEVEL_COLORS: Record<LevelKey, string> = {
  contextYellow: "#ffd43b",
  contextRed: "#ff6b6b",
  limitYellow: "#ffd43b",
  limitRed: "#ff6b6b",
}
/** Each level's name, and what turning it does beside the color. */
export const LEVEL_LABELS: Record<LevelKey, readonly [string, string]> = {
  contextYellow: ["Contexto usado · amarillo desde", ""],
  contextRed: ["Contexto usado · rojo desde", "⚠  compactar, y el aviso"],
  limitYellow: ["Límite usado · amarillo desde", ""],
  limitRed: ["Límite usado · rojo desde", "⚠  y el aviso"],
}

/** The sizes, in points, the terminal's font can be set to from the settings. */
export const FONT_SIZES = [8, 9, 10, 11, 12, 13, 14, 16] as const
/** The size a font is set at when none was picked yet. */
export const DEFAULT_FONT_SIZE = 12
