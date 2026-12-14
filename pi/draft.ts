/**
 * What was written in the prompt when a control runs a command of Pi's own (`/model`, `/new`): Pi runs them
 * only from its prompt, so the command takes the draft's place, and the draft goes back afterwards. At once
 * while the session stays, also when a command that starts one starts none (`/resume` left with Escape); and
 * in the next session when one does start, from a slot that outlives the app. What an update left to say
 * crosses a reload the same way (createKeptNotice).
 */

/** The prompt is looked at this often, this many times (about 2 s): still not empty, the draft is let go. */
export const DRAFT_BACK_MS = 50
export const DRAFT_BACK_TRIES = 40

export type Drafts = {
  /** A command is about to run in the draft's place. */
  keep(draft: string, startsSession: boolean): void
  /** A session started: what the command that started it kept goes into its prompt. */
  restore(): void
  /** The session went on (the agent is at work again): a draft kept for one that never started is not owed. */
  drop(): void
}

export function createDrafts(input: {
  readonly prompt: { text(): string; set(text: string): void }
  readonly slot: { get(): string | undefined; set(draft: string | undefined): void }
  /** The app is bound to a session and not stopped: only then is the prompt its own to write. */
  readonly isLive: () => boolean
  readonly later: (work: () => void, ms: number) => void
}): Drafts {
  const putBack = (draft: string, tries = DRAFT_BACK_TRIES): void => {
    if (!input.isLive()) return
    const now = input.prompt.text()
    // Already there: this session's way back and the next one's both ran, and one of them wrote it. Looking
    // on would write it again once the person sent or cleared it.
    if (now === draft) return
    if (now === "") input.prompt.set(draft)
    else if (tries > 0) input.later(() => putBack(draft, tries - 1), DRAFT_BACK_MS)
  }
  return {
    keep(draft, startsSession) {
      // Kept for the session this command starts; one an earlier command kept is not this one's.
      input.slot.set(draft && startsSession ? draft : undefined)
      if (draft) input.later(() => putBack(draft), DRAFT_BACK_MS)
    },
    restore() {
      const draft = input.slot.get()
      if (!draft) return
      input.slot.set(undefined)
      input.later(() => putBack(draft), 2 * DRAFT_BACK_MS)
    },
    drop() {
      input.slot.set(undefined)
    },
  }
}

/** What is left to say, and when it was kept. */
export type Notice = { readonly text: string; readonly at: number; readonly kind?: "info" | "error" }

/** Said this long after the bar is back: Pi clears its notices as it loads its extensions again. */
export const NOTICE_AFTER_MS = 1500
/** Kept longer than this, the reload it waited for never came: it is not a later start's to say. */
export const NOTICE_FRESH_MS = 60000

export type KeptNotice = {
  /** What went wrong, kept for the app that starts after the reload; nothing wrong, nothing kept. */
  keep(problem: string, kind?: "info" | "error"): void
  /** An app started: what was kept for it is said, once. */
  sayKept(): void
}

/**
 * What the slot holds, as a notice: the speedy an update replaces may have kept it as a plain text (the reload
 * that brings this one in), which is a notice of now.
 */
function whole(kept: Notice | string | undefined, now: number): Notice | undefined {
  if (!kept) return undefined
  return typeof kept === "string" ? { text: kept, at: now } : kept
}

/**
 * What an update left to say (why it was not taken, packages that could not be installed), across the reload
 * that follows it: Pi clears what was said as it loads its extensions again, so it is said once more by the
 * app that starts then. The slot outlives the app, as the draft's does.
 */
export function createKeptNotice(input: {
  readonly slot: { get(): Notice | undefined; set(notice: Notice | undefined): void }
  readonly isLive: () => boolean
  readonly later: (work: () => void, ms: number) => void
  readonly say: (notice: string, kind: "info" | "error") => void
  readonly now: () => number
}): KeptNotice {
  return {
    keep(problem, kind = "error") {
      input.slot.set(problem ? { text: problem, at: input.now(), kind } : undefined)
    },
    sayKept() {
      const kept = whole(input.slot.get(), input.now())
      if (!kept) return
      if (input.now() - kept.at > NOTICE_FRESH_MS) return input.slot.set(undefined)
      input.later(() => {
        const notice = whole(input.slot.get(), input.now())
        // Stopped before it was said (a second reload): it stays kept, for the app that starts next.
        if (!notice || !input.isLive()) return
        input.slot.set(undefined)
        input.say(notice.text, notice.kind ?? "error")
      }, NOTICE_AFTER_MS)
    },
  }
}
