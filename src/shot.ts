/**
 * 📸: a capture of the screen taken with the system's own tool, which lets the person go to the screen
 * wanted and mark what to take: Windows' snipping bar (the engine's shot.ps1, which waits for the image and
 * keeps it as a PNG), macOS' screencapture. The image is left on the clipboard; the plugin then pastes it in
 * the prompt and shows it in the image popup, where Guardar saves it.
 */
import { POWERSHELL } from "./powershell"

/** How long shot.ps1 waits for the capture, in seconds: the person goes to the screen wanted first. */
export const SHOT_WAIT = 60

/**
 * The command that takes a capture and keeps it in `file`, and the environment it runs with; none where the
 * system has no capture of its own. It says one line: `shot <width>x<height>`, `none` (Escape) or
 * `error <why>`.
 */
export function shotCommand(platform: string, root: string, file: string): { argv: string[]; env: Record<string, string> } | undefined {
  if (platform === "win32") {
    return {
      argv: [POWERSHELL, "-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", `${root.replace(/\\/g, "/")}/engine/shot.ps1`],
      env: { SPEEDY_SHOT: file.replace(/\//g, "\\"), SPEEDY_WAIT: String(SHOT_WAIT) },
    }
  }
  if (platform === "darwin") {
    // The pointer a cross on every screen (a rectangle dragged, or Space and a click for a window); Escape
    // takes nothing. The PNG is kept and put on the clipboard: where the clipboard did not take it, it says so.
    const take = [
      // What a preview closed by force left behind goes, a day later.
      'mkdir -p "$(dirname "$SPEEDY_SHOT")"; rm -f "$SPEEDY_SHOT"; find "$(dirname "$SPEEDY_SHOT")" -name "captura_*.png" -mtime +1 -delete 2>/dev/null',
      'screencapture -i -x "$SPEEDY_SHOT" 2>/dev/null',
      '[ -s "$SPEEDY_SHOT" ] || { echo none; exit 0; }',
      "osascript -e 'on run argv' -e 'set the clipboard to (read (POSIX file (item 1 of argv)) as «class PNGf»)' -e 'end run' \"$SPEEDY_SHOT\" >/dev/null 2>&1 || { echo \"error no pude copiarla al portapapeles\"; exit 0; }",
      "size=$(sips -g pixelWidth -g pixelHeight \"$SPEEDY_SHOT\" 2>/dev/null | awk '/pixelWidth/ { w = $2 } /pixelHeight/ { h = $2 } END { if (w && h) print w \"x\" h }')",
      'echo "shot $size"',
    ].join("\n")
    return { argv: ["/bin/sh", "-c", take], env: { SPEEDY_SHOT: file } }
  }
  return undefined
}

/** What the capture's tool said, read: taken with its size, none taken, or an error with its reason. */
export type ShotSaid = { kind: "shot"; size: string } | { kind: "none" } | { kind: "error"; why: string }

export function shotSaid(said: string): ShotSaid {
  const words = said.trim().split(" ").filter(Boolean)
  if (words[0] === "shot") return { kind: "shot", size: words.find((word) => /^\d+x\d+$/.test(word)) ?? "" }
  if (words[0] === "none") return { kind: "none" }
  return { kind: "error", why: words[0] === "error" ? words.slice(1).join(" ") : "" }
}

/** What the person is told of a capture taken: pasted in the prompt too, or left on the clipboard alone. */
export function shotTold(size: string, isAttached: boolean): string {
  const taken = `captura${size ? ` (${size})` : ""} copiada al portapapeles`
  return isAttached ? `${taken} y adjunta al prompt` : `${taken}; pegala en el prompt con 🖼️`
}

/** The name a capture is saved under, by its moment: `captura_26-11-29_08-05-09.png`. */
export function shotName(now: Date): string {
  const two = (value: number) => String(value).padStart(2, "0")
  return `captura_${two(now.getFullYear() % 100)}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}.png`
}
