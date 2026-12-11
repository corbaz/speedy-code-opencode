/**
 * What was written in the prompt when a control runs a command of Pi's own (`/model`, `/new`): Pi runs them
 * only from its prompt, so the command takes the draft's place, and the draft goes back afterwards. At once
 * while the session stays, also when a command that starts one starts none (`/resume` left with Escape); and
 * in the next session when one does start, from a slot that outlives the app.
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
