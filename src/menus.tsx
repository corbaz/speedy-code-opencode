/**
 * The menus the footer opens, drawn as the original draws them: a frame above
 * the prompt, its title on the top border and a close control at its right end.
 *
 * Every menu is a view of the state it is given and calls back to act, so the
 * plugin's setup owns the state and the engine.
 */

import { For, Show, createSignal } from "solid-js"

import { AGENT_COLOR, DISABLED_COLOR, LABEL_FILL, LABEL_TEXT, SESSIONS_COLOR, cells, fit, labelCase, type FooterControl, type SpeechState } from "./footer"
import { sessionStamp, type SessionRow } from "./sessions"
import type { AgentRow } from "./agents"
import { FOCUS_COLOR, FOCUS_MEDIUM_COLOR, FOCUS_OFF_COLOR, FOCUS_ON_COLOR, FOCUS_STATES, type Focus } from "./focus"
import { commitKey, commitParts, NO_COMMITS, NOT_A_REPOSITORY, NOT_READ, type Commit, type CommitList } from "./commits"
import { clipParts, type HistoryClip } from "./history"
import { copiedMeta, copiedNumber, textLine, thumbRows, type CopiedImage, type CopiedText } from "./clipboard-history"
import { iconText, type IconSet } from "./icons"
import {
  BAR_PARTS,
  LANGUAGES,
  commitsName,
  LEVEL_KEYS,
  type BarPart,
  FONT_FAMILIES,
  type FontFamily,
  type LevelKey,
  type SpeedySettings,
} from "./settings"
import { SOCIALS, accountLabel, accountUrl, accountsOf, type Social } from "./socials"
import { distinctVoices, micName, voiceTitle, type Voice } from "./voices"
import { DEFAULT_FONT_SIZE, DESKTOP_FONT, DESKTOP_FONT_COPIED, DESKTOP_FONT_LINES, DESKTOP_FONT_WHERE, FONT_SIZES, LEVEL_COLORS, LEVEL_LABELS, SETUP_STEPS } from "./settings-text"

export { DEFAULT_FONT_SIZE, DESKTOP_FONT, DESKTOP_FONT_COPIED, DESKTOP_FONT_LINES, DESKTOP_FONT_WHERE, FONT_SIZES, SETUP_STEPS }

/** The menu on screen; empty when none is. */
export type MenuName = "" | "voices" | "mic" | "history" | "socials" | "settings" | "more" | "new" | "sessions" | "agent" | "focus" | "texts" | "copied"

/** One pasted image the port kept: its file and the moment it was pasted. */
export interface KeptImage {
  readonly path: string
  readonly stamp: string
}

export type SettingsTab = "setup" | "bar" | "socials" | "opencode"

/** One step the installer runs, as the settings menu shows it. */
export interface SetupCheck {
  readonly state: "" | "working" | "ok" | "fail"
  readonly detail: string
}

/** What the menus show that is not kept between sessions. */
export interface MenuState {
  open: MenuName
  /** The language tab the voice menu shows. */
  tab: string
  gender: "Female" | "Male"
  page: number
  voices: Voice[]
  mics: string[]
  clips: HistoryClip[]
  /** Whether the 📎 menu shows the working folder's commits instead of the audios, and what was read of them. */
  commitsOpen: boolean
  commits: CommitList | undefined
  /** The sessions the host keeps, newest first, read as their menu opens. */
  sessions: SessionRow[]
  /** The agents a person picks, read as their menu opens. */
  agents: AgentRow[]
  /** The kept narration playing from the history menu: its path; empty when none. */
  clipNow: string
  /** The images pasted into the draft being written: a chip each over the prompt. */
  draftImages: KeptImage[]
  /** The texts and the images copied to the clipboard, newest first, as the ▾ menus beside 📥 and 🖼️ list them. */
  copiedTexts: CopiedText[]
  copiedImages: CopiedImage[]
  settingsTab: SettingsTab
  setup: Record<string, SetupCheck>
  setupLog: string[]
  installing: boolean
  /** The folder 📍 opened the `+` menu for: the session goes to work there. Empty: the footer's `+`. */
  newFolder: string
}

/**
 * The rows of the 📎 menu that read a text, and what `clipNow` holds while each is being made: its row plays as
 * a kept narration does. `selection` reads whole what was selected (else the clipboard), `clipboard` reads whole
 * what was last copied, `summary` tells what was selected (else the clipboard) in a few sentences.
 */
export type ReadRow = "selection" | "clipboard" | "summary"

export const INITIAL_MENU: MenuState = {
  open: "",
  tab: "es",
  gender: "Female",
  page: 0,
  voices: [],
  mics: [],
  clips: [],
  commitsOpen: false,
  commits: undefined,
  sessions: [],
  agents: [],
  clipNow: "",
  draftImages: [],
  copiedTexts: [],
  copiedImages: [],
  settingsTab: "socials",
  setup: {},
  setupLog: [],
  installing: false,
  newFolder: "",
}

const SETTINGS_TABS: ReadonlyArray<readonly [SettingsTab, string, string, string]> = [
  ["setup", "Instalación", "#51cf66", "Instalar"],
  ["bar", "Barra de Estado", "#4dabf7", "Barra"],
  ["socials", "Redes Sociales", "#f783ac", "Redes"],
  ["opencode", "OpenCode", "#ffa94d", "OpenCode"],
]

const FEMALE = "#f783ac"
const MALE = "#74c0fc"
const TAB_WIDTH = 14
const NAME_WIDTH = 10
const COUNTRY_WIDTH = 12
/** A voice's ▶, left of its mark: a press says its sample. */
const SAMPLE_WIDTH = 2
const VOICE_WIDTH = SAMPLE_WIDTH + 3 + NAME_WIDTH + 1 + COUNTRY_WIDTH + 2
const COLUMN_GAP = 2
const PRIORITY_COLOR = "#74c0fc"
const IMAGE_COLOR = "#74c0fc"
const BOLD = 1
const DIM = 2

/** What the menus read and what they ask for. */
export interface MenuApi {
  readonly settings: SpeedySettings
  readonly state: MenuState
  readonly set: (mutation: (draft: MenuState) => void) => void
  readonly speech: () => SpeechState
  readonly narrator: () => boolean
  /** The cells and rows the frame may take. */
  readonly width: () => number
  readonly rows: () => number
  readonly close: () => void
  /** Starts a session under the name typed in the `+` menu; an empty one is the host's own. */
  readonly startSession: (name: string) => void
  /** Opened by 📍: this session moves to the folder, nothing new started. */
  readonly keepSession: () => void
  /** Opened by 📍: the menu closes, and the session stays where it is. */
  readonly cancelNew: () => void
  /** Goes to a session of the `☰` menu. */
  readonly openSession: (id: string) => void
  /** The focus view as cli.json says it; undefined until it was read. */
  readonly focus: () => Focus | undefined
  /** Foco on or off: OpenCode's verbosity low or high. */
  readonly setFocus: (target: "on" | "off") => void
  /** Goes to the next agent, as Tab does. */
  readonly cycleAgent: () => void
  /** Opens the host's own list of agents, to pick one. */
  readonly pickAgent: () => void
  /** The session on screen; empty when none is. */
  readonly sessionNow: () => string
  readonly pickVoice: (voice: Voice) => void
  /** ▶ beside a voice: says its sample with it, no popup, nothing kept, nothing picked. */
  readonly sampleVoice: (voice: Voice) => void
  /** The voice whose sample sounds now; empty while none does. */
  readonly sampling: () => string
  readonly readSelection: (row: ReadRow) => void
  /** Takes the text selected as a row is pressed down: the renderer clears it on that press. */
  readonly takeSelection: () => void
  readonly pressClip: (clip: HistoryClip) => void
  /** The 📎 row that lists the working folder's commits, the way back to the audios, and a commit's ▶. */
  readonly openCommits: () => void
  readonly closeCommits: () => void
  readonly pressCommit: (commit: Commit) => void
  readonly clearClips: () => void
  readonly pickMic: (name: string) => void
  readonly viewImage: (image: KeptImage) => void
  readonly pasteImage: (image: KeptImage) => void
  /** Pastes a text copied, as 📥 pastes the clipboard's. */
  readonly pasteCopiedText: (text: CopiedText) => void
  /** Pastes an image copied, as 🖼️ pastes the clipboard's. */
  readonly pasteCopiedImage: (image: CopiedImage) => void
  /** 🗑️ under a ▾ menu of copies: forgets every text, or every image. */
  readonly clearCopies: (kind: "texts" | "images") => void
  readonly systemName: string
  readonly openSocial: (key: string) => void
  /** The screen's own background, so a blank cell covers what is under it. */
  readonly background: () => string | undefined
  readonly editSocial: (key: string) => void
  readonly addAccount: (id: string) => void
  readonly removeAccount: (key: string) => void
  /** The setup run: whole, without the dictation's model (`lean`), or what it installed taken away (`remove`). */
  readonly runSetup: (what?: "all" | "lean" | "remove") => void
  readonly adjustLevel: (key: LevelKey, delta: number) => void
  readonly movePart: (key: BarPart, delta: -1 | 1) => void
  readonly resetBar: () => void
  readonly toggleBar: () => void
  /** Changes the icon set: emojis, or Nerd Fonts glyphs. */
  readonly toggleIcons: () => void
  readonly icons: () => IconSet
  /** ⚙ → Commits: the language commits are read in ('' is the narrator's), and the two buttons that change it. */
  readonly commits: () => string
  readonly stepCommits: (delta: -1 | 1) => void
  /** Shows or hides the footer controls' names above them. */
  readonly toggleLabels: () => void
  readonly labels: () => boolean
  /** Sets the terminal's font to this family at this size, in points. */
  readonly setFont: (family: FontFamily, size: number) => void
  /** The size last set from here; 0 while the terminal keeps its own font. */
  readonly fontSize: () => number
  /** The family last set from here. */
  readonly fontFamily: () => FontFamily
  readonly barOn: () => boolean
  /** The controls the footer left out for want of room. */
  readonly hidden: () => readonly FooterControl[]
  readonly runControl: (id: string) => void
  /** The font Claude Desktop's terminal needs, on the clipboard, to paste in Desktop's settings. */
  readonly copyDesktopFont: () => void
}

/** The icons every label of the menus is drawn with; the plugin's setup keeps it as the settings say. */
export const [menuIcons, setMenuIcons] = createSignal<IconSet>("emoji")

/** A label that takes a click: no fill under the pointer, as the footer's controls. */
export function Btn(props: {
  label: string
  color?: string
  bg?: string
  bold?: boolean
  dim?: boolean
  onPress?: () => void
}) {
  return (
    <box flexShrink={0} onMouseUp={props.onPress ? () => props.onPress?.() : undefined}>
      <text
        wrapMode="none"
        selectable={false}
        fg={props.color}
        bg={props.bg}
        attributes={(props.bold ? BOLD : 0) | (props.dim ? DIM : 0)}
      >
        {iconText(props.label, menuIcons())}
      </text>
    </box>
  )
}

/** Text that takes no click. */
function Label(props: { text: string; color?: string; bg?: string; bold?: boolean; dim?: boolean }) {
  return (
    <text
      wrapMode="none"
      selectable={false}
      fg={props.color}
      bg={props.bg}
      attributes={(props.bold ? BOLD : 0) | (props.dim ? DIM : 0)}
    >
      {iconText(props.text, menuIcons())}
    </text>
  )
}

const languageColor = (code: string) => LANGUAGES.find(([one]) => one === code)?.[3] ?? "#adb5bd"

/** The voice menu: a tab per language, its women or its men, the current voice marked, paged to the rows. */
function VoiceMenu(props: { api: MenuApi }) {
  const api = props.api
  const view = () => {
    const lang = api.state.tab
    const current = api.settings.picks[lang] ?? ""
    const known = distinctVoices(
      api.state.voices.filter((voice) => voice.lang === lang),
      current,
    )
    const shown = api.state.gender
    const list = known.filter((voice) => voice.gender === shown)
    const inside = Math.max(20, api.width() - 4)
    const tabsPerRow = Math.max(1, Math.floor(inside / TAB_WIDTH))
    const tabRows = Math.ceil(LANGUAGES.length / tabsPerRow)
    const columns = Math.min(4, Math.max(1, Math.floor((inside + COLUMN_GAP) / (VOICE_WIDTH + COLUMN_GAP))))
    const voiceRows = Math.max(3, api.rows() - 3 - tabRows - 3)
    const perPage = voiceRows * columns
    const pages = Math.max(1, Math.ceil(list.length / perPage))
    const at = Math.min(api.state.page, pages - 1)
    const page = list.slice(at * perPage, (at + 1) * perPage)
    const perColumn = Math.max(1, Math.ceil(page.length / columns))
    return {
      lang,
      current,
      known,
      shown,
      pages,
      at,
      inside,
      tabsPerRow,
      color: shown === "Female" ? FEMALE : MALE,
      accent: languageColor(lang),
      columns: Array.from({ length: columns }, (_, index) => page.slice(index * perColumn, (index + 1) * perColumn)),
    }
  }
  const turn = (to: number) => api.set((draft) => void (draft.page = Math.min(Math.max(to, 0), view().pages - 1)))
  const tabRowsOf = () => {
    const rows: Array<typeof LANGUAGES> = []
    for (let index = 0; index < LANGUAGES.length; index += view().tabsPerRow) {
      rows.push(LANGUAGES.slice(index, index + view().tabsPerRow))
    }
    return rows
  }

  return (
    <box flexDirection="column">
      <For each={tabRowsOf()}>
        {(row) => (
          <box flexDirection="row">
            <For each={row}>
              {([code, label, , tint]) => {
                const isOpen = () => code === api.state.tab
                const mark = () => (api.settings.picks.active === code ? "▶" : "")
                return (
                  <box width={TAB_WIDTH} flexShrink={0}>
                    <Btn
                      label={fit(` ${label} ${mark()}`, TAB_WIDTH - 1)}
                      bold
                      color={isOpen() ? "black" : tint}
                      bg={isOpen() ? tint : undefined}
                      onPress={() =>
                        api.set((draft) => {
                          draft.tab = code
                          draft.page = 0
                        })
                      }
                    />
                  </box>
                )
              }}
            </For>
          </box>
        )}
      </For>
      <Show when={api.state.voices.length > 0} fallback={<Label text="Cargando voces…" dim />}>
        <box flexDirection="row" marginTop={1} marginBottom={1}>
          <For each={[["Female", "♀ Mujeres", FEMALE], ["Male", "♂ Hombres", MALE]] as const}>
            {([value, label, tint]) => {
              const isOn = () => value === api.state.gender
              const count = () => view().known.filter((voice) => voice.gender === value).length
              return (
                <box marginRight={2} flexShrink={0}>
                  <Btn
                    label={` ${label}  ${count()} `}
                    bold
                    color={isOn() ? "black" : tint}
                    bg={isOn() ? tint : undefined}
                    onPress={() =>
                      api.set((draft) => {
                        draft.gender = value
                        draft.page = 0
                      })
                    }
                  />
                </box>
              )
            }}
          </For>
          <Show when={view().pages > 1}>
            <box flexDirection="row" flexShrink={0}>
              <Btn label=" ◀ " bold color={view().at > 0 ? view().color : DISABLED_COLOR} onPress={() => turn(view().at - 1)} />
              <Label text={` ${view().at + 1}/${view().pages} `} color={view().color} />
              <Btn
                label=" ▶ "
                bold
                color={view().at < view().pages - 1 ? view().color : DISABLED_COLOR}
                onPress={() => turn(view().at + 1)}
              />
            </box>
          </Show>
        </box>
        <box flexDirection="row" columnGap={COLUMN_GAP}>
          <For each={view().columns}>
            {(part) => (
              <box flexDirection="column" width={VOICE_WIDTH} flexShrink={0}>
                <For each={part}>
                  {(voice) => {
                    const isCurrent = () => voice.value === view().current
                    return (
                      <box flexDirection="row" flexShrink={0}>
                        {/* Left of each voice its ▶ in green: a press says the voice's sample. From the press until it
                            ends, while it is made and while it sounds, a yellow ⏸ that ends it, as the footer's are. */}
                        <box flexShrink={0} onMouseUp={() => api.sampleVoice(voice)}>
                          {/* Two cells either way: the sign after a blank, or its glyph, which brings the blank it spills over. */}
                          <Label
                            text={`${menuIcons() === "nerd" ? "" : " "}${api.sampling() === voice.value ? "⏸︎" : "▶"}`}
                            bold
                            color={api.sampling() === voice.value ? "#ffd43b" : "#51cf66"}
                          />
                        </box>
                        <box flexDirection="row" flexShrink={0} onMouseUp={() => api.pickVoice(voice)}>
                          <Label
                            text={isCurrent() ? " ● " : " ♪ "}
                            color={isCurrent() ? "white" : view().color}
                            bg={isCurrent() ? "#2b8a3e" : undefined}
                          />
                          <Label
                            text={`${fit(voice.name, NAME_WIDTH)} `}
                            bold
                            color={isCurrent() ? "white" : undefined}
                            bg={isCurrent() ? "#2b8a3e" : undefined}
                          />
                          <Label
                            text={fit(voice.country, COUNTRY_WIDTH)}
                            color={isCurrent() ? "white" : view().accent}
                            bg={isCurrent() ? "#2b8a3e" : undefined}
                          />
                        </box>
                      </box>
                    )
                  }}
                </For>
              </box>
            )}
          </For>
        </box>
      </Show>
    </box>
  )
}

/**
 * The 📎 menu: the selection, the narrations kept newest first, each with its play button, and clear. A row's
 * text takes the press as its button does.
 */
function HistoryMenu(props: { api: MenuApi }) {
  const api = props.api
  const descriptionWidth = () => Math.max(10, api.width() - 12 - 18)
  // The row reading or playing shows what the footer shows: ⏸ in yellow from the press, while its text is read
  // and its audio made and while it plays, ⏵ paused; otherwise its own sign.
  const glyphOf = (path: string, idle = "▶") => {
    const now = api.speech()
    if (api.state.clipNow !== path || now === "idle") return { glyph: idle, color: "#63e6be" }
    if (now === "paused") return { glyph: "⏵", color: "#63e6be" }
    return { glyph: "⏸︎", color: "#ffd43b" }
  }
  // A row that reads: ▶ (✦ to tell it short); from the press a yellow ⏸ that ends it, then ⏸ and ⏵ as it plays. With ⚙ → Ver labels on,
  // the pointer on it shows what it does after its name.
  const [tipped, setTipped] = createSignal("")
  const readRow = (row: string, idle: string, name: string, tip: string, press: () => void = () => api.readSelection(row as ReadRow)) => (
    <box
      flexDirection="row"
      onMouseDown={() => api.takeSelection()}
      onMouseOver={() => setTipped(row)}
      onMouseOut={() => setTipped((now) => (now === row ? "" : now))}
    >
      <Btn label={` ${glyphOf(row, idle).glyph} `} color={glyphOf(row, idle).color} bold onPress={press} />
      <Btn label={` ${name}`} color="#ffd43b" bold onPress={press} />
      <Show when={api.labels() && tipped() === row}>
        <box flexShrink={0} marginLeft={2}>
          <Label text={` ${labelCase(tip)} `} color={LABEL_TEXT} bg={LABEL_FILL} bold />
        </box>
      </Show>
    </box>
  )
  // The commits' view: the way back, then a row each (▶, the subject fitted, the short hash and the date).
  const commitsView = () => {
    const list = (): CommitList | undefined => api.state.commits
    const subjectWidth = () => Math.max(10, api.width() - 12 - 18 - 8)
    return (
      <box flexDirection="column">
        <Btn label=" ‹ volver al historial" color="#ffd43b" bold onPress={() => api.closeCommits()} />
        <Show when={list()?.kind === "not-repo"}>
          <Label text={NOT_A_REPOSITORY} dim />
        </Show>
        <Show when={list()?.kind === "empty"}>
          <Label text={NO_COMMITS} dim />
        </Show>
        <Show when={list()?.kind === "failed"}>
          <Label text={NOT_READ} dim />
        </Show>
        <For each={(list() as Extract<CommitList, { kind: "commits" }> | undefined)?.commits ?? []}>
          {(commit) => (
            <box flexDirection="row">
              <Btn label={` ${glyphOf(commitKey(commit)).glyph} `} color={glyphOf(commitKey(commit)).color} bold onPress={() => api.pressCommit(commit)} />
              <Btn label={` ${fit(commitParts(commit).description, subjectWidth())} ${commit.hash} ${commitParts(commit).stamp}`} onPress={() => api.pressCommit(commit)} />
            </box>
          )}
        </For>
      </box>
    )
  }
  return (
    <Show when={!api.state.commitsOpen} fallback={commitsView()}>
    <box flexDirection="column">
      {readRow("selection", "▶", "leer selección", "lee todo lo marcado")}
      {readRow("clipboard", "▶", "leer portapapeles", "lee todo lo último copiado")}
      {readRow("summary", "✦", "resumir selección", "lo resume en pocas oraciones")}
      {readRow("commits", "≡", "leer los últimos commits", "muestra los commits de esta carpeta, del último al primero", () => api.openCommits())}
      <Show
        when={api.state.clips.length > 0}
        fallback={
          <Label text="  Todavía no hay audios de este proyecto. Se guardan cada vez que se lee una respuesta o una selección." dim />
        }
      >
        <For each={api.state.clips}>
          {(clip) => (
            <box flexDirection="row">
              <Btn
                label={` ${glyphOf(clip.path).glyph} `}
                color={glyphOf(clip.path).color}
                bold
                onPress={() => api.pressClip(clip)}
              />
              <Btn label={` ${fit(clipParts(clip).description, descriptionWidth())} ${clipParts(clip).stamp}`} onPress={() => api.pressClip(clip)} />
            </box>
          )}
        </For>
      </Show>
      <box marginTop={1} flexDirection="row">
        <Btn label=" 🗑️ Borrar Historial " color="#ff6b6b" bold onPress={() => api.clearClips()} />
      </box>
    </box>
    </Show>
  )
}

/** The colors of the ▾ menus of copies: 📥's and 🖼️'s, with Nerd Fonts. */
const TEXTS_COLOR = "#63e6be"
const COPIED_COLOR = "#b197fc"
/** The cells a copied image's tile takes: its thumb, the widest one (32), and a gap after it. */
const TILE_COLUMNS = 34
/** 🗑️ under a ▾ menu of copies: a press forgets them all. */
const COPIES_TRASH = " 🗑️ Borrar Historial "

/** The ▾ menu beside 📥: the texts copied, newest first, a row each; a press pastes it as 📥 does. */
function TextsMenu(props: { api: MenuApi }) {
  const api = props.api
  // A row each, in a grid: the number, when it was copied and how many lines it has, then the text cut with … to
  // what is left. The text goes last: a sign the terminal draws wider than counted moves only what follows it
  // on its row, never the columns.
  const metas = () => api.state.copiedTexts.map((one) => copiedMeta(one.text, one.at))
  const metaWidth = () => Math.max(0, ...metas().map(cells))
  // The frame and its padding take four cells; the number two, the gaps around the text three, and one is
  // left to spare: a row one cell too wide would wrap.
  const room = () => Math.max(10, api.width() - 4 - 2 - 3 - metaWidth() - 1)
  const label = (text: string) => {
    const line = textLine(text, room())
    return ` ${line}${" ".repeat(Math.max(0, room() - cells(line)))} `
  }
  return (
    <box flexDirection="column">
      <Show
        when={api.state.copiedTexts.length > 0}
        fallback={
          <Label
            text={api.systemName === "macOS" ? "  Todavía no hay textos copiados: copiá uno con este menú abierto y aparece acá." : "  Todavía no copiaste ningún texto."}
            dim
          />
        }
      >
        <For each={api.state.copiedTexts}>
          {(one, index) => (
            <box flexDirection="row">
              <Label text={copiedNumber(index())} color={TEXTS_COLOR} bold />
              <Label text={` ${(metas()[index()] ?? "").padEnd(metaWidth())}`} dim />
              <Btn label={label(one.text)} color="#e9ecef" onPress={() => api.pasteCopiedText(one)} />
            </box>
          )}
        </For>
        <box flexDirection="row" marginTop={1}>
          <Btn label={COPIES_TRASH} color="#ff6b6b" onPress={() => api.clearCopies("texts")} />
        </box>
      </Show>
    </box>
  )
}

/** A copied image made small: two of its pixels a cell, ▀ in the top one's color over the bottom one's. */
function Thumb(props: { image: CopiedImage; onPress: () => void }) {
  return (
    <box flexDirection="column" flexShrink={0} onMouseUp={() => props.onPress()}>
      <For each={thumbRows(props.image.thumb)}>
        {(runs) => (
          <box flexDirection="row" flexShrink={0}>
            <For each={runs}>
              {(run) => (
                <text wrapMode="none" selectable={false} flexShrink={0} fg={run.top} bg={run.bottom}>
                  {"▀".repeat(run.cells)}
                </text>
              )}
            </For>
          </box>
        )}
      </For>
    </box>
  )
}

/**
 * The ▾ menu beside 🖼️: the images copied, newest first, each its preview over its number and the time it was
 * copied, as many in a row as fit; a press on one pastes it as 🖼️ pastes.
 */
function CopiedMenu(props: { api: MenuApi }) {
  const api = props.api
  const perRow = () => Math.max(1, Math.floor((api.width() - 4) / TILE_COLUMNS))
  const rows = () =>
    Array.from({ length: Math.ceil(api.state.copiedImages.length / perRow()) }, (_, row) =>
      api.state.copiedImages.slice(row * perRow(), (row + 1) * perRow()),
    )
  return (
    <box flexDirection="column">
      <Show
        when={api.state.copiedImages.length > 0}
        fallback={
          <Label
            text={api.systemName === "macOS" ? "  Todavía no hay imágenes copiadas: copiá una con este menú abierto y aparece acá." : "  Todavía no copiaste ninguna imagen."}
            dim
          />
        }
      >
        <For each={rows()}>
          {(row, rowIndex) => (
            <box flexDirection="row" alignItems="flex-end" marginBottom={rowIndex() < rows().length - 1 ? 1 : 0}>
              <For each={row}>
                {(one, index) => (
                  <box flexDirection="column" width={TILE_COLUMNS} flexShrink={0}>
                    <Thumb image={one} onPress={() => api.pasteCopiedImage(one)} />
                    <box flexDirection="row">
                      <Label text={copiedNumber(rowIndex() * perRow() + index())} color={COPIED_COLOR} bold />
                      <Label text={` · ${one.at.slice(11)}`} dim />
                    </box>
                  </box>
                )}
              </For>
            </box>
          )}
        </For>
        <box flexDirection="row" marginTop={1}>
          <Btn label={COPIES_TRASH} color="#ff6b6b" onPress={() => api.clearCopies("images")} />
        </box>
      </Show>
    </box>
  )
}

/** The images pasted into the draft, a chip each: a click shows the image. */
export function DraftImages(props: { api: MenuApi }) {
  const api = props.api
  return (
    <Show when={api.state.draftImages.length > 0}>
      <box flexDirection="row" flexShrink={0} paddingLeft={1} columnGap={1}>
        <For each={api.state.draftImages}>
          {(image, index) => (
            <Btn label={`[Imagen #${index() + 1}]`} color={IMAGE_COLOR} bold onPress={() => api.viewImage(image)} />
          )}
        </For>
        <Label text="clic para ver" dim />
      </box>
    </Show>
  )
}

/** The microphone menu: the system's default, then each microphone connected; the one in use marked. */
function MicMenu(props: { api: MenuApi }) {
  const api = props.api
  const chosen = () => (api.state.mics.includes(api.settings.mic) ? api.settings.mic : "")
  return (
    <box flexDirection="column">
      <Show when={api.state.mics.length > 0} fallback={<Label text="Buscando micrófonos…" dim />}>
        <For each={["", ...api.state.mics]}>
          {(name) => {
            const isChosen = () => name === chosen()
            return (
              <box flexDirection="row">
                <Btn
                  label={` ${isChosen() ? "●" : "○"} ${name ? micName(name) : `Predeterminado de ${api.systemName}`} `}
                  bold={isChosen()}
                  color={isChosen() ? "black" : "#ff8787"}
                  bg={isChosen() ? "#ff8787" : undefined}
                  onPress={() => api.pickMic(name)}
                />
              </box>
            )
          }}
        </For>
      </Show>
    </box>
  )
}

/** The ⋯ menu: the controls the footer left out, each with its name. */
function MoreMenu(props: { api: MenuApi }) {
  const api = props.api
  return (
    <box flexDirection="row" flexWrap="wrap">
      <For each={api.hidden().filter((control) => control.id !== undefined)}>
        {(control) => (
          <box marginRight={1} flexShrink={0}>
            <Btn
              label={control.panel ?? control.text}
              color={control.color}
              bold
              onPress={() => {
                api.close()
                api.runControl(control.id as string)
              }}
            />
          </box>
        )}
      </For>
    </box>
  )
}

/** The color of a new session: the footer's own `+`. */
const NEW_SESSION_COLOR = "#51cf66"

/**
 * The menu `+` opens: the new session's name, typed in a framed field that has the keyboard as it opens.
 * Opened by 📍 it says the folder and names the session after it, and has two more buttons: Seguir esta
 * moves this session there, Cancelar does nothing.
 */
function NewSessionMenu(props: { api: MenuApi }) {
  let field: { value?: string; plainText?: string } | undefined
  const typed = () => field?.value ?? field?.plainText ?? ""
  const folder = () => props.api.state.newFolder
  return (
    <box flexDirection="column">
      <Show when={folder()}>
        <box flexDirection="row">
          <Label text=" Trabajar en: " color={NEW_SESSION_COLOR} bold />
          <Label text={folder()} />
        </box>
      </Show>
      <Label text=" Nombre de la pestaña" color="#74c0fc" bold />
      <box border borderStyle="rounded" borderColor={NEW_SESSION_COLOR} paddingLeft={1} paddingRight={1} width={48}>
        <input
          ref={(one: unknown) => {
            field = one as typeof field
          }}
          focused
          value={folderName(folder())}
          placeholder="vacío: la nombra OpenCode"
          placeholderColor="#868e96"
          textColor="#ffd43b"
          focusedTextColor="#ffd43b"
          cursorColor={NEW_SESSION_COLOR}
          onSubmit={() => props.api.startSession(typed())}
        />
      </box>
      <box flexDirection="row" columnGap={2}>
        <Btn label={folder() ? " Nuevo Chat " : " Empezar "} color="#101113" bg={NEW_SESSION_COLOR} bold onPress={() => props.api.startSession(typed())} />
        <Show when={folder()}>
          <Btn label=" Seguir esta " color="#101113" bg="#74c0fc" bold onPress={() => props.api.keepSession()} />
          <Btn label=" Cancelar " color="#101113" bg="#adb5bd" bold onPress={() => props.api.cancelNew()} />
        </Show>
      </box>
    </box>
  )
}

/** A folder's own name, the last part of its path: `C:\www\alfajor` is `alfajor`; a disk's root, its letter. */
export function folderName(path: string): string {
  return (path.split(/[\\/]/).filter(Boolean).pop() ?? "").replace(/:$/, "")
}

/** How many rows of sessions show at once: the rest scroll. */
const SESSIONS_ROWS = 12

/** The sessions menu: each one's title, its folder and when it last changed; a click goes to it. */
function SessionsMenu(props: { api: MenuApi }) {
  const api = props.api
  // The title takes the room left after the mark, the folder and the stamp, so each starts in one column.
  const FOLDER = 22
  const titleWidth = () => Math.max(10, api.width() - 4 - 3 - FOLDER - 1 - 12 - 2)
  return (
    <Show when={api.state.sessions.length > 0} fallback={<Label text="  Todavía no hay sesiones guardadas de este proyecto." dim />}>
      <scrollbox height={Math.min(api.state.sessions.length, SESSIONS_ROWS)} scrollY>
        <For each={api.state.sessions}>
          {(row) => (
            <box flexDirection="row" flexShrink={0} onMouseUp={() => api.openSession(row.id)}>
              <Label
                text={row.id === api.sessionNow() ? " ● " : " ○ "}
                color={row.id === api.sessionNow() ? "#51cf66" : "#868e96"}
                bold
              />
              <Label text={fit(row.title, titleWidth())} bold={row.id === api.sessionNow()} />
              <Label text={` ${fit(row.folder, FOLDER)}`} dim />
              <Label text={` ${sessionStamp(row.updated)}`} color={SESSIONS_COLOR} />
            </box>
          )}
        </For>
      </scrollbox>
    </Show>
  )
}

/**
 * The agents menu: OpenCode's way of saying what runs without asking. Each agent with what the host
 * says of it; a click on one opens the host's list, where it is picked.
 */
function AgentsMenu(props: { api: MenuApi }) {
  const api = props.api
  const room = () => Math.max(20, api.width() - 4 - 4)
  return (
    <box flexDirection="column">
      <Show when={api.state.agents.length > 0} fallback={<Label text="  OpenCode no listó agentes." dim />}>
        <For each={api.state.agents}>
          {(row) => (
            <box flexDirection="column" flexShrink={0} onMouseUp={() => api.pickAgent()}>
              <Label text={` ○ ${row.name}`} color={AGENT_COLOR} bold />
              <Show when={row.description}>
                <Label text={`    ${fit(row.description, room()).trimEnd()}`} dim />
              </Show>
            </box>
          )}
        </For>
      </Show>
      <box flexDirection="row" columnGap={1} marginTop={1}>
        <Btn label=" Siguiente agente (Tab) " color="#101113" bg={AGENT_COLOR} bold onPress={() => api.cycleAgent()} />
        <Btn label=" Elegir… " color={AGENT_COLOR} bold onPress={() => api.pickAgent()} />
      </box>
      <Label text="  En OpenCode los permisos son de cada agente (opencode.json). El que está en uso figura debajo" dim />
      <Label text="  del prompt; Tab lo cambia, como siempre." dim />
    </box>
  )
}

/**
 * The focus view's menu, as Claude Code's: off and on, each in its color with what it shows; a click on one sets
 * OpenCode's verbosity. Medium, picked in OpenCode's own settings, is marked in neither.
 */
function FocusMenu(props: { api: MenuApi }) {
  const api = props.api
  return (
    <box flexDirection="column">
      <For each={FOCUS_STATES}>
        {([id, name, what]) => (
          <box flexDirection="column" flexShrink={0} onMouseUp={() => api.setFocus(id)}>
            <box flexDirection="row" flexShrink={0}>
              <Label text={api.focus() === id ? " ● " : " ○ "} color={api.focus() === id ? FOCUS_ON_COLOR : "#868e96"} bold />
              <Label text={`${name} (${id})`} color={id === "on" ? FOCUS_ON_COLOR : FOCUS_OFF_COLOR} bold />
              <Show when={api.focus() === id}>
                <Label text="  (en uso)" dim />
              </Show>
            </box>
            <Label text={`    ${what}`} dim />
          </box>
        )}
      </For>
      <Show when={api.focus() === "medium"}>
        <Label text="  Ahora está en medio (verbosity medium): agrupa los pasos." color={FOCUS_MEDIUM_COLOR} />
      </Show>
      <Label text="  OpenCode lo guarda en cli.json (session.verbosity); también se cambia en su Configuración → Verbosity." dim />
    </box>
  )
}

/** The networks menu: every account with a user name, to open its profile; nothing is set here. */
function SocialsMenu(props: { api: MenuApi }) {
  const api = props.api
  const accounts = () =>
    SOCIALS.flatMap((social) =>
      accountsOf(api.settings.socials, social.id)
        .filter((key) => accountUrl(key, api.settings.socials[key] ?? ""))
        .map((key) => ({ social, key })),
    )
  // As many columns as the width holds: badge, name and user name.
  const CELL = 5 + 11 + 28
  const columns = () => Math.max(1, Math.min(3, Math.floor((api.width() - 4 + 2) / (CELL + 2))))
  const parts = () => {
    const all = accounts()
    const per = Math.max(1, Math.ceil(all.length / columns()))
    return Array.from({ length: columns() }, (_, index) => all.slice(index * per, (index + 1) * per))
  }
  return (
    <Show
      when={accounts().length > 0}
      fallback={<Label text="  Todavía no hay redes: cargalas en ⚙️ → Redes Sociales." dim />}
    >
      <box flexDirection="row" columnGap={2}>
        <For each={parts()}>
          {(part) => (
            <box flexDirection="column" width={CELL} flexShrink={0}>
              <For each={part}>
                {(row) => (
                  <box
                    flexDirection="row"
                    flexShrink={0}
                    onMouseUp={() => {
                      api.close()
                      api.openSocial(row.key)
                    }}
                  >
                    <Label text={fit(` ${accountLabel(row.social.badge, row.key)}`, 5)} color={row.social.color} bold />
                    <Label text={fit(row.social.name, 11)} color={row.social.color} bold />
                    <Label text={fit(api.settings.socials[row.key] ?? "", 28).trimEnd()} />
                  </box>
                )}
              </For>
            </box>
          )}
        </For>
      </box>
    </Show>
  )
}

/** The settings menu: the installer and its checks, the status line, and the networks. */
/** What the icons' settings row says when the Nerd glyphs show as squares. */
const NERD_HINT = "(¿cuadrados? falta una Nerd Font)"

function SettingsMenu(props: { api: MenuApi }) {
  const api = props.api
  const inside = () => Math.max(20, api.width() - 4)
  const narrow = () => inside() < 75
  const mark = { "": ["·", "#868e96"], working: ["…", "#ffd43b"], ok: ["✔", "#51cf66"], fail: ["✘", "#ff6b6b"] } as const

  const setupTab = () => (
    <box flexDirection="column">
      <For each={SETUP_STEPS}>
        {([name, label]) => {
          const check = () => api.state.setup[name] ?? { state: "", detail: "" }
          return (
            <box flexDirection="row">
              <box width={4} flexShrink={0}>
                <Label text={` ${mark[check().state][0]}`} color={mark[check().state][1]} bold />
              </box>
              {/* The longest step's name and a space after it: no name runs into its state. */}
              <box width={narrow() ? inside() - 4 : 47} flexShrink={0}>
                <Label text={label} color={check().state === "fail" ? mark.fail[1] : "#74c0fc"} bold />
              </box>
              {/* What it found, cut with … to the room left: a long version never pushes the row past the border. */}
              <Show when={!narrow()}>
                <Label text={fit(check().detail, inside() - 51).trimEnd()} color={mark[check().state][1]} dim={check().state === ""} />
              </Show>
            </box>
          )
        }}
      </For>
      <box flexDirection="row" marginTop={1}>
        <Btn
          label={api.state.installing ? " Instalando… " : " Instalar / reparar todo "}
          bold
          color="black"
          bg={api.state.installing ? "#ffd43b" : "#51cf66"}
          onPress={() => api.runSetup()}
        />
        <Label text=" " />
        <Btn label=" Instalar sin dictado (750 MB menos) " bold color="black" bg="#74c0fc" onPress={() => api.runSetup("lean")} />
        <Label text=" " />
        <Btn label=" Desinstalar " bold color="black" bg="#ff6b6b" onPress={() => api.runSetup("remove")} />
      </box>
      <For each={api.state.setupLog}>{(line) => <Label text={`   ${line}`} dim />}</For>
    </box>
  )

  const nameWidth = () => Math.min(26, Math.max(10, inside() - 12))
  const sideBySide = () => !narrow() && inside() >= 38 + 12 + 4 + 3 + nameWidth() + 1 + 7
  // The settings above the tables are a table too: a name, what is in use, and what changes it.
  const NAME_WIDTH = 28
  const STATE_WIDTH = 27
  // What changes a setting takes the room the name and the state leave, its buttons going on to a next line
  // when they do not fit: a large font or a panel beside the chat leave few cells, and nothing spills past
  // the border. With too little room left, they go under the name, as narrow puts them.
  const actionsRoom = () => inside() - NAME_WIDTH - STATE_WIDTH
  // Under the widest single button (' Usar barra speedy-code '), they go under the name.
  const stacked = () => narrow() || actionsRoom() < cells(" Usar barra speedy-code ")
  const Setting = (props: { name: string; color: string; state: string; on: boolean; last?: boolean; children: unknown }) => (
    <box flexDirection={stacked() ? "column" : "row"} marginBottom={stacked() || props.last ? 1 : 0}>
      <box flexDirection="row" flexWrap="wrap" flexShrink={0} width={stacked() ? inside() : undefined}>
        {/* Stacked, the name takes its own width: a column of 28 and the state after it run past a narrow frame. */}
        <box width={stacked() ? undefined : NAME_WIDTH} flexShrink={0} marginRight={stacked() ? 2 : 0}>
          <Label text={props.name} color={props.color} bold />
        </box>
        <box width={stacked() ? undefined : STATE_WIDTH} flexShrink={0}>
          <Label text={props.state} color={props.on ? "#51cf66" : "#868e96"} bold />
        </box>
      </box>
      <box
        flexDirection="row"
        flexWrap="wrap"
        flexShrink={0}
        width={stacked() ? inside() - 1 : actionsRoom()}
        paddingLeft={stacked() ? 1 : 0}
      >
        {props.children as never}
      </box>
    </box>
  )
  const familyName = () => FONT_FAMILIES.find(([id]) => id === api.fontFamily())?.[1] ?? api.fontFamily()
  const barTab = () => (
    <box flexDirection="column">
      <Setting name=" ▤  Barra speedy-code " color="#4dabf7" state={api.barOn() ? "● activa" : "○ inactiva"} on={api.barOn()}>
        <Btn
          label={api.barOn() ? " Ocultar la barra " : " Usar barra speedy-code "}
          bold
          color="black"
          bg={api.barOn() ? "#868e96" : "#4dabf7"}
          onPress={() => api.toggleBar()}
        />
      </Setting>
      <Setting
        name=" ◈  Iconos "
        color="#b197fc"
        state={api.icons() === "nerd" ? "● Nerd Fonts" : "○ emojis"}
        on={api.icons() === "nerd"}
      >
        <Btn
          label={api.icons() === "nerd" ? " Volver a los emojis " : " Usar Nerd Fonts "}
          bold
          color="black"
          bg={api.icons() === "nerd" ? "#868e96" : "#b197fc"}
          onPress={() => api.toggleIcons()}
        />
        {/* The glyphs themselves, whatever the set: they tell whether the terminal's font has them. */}
        <text wrapMode="none" selectable={false} fg="#b197fc">{"  prueba: \uf0c5 \uf0ea \uf03e \uf130 \uf013 "}</text>
        {/* Only where it fits in one line: cut in two it reads as two notes. */}
        <Show when={!narrow() && actionsRoom() > cells(NERD_HINT)}>
          <Label text={NERD_HINT} dim />
        </Show>
      </Setting>
      <Setting name=" ≡  Commits " color="#63e6be" state={`${api.commits() === "" ? "○" : "●"} ${commitsName(api.commits())}`} on={api.commits() !== ""}>
        <Btn label=" ‹ " bold color="black" bg="#63e6be" onPress={() => api.stepCommits(-1)} />
        <Label text=" " />
        <Btn label=" › " bold color="black" bg="#63e6be" onPress={() => api.stepCommits(1)} />
        <Show when={!narrow() && actionsRoom() > cells("  idioma en que se leen los commits") + 8}>
          <Label text="  idioma en que se leen los commits" dim />
        </Show>
      </Setting>
      <Setting name=" ⓘ  Ver labels " color={LABEL_FILL} state={api.labels() ? "● al pasar el mouse" : "○ ocultas"} on={api.labels()}>
        <Btn
          label={api.labels() ? " Ocultar labels " : " Mostrar labels "}
          bold
          color="black"
          bg={api.labels() ? "#868e96" : LABEL_FILL}
          onPress={() => api.toggleLabels()}
        />
      </Setting>
      {/* The terminal's own font: a program in a terminal has none, so the terminal's settings are changed. */}
      <Setting
        name=" Aa  Fuente de la terminal "
        color="#ffa94d"
        state={api.fontSize() ? `● ${familyName()} · ${api.fontSize()} pt` : "○ la de tu terminal"}
        on={api.fontSize() > 0}
      >
        <For each={FONT_FAMILIES}>
          {([id, name]) => (
            <box marginRight={1} flexShrink={0}>
              <Btn
                label={` ${name} `}
                bold
                color="black"
                bg={api.fontSize() && api.fontFamily() === id ? "#51cf66" : "#ffa94d"}
                onPress={() => api.setFont(id, api.fontSize() || DEFAULT_FONT_SIZE)}
              />
            </box>
          )}
        </For>
      </Setting>
      <Setting name="     Tamaño en puntos " color="#ffa94d" state="" on={false} last>
        <For each={FONT_SIZES}>
          {(size) => (
            <box marginRight={1} flexShrink={0}>
              <Btn
                label={` ${String(size).padStart(2)} `}
                bold
                color="black"
                bg={api.fontSize() === size ? "#51cf66" : "#ffa94d"}
                onPress={() => api.setFont(api.fontFamily(), size)}
              />
            </box>
          )}
        </For>
      </Setting>
      <box flexDirection={sideBySide() ? "row" : "column"}>
        <box flexDirection="column" flexShrink={0} marginRight={sideBySide() ? 4 : 0}>
          <Label text="COLORES" bold dim />
          <For each={LEVEL_KEYS}>
            {(key) => (
              <box flexDirection="row">
                <box width={narrow() ? 22 : 38} flexShrink={0}>
                  <Label
                    text={narrow() ? LEVEL_LABELS[key][0].replace(" usado", "").replace(" desde", "") : LEVEL_LABELS[key][0]}
                    color={LEVEL_COLORS[key]}
                    bold
                  />
                </box>
                <Btn label=" − " bold color="black" bg={LEVEL_COLORS[key]} onPress={() => api.adjustLevel(key, -5)} />
                <box width={6} flexShrink={0} justifyContent="center" flexDirection="row">
                  <Label text={`${api.settings.barLevels[key]}%`} color={LEVEL_COLORS[key]} bold />
                </box>
                <Btn label=" + " bold color="black" bg={LEVEL_COLORS[key]} onPress={() => api.adjustLevel(key, 5)} />
                <Show when={!narrow() && !sideBySide() && LEVEL_LABELS[key][1]}>
                  <Label text={`  ${LEVEL_LABELS[key][1]}`} color={LEVEL_COLORS[key]} />
                </Show>
              </box>
            )}
          </For>
        </box>
        <box flexDirection="column" flexShrink={0} marginTop={sideBySide() ? 0 : 1}>
          <Label text="PRIORIDAD AL ACHICARSE" bold dim />
          <For each={api.settings.barOrder}>
            {(key, index) => (
              <box flexDirection="row">
                <box width={3} flexShrink={0}>
                  <Label text={`${index() + 1}`.padStart(2)} color={PRIORITY_COLOR} bold />
                </box>
                <box width={nameWidth() + 1} flexShrink={0}>
                  <Label text={fit(BAR_PARTS.find(([part]) => part === key)?.[1] ?? key, nameWidth())} />
                </box>
                <Btn
                  label=" ▲ "
                  bold
                  color={index() > 0 ? "black" : DISABLED_COLOR}
                  bg={index() > 0 ? PRIORITY_COLOR : undefined}
                  onPress={index() > 0 ? () => api.movePart(key, -1) : undefined}
                />
                <Label text=" " />
                <Btn
                  label=" ▼ "
                  bold
                  color={index() < api.settings.barOrder.length - 1 ? "black" : DISABLED_COLOR}
                  bg={index() < api.settings.barOrder.length - 1 ? PRIORITY_COLOR : undefined}
                  onPress={index() < api.settings.barOrder.length - 1 ? () => api.movePart(key, 1) : undefined}
                />
              </box>
            )}
          </For>
        </box>
      </box>
      <box flexDirection="row" marginTop={1}>
        <Btn label=" Restaurar los valores por defecto " bold color="black" bg="#4dabf7" onPress={() => api.resetBar()} />
      </box>
    </box>
  )

  // Two tables of the networks side by side where the width holds them.
  // A row per account: + adds another of the network on its first row, − removes an added one.
  const fixed = 4 + 5 + 12 + 28
  const rows = (): Array<{ social: Social; key: string; index: number }> =>
    SOCIALS.flatMap((social) =>
      accountsOf(api.settings.socials, social.id).map((key, index) => ({ social, key, index })),
    )
  const tables = () => (inside() >= (fixed + 26) * 2 + 3 ? 2 : 1)
  const linkWidth = () =>
    tables() === 2 ? Math.floor((inside() - 3) / 2) - fixed : Math.max(10, inside() - fixed)
  const halves = () => {
    const all = rows()
    const per = Math.ceil(all.length / tables())
    return Array.from({ length: tables() }, (_, index) => all.slice(index * per, (index + 1) * per))
  }
  // OpenCode's own settings, as 🔧 opens them, then how Claude Desktop's terminal gets the font of the icons.
  const opencodeTab = () => (
    <box flexDirection="column">
      <Btn label=" 🔧 Configuración de OpenCode " bold color="black" bg="#ffa94d" onPress={() => {
          api.close()
          api.runControl("config")
        }} />
      <Label text="  Abre las opciones propias de OpenCode. También con 🔧 en la barra." dim />
      <box marginTop={1}>
        <Label text="Claude Desktop · su terminal" color="#ffa94d" bold />
      </box>
      <For each={DESKTOP_FONT_LINES}>
        {(line, index) =>
          index() !== 1 ? (
            <Label text={line} dim />
          ) : (
            // The name and Copiar after it put the name on the clipboard, to paste in Claude Desktop.
            <box flexDirection="row" flexWrap="wrap">
              <Label text={DESKTOP_FONT_WHERE} dim />
              <Btn label={DESKTOP_FONT} bold color="#ffa94d" onPress={() => api.copyDesktopFont()} />
              <Label text=" " />
              <Btn label=" Copiar " bold color="black" bg="#51cf66" onPress={() => api.copyDesktopFont()} />
            </box>
          )
        }
      </For>
    </box>
  )

  const socialsTab = () => (
    <box flexDirection="row" columnGap={3}>
      <For each={halves()}>
        {(part) => (
          <box flexDirection="column" flexShrink={0}>
            <Label
              text={fit(" Red", 4 + 5 + (narrow() ? 0 : 12)) + fit("Usuario", 28) + (narrow() ? "" : fit("Link", linkWidth()))}
              bold
              color="black"
              bg="#f783ac"
            />
            <For each={part}>
              {(row) => {
                const handle = () => api.settings.socials[row.key] ?? ""
                const link = () => accountUrl(row.key, handle())
                const isFirst = row.index === 0
                return (
                  <box flexDirection="row">
                    <box width={4} flexShrink={0}>
                      <Show
                        when={isFirst}
                        fallback={<Btn label=" − " color="#ff6b6b" bold onPress={() => api.removeAccount(row.key)} />}
                      >
                        <Btn label=" + " color={row.social.color} bold onPress={() => api.addAccount(row.social.id)} />
                      </Show>
                    </box>
                    <box width={5} flexShrink={0}>
                      <Label text={accountLabel(row.social.badge, row.key)} color={row.social.color} bold dim={!isFirst} />
                    </box>
                    <Show when={!narrow()}>
                      <box width={12} flexShrink={0}>
                        <Label
                          text={isFirst ? row.social.name : `  cuenta ${row.index + 1}`}
                          color={row.social.color}
                          bold={isFirst}
                          dim={!isFirst}
                        />
                      </box>
                    </Show>
                    <box width={28} flexShrink={0}>
                      <Btn
                        label={fit(handle() || "usuario ✎", 26)}
                        color={handle() ? undefined : "#868e96"}
                        onPress={() => api.editSocial(row.key)}
                      />
                    </box>
                    <Show when={!narrow()}>
                      <Label
                        text={fit(link() || "—", linkWidth()).trimEnd()}
                        color={link() ? row.social.color : undefined}
                        dim={!link()}
                      />
                    </Show>
                  </box>
                )
              }}
            </For>
          </box>
        )}
      </For>
    </box>
  )

  return (
    <box flexDirection="column">
      <box flexDirection="row" marginBottom={1}>
        <For each={SETTINGS_TABS}>
          {([id, label, tint, short]) => {
            const isOpen = () => id === api.state.settingsTab
            return (
              <box marginRight={narrow() ? 1 : 2} flexShrink={0}>
                <Btn
                  label={` ${isOpen() ? "▸ " : ""}${narrow() ? short : label} `}
                  bold
                  color={isOpen() ? "black" : tint}
                  bg={isOpen() ? tint : undefined}
                  onPress={() => api.set((draft) => void (draft.settingsTab = id))}
                />
              </box>
            )
          }}
        </For>
      </box>
      <Show when={api.state.settingsTab === "setup"}>{setupTab()}</Show>
      <Show when={api.state.settingsTab === "bar"}>{barTab()}</Show>
      <Show when={api.state.settingsTab === "socials"}>{socialsTab()}</Show>
      <Show when={api.state.settingsTab === "opencode"}>{opencodeTab()}</Show>
    </box>
  )
}

/** The frame's title and color for the menu on screen. */
export function menuHeading(open: MenuName, settings: SpeedySettings): { title: string; color: string } {
  // Each menu's title as its control's label reads; the voice's carries the voice in use, written as it is.
  const heading = menuHeadingText(open, settings)
  return open === "voices" ? heading : { ...heading, title: labelCase(heading.title) }
}

function menuHeadingText(open: MenuName, settings: SpeedySettings): { title: string; color: string } {
  switch (open) {
    case "voices":
      return { title: voiceTitle(settings.picks), color: languageColor(settings.picks.active) }
    case "mic":
      return { title: "Micrófono", color: "#ff6b6b" }
    case "history":
      return { title: "📎 Historial de Audios", color: "#ffd43b" }
    case "texts":
      return { title: "📥 Historial de Textos", color: TEXTS_COLOR }
    case "copied":
      return { title: "🖼️ Historial de Imágenes", color: COPIED_COLOR }
    case "socials":
      return { title: "Redes Sociales", color: "#f783ac" }
    case "sessions":
      return { title: "Historial de Chats", color: SESSIONS_COLOR }
    case "agent":
      return { title: "Agentes y Permisos", color: AGENT_COLOR }
    case "focus":
      return { title: "Modo Foco", color: FOCUS_COLOR }
    case "new":
      return { title: "+ Nuevo Chat", color: NEW_SESSION_COLOR }
    case "more":
      return { title: "Más", color: "#adb5bd" }
    default:
      return { title: "Configuración", color: "#adb5bd" }
  }
}

/** The menu on screen, framed; nothing when none is open. */
export function MenuFrame(props: { api: MenuApi }) {
  const api = props.api
  const heading = () => menuHeading(api.state.open, api.settings)
  return (
    <Show when={api.state.open !== ""}>
      {/* The close mark's row comes after the frame in the tree, so it is drawn over it, and
          column-reverse puts it on top, pulled one row down onto the border. */}
      <box flexDirection="column-reverse" flexShrink={0} width={api.width()}>
      <box
        flexDirection="column"
        flexShrink={0}
        width={api.width()}
        border
        borderStyle="single"
        borderColor={heading().color}
        // The screen's own background: a blank cell of the menu covers what is drawn under it.
        backgroundColor={api.background()}
        title={` ${heading().title} `}
        titleAlignment="center"
        paddingLeft={1}
        paddingRight={1}
        paddingTop={1}
      >
        <Show when={api.state.open === "voices"}>
          <VoiceMenu api={api} />
        </Show>
        <Show when={api.state.open === "history"}>
          <HistoryMenu api={api} />
        </Show>
        <Show when={api.state.open === "texts"}>
          <TextsMenu api={api} />
        </Show>
        <Show when={api.state.open === "copied"}>
          <CopiedMenu api={api} />
        </Show>
        <Show when={api.state.open === "socials"}>
          <SocialsMenu api={api} />
        </Show>
        <Show when={api.state.open === "agent"}>
          <AgentsMenu api={api} />
        </Show>
        <Show when={api.state.open === "focus"}>
          <FocusMenu api={api} />
        </Show>
        <Show when={api.state.open === "sessions"}>
          <SessionsMenu api={api} />
        </Show>
        <Show when={api.state.open === "new"}>
          <NewSessionMenu api={api} />
        </Show>
        <Show when={api.state.open === "mic"}>
          <MicMenu api={api} />
        </Show>
        <Show when={api.state.open === "more"}>
          <MoreMenu api={api} />
        </Show>
        <Show when={api.state.open === "settings"}>
          <SettingsMenu api={api} />
        </Show>
      </box>
      <box flexDirection="row" justifyContent="flex-end" flexShrink={0} width={api.width()} marginBottom={-1} zIndex={1}>
        {/* A blank on either side, on the screen's own background, cuts the line around the mark.
            The mark is `×`: in every font, one cell and one color. `✕` came from a fallback font,
            drawn wider than its cell; `╳` filled the cell but stood too tall. */}
        <Btn label=" × " color="#ff6b6b" bg={api.background()} bold onPress={() => api.close()} />
        <box width={2} flexShrink={0} />
      </box>
      </box>
    </Show>
  )
}
