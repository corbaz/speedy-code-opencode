/**
 * The explorer as Pi draws it: the panel of src/explorer-panel.tsx, laid over the right of the screen. A rule
 * down its left parts it from what is under; then × to close it, the disks as tabs with ⊟ and ↗ at their row's
 * end, the path, the one field with ⏎ && || after its text (‖ and × at its right while a filter is on), a rule
 * that says what a filter found, and the disk's tree.
 *
 * A row is filled under the pointer; a click selects it (⋯ at its end), a second one in time opens it, and a
 * folder's ▸ or ▾ opens or closes it with one. The right button, Ctrl with a click, or ⋯ open the row's menu
 * over the tree. While a dialog of the explorer is up it holds still. Nothing here knows Pi: it is drawn into
 * a grid of cells and told the pointer's and the keys' events.
 */

import {
  FIELD_HINT,
  FLASH_COLOR,
  MENU_EDGE,
  ROW_MORE,
  TOOL_IDLE_COLOR,
  UNFILTER_LABEL,
  collapseLabel,
  createDoubleClick,
  crumbPath,
  crumbsOf,
  driveLabel,
  isHeld,
  isRowFlashed,
  joinedField,
  menuPlace,
  namePieces,
  pathKey,
  pauseLabel,
  pauseTip,
  remoteOf,
  rowAction,
  rowLabel,
  ruleLabel,
  systemTip,
  toolMenu,
  treeRows,
  windowTop,
  type ExplorerState,
  type FileToolKind,
  type ToolItem,
  type TreeRow,
} from "../src/explorer"
import { FOLDER_COLOR, cells, fit, labelCase } from "../src/footer"
import type { IconSet } from "../src/icons"
import { Canvas, type Style } from "./canvas"
import { readKey } from "./keys"

const DIR_COLOR = "#74c0fc"
const CLOSE_COLOR = "#ff6b6b"
const IDLE_COLOR = "#868e96"
const CRUMB_COLOR = "#adb5bd"
const BETWEEN_COLOR = "#495057"
const TIP_FILL = "#ffd43b"
const MATCH_COLOR = "#ffffff"
const VIEWABLE_COLOR = "#ffd43b"
const HOVER_TEXT = "#1a1a1a"
const JOIN_COLOR = "#a5d8ff"
const MENU_FRAME = "#868e96"
const MENU_FILL = "#141414"
const SEARCH_LABEL = " ⏎ "
const AND_LABEL = "&& "
const OR_LABEL = "|| "
const FIELD_MARK_CELLS = 3
/** The cell the panel's content starts at: the rule that parts it from the screen under it is cell 0. */
const LEFT = 1

/** What the panel reads and what its presses ask for. */
export interface PanelApi {
  state(): ExplorerState
  icons(): IconSet
  /** ⚙ → Ver labels: a header control's name shows while the pointer is on it. */
  labels(): boolean
  readonly platform: string
  pickDrive(drive: string): void
  toggleFolder(path: string): void
  pressFile(path: string): void
  tool(kind: FileToolKind, path: string): void
  collapse(): void
  goTo(path: string): void
  submit(text: string): void
  search(text: string): void
  flash(key: string): void
  pick(path: string | undefined): void
  clearFilter(): void
  pauseFilter(): void
  openSystem(): void
  close(): void
  /** The field takes the keys (`true`), or gives them back to the prompt. */
  typing(isOn: boolean): void
}

/** The pointer, in the panel's own cells. */
export interface PanelPointer {
  readonly type: "press" | "release" | "move" | "drag" | "click" | "wheel"
  readonly button: "left" | "middle" | "right" | "none"
  readonly x: number
  readonly y: number
  readonly ctrl?: boolean
  /** Lines the wheel moved: negative, up. */
  readonly wheelDelta?: number
}

type Hit =
  | { readonly kind: "close" | "collapse" | "system" | "field" | "pause" | "unfilter" | "search" | "and" | "or" | "tree" | "menu" }
  | { readonly kind: "drive"; readonly drive: string }
  | { readonly kind: "crumb"; readonly path: string }
  | { readonly kind: "row"; readonly row: TreeRow }
  | { readonly kind: "tool"; readonly item: ToolItem; readonly path: string }

interface Zone {
  readonly y: number
  readonly from: number
  readonly to: number
  readonly hit: Hit
  /** A header control's name, and whether it shows over the control (-1) or under it (1). */
  readonly tip?: string
  readonly tipTop?: number
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const withoutLast = (text: string): string => [...graphemes.segment(text)].slice(0, -1).map((one) => one.segment).join("")
/** The end of `text` that fits `room` cells. */
const tailOf = (text: string, room: number): string => {
  const parts = [...graphemes.segment(text)].map((one) => one.segment)
  let from = parts.length
  let used = 0
  while (from > 0 && used + cells(parts[from - 1] as string) <= room) used += cells(parts[--from] as string)
  return parts.slice(from).join("")
}

/** How a row other than a file's or a folder's is drawn: the rest dim. */
function noteLook(row: TreeRow): Style {
  if (row.kind === "note") return { dim: true, italic: true }
  return rowAction(row) === "view" ? { fg: VIEWABLE_COLOR } : { dim: true }
}

export class ExplorerView {
  /** The file or the folder whose row is under the pointer. */
  hovered = ""
  /** The one selected by a click: its row keeps its fill, with ⋯ at its end. */
  selected = ""
  /** The row whose menu is open, and where the menu stands against it: rows down from the row, cells from the tree's left. */
  menu: { path: string; top: number; left: number } | undefined
  /** What the field holds, and whether it has the keys. */
  field = ""
  isTyping = false
  /** The first row of the tree shown. */
  top = 0
  private crumb = ""
  private tipped: Zone | undefined
  private pointed = ""
  private zones: Zone[] = []
  private rows: TreeRow[] = []
  private viewport = 1
  private treeWidth = 8
  private placed = ""
  private pickTurn: number
  private cleared: number
  private readonly isDoubleClick = createDoubleClick()

  constructor(
    private readonly api: PanelApi,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.pickTurn = api.state().pickTurn ?? 0
    this.cleared = api.state().cleared ?? 0
  }

  /** What the explorer changed by itself since the last draw: the row it picked, the field it emptied, a dialog up. */
  private follow(state: ExplorerState): void {
    const pickTurn = state.pickTurn ?? 0
    if (pickTurn !== this.pickTurn) {
      this.pickTurn = pickTurn
      this.selected = state.picked ?? ""
    }
    const cleared = state.cleared ?? 0
    if (cleared !== this.cleared) {
      this.cleared = cleared
      this.field = ""
    }
    if (isHeld(state)) this.menu = undefined
  }

  private menuOf(row: TreeRow, state: ExplorerState) {
    return toolMenu(
      { isFolder: row.kind === "dir", isDisk: row.kind === "dir" && row.depth === 0, isFar: remoteOf(row.path) !== undefined },
      state.clip ? { kind: state.clipKind } : undefined,
      this.api.icons(),
    )
  }

  /** The panel, `width` cells by `height` rows, as lines for the terminal. */
  render(width: number, height: number): string[] {
    const state = this.api.state()
    const icons = this.api.icons()
    this.follow(state)
    const isFrozen = isHeld(state)
    const room = Math.max(8, width - 3)
    const treeWidth = (this.treeWidth = room - 1)
    const grid = new Canvas(width, height)
    const zones: Zone[] = (this.zones = [])
    const zone = (y: number, from: number, to: number, hit: Hit, tip?: string, tipTop?: number): void => void zones.push({ y, from, to, hit, tip, tipTop })
    for (let y = 0; y < height; y++) grid.put(0, y, "│", { fg: BETWEEN_COLOR })

    // × closes the panel, on a row of its own at the right.
    let y = 0
    grid.put(LEFT + room - 3, y, " × ", { fg: CLOSE_COLOR, bold: true })
    zone(y, LEFT + room - 3, LEFT + room, { kind: "close" })

    // The disks, as tabs: the one shown filled. At the row's end ⊟ and ↗, a cell apart.
    y++
    let x = LEFT
    for (const drive of state.drives) {
      const label = ` ${driveLabel(drive)} `
      if (x > LEFT && x + cells(label) > LEFT + room) {
        y++
        x = LEFT
      }
      const isShown = drive === state.drive
      grid.put(x, y, label, isShown ? { fg: HOVER_TEXT, bg: FOLDER_COLOR, bold: true } : { dim: true })
      zone(y, x, x + cells(label), { kind: "drive", drive })
      x += cells(label)
    }
    const collapse = collapseLabel(icons)
    const tools = cells(collapse) + 1 + 3
    if (x + tools > LEFT + room) y++
    const collapseAt = LEFT + room - tools
    grid.put(collapseAt, y, collapse, { fg: state.flashed === "collapse:" ? FLASH_COLOR : DIR_COLOR, bold: true })
    zone(y, collapseAt, collapseAt + cells(collapse), { kind: "collapse" }, "colapsar", 1)
    grid.put(collapseAt + cells(collapse) + 1, y, " ↗ ", { fg: IDLE_COLOR, bold: true })
    zone(y, collapseAt + cells(collapse) + 1, LEFT + room, { kind: "system" }, systemTip(this.api.platform), 1)

    // The path: each folder from the disk down to the row selected, or to the session's; one pressed is gone to.
    y++
    const crumbs = state.drive ? crumbsOf(crumbPath(state), state.drive, room) : []
    const lastCrumb = crumbs.filter((part) => part.path !== undefined).at(-1)?.path
    x = LEFT
    for (const part of crumbs) {
      const path = part.path
      if (path === undefined) grid.put(x, y, part.text, { fg: BETWEEN_COLOR })
      else {
        const isPointed = !isFrozen && this.crumb === path
        grid.put(x, y, part.text, { fg: isPointed ? DIR_COLOR : lastCrumb === path ? FOLDER_COLOR : CRUMB_COLOR, bold: lastCrumb === path, underline: isPointed })
        zone(y, x, x + cells(part.text), { kind: "crumb", path })
      }
      x += cells(part.text)
    }

    // The one field: a pattern, Enter, and the tree holds only what matches; a path, and the tree opens down to it.
    y++
    const filter = state.filter
    const fieldWidth = room - FIELD_MARK_CELLS - (filter ? cells(pauseLabel(filter)) + cells(UNFILTER_LABEL) : 0)
    zone(y, LEFT, LEFT + room, { kind: "field" })
    grid.put(LEFT, y, icons === "nerd" ? "  " : " 🔎", { fg: VIEWABLE_COLOR })
    // The text ends where ⏎ && || start, a cell before for the cursor: longer, its end is the part shown.
    const joinCells = cells(SEARCH_LABEL) + cells(AND_LABEL) + cells(OR_LABEL)
    const typedRoom = Math.max(1, fieldWidth - joinCells - 1)
    const shown = this.field ? tailOf(this.field, typedRoom) : ""
    const after = grid.put(LEFT + FIELD_MARK_CELLS, y, shown || (this.isTyping ? "" : FIELD_HINT), shown ? { fg: VIEWABLE_COLOR } : { fg: IDLE_COLOR })
    if (this.isTyping) grid.put(Math.min(after, LEFT + FIELD_MARK_CELLS + typedRoom), y, " ", { fg: VIEWABLE_COLOR, inverse: true })
    // ⏎ && || right after the field's text, or its hint, a cell left for the cursor; never past the field's end.
    let at = LEFT + FIELD_MARK_CELLS + Math.max(0, Math.min(cells(this.field || FIELD_HINT) + 1, fieldWidth - joinCells))
    const joins: Array<[Hit, string, string, string]> = [
      [{ kind: "search" }, SEARCH_LABEL, state.flashed === "search:" ? FLASH_COLOR : VIEWABLE_COLOR, "buscar"],
      [{ kind: "and" }, AND_LABEL, state.flashed === "and:" ? FLASH_COLOR : JOIN_COLOR, "y (&&)"],
      [{ kind: "or" }, OR_LABEL, state.flashed === "or:" ? FLASH_COLOR : JOIN_COLOR, "o (||)"],
    ]
    for (const [hit, label, color, tip] of joins) {
      grid.put(at, y, label, { fg: color, bold: true })
      zone(y, at, at + cells(label), hit, tip, -1)
      at += cells(label)
    }
    if (filter) {
      const pause = pauseLabel(filter)
      const pauseAt = LEFT + room - cells(pause) - cells(UNFILTER_LABEL)
      const isMarked = filter.isBusy === true || filter.isPaused === true
      grid.put(pauseAt, y, pause, { fg: filter.isPaused ? FLASH_COLOR : filter.isBusy ? VIEWABLE_COLOR : IDLE_COLOR, bold: isMarked })
      zone(y, pauseAt, pauseAt + cells(pause), { kind: "pause" }, pauseTip(filter), -1)
      grid.put(pauseAt + cells(pause), y, UNFILTER_LABEL, { fg: CLOSE_COLOR, bold: true })
      zone(y, pauseAt + cells(pause), LEFT + room, { kind: "unfilter" }, "limpiar filtro", -1)
    }

    // The rule, which says what a filter found.
    y++
    grid.put(LEFT, y, ruleLabel(state, room), filter ? { fg: VIEWABLE_COLOR } : { dim: true })

    // The tree: the rows that fit, from the one the wheel or the explorer put first.
    y++
    const treeY = y
    const viewport = (this.viewport = Math.max(1, height - treeY))
    const rows = (this.rows = treeRows(state))
    // A disk shown, the explorer opened or the tree collapsed: the tree goes to its top, or puts the session's folder in the middle.
    const placed = `${state.drive}|${state.top}|${state.turn ?? 0}`
    if (placed !== this.placed && rows.length > 0) {
      this.placed = placed
      this.top = windowTop(rows, state.top, viewport)
    }
    this.top = Math.max(0, Math.min(this.top, Math.max(0, rows.length - viewport)))
    zone(treeY, LEFT, LEFT + room, { kind: "tree" })
    for (let line = 1; line < viewport; line++) zone(treeY + line, LEFT, LEFT + room, { kind: "tree" })
    const hovered = isFrozen ? "" : this.hovered
    for (let line = 0; line < viewport; line++) {
      const row = rows[this.top + line]
      if (!row) break
      const rowY = treeY + line
      if (row.kind !== "file" && row.kind !== "dir") {
        grid.put(LEFT, rowY, fit(rowLabel(row), room), row.isFound ? { fg: HOVER_TEXT, bg: VIEWABLE_COLOR, bold: true } : noteLook(row))
        continue
      }
      const isFolder = row.kind === "dir"
      const tint = isFolder ? (row.isHere ? FOLDER_COLOR : DIR_COLOR) : VIEWABLE_COLOR
      const fill = isFolder ? DIR_COLOR : VIEWABLE_COLOR
      // The path the field found keeps the fill until the pointer is on another row; so does the file the viewer shows.
      const isViewed = state.viewed !== undefined && state.viewed === pathKey(row.path, state.caseless)
      const isFound = (row.isFound === true || isViewed) && hovered === ""
      const isSelected = this.selected === row.path
      const isFilled = hovered === row.path || isSelected || isFound
      const isPressed = isRowFlashed(state.flashed ?? "", row.path)
      const back = isPressed || isViewed ? FLASH_COLOR : isFilled ? (isFound && !isSelected ? VIEWABLE_COLOR : fill) : undefined
      const pieces = namePieces(row, treeWidth, filter?.pattern)
      let nameX = LEFT
      for (const piece of pieces) {
        nameX = grid.put(nameX, rowY, piece.text, {
          fg: back ? HOVER_TEXT : piece.isMatch ? MATCH_COLOR : tint,
          bg: back,
          bold: piece.isMatch || (isFolder && row.isHere) || (isSelected && pieces.length === 1),
        })
      }
      // ⋯ at the end of the row selected opens its menu: the one mark that says the tools are there.
      if (isSelected) grid.put(LEFT + treeWidth - cells(ROW_MORE), rowY, ROW_MORE, { fg: HOVER_TEXT, bg: back ?? fill, bold: true })
      zone(rowY, LEFT, LEFT + treeWidth, { kind: "row", row })
    }
    // Where the tree stands among its rows, at the panel's edge, when not all of them fit.
    if (rows.length > viewport) {
      const size = Math.max(1, Math.round((viewport * viewport) / rows.length))
      const from = Math.round((this.top * (viewport - size)) / (rows.length - viewport))
      for (let line = 0; line < viewport; line++) grid.put(LEFT + room, treeY + line, line >= from && line < from + size ? "┃" : "│", { fg: line >= from && line < from + size ? IDLE_COLOR : BETWEEN_COLOR })
    }

    // The menu of the row it was asked from, over the rows: its tools one under the other.
    const index = this.menu ? rows.findIndex((row) => row.path === this.menu?.path) : -1
    const menuRow = rows[index]
    if (this.menu && menuRow) {
      const menu = this.menuOf(menuRow, state)
      const menuWidth = Math.min(treeWidth, menu.width + MENU_EDGE)
      const menuX = LEFT + this.menu.left
      const frame: Style = { fg: MENU_FRAME, bg: MENU_FILL }
      let menuY = treeY + (index - this.top) + this.menu.top
      const edge = (left: string, right: string): void => {
        grid.put(menuX, menuY, `${left}${"─".repeat(Math.max(0, menuWidth - 2))}${right}`, frame)
        zone(menuY, menuX, menuX + menuWidth, { kind: "menu" })
        menuY++
      }
      edge("╭", "╮")
      for (const item of menu.items) {
        const isPointed = !item.isIdle && this.pointed === item.kind
        const tone = isPointed ? HOVER_TEXT : item.isIdle ? TOOL_IDLE_COLOR : undefined
        const back = isPointed ? item.color : MENU_FILL
        grid.put(menuX, menuY, " ".repeat(menuWidth), { bg: back })
        const textAt = grid.put(menuX + 1, menuY, ` ${item.icon}  `, { fg: tone ?? item.color, bg: back, bold: true })
        grid.put(textAt, menuY, `${item.text} `, { fg: tone, bg: back })
        grid.put(menuX, menuY, "│", frame)
        grid.put(menuX + menuWidth - 1, menuY, "│", frame)
        zone(menuY, menuX, menuX + menuWidth, { kind: "tool", item, path: menuRow.path })
        menuY++
      }
      edge("╰", "╯")
    } else this.menu = undefined

    // The name of the header control under the pointer, ending where the control ends.
    const tipped = this.tipped
    const named = tipped && this.api.labels() ? zones.find((one) => one.tip && one.hit.kind === tipped.hit.kind) : undefined
    if (named?.tip) {
      const label = ` ${labelCase(named.tip)} `
      grid.put(Math.max(LEFT, named.to - cells(label)), named.y + (named.tipTop ?? 1), label, { fg: HOVER_TEXT, bg: TIP_FILL, bold: true })
    }
    return grid.lines()
  }

  private zoneAt(x: number, y: number): Zone | undefined {
    for (let index = this.zones.length - 1; index >= 0; index--) {
      const zone = this.zones[index] as Zone
      if (zone.y === y && x >= zone.from && x < zone.to) return zone
    }
    return undefined
  }

  private setTyping(isOn: boolean): void {
    if (this.isTyping === isOn) return
    this.isTyping = isOn
    this.api.typing(isOn)
  }

  private openMenu(row: TreeRow, x: number): void {
    const state = this.api.state()
    const tools = this.menuOf(row, state)
    const height = tools.items.length + 2
    const at = this.rows.findIndex((one) => one.path === row.path) - this.top
    const place = menuPlace({ at, x, height, width: Math.min(this.treeWidth, tools.width + MENU_EDGE), room: this.viewport, treeWidth: this.treeWidth })
    this.selected = row.path
    this.api.pick(row.path)
    this.pointed = ""
    this.menu = { path: row.path, top: place.top - at, left: place.left }
  }

  /** && or ||: at the end of what the field holds, and the field takes the keys for the next pattern. */
  private join(operator: "&&" | "||"): void {
    this.api.flash(operator === "&&" ? "and:" : "or:")
    this.field = joinedField(this.field, operator)
    this.setTyping(true)
  }

  private pressRow(row: TreeRow, pointer: PanelPointer): void {
    const x = pointer.x - LEFT
    const asksMenu = pointer.button === "right" || pointer.ctrl === true
    if (this.menu && !asksMenu) return void (this.menu = undefined)
    if (asksMenu) return this.openMenu(row, x)
    if (this.selected === row.path && x >= this.treeWidth - cells(ROW_MORE)) return this.openMenu(row, this.treeWidth)
    this.selected = row.path
    this.api.pick(row.path)
    if (row.kind === "dir" && x >= row.depth * 2 && x < row.depth * 2 + 2) return this.api.toggleFolder(row.path)
    if (!this.isDoubleClick(`row:${row.path}`, this.now())) return
    const action = rowAction(row)
    if (action === "folder") this.api.toggleFolder(row.path)
    else if (action === "view") this.api.pressFile(row.path)
  }

  /** The pointer moved, pressed or turned its wheel on the panel; whether the panel is to be drawn again. */
  pointer(pointer: PanelPointer): boolean {
    const isFrozen = isHeld(this.api.state())
    const zone = this.zoneAt(pointer.x, pointer.y)
    const hit = zone?.hit
    if (pointer.type === "wheel") {
      // The wheel moves nothing while the explorer holds still; the tree moved closes the menu.
      if (isFrozen) return false
      this.menu = undefined
      this.top = Math.max(0, Math.min(Math.max(0, this.rows.length - this.viewport), this.top + (pointer.wheelDelta ?? 0)))
      return true
    }
    if (pointer.type === "move") {
      const hovered = hit?.kind === "row" ? hit.row.path : ""
      const crumb = hit?.kind === "crumb" ? hit.path : ""
      const pointed = hit?.kind === "tool" ? hit.item.kind : ""
      const tipped = zone?.tip ? zone : undefined
      const isSame = hovered === this.hovered && crumb === this.crumb && pointed === this.pointed && tipped?.hit.kind === this.tipped?.hit.kind
      this.hovered = hovered
      this.crumb = crumb
      this.pointed = pointed
      this.tipped = tipped
      return !isSame
    }
    if (pointer.type !== "press" || (pointer.button !== "left" && pointer.button !== "right")) return false
    // A press on a tool does it and closes the menu; one on the menu's frame does nothing.
    if (hit?.kind === "tool") {
      if (pointer.button !== "left" || pointer.ctrl) return false
      this.menu = undefined
      this.api.tool(hit.item.kind, hit.path)
      return true
    }
    if (hit?.kind === "menu") return false
    if (hit?.kind === "row") {
      if (!isFrozen) this.pressRow(hit.row, pointer)
      return true
    }
    // Anywhere else a press closes the menu; then the header's own.
    const hadMenu = this.menu !== undefined
    this.menu = undefined
    if (!hit || hit.kind === "tree") {
      if (isFrozen || hadMenu) return true
      this.selected = ""
      this.api.pick(undefined)
      return true
    }
    // ↗ and × are not the explorer's own moves: they answer while a dialog is up too.
    if (hit.kind === "close") return this.api.close(), true
    if (hit.kind === "system") return this.api.openSystem(), true
    if (isFrozen || pointer.button !== "left") return true
    if (hit.kind === "drive") this.api.pickDrive(hit.drive)
    else if (hit.kind === "collapse") this.api.collapse()
    else if (hit.kind === "crumb") this.api.goTo(hit.path)
    else if (hit.kind === "field") this.setTyping(true)
    else if (hit.kind === "pause") this.api.pauseFilter()
    else if (hit.kind === "unfilter") {
      this.setTyping(false)
      this.api.clearFilter()
    } else if (hit.kind === "search") {
      this.setTyping(false)
      this.api.search(this.field)
    } else if (hit.kind === "and") this.join("&&")
    else if (hit.kind === "or") this.join("||")
    return true
  }

  /** The pointer left the panel: nothing of it is under the pointer any more. */
  leave(): boolean {
    const had = this.hovered !== "" || this.crumb !== "" || this.pointed !== "" || this.tipped !== undefined
    this.hovered = ""
    this.crumb = ""
    this.pointed = ""
    this.tipped = undefined
    return had
  }

  /** Escape with a row's menu open closes it; whether there was one. */
  closeMenu(): boolean {
    if (!this.menu) return false
    this.menu = undefined
    return true
  }

  /** The field lets go of the keys, whatever it holds. */
  blur(): void {
    this.setTyping(false)
  }

  /**
   * The panel goes off the screen: the field lets go of the keys, and a row's menu open on it closes with it.
   * A menu left set would take the next Escape for itself, with nothing on the screen to close.
   */
  hide(): void {
    this.blur()
    this.menu = undefined
  }

  /**
   * A key, or a text pasted, while the field has the keys: Enter searches or goes to what it holds and gives
   * the keys back, Escape gives them back, the eraser takes the last sign, a text goes at the end. Whether the
   * key was the field's: every one is, while it types.
   */
  key(data: string): boolean {
    if (!this.isTyping) return false
    const key = readKey(data)
    if (key.kind === "confirm") {
      this.setTyping(false)
      this.api.submit(this.field)
    } else if (key.kind === "cancel") this.setTyping(false)
    else if (key.kind === "erase") this.field = withoutLast(this.field)
    // A key that is no text (an arrow, a control) writes nothing.
    else if (key.kind === "text") this.field += key.text
    return true
  }
}
