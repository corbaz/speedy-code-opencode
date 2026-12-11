/**
 * What is said into Pi's prompt and what is cleaned up there: 🎙 dictates with the engine's local model (the
 * words go into the prompt as they are heard), ▾ beside it picks the microphone, and 🖋 corrects what is written.
 * The engine is OpenCode's port's own (src/dictation.ts, src/polish.ts).
 */

import { join } from "node:path"

import { Dictation } from "../src/dictation"
import { createListener } from "../src/engine"
import type { ListeningState } from "../src/footer"
import { createPolisher } from "../src/polish"
import { run } from "../src/system"
import { parseMics } from "../src/voices"
import { controlFile, removeControl, writeControl } from "./control"
import { micMenu } from "./menus"
import { tint } from "./paint"
import type { Shell } from "./shell"

/** The widget above the prompt that shows the phrase being heard. */
const HEARING = "speedy-code-hearing"

export interface Ear {
  readonly state: () => ListeningState
  /** True while 🖋 works. */
  readonly polishing: () => boolean
  /** 🎙: starts the dictation, or ends it once the phrase under way is written. */
  toggle(): Promise<void>
  openMics(): void
  /** 🖋: what is written in the prompt, corrected in its place. */
  polish(): Promise<void>
  stop(): Promise<void>
}

/** The system's name as the microphone menu says it. */
export function systemName(platform: NodeJS.Platform = process.platform): string {
  return platform === "win32" ? "Windows" : platform === "darwin" ? "macOS" : "Linux"
}

/**
 * Whether a piece of what was heard is typed into the prompt instead of pasted: Pi's paste puts a space before
 * a text that starts like a path (`.`, `/`, `~`) when a word is before the cursor, which would leave a phrase's
 * period apart from its last word.
 */
export function isTyped(words: string): boolean {
  return /^[./~]/.test(words)
}

export function createEar(shell: Shell, voice: { quiet(): Promise<void> }): Ear {
  let state: ListeningState = "off"
  let isPolishing = false
  let mics: string[] | undefined

  /** The phrase under way, in gray above the prompt; gone once it is written. */
  const showPartial = (text: string): void => {
    try {
      shell.ctx.ui.setWidget(HEARING, text ? [tint(` 🎙 ${text}`, "#868e96")] : undefined)
    } catch {
      // The session ended while a phrase was heard.
    }
  }

  const dictation = new Dictation({
    listen: createListener(shell.engine),
    controlPath: () => controlFile("listen"),
    writeControl,
    removeControl,
    onState: (now) => {
      state = now
      if (now === "off") showPartial("")
      shell.redraw()
    },
    // What is heard goes into the prompt as it is heard, at its cursor.
    onText: (words) => {
      showPartial("")
      // Typed, the keys go to whatever has them: with a menu open, the piece is pasted.
      if (isTyped(words) && !shell.menuOpen()) shell.type(words)
      else shell.ctx.ui.pasteToEditor(words)
    },
    onPartial: showPartial,
    onError: (message) => shell.say(message, "error"),
  })

  const loadMics = async (): Promise<void> => {
    const result = await run([shell.engine.python, join(shell.engine.root, "engine", "listen.py"), "--list"])
    mics = result.code === 0 ? parseMics(result.stdout) : []
    shell.redraw()
  }

  const micsSpec = micMenu(() => ({
    mics,
    mic: shell.settings().mic,
    systemName: systemName(),
    pick: (name) => {
      shell.update((draft) => {
        draft.mic = name
      })
      shell.closeMenu()
    },
  }))

  const polish = createPolisher(shell.engine)

  return {
    state: () => state,
    polishing: () => isPolishing,
    async toggle() {
      if (state === "off") {
        // The voice would be heard by the microphone near the speakers: it pauses.
        await voice.quiet()
        const settings = shell.settings()
        void dictation.start(settings.picks.active ?? "es", settings.mic || undefined)
        return
      }
      // The engine still writes the phrase under way before it ends.
      await dictation.finish()
    },
    openMics() {
      shell.openMenu(micsSpec)
      void loadMics()
    },
    async polish() {
      if (isPolishing) return
      const draft = shell.ctx.ui.getEditorText().trim()
      if (!draft) return shell.say("escribí algo en el prompt para corregirlo")
      isPolishing = true
      shell.redraw()
      let result: Awaited<ReturnType<typeof polish>>
      try {
        result = await polish({ text: draft })
      } finally {
        isPolishing = false
        shell.redraw()
      }
      if ("error" in result) return shell.say(result.error, "error")
      try {
        shell.ctx.ui.setEditorText(result.text)
      } catch {
        // The session ended while the text was corrected.
      }
    },
    async stop() {
      showPartial("")
      await dictation.stop().catch(() => {})
    },
  }
}
