/**
 * Whether the person is in this terminal. It is told to the session's popups by a file of its own that says
 * `here` or `away` (SPEEDY_HERE; engine/owner.ps1 tells the whole of it): they are seen, and sound, only here.
 * Beside it `<file>.front` has the process of the popup in front, written by that popup: the terminal loses the
 * focus to it too, and the person has not left. A terminal that never tells its focus leaves the person here.
 */

import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export class Here {
  /** The file the popups read. */
  readonly file: string
  #said = ""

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
    try {
      writeFileSync(this.file, said, "utf8")
      // The terminal has the focus: no popup is in front.
      if (isFocused) writeFileSync(`${this.file}.front`, "", "utf8")
    } catch {
      // As above.
    }
  }

  /** Whether the person is out of this session: its terminal has no focus, and none of its popups is in front. */
  get isAway(): boolean {
    if (this.#said !== "away") return false
    try {
      return readFileSync(`${this.file}.front`, "utf8").trim() === ""
    } catch {
      return true
    }
  }

  /** The session is over: its files go. */
  end(): void {
    for (const file of [this.file, `${this.file}.front`]) {
      try {
        rmSync(file, { force: true })
      } catch {
        // Nothing reads it any more.
      }
    }
  }
}
