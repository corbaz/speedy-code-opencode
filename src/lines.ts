/**
 * What a process says, line by whole line, whatever the pieces it comes in: a line cut between two pieces is
 * given once, when its end comes.
 */

export interface Lines {
  push(chunk: string): void
  /** The process ended: what it said last, with no line end after it, is a line too. */
  end(): void
}

/** A line with no end is not waited for beyond this: what came of it is dropped. */
const LINE_MOST = 1 << 20

export function createLines(onLine: (line: string) => void): Lines {
  let rest = ""
  return {
    push(chunk) {
      const parts = (rest + chunk).split("\n")
      rest = parts.pop() ?? ""
      if (rest.length > LINE_MOST) rest = ""
      for (const part of parts) onLine(part.endsWith("\r") ? part.slice(0, -1) : part)
    },
    end() {
      if (rest) onLine(rest)
      rest = ""
    },
  }
}
