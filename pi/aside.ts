/**
 * Work a control starts and does not wait for: reading the clipboard, opening a popup, writing a file. What it
 * throws is said to the person; left unheard, Pi itself would end on it.
 */
export function aside(work: Promise<unknown> | void, say: (message: string) => void): void {
  if (!work) return
  work.catch((error: unknown) => say(`algo falló: ${error instanceof Error ? error.message : String(error)}`))
}
