// OpenCode's service (`opencode serve --service`) runs with no console. Every console program it starts
// without hiding it (git, above all, each time a location loads and at each snapshot) gets a console of its
// own, and with Windows Terminal as the default terminal that console is a window that opens and closes at
// once. A process with a console passes it on to what it starts: the service is given a console with no
// window, so its programs share it and nothing is drawn on the screen.
import { dlopen, FFIType, ptr } from "bun:ffi"

/** What giving the service a hidden console did: `kept` when it already had one, `none` off Windows. */
export type HiddenConsole = "kept" | "windowless" | "attached" | "failed" | "none"

/** `ALLOC_CONSOLE_MODE_NO_WINDOW`: a console with no window at all (Windows 11 24H2 and later). */
const ALLOC_CONSOLE_MODE_NO_WINDOW = 2
const STD_HANDLES = [-10, -11, -12]

let done: HiddenConsole | undefined

/**
 * Gives this process a console nobody sees, once. Windows 11 24H2 and later make one with no window;
 * earlier systems borrow the hidden console of a helper started hidden, which then exits.
 * The process's standard handles are kept as they were.
 */
export function applyHiddenConsole(): HiddenConsole {
  if (done) return done
  done = "none"
  if (process.platform !== "win32") return done
  try {
    const kernel = dlopen("kernel32.dll", {
      GetConsoleWindow: { args: [], returns: FFIType.ptr },
      GetConsoleProcessList: { args: [FFIType.ptr, FFIType.u32], returns: FFIType.u32 },
      AttachConsole: { args: [FFIType.u32], returns: FFIType.i32 },
      GetStdHandle: { args: [FFIType.i32], returns: FFIType.ptr },
      SetStdHandle: { args: [FFIType.i32, FFIType.ptr], returns: FFIType.i32 },
    })
    const k = kernel.symbols
    // A console already there (the TUI's own, in the terminal): nothing to do.
    const list = new Uint32Array(4)
    if (k.GetConsoleProcessList(ptr(list), 4) > 0) {
      kernel.close()
      done = "kept"
      return done
    }
    const handles = STD_HANDLES.map((which) => k.GetStdHandle(which))
    const restore = () => STD_HANDLES.forEach((which, i) => k.SetStdHandle(which, handles[i] ?? null))
    done = windowless() ? "windowless" : borrowed(k) ? "attached" : "failed"
    restore()
    kernel.close()
  } catch {
    done = "failed"
  }
  return done
}

/** A console with no window, where the system can make one. */
function windowless() {
  try {
    const kernelbase = dlopen("kernelbase.dll", {
      AllocConsoleWithOptions: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
    })
    // ALLOC_CONSOLE_OPTIONS: mode, useShowWindow, showWindow (with its padding).
    const options = new Int32Array([ALLOC_CONSOLE_MODE_NO_WINDOW, 0, 0])
    const result = new Int32Array(1)
    const hr = kernelbase.symbols.AllocConsoleWithOptions(ptr(options), ptr(result))
    kernelbase.close()
    return hr >= 0
  } catch {
    // An older Windows: the function is not there.
    return false
  }
}

/** Borrows the hidden console of a helper started hidden, then lets the helper go. */
function borrowed(k: { AttachConsole: (pid: number) => number }) {
  const helper = Bun.spawn(["cmd.exe", "/d", "/c", "ping -n 30 127.0.0.1 >nul"], {
    stdio: ["ignore", "ignore", "ignore"],
    windowsHide: true,
  })
  try {
    // The helper's console is made as it starts: attaching is tried until it is there.
    const until = Date.now() + 3000
    while (Date.now() < until) {
      if (k.AttachConsole(helper.pid) !== 0) return true
      Bun.sleepSync(20)
    }
    return false
  } finally {
    helper.kill()
  }
}
