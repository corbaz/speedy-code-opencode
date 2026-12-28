/**
 * The answers that end while another audio is made or sounds. They wait, in order, and each is read once the one
 * before is over: what the person presses still takes the place of what sounds at once, and they go on after it.
 */

export interface AnswerQueueOptions<Answer> {
  /** Whether nothing is made nor listened to. A sound paused by the person is still being listened to. */
  readonly isFree: () => boolean
  readonly read: (answer: Answer) => Promise<unknown>
  readonly onError: (message: string) => void
}

export class AnswerQueue<Answer> {
  readonly #options: AnswerQueueOptions<Answer>
  #waiting: Answer[] = []
  /** The presses and readings under way: between the sound one ends and the one it starts, the voice is not free. */
  #held = 0

  constructor(options: AnswerQueueOptions<Answer>) {
    this.#options = options
  }

  /** An answer that ended: read now, or when its turn comes. */
  add(answer: Answer): void {
    this.#waiting.push(answer)
    this.next()
  }

  /** Forgets the answers waiting. */
  clear(): void {
    this.#waiting = []
  }

  /** Runs what ends a sound or puts another in its place: the answers waiting are looked at once it is done. */
  async hold<Result>(work: () => Promise<Result>): Promise<Result> {
    this.#held += 1
    try {
      return await work()
    } finally {
      this.#held -= 1
      this.next()
    }
  }

  /** Reads the answer that waits first, when the voice is free. Called whenever a sound ends. */
  next(): void {
    if (this.#held > 0 || this.#waiting.length === 0 || !this.#options.isFree()) return
    const answer = this.#waiting.shift() as Answer
    this.hold(() => this.#options.read(answer)).catch((error) => this.#options.onError(error instanceof Error ? error.message : String(error)))
  }
}
