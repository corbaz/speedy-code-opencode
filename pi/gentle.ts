/**
 * Gentle Shell's own status bar, the row over the conversation with the folder, the mode, the model, the
 * context, the cost and the usage: not drawn while speedy's status line is, which says the same.
 *
 * Gentle Shell has no setting that takes that row away (its header goes on top, under the prompt or split in
 * two). It draws the row from a part named `header` that it keeps in a state on the terminal, under a symbol
 * any extension can ask for, and a header that gives no rows is not drawn. So that part is made to give none
 * while speedy's line is on, and is Gentle Shell's own again when it is off or speedy stops. The state is
 * Gentle Shell's experiment, not an API: where it is not as expected, nothing is touched and the bar stays.
 */

/** The state Gentle Shell keeps on the terminal for its rail and its bars. */
export const GENTLE_STATE = Symbol.for("gentle-pi.experimental-sidebar.state")
const HEADER = "header"

interface Part {
  render?: (width: number) => readonly string[]
  digest?: () => string
  handleMouse?: (event: unknown) => unknown
}
type Own = Pick<Part, "render" | "digest" | "handleMouse">

/**
 * Keeps Gentle Shell's header from drawing while `isQuiet` says so: the one registered now and each one it
 * registers later (a session that comes makes its own). Gives what puts everything back.
 */
export function quietGentleBar(terminal: object | undefined, isQuiet: () => boolean): () => void {
  if (!terminal) return () => {}
  const held = terminal as Record<symbol, { active?: boolean; parts?: unknown } | undefined>
  // Gentle Shell makes the state the first time one of its extensions asks for it, in this shape: made here
  // first, it finds it and uses it.
  const state = (held[GENTLE_STATE] ??= { active: false, parts: new Map<string, Part>() })
  const parts = state.parts
  if (!(parts instanceof Map)) return () => {}

  const owns = new WeakMap<Part, Own>()
  const quiet = (part: Part | undefined): void => {
    if (!part || typeof part !== "object" || owns.has(part) || typeof part.render !== "function") return
    const own: Own = { render: part.render, digest: part.digest, handleMouse: part.handleMouse }
    try {
      part.render = function (this: Part, width: number) {
        return isQuiet() ? [] : (own.render?.call(this, width) ?? [])
      }
      // Gentle Shell lays its screen out again when a part's digest changes: quiet or not is part of it.
      if (own.digest) part.digest = function (this: Part) {
        return `${isQuiet() ? "quiet|" : ""}${own.digest?.call(this)}`
      }
      if (own.handleMouse) part.handleMouse = function (this: Part, event: unknown) {
        return isQuiet() ? undefined : own.handleMouse?.call(this, event)
      }
      owns.set(part, own)
    } catch {
      // A part that cannot be changed is drawn as Gentle Shell draws it.
    }
  }
  const loud = (part: Part | undefined): void => {
    const own = part && owns.get(part)
    if (!part || !own) return
    Object.assign(part, own)
    owns.delete(part)
  }

  quiet(parts.get(HEADER) as Part | undefined)
  const registered = parts as Map<string, Part>
  registered.set = function (this: Map<string, Part>, key: string, part: Part) {
    if (key === HEADER) quiet(part)
    return Map.prototype.set.call(this, key, part) as Map<string, Part>
  }
  return () => {
    // The map's own `set` again, and the header as Gentle Shell made it.
    delete (registered as { set?: unknown }).set
    loud(registered.get(HEADER))
  }
}
