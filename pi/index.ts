/**
 * speedy-code for Pi, and for Gentle Shell, which is Pi with the Gentle package: the same bar, menus and voice
 * Claude Code, OpenCode and agy have, drawn through Pi's extension API. Loaded from `extensions` in the
 * settings of each home (`~/.pi/agent`, `~/.gentle-shell/agent`).
 */

import { startApp, type App } from "./app"
import type { PiApi, PiContext } from "./host"
import { MOVE_COMMAND } from "./workspace"

/** The app, kept for the whole process: each session that starts takes it over. */
const APP = Symbol.for("speedy-code.pi.app")
const held = globalThis as unknown as Record<symbol, App | undefined>

export default function speedyCode(pi: PiApi): void {
  pi.on("session_start", (_event: never, ctx: PiContext) => {
    // The bar is drawn on Pi's own screen: a print, JSON or RPC run has none.
    if (ctx.mode !== "tui") return
    const app = held[APP]
    if (app) app.bind(pi, ctx)
    else held[APP] = startApp(pi, ctx)
  })
  pi.on("session_shutdown", (event: never) => {
    const reason = (event as { reason?: string }).reason
    // Another session comes (`new`, `resume`, `fork`): the app waits for it. Pi ending, or loading its
    // extensions again (this file among them, anew), ends it.
    if (reason === "new" || reason === "resume" || reason === "fork") return held[APP]?.unbind()
    held[APP]?.stop()
    held[APP] = undefined
  })
  for (const event of ["model_select", "thinking_level_select"]) pi.on(event, () => held[APP]?.refresh())
  pi.on("message_end", (event: never) => held[APP]?.heard((event as { message?: unknown }).message))
  pi.on("agent_start", () => held[APP]?.started())
  pi.on("agent_settled", () => held[APP]?.settled())
  // 📍 runs it: a session of another folder takes the window through a call Pi gives a command alone.
  pi.registerCommand?.(MOVE_COMMAND, {
    description: "speedy-code: pasa a trabajar en otra carpeta",
    handler: async (args, ctx) => held[APP]?.move(args, ctx),
  })
}
