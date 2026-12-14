import { describe, expect, test } from "bun:test"

import { Dictation, changeMicrophone, listenCommand, parseListenLine, type ListeningProcess } from "../src/dictation"

async function flush() {
  for (let index = 0; index < 10; index += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** A process the test drives by hand: output is released with `release()`. */
function gatedProcess(chunks: readonly string[]) {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const state = { stopped: false }
  const process: ListeningProcess = {
    stop: () => {
      state.stopped = true
    },
    output: (async function* () {
      await gate
      for (const chunk of chunks) yield chunk
    })(),
  }
  return { process, state, release }
}

function plainProcess(chunks: readonly string[]) {
  const state = { stopped: false }
  const process: ListeningProcess = {
    stop: () => {
      state.stopped = true
    },
    output: (async function* () {
      for (const chunk of chunks) yield chunk
    })(),
  }
  return { process, state }
}

describe("parseListenLine", () => {
  test("recognizes the lines the engine promises", () => {
    expect(parseListenLine("ready")).toEqual({ kind: "ready" })
    expect(parseListenLine("done")).toEqual({ kind: "done" })
    expect(parseListenLine("error no microphone")).toEqual({ kind: "error", message: "no microphone" })
  })

  test("reads a committed piece with its phrase number and words", () => {
    expect(parseListenLine("text 3 hola mundo")).toEqual({ kind: "text", phrase: 3, words: "hola mundo" })
  })

  test("keeps the leading space a piece carries when it belongs to the word before it", () => {
    expect(parseListenLine("text 2  y sigue")).toEqual({ kind: "text", phrase: 2, words: " y sigue" })
  })

  test("reads what the model still guesses at", () => {
    expect(parseListenLine("partial 1 hola ca")).toEqual({ kind: "partial", phrase: 1, text: "hola ca" })
  })

  test("ignores anything else the engine prints", () => {
    expect(parseListenLine("warning: model slow")).toEqual({ kind: "other" })
    expect(parseListenLine("")).toEqual({ kind: "other" })
  })
})

describe("listenCommand", () => {
  test("passes the language, the control file and the microphone on Windows", () => {
    const command = listenCommand({
      platform: "win32",
      root: "C:\\plugin",
      python: "C:\\venv\\python.exe",
      request: { language: "es", controlPath: "C:\\control\\listen.txt", microphone: "JBL Tune 520BT" },
    })

    expect(command.argv).toEqual([
      "C:\\venv\\python.exe",
      "-u",
      "C:\\plugin\\engine\\listen.py",
      "es",
      "C:\\control\\listen.txt",
      "JBL Tune 520BT",
    ])
    expect(command.env).toEqual({ PYTHONIOENCODING: "utf-8" })
  })

  test("leaves the microphone out when none was chosen", () => {
    const command = listenCommand({
      platform: "darwin",
      root: "/plugin",
      python: "/venv/bin/python",
      request: { language: "en", controlPath: "/control/listen.txt" },
    })

    expect(command.argv).toEqual(["/venv/bin/python", "-u", "/plugin/engine/listen.py", "en", "/control/listen.txt"])
  })
})

describe("Dictation", () => {
  test("reports loading, then on once the engine is listening, and collects each phrase", async () => {
    const fake = plainProcess(["ready\n", "text 1 hola\n", "text 2  mundo\n", "done\n"])
    const states: string[] = []
    const heard: string[] = []
    const dictation = new Dictation({
      listen: () => fake.process,
      controlPath: () => "listen.txt",
      writeControl: async () => {},
      onState: (state) => states.push(state),
      onText: (words) => heard.push(words),
    })

    await dictation.start("es")

    expect(states).toEqual(["off", "loading", "on", "off"])
    expect(heard).toEqual(["hola", " mundo"])
    expect(dictation.state).toBe("off")
  })

  test("passes what the model still guesses at without appending it", async () => {
    const fake = plainProcess(["ready\n", "partial 1 hola ca\n"])
    const partials: string[] = []
    const heard: string[] = []
    const dictation = new Dictation({
      listen: () => fake.process,
      controlPath: () => "listen.txt",
      writeControl: async () => {},
      onState: () => {},
      onText: (words) => heard.push(words),
      onPartial: (text) => partials.push(text),
    })

    await dictation.start("es")

    expect(partials).toEqual(["hola ca"])
    expect(heard).toEqual([])
  })

  test("reports an engine failure", async () => {
    const fake = plainProcess(["error no microphone\n"])
    const errors: string[] = []
    const dictation = new Dictation({
      listen: () => fake.process,
      controlPath: () => "listen.txt",
      writeControl: async () => {},
      onState: () => {},
      onText: () => {},
      onError: (message) => errors.push(message),
    })

    await dictation.start("es")

    expect(errors).toEqual(["no microphone"])
  })

  test("asks the engine to finish and keeps listening until it does", async () => {
    const fake = gatedProcess(["ready\n", "text 1 hola\n"])
    const written: Array<"listen" | "stop"> = []
    const dictation = new Dictation({
      listen: () => fake.process,
      controlPath: () => "listen.txt",
      writeControl: async (_path, asked) => {
        written.push(asked)
      },
      onState: () => {},
      onText: () => {},
    })

    const running = dictation.start("es")
    await flush()
    await dictation.finish()

    expect(written).toEqual(["listen", "stop"])
    expect(dictation.state).toBe("loading")

    fake.release()
    await running
    expect(dictation.state).toBe("off")
  })

  test("stops the engine and removes its control file", async () => {
    const fake = gatedProcess(["ready\n"])
    const removed: string[] = []
    const dictation = new Dictation({
      listen: () => fake.process,
      controlPath: () => "listen.txt",
      writeControl: async () => {},
      removeControl: async (path) => {
        removed.push(path)
      },
      onState: () => {},
      onText: () => {},
    })

    const running = dictation.start("es")
    await flush()
    await dictation.stop()

    expect(fake.state.stopped).toBe(true)
    expect(removed).toEqual(["listen.txt"])
    expect(dictation.state).toBe("off")

    fake.release()
    await running
  })

  test("starting a second dictation leaves one engine listening", async () => {
    const first = gatedProcess(["ready\n", "text 1 viejo\n"])
    const second = gatedProcess(["ready\n", "text 1 nuevo\n"])
    const heard: string[] = []
    const processes = [first, second]
    let started = 0
    const dictation = new Dictation({
      listen: () => {
        started += 1
        return (processes[started - 1] ?? second).process
      },
      controlPath: () => `listen-${started + 1}.txt`,
      writeControl: async () => {},
      onState: () => {},
      onText: (words) => heard.push(words),
    })

    const running = dictation.start("es")
    await flush()
    const again = dictation.start("es")
    await flush()

    first.release()
    second.release()
    await Promise.all([running, again])

    expect(started).toBe(2)
    expect(first.state.stopped).toBe(true)
    expect(heard).toEqual(["nuevo"])
    expect(dictation.state).toBe("off")
  })

  test("reports a control file that cannot be written and goes off", async () => {
    const fake = plainProcess([])
    const errors: string[] = []
    const states: string[] = []
    const dictation = new Dictation({
      listen: () => fake.process,
      controlPath: () => "listen.txt",
      writeControl: async () => {
        throw new Error("EACCES: permission denied")
      },
      onState: (state) => states.push(state),
      onText: () => {},
      onError: (message) => errors.push(message),
    })

    await dictation.start("es")

    expect(errors).toEqual(["EACCES: permission denied"])
    expect(states).toEqual(["off", "loading", "off"])
    expect(dictation.state).toBe("off")
  })
})

describe("changing the microphone while dictating", () => {
  /** A listener whose process ends once the engine is asked to stop, as the real one does after its last phrase. */
  function engineThatEndsOnStop() {
    const requests: Array<{ language: string; microphone?: string }> = []
    const written: Array<"listen" | "stop"> = []
    const releases: Array<() => void> = []
    const dictation = new Dictation({
      listen: (request) => {
        requests.push({ language: request.language, microphone: request.microphone })
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => (release = resolve))
        releases.push(release)
        return {
          stop: () => release(),
          output: (async function* () {
            yield "ready\n"
            await gate
            yield "text 1 last words\n"
          })(),
        }
      },
      controlPath: () => "listen.txt",
      writeControl: async (_path, asked) => {
        written.push(asked)
        if (asked === "stop") releases[releases.length - 1]?.()
      },
      onState: () => {},
      onText: () => {},
    })
    return { dictation, requests, written }
  }

  test("a different one picked while on ends the capture (what it heard is kept) and starts again with it", async () => {
    const { dictation, requests, written } = engineThatEndsOnStop()
    void dictation.start("es", "Mic A")
    await flush()
    expect(dictation.state).toBe("on")

    const restarted = changeMicrophone(dictation, "Mic A", "Mic B", "es")
    expect(restarted).toBeDefined()
    await restarted
    await flush()

    expect(written).toEqual(["listen", "stop", "listen"])
    expect(requests).toEqual([
      { language: "es", microphone: "Mic A" },
      { language: "es", microphone: "Mic B" },
    ])
    expect(dictation.state).not.toBe("off")
    await dictation.stop()
  })

  test("picked while off, or the one already in use, starts nothing", async () => {
    const { dictation, requests } = engineThatEndsOnStop()
    expect(changeMicrophone(dictation, "Mic A", "Mic B", "es")).toBeUndefined()
    void dictation.start("es", "Mic A")
    await flush()
    expect(changeMicrophone(dictation, "Mic A", "Mic A", "es")).toBeUndefined()
    expect(requests).toEqual([{ language: "es", microphone: "Mic A" }])
    await dictation.stop()
  })

  test("the system's default (empty name) is a device too: picking it restarts without a microphone name", async () => {
    const { dictation, requests } = engineThatEndsOnStop()
    void dictation.start("es", "Mic A")
    await flush()
    await changeMicrophone(dictation, "Mic A", "", "es")
    await flush()
    expect(requests[1]).toEqual({ language: "es", microphone: undefined })
    await dictation.stop()
  })
})

describe("restarting a capture", () => {
  /** An engine whose process ends when it is stopped, or when asked to stop; the test releases the asked stop. */
  function engine(onState: (state: string) => void = () => {}, errors: string[] = []) {
    const requests: Array<string | undefined> = []
    const releases: Array<() => void> = []
    const dictation = new Dictation({
      listen: (request) => {
        requests.push(request.microphone)
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => (release = resolve))
        releases.push(release)
        return { stop: () => release(), output: (async function* () { yield "ready\n"; await gate })() }
      },
      controlPath: () => "listen.txt",
      writeControl: async () => {},
      onState,
      onText: () => {},
      onError: (message) => void errors.push(message),
    })
    return { dictation, requests, releases }
  }

  test("a dictation turned off while the old capture ends does not start again", async () => {
    const { dictation, requests, releases } = engine()
    void dictation.start("es", "A")
    await flush()
    const restarted = dictation.restart("es", "B")
    await flush()
    // The person turns it off during the wait.
    await dictation.stop()
    releases[0]?.()
    await restarted
    await flush()
    expect(requests).toEqual(["A"])
    expect(dictation.state).toBe("off")
  })

  test("two quick picks while on: one capture runs, with the last pick", async () => {
    const { dictation, requests, releases } = engine()
    void dictation.start("es", "A")
    await flush()
    const first = changeMicrophone(dictation, "A", "B", "es")
    await flush()
    const second = changeMicrophone(dictation, "B", "C", "es")
    await flush()
    releases[0]?.()
    await Promise.all([first, second])
    await flush()
    expect(requests).toEqual(["A", "C"])
    await dictation.stop()
  })

  test("a start that fails reaches the error channel instead of being lost", async () => {
    const errors: string[] = []
    let loadings = 0
    const { dictation, releases } = engine((state) => {
      if (state === "loading" && ++loadings === 3) throw new Error("state sink broke")
    }, errors)
    void dictation.start("es", "A")
    await flush()
    const restarted = dictation.restart("es", "B")
    await flush()
    releases[0]?.()
    await restarted
    await flush()
    expect(errors).toEqual(["state sink broke"])
  })
})
