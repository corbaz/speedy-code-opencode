/**
 * ⚙ in Pi: the tabs Claude Code's, OpenCode's and agy's settings have (the setup and its checks, the status
 * line, the networks, the host's own), and the footer's menu of networks. Rows built from what they show and
 * what a click does: nothing here knows Pi.
 */

import { DISABLED_COLOR, LABEL_FILL, cells } from "../src/footer"
import { BAR_PARTS, FONT_FAMILIES, LEVEL_KEYS, type BarPart, type FontFamily, type LevelKey, type SpeedySettings } from "../src/settings"
import { DEFAULT_FONT_SIZE, DESKTOP_FONT, DESKTOP_FONT_LINES, DESKTOP_FONT_WHERE, FONT_SIZES, LEVEL_COLORS, LEVEL_LABELS, SETUP_STEPS } from "../src/settings-text"
import { SOCIALS, accountLabel, accountUrl, accountsOf, type Social } from "../src/socials"
import { MUTED, TEXT, type MenuSpec, type Row, type Span } from "./menu"
import { cut } from "./paint"

export type SettingsTab = "setup" | "bar" | "socials" | "host"

/** What a step of the setup found: nothing yet, at work, there, or missing; and what it says of it. */
export interface SetupCheck {
  readonly state: "" | "working" | "ok" | "fail"
  readonly detail: string
}

/**
 * The setup's steps that mean something in Pi. OpenCode's side panel is OpenCode's alone; in its place, whether
 * speedy is in the list of extensions of each home, Pi's and Gentle Shell's (setup/pi_extension.py).
 */
export const PI_SETUP_STEPS: ReadonlyArray<readonly [string, string]> = SETUP_STEPS.map((step) =>
  step[0] === "sidebar" ? (["pi", "speedy-code en Pi y Gentle Shell"] as const) : step,
)

/**
 * The status line's parts Pi can fill. The plan's windows (5 hours, the week, the month) are told by no call of
 * Pi's, so its line never has them, and ⚙ offers neither their place nor their colors.
 */
export const isPiPart = (key: BarPart): boolean => key !== "five_hour" && key !== "seven_day" && key !== "monthly"
const PI_LEVELS = LEVEL_KEYS.filter((key) => !key.startsWith("limit"))
/** A part's name in ⚙: the line opens with Pi's version, not OpenCode's. */
const partName = (key: BarPart): string => (key === "core" ? "Versión de Pi" : (BAR_PARTS.find(([part]) => part === key)?.[1] ?? key))

/**
 * A part moved one place among the ones Pi shows: the ones it does not show keep their place in the saved
 * order (OpenCode's port reads the same shape), and are stepped over.
 */
export function moveShown(order: readonly BarPart[], key: BarPart, delta: -1 | 1, move: (order: readonly BarPart[], key: BarPart, delta: -1 | 1) => BarPart[]): BarPart[] {
  const placeOf = (list: readonly BarPart[]): number => list.filter(isPiPart).indexOf(key)
  const target = placeOf(order) + delta
  let moved = [...order]
  if (placeOf(order) < 0 || target < 0 || target >= order.filter(isPiPart).length) return moved
  for (let step = 0; step < order.length && placeOf(moved) !== target; step++) moved = move(moved, key, delta)
  return moved
}

export interface SettingsMenuInput {
  readonly tab: SettingsTab
  readonly settings: SpeedySettings
  readonly checks: Readonly<Record<string, SetupCheck>>
  readonly installing: boolean
  readonly setupLog: readonly string[]
  /** What a button just did, said under the open tab: a notice of Pi's is drawn behind the menu. */
  readonly note: string
  /** The program's name, for its own tab: Pi, or Gentle Shell. */
  readonly hostName: string
  readonly on: {
    tab(tab: SettingsTab): void
    runSetup(what?: "all" | "lean" | "remove"): void
    toggleBar(): void
    toggleIcons(): void
    toggleLabels(): void
    setFont(family: FontFamily, size: number): void
    adjustLevel(key: LevelKey, delta: number): void
    movePart(key: BarPart, delta: -1 | 1): void
    resetBar(): void
    editSocial(key: string): void
    addAccount(id: string): void
    removeAccount(key: string): void
    hostConfig(): void
    copyDesktopFont(): void
  }
}

const BLACK = "#000000"
const GREEN = "#51cf66"
const GRAY = "#868e96"
const ORANGE = "#ffa94d"
const PRIORITY_COLOR = "#74c0fc"
const NAME_WIDTH = 28
const STATE_WIDTH = 27
/** The glyphs themselves, whatever the set: they tell whether the terminal's font has them. */
const NERD_PROOF = "  prueba:      "
const NERD_HINT = "(¿cuadrados? falta una Nerd Font)"
const MARKS = { "": ["·", GRAY], working: ["…", "#ffd43b"], ok: ["✔", GREEN], fail: ["✘", "#ff6b6b"] } as const

const blank: Row = { spans: [] }
const widthOf = (spans: readonly Span[]): number => spans.reduce((sum, span) => sum + cells(span.text), 0)
const pad = (text: string, width: number): string => {
  const fitted = cells(text) > width ? cut(text, width) : text
  return fitted + " ".repeat(Math.max(0, width - cells(fitted)))
}
/** A button: black on its color. */
const button = (text: string, fill: string, action: () => void): Span => ({ text, color: BLACK, bold: true, fill, action })

/** Items one after another, a blank between two, going on to a next line where `room` ends. */
export function wrapItems(items: readonly Span[], room: number): Span[][] {
  const lines: Span[][] = [[]]
  let used = 0
  for (const item of items) {
    const size = cells(item.text)
    const gap = used > 0 ? 1 : 0
    if (used > 0 && used + gap + size > room) {
      lines.push([])
      used = 0
    }
    const line = lines.at(-1) as Span[]
    if (used > 0) line.push({ text: " " })
    line.push(item)
    used += (used > 0 ? 1 : 0) + size
  }
  return lines
}

/** Two tables side by side: the left one's rows made `leftWidth` cells wide, `gap` blanks, then the right one's. */
export function beside(left: readonly Row[], right: readonly Row[], leftWidth: number, gap: number): Row[] {
  return Array.from({ length: Math.max(left.length, right.length) }, (_, index): Row => {
    const spans = left[index]?.spans ?? []
    return { spans: [...spans, { text: " ".repeat(Math.max(0, leftWidth - widthOf(spans)) + gap) }, ...(right[index]?.spans ?? [])] }
  })
}

/**
 * A setting as a table's row: its name in 28 cells, what is in use in 27, then what changes it, going on to
 * the next line where the room ends; with too little room, under the name.
 */
function settingRows(inside: number, isNarrow: boolean, name: string, tint: string, state: string, isOn: boolean, items: readonly Span[], isLast = false): Row[] {
  const room = inside - NAME_WIDTH - STATE_WIDTH
  const isStacked = isNarrow || room < cells(" Usar barra speedy-code ")
  const color = isOn ? GREEN : GRAY
  let rows: Row[]
  if (isStacked) {
    rows = cells(name) + 2 + cells(state) <= inside ? [{ spans: [{ text: `${name}  `, color: tint, bold: true }, { text: state, color, bold: true }] }] : [{ spans: [{ text: name, color: tint, bold: true }] }, { spans: [{ text: ` ${state}`, color, bold: true }] }]
    rows.push(...wrapItems(items, inside - 1).map((line): Row => ({ spans: [{ text: " " }, ...line] })))
  } else {
    const lead: Span[] = [{ text: pad(name, NAME_WIDTH), color: tint, bold: true }, { text: pad(state, STATE_WIDTH), color, bold: true }]
    const lines = wrapItems(items, room)
    rows = lines.map((line, index): Row => ({ spans: [...(index === 0 ? lead : [{ text: " ".repeat(NAME_WIDTH + STATE_WIDTH) }]), ...line] }))
  }
  if (isStacked || isLast) rows.push(blank)
  return rows
}

function setupRows(input: SettingsMenuInput, inside: number, isNarrow: boolean): Row[] {
  const rows = PI_SETUP_STEPS.map(([name, label]): Row => {
    const check = input.checks[name] ?? { state: "", detail: "" }
    const [mark, color] = MARKS[check.state]
    const spans: Span[] = [
      { text: pad(` ${mark}`, CHECK_MARK_CELLS), color, bold: true },
      { text: pad(label, isNarrow ? inside - CHECK_MARK_CELLS : CHECK_LABEL_CELLS), color: check.state === "fail" ? MARKS.fail[1] : "#74c0fc", bold: true },
    ]
    if (!isNarrow) spans.push({ text: cut(check.detail, Math.max(0, inside - CHECK_MARK_CELLS - CHECK_LABEL_CELLS)), color: check.state === "" ? MUTED : color })
    return { spans }
  })
  const buttons = [
    button(input.installing ? " Instalando… " : " Instalar / reparar todo ", input.installing ? "#ffd43b" : GREEN, () => input.on.runSetup()),
    button(" Instalar sin dictado (750 MB menos) ", "#74c0fc", () => input.on.runSetup("lean")),
    button(" Desinstalar ", "#ff6b6b", () => input.on.runSetup("remove")),
  ]
  return [...rows, blank, ...wrapItems(buttons, inside).map((spans): Row => ({ spans })), ...input.setupLog.map((line): Row => ({ spans: [{ text: cut(`   ${line}`, inside), color: MUTED }] }))]
}

function tablesRows(input: SettingsMenuInput, inside: number, isNarrow: boolean): Row[] {
  const levels = input.settings.barLevels
  const order = input.settings.barOrder.filter(isPiPart)
  const nameWidth = Math.min(26, Math.max(10, inside - 12))
  const isSide = !isNarrow && inside >= 38 + 12 + 4 + 3 + nameWidth + 1 + 7
  const reset = button(" Restaurar los valores por defecto ", "#4dabf7", () => input.on.resetBar())
  const colors = PI_LEVELS.map((key): Row => {
    const color = LEVEL_COLORS[key]
    const [label, note] = LEVEL_LABELS[key]
    const text = isNarrow ? label.replace(" usado", "").replace(" desde", "") : label
    const number = `${levels[key]}%`
    const before = Math.floor((6 - number.length) / 2)
    const spans: Span[] = [
      { text: pad(text, isNarrow ? 22 : 38), color, bold: true },
      button(" − ", color, () => input.on.adjustLevel(key, -5)),
      { text: " ".repeat(before) + number + " ".repeat(Math.max(0, 6 - before - number.length)), color, bold: true },
      button(" + ", color, () => input.on.adjustLevel(key, 5)),
    ]
    if (!isNarrow && !isSide && note) spans.push({ text: `  ${note}`, color })
    return { spans }
  })
  const priorities = order.map((key, index): Row => {
    const arrow = (glyph: string, delta: -1 | 1, isOn: boolean): Span => (isOn ? button(glyph, PRIORITY_COLOR, () => input.on.movePart(key, delta)) : { text: glyph, color: DISABLED_COLOR })
    return {
      spans: [
        { text: `${`${index + 1}`.padStart(2)} `, color: PRIORITY_COLOR, bold: true },
        { text: `${pad(partName(key), nameWidth)} `, color: TEXT },
        arrow(" ▲ ", -1, index > 0),
        { text: " " },
        arrow(" ▼ ", 1, index < order.length - 1),
      ],
    }
  })
  const title: Row = { spans: [{ text: "COLORES", color: MUTED, bold: true }] }
  const priorityTitle: Row = { spans: [{ text: "PRIORIDAD AL ACHICARSE", color: MUTED, bold: true }] }
  if (isSide) return beside([{ spans: [...title.spans, { text: "  " }, reset] }, ...colors], [priorityTitle, ...priorities], 50, 4)
  return [title, ...colors, blank, priorityTitle, ...priorities, blank, { spans: [reset] }]
}

function barRows(input: SettingsMenuInput, inside: number, isNarrow: boolean): Row[] {
  const { settings, on } = input
  const isNerd = settings.icons === "nerd"
  const room = inside - NAME_WIDTH - STATE_WIDTH
  const size = settings.fontSize
  const familyName = FONT_FAMILIES.find(([id]) => id === settings.fontFamily)?.[1] ?? settings.fontFamily
  const icons: Span[] = [button(isNerd ? " Volver a los emojis " : " Usar Nerd Fonts ", isNerd ? GRAY : "#b197fc", on.toggleIcons), { text: NERD_PROOF, color: "#b197fc" }]
  if (!isNarrow && room >= cells(NERD_HINT) + 1) icons.push({ text: NERD_HINT, color: MUTED })
  return [
    ...settingRows(inside, isNarrow, " ▤  Barra speedy-code ", "#4dabf7", settings.statusBar ? "● activa" : "○ inactiva", settings.statusBar, [
      button(settings.statusBar ? " Ocultar la barra " : " Usar barra speedy-code ", settings.statusBar ? GRAY : "#4dabf7", on.toggleBar),
    ]),
    ...settingRows(inside, isNarrow, " ◈  Iconos ", "#b197fc", isNerd ? "● Nerd Fonts" : "○ emojis", isNerd, icons),
    ...settingRows(inside, isNarrow, " ⓘ  Ver labels ", LABEL_FILL, settings.labels ? "● al pasar el mouse" : "○ ocultas", settings.labels, [
      button(settings.labels ? " Ocultar labels " : " Mostrar labels ", settings.labels ? GRAY : LABEL_FILL, on.toggleLabels),
    ]),
    ...settingRows(
      inside,
      isNarrow,
      " Aa  Fuente de la terminal ",
      ORANGE,
      size ? `● ${familyName} · ${size} pt` : "○ la de tu terminal",
      size > 0,
      FONT_FAMILIES.map(([id, name]) => button(` ${name} `, size && settings.fontFamily === id ? GREEN : ORANGE, () => on.setFont(id, size || DEFAULT_FONT_SIZE))),
    ),
    ...settingRows(
      inside,
      isNarrow,
      "     Tamaño en puntos ",
      ORANGE,
      "",
      false,
      FONT_SIZES.map((one) => button(` ${String(one).padStart(2)} `, size === one ? GREEN : ORANGE, () => on.setFont(settings.fontFamily, one))),
      true,
    ),
    ...tablesRows(input, inside, isNarrow),
  ]
}

/** A step of the setup as a row: its mark, then its name; what it says goes after them. */
const CHECK_MARK_CELLS = 4
const CHECK_LABEL_CELLS = 47

/** The cells of a network's row before its link: + or −, its badge, its name, its user name. */
const SIGN_CELLS = 4
const BADGE_CELLS = 5
const NETWORK_CELLS = 12
const HANDLE_CELLS = 28
const SOCIAL_FIXED = SIGN_CELLS + BADGE_CELLS + NETWORK_CELLS + HANDLE_CELLS
/** The least a link is shown in, where two tables stand side by side, and the cells between them. */
const LINK_LEAST = 26
const TABLES_GAP = 3

function socialRows(input: SettingsMenuInput, inside: number, isNarrow: boolean): Row[] {
  const users = input.settings.socials
  const all = SOCIALS.flatMap((social) => accountsOf(users, social.id).map((key, index) => ({ social, key, index })))
  // Two tables side by side where the width holds them.
  const tables = inside >= (SOCIAL_FIXED + LINK_LEAST) * 2 + TABLES_GAP ? 2 : 1
  const linkWidth = tables === 2 ? Math.floor((inside - TABLES_GAP) / 2) - SOCIAL_FIXED : Math.max(10, inside - SOCIAL_FIXED)
  const tableWidth = isNarrow ? SIGN_CELLS + BADGE_CELLS + HANDLE_CELLS : SOCIAL_FIXED + linkWidth
  const head: Row = { spans: [{ text: pad(pad(" Red", SIGN_CELLS + BADGE_CELLS + (isNarrow ? 0 : NETWORK_CELLS)) + pad("Usuario", HANDLE_CELLS) + (isNarrow ? "" : "Link"), tableWidth), color: BLACK, bold: true, fill: "#f783ac" }] }
  const rowOf = (row: { social: Social; key: string; index: number }): Row => {
    const handle = users[row.key] ?? ""
    const link = accountUrl(row.key, handle)
    const isFirst = row.index === 0
    const spans: Span[] = [
      isFirst ? { text: pad(" + ", 4), color: row.social.color, bold: true, action: () => input.on.addAccount(row.social.id) } : { text: pad(" − ", 4), color: "#ff6b6b", bold: true, action: () => input.on.removeAccount(row.key) },
      { text: pad(accountLabel(row.social.badge, row.key), 5), color: isFirst ? row.social.color : MUTED, bold: true },
    ]
    if (!isNarrow) spans.push({ text: pad(isFirst ? row.social.name : `  cuenta ${row.index + 1}`, NETWORK_CELLS), color: isFirst ? row.social.color : MUTED, bold: isFirst })
    spans.push({ text: pad(handle || "usuario ✎", HANDLE_CELLS), color: handle ? TEXT : GRAY, action: () => input.on.editSocial(row.key) })
    if (!isNarrow) spans.push({ text: cut(link || "—", linkWidth), color: link ? row.social.color : MUTED })
    return { spans }
  }
  if (tables === 1) return [head, ...all.map(rowOf)]
  const per = Math.ceil(all.length / 2)
  return beside([head, ...all.slice(0, per).map(rowOf)], [head, ...all.slice(per).map(rowOf)], tableWidth, 3)
}

function hostRows(input: SettingsMenuInput, inside: number): Row[] {
  const rows: Row[] = [
    { spans: [button(` 🔧 Configuración de ${input.hostName} `, ORANGE, input.on.hostConfig)] },
    { spans: [{ text: cut(`  Abre /settings de ${input.hostName}: sus propias opciones. También con 🔧 en la barra.`, inside), color: MUTED }] },
    blank,
    { spans: [{ text: "Claude Desktop · su terminal", color: ORANGE, bold: true }] },
  ]
  DESKTOP_FONT_LINES.forEach((line, index) => {
    if (index !== 1) return void rows.push({ spans: [{ text: cut(line, inside), color: MUTED }] })
    // The name and Copiar after it copy the name; where the line is too long, they go under the rest.
    const name: Span[] = [{ text: DESKTOP_FONT, color: ORANGE, bold: true, action: input.on.copyDesktopFont }, { text: " " }, button(" Copiar ", GREEN, input.on.copyDesktopFont)]
    if (cells(`${DESKTOP_FONT_WHERE}${DESKTOP_FONT}  Copiar `) > inside) rows.push({ spans: [{ text: cut(DESKTOP_FONT_WHERE.trimEnd(), inside), color: MUTED }] }, { spans: [{ text: "  " }, ...name] })
    else rows.push({ spans: [{ text: DESKTOP_FONT_WHERE, color: MUTED }, ...name] })
  })
  return rows
}

/** ⚙: the tabs, then the open one. */
export function settingsMenu(state: () => SettingsMenuInput): MenuSpec {
  return {
    key: "settings",
    title: "Configuración",
    color: "#adb5bd",
    wide: true,
    build: (width) => {
      const input = state()
      const inside = Math.max(20, width)
      const isNarrow = inside < 75
      const tabs: ReadonlyArray<readonly [SettingsTab, string, string, string]> = [
        ["setup", "Instalación", GREEN, "Instalar"],
        ["bar", "Barra de Estado", "#4dabf7", "Barra"],
        ["socials", "Redes Sociales", "#f783ac", "Redes"],
        ["host", input.hostName, ORANGE, input.hostName],
      ]
      const head: Span[] = tabs.flatMap(([id, label, tint, short]): Span[] => {
        const isOpen = id === input.tab
        return [{ text: ` ${isOpen ? "▸ " : ""}${isNarrow ? short : label} `, color: isOpen ? BLACK : tint, bold: true, fill: isOpen ? tint : undefined, action: () => input.on.tab(id) }, { text: isNarrow ? " " : "  " }]
      })
      const body = input.tab === "setup" ? setupRows(input, inside, isNarrow) : input.tab === "bar" ? barRows(input, inside, isNarrow) : input.tab === "socials" ? socialRows(input, inside, isNarrow) : hostRows(input, inside)
      const said: Row[] = input.note ? [blank, { spans: [{ text: cut(` ${input.note}`, inside), color: GREEN, bold: true }] }] : []
      return [{ spans: head }, blank, ...body, ...said]
    },
  }
}

/** Redes ▾ in the bar: the accounts with a user name that builds a link, in as many columns as fit; a press opens one. */
export function socialsMenu(state: () => { socials: Readonly<Record<string, string>>; open(key: string): void }): MenuSpec {
  // An account in Redes ▾: its badge, its network's name, its user name.
  const NAME_CELLS = 11
  const CELL = BADGE_CELLS + NAME_CELLS + HANDLE_CELLS
  return {
    key: "socials",
    title: "Redes Sociales",
    color: "#f783ac",
    build: (width) => {
      const input = state()
      const accounts = SOCIALS.flatMap((social) => accountsOf(input.socials, social.id).filter((key) => accountUrl(key, input.socials[key] ?? "")).map((key) => ({ social, key })))
      if (accounts.length === 0) return [{ spans: [{ text: "  Todavía no hay redes: cargalas en ⚙️ → Redes Sociales.", color: MUTED }] }]
      const columns = Math.max(1, Math.min(3, Math.floor((width + 2) / (CELL + 2))))
      const per = Math.max(1, Math.ceil(accounts.length / columns))
      return Array.from({ length: per }, (_, line): Row => ({
        spans: Array.from({ length: columns }, (_, column) => accounts[column * per + line]).flatMap((one): Span[] => {
          if (!one) return []
          const open = (): void => input.open(one.key)
          return [
            { text: pad(` ${accountLabel(one.social.badge, one.key)}`, 5), color: one.social.color, bold: true, action: open },
            { text: pad(one.social.name, NAME_CELLS), color: one.social.color, bold: true, action: open },
            { text: pad(input.socials[one.key] ?? "", HANDLE_CELLS), color: TEXT, action: open },
            { text: "  " },
          ]
        }),
      }))
    },
  }
}
