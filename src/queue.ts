/**
 * The answers that end while another audio is made or sounds. They wait, in order, and each is read once the one
 * before is over: what the person presses still takes the place of what sounds at once, and they go on after it.
 * One that comes while the person is out of this terminal (here.ts) is late: its popup is there when they come,
 * paused, and it and the ones after sound once they press play. So are the ones waiting then: none takes the place of
 * another before they come.
 */

/** An answer to read: late when it ended, or its audio was ready, while the person was elsewhere. */
export interface ComingAnswer {
  isLate: boolean
}

export interface AnswerQueueOptions<Answer extends ComingAnswer> {
  /**
   * Whether nothing is made nor listened to. A sound paused by the person is still being listened to; one paused
   * is not with `takesPlace`: a late answer nobody played yet leaves its place to one that is not late.
   */
  readonly isFree: (takesPlace: boolean) => boolean
  /** `isThere`: called once a late answer is about to be there, paused, when its reading lasts as long as its sound. */
  readonly read: (answer: Answer, isThere: () => void) => Promise<unknown>
  readonly onError: (message: string) => void
}

export class AnswerQueue<Answer extends ComingAnswer> {
  readonly #options: AnswerQueueOptions<Answer>
  #waiting: Answer[] = []
  /** The answer read last, while nothing the person pressed took its place. */
  #current: Answer | undefined
  /** The presses and readings under way: between the sound one ends and the one it starts, the voice is not free. */
  #held = 0

  constructor(options: AnswerQueueOptions<Answer>) {
    this.#options = options
  }

  /** An answer that ended: read now, or when its turn comes. The late ones let the others go first. */
  add(answer: Answer): void {
    const late = answer.isLate ? -1 : this.#waiting.findIndex((one) => one.isLate)
    this.#waiting.splice(late < 0 ? this.#waiting.length : late, 0, answer)
    this.next()
  }

  /** Forgets the answers waiting. */
  clear(): void {
    this.#waiting = []
  }

  /** Something sounds: when the late answer was waiting to be played, the person is listening, to the ones after it too. */
  heard(): void {
    if (!this.#current?.isLate) return
    this.#current.isLate = false
    for (const answer of this.#waiting) answer.isLate = false
  }

  /** The person is not there as an answer comes up, its audio ready: it is late, and so are the ones that ended meanwhile. */
  missed(answer: ComingAnswer): void {
    answer.isLate = true
    if (answer !== this.#current) return
    for (const one of this.#waiting) one.isLate = true
  }

  /** The person plays something else: a late answer left its place to it, and what sounds is no press on that one. */
  taken(): void {
    this.#current = undefined
  }

  /**
   * Runs what ends a sound or puts another in its place: the answers waiting are looked at once it is done, or, from
   * its call to `isThere` on, as the voice changes. `held`: that of the hold this work is already under.
   */
  async hold<Result>(work: (isThere: () => void) => Promise<Result>, held?: () => void): Promise<Result> {
    if (held) return work(held)
    let isHeld = true
    const release = () => {
      if (isHeld) this.#held -= 1
      isHeld = false
    }
    this.#held += 1
    try {
      return await work(release)
    } finally {
      release()
      this.next()
    }
  }

  /** Reads the answer that waits first, when the voice is free. Called whenever a sound ends. */
  next(): void {
    const answer = this.#waiting[0]
    if (this.#held > 0 || !answer || !this.#options.isFree(this.#current?.isLate === true && !answer.isLate)) return
    this.#waiting.shift()
    this.#current = answer
    this.hold((isThere) => this.#options.read(answer, isThere)).catch((error) => this.#options.onError(error instanceof Error ? error.message : String(error)))
  }
}
