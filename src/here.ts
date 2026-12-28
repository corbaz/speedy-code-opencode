/**
 * Whether the person is in this terminal. It is told to the session's popups by a file of its own that says
 * `here` or `away` (SPEEDY_HERE; engine/owner.ps1 tells the whole of it): they are seen, and sound, only here.
 * Beside it `<file>.front` has the process of the popup in front, written by that popup: the terminal loses the
 * focus to it too, and the person has not left. A terminal that never tells its focus leaves the person here; one
 * that tells it for its tabs but not for its window (herdr) does too, but for what the popups see of it (`seen`).
 */

import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

/** The renderer of a host, as far as it tells whether its terminal has the focus. */
interface FocusTeller {
  on?(event: "focus" | "blur", listener: () => void): unknown
  off?(event: "focus" | "blur", listener: () => void): unknown
}

/** Tells `tell` as the terminal of `screen` gets the focus or loses it, until what it returns is called. */
export function followTerminalFocus(screen: unknown, tell: (isFocused: boolean) => void): () => void {
  const teller = screen as FocusTeller | undefined
  const [onFocus, onBlur] = [() => tell(true), () => tell(false)]
  teller?.on?.("focus", onFocus)
  teller?.on?.("blur", onBlur)
  return () => {
    teller?.off?.("focus", onFocus)
    teller?.off?.("blur", onBlur)
  }
}

/** Whether a process goes on: a popup that ended in front left its own in the file. */
function isAlive(id: number): boolean {
  try {
    return process.kill(id, 0)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

export class Here {
  /** The file the popups read. */
  readonly file: string
  #said = ""
  #again: ReturnType<typeof setTimeout> | undefined
  /** The popups up that see the person out of the terminal's window. */
  readonly #outBy = new Set<object>()
  /** The popups over: what they said last can be read after their end. */
  readonly #over = new WeakSet<object>()

  constructor(folder: string) {
    this.file = join(folder, `here-${randomUUID()}.txt`)
    try {
      mkdirSync(folder, { recursive: true })
    } catch {
      // Where it cannot be written the popups are always seen, as if the person never left.
    }
    this.tell(true)
  }

  /** The terminal got the focus, or lost it. */
  tell(isFocused: boolean): void {
    const said = isFocused ? "here" : "away"
    if (said === this.#said) return
    this.#said = said
    this.#write()
  }

  /** What a popup sees of the terminal's window: whether the person is out of it; nothing once the popup is over. */
  seen(popup: object, isOut?: boolean): void {
    if (isOut === undefined) {
      this.#over.add(popup)
      this.#outBy.delete(popup)
    } else if (this.#over.has(popup)) return
    else if (isOut) this.#outBy.add(popup)
    else this.#outBy.clear()
  }

  /** Puts what was said last in the file. One that something else has open is tried again in a moment, for a second. */
  #write(tries = 0): void {
    clearTimeout(this.#again)
    try {
      writeFileSync(this.file, this.#said, "utf8")
      // The terminal has the focus: no popup is in front.
      if (this.#said === "here") writeFileSync(`${this.file}.front`, "", "utf8")
    } catch {
      if (tries >= 20) return
      this.#again = setTimeout(() => this.#write(tries + 1), 50)
      this.#again.unref()
    }
  }

  /** Whether the person is out of this session: its terminal has no focus, and none of its popups is in front; or a popup sees them out of its window. */
  get isAway(): boolean {
    if (this.#outBy.size > 0) return true
    if (this.#said !== "away") return false
    try {
      const front = readFileSync(`${this.file}.front`, "utf8").trim()
      return front === "" || !isAlive(Number(front))
    } catch {
      // Where nothing can be written, as if they never left.
      return false
    }
  }

  /** The session is over: its files go. */
  end(): void {
    clearTimeout(this.#again)
    for (const file of [this.file, `${this.file}.front`]) {
      try {
        rmSync(file, { force: true })
      } catch {
        // Nothing reads it any more.
      }
    }
  }
}
