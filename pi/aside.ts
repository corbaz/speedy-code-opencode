/**
 * Work a control starts and does not wait for: reading the clipboard, opening a popup, writing a file. What it
 * throws is said to the person; left unheard, Pi itself would end on it.
 */
export function aside(work: Promise<unknown> | void, say: (message: string) => void): void {
  if (!work) return
  work.catch((error: unknown) => say(`algo falló: ${error instanceof Error ? error.message : String(error)}`))
}

/** `work`'s answer when it comes within `ms`; "late" when it does not. The work itself goes on. */
export function within<T>(work: Promise<T>, ms: number): Promise<T | "late"> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve("late"), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/** `work`, never two of its runs at once: asked for while it runs, it is that run, not another. */
export function single(work: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | undefined
  return () => {
    running ??= work().finally(() => {
      running = undefined
    })
    return running
  }
}

/**
 * `work`, one run at a time: asked for again while it runs, it runs once more after, so what changed meanwhile
 * is seen; however many times it was asked, once.
 */
export function oneAtATime(work: () => Promise<void>): () => Promise<void> {
  let isAskedAgain = false
  const run = single(async () => {
    do {
      isAskedAgain = false
      await work()
    } while (isAskedAgain)
  })
  let isRunning = false
  return () => {
    if (isRunning) isAskedAgain = true
    isRunning = true
    return run().finally(() => {
      isRunning = false
    })
  }
}
