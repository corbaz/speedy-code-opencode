/**
 * What this extension uses of Pi, as shapes of its own: Pi hands an extension its API, its context and its
 * terminal renderer as objects, and maps `@earendil-works/*` imports to its own copies at run time. Nothing is
 * imported from them here, so the tests and the type check run without Pi installed.
 */

export interface PiMouseEvent {
  readonly type: "press" | "release" | "move" | "drag" | "click" | "wheel"
  readonly button: "left" | "middle" | "right" | "none"
  /** Cells from the component's own corner. */
  readonly x: number
  readonly y: number
  /** Cells from the terminal's corner. */
  readonly screenX: number
  readonly screenY: number
  readonly ctrl?: boolean
  /** Lines the wheel moved: negative, up. */
  readonly wheelDelta?: number
}

export interface PiMouseResult {
  readonly handled?: boolean
  readonly render?: boolean
}

export interface PiComponent {
  render(width: number): readonly string[]
  handleInput?(data: string): void
  handleMouse?(event: PiMouseEvent): PiMouseResult | undefined
  invalidate(): void
}

export interface PiOverlayOptions {
  readonly width?: number
  readonly maxHeight?: number
  readonly row?: number
  readonly col?: number
  /** The corner or side it is held from, inside the margins. */
  readonly anchor?: "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right" | "top-center" | "bottom-center" | "left-center" | "right-center"
  readonly margin?: number | { readonly top?: number; readonly right?: number; readonly bottom?: number; readonly left?: number }
  readonly nonCapturing?: boolean
}

export interface PiOverlayHandle {
  hide(): void
  /** Gives the overlay's component the keys, and gives them back to what had them. */
  focus(): void
  unfocus(): void
  isFocused(): boolean
  getBounds(): { row: number; col: number; width: number; height: number } | undefined
}

export interface PiTui {
  readonly terminal: { readonly columns: number; readonly rows: number }
  requestRender(force?: boolean): void
  showOverlay(component: PiComponent, options?: PiOverlayOptions): PiOverlayHandle
  /** The lines of the last frame drawn, one per row of the terminal: the fullscreen renderer's own. */
  getScreenLines?(): string[]
}

export interface PiKeybindings {
  matches(data: string, action: string): boolean
}

export type PiNotice = "info" | "warning" | "error"

export interface PiUi {
  notify(message: string, kind?: PiNotice): void
  setWidget(
    key: string,
    content: readonly string[] | ((tui: PiTui, theme: unknown) => PiComponent) | undefined,
    options?: { placement?: "aboveEditor" | "belowEditor" },
  ): void
  custom<T>(
    factory: (tui: PiTui, theme: unknown, keybindings: PiKeybindings, done: (value: T) => void) => PiComponent,
    options?: {
      overlay?: boolean
      overlayOptions?: PiOverlayOptions | (() => PiOverlayOptions)
      onHandle?: (handle: PiOverlayHandle) => void
    },
  ): Promise<T>
  /** Whether the conversation shows each tool's output whole (ctrl+o), and the same set. */
  getToolsExpanded(): boolean
  setToolsExpanded(isExpanded: boolean): void
  getEditorText(): string
  setEditorText(text: string): void
  pasteToEditor(text: string): void
  input(title: string, placeholder?: string): Promise<string | undefined>
  confirm(title: string, message: string): Promise<boolean>
}

export interface PiModel {
  readonly id: string
  readonly name?: string
  readonly provider?: string
  /** The tokens the model's context holds. */
  readonly contextWindow?: number
}

export interface PiContext {
  readonly mode: "tui" | "rpc" | "json" | "print"
  readonly cwd: string
  readonly ui: PiUi
  readonly model?: PiModel
  /** Pi's providers and what each is used with: the key of one, as Pi resolves it (its file, the environment). */
  readonly modelRegistry?: {
    getApiKeyForProvider(provider: string): Promise<string | undefined>
    /** The models `/model` offers: those of the providers Pi has a key or a sign-in for. */
    getAvailable?(): ReadonlyArray<{ readonly id?: string; readonly name?: string }>
  }
  readonly sessionManager: {
    getBranch(): ReadonlyArray<{ readonly type?: string; readonly message?: unknown }>
    /** The session's file; none while nothing was said in it, or where Pi keeps none. */
    getSessionFile?(): string | undefined
    /** The session's id, as `pi --session <id>` takes it. */
    getSessionId?(): string
    /** The folder the session's file is kept in. */
    getSessionDir?(): string
  }
  isIdle(): boolean
  shutdown(): void
  compact(options?: { onComplete?: () => void; onError?: (error: Error) => void }): void
}

/** Pi as a command of an extension gets it: what a session's own context has, and the calls that put another session in the window. */
export interface PiCommandContext extends PiContext {
  switchSession(sessionPath: string): Promise<{ cancelled: boolean }>
}

export interface PiApi {
  on(event: string, handler: (event: never, ctx: PiContext) => unknown): void
  /** A slash command of the extension's own. */
  registerCommand?(name: string, options: { description?: string; handler: (args: string, ctx: PiCommandContext) => Promise<void> }): void
  /** The slash commands this session has: Pi's own and its extensions'. */
  getCommands(): ReadonlyArray<{ readonly name: string }>
  getThinkingLevel(): string
  setThinkingLevel(level: string): void
}
