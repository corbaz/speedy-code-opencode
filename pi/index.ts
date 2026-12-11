/**
 * speedy-code for Pi, and for Gentle Shell, which is Pi with the Gentle package: the same bar, menus and voice
 * Claude Code, OpenCode and agy have, drawn through Pi's extension API. Loaded from `extensions` in the
 * settings of each home (`~/.pi/agent`, `~/.gentle-shell/agent`).
 */

import { startApp, type App } from "./app"
import type { PiApi, PiContext } from "./host"

export default function speedyCode(pi: PiApi): void {
  let app: App | undefined

  pi.on("session_start", (_event: never, ctx: PiContext) => {
    app?.stop("new")
    // The bar is drawn on Pi's own screen: a print, JSON or RPC run has none.
    app = ctx.mode === "tui" ? startApp(pi, ctx) : undefined
  })
  pi.on("session_shutdown", (event: never) => {
    app?.stop((event as { reason?: string }).reason)
    app = undefined
  })
  for (const event of ["model_select", "thinking_level_select"]) pi.on(event, () => app?.refresh())
  pi.on("message_end", (event: never) => app?.heard((event as { message?: unknown }).message))
  pi.on("agent_settled", () => app?.settled())
}
