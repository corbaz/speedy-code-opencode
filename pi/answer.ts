/** What Pi's `message_end` hands over, as far as it is read here. */
interface MessageShape {
  readonly role?: string
  readonly content?: unknown
}

/**
 * The text of an assistant's message: its text blocks, one after another. Its thinking, its tool calls and
 * every message that is not the assistant's give nothing.
 */
export function answerText(message: unknown): string {
  const one = message as MessageShape | undefined
  if (!one || one.role !== "assistant") return ""
  if (typeof one.content === "string") return one.content.trim()
  if (!Array.isArray(one.content)) return ""
  return one.content
    .flatMap((block: { type?: string; text?: unknown }) => (block?.type === "text" && typeof block.text === "string" ? [block.text.trim()] : []))
    .filter(Boolean)
    .join("\n\n")
}
