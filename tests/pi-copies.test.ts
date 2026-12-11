import { describe, expect, test } from "bun:test"

import { withoutPath } from "../pi/copies"

describe("an image taken out of Pi's prompt", () => {
  test("its path goes, with the blank it left, and the rest stays as written", () => {
    const path = "C:\\Users\\x\\.pi\\speedy-code\\images\\26-12-11_10-00-00.png"
    expect(withoutPath(`mira esto ${path} y decime`, path)).toBe("mira esto y decime")
    expect(withoutPath(`${path} al principio`, path)).toBe("al principio")
    expect(withoutPath(`al final ${path}`, path)).toBe("al final")
    expect(withoutPath(`dos líneas\n${path}\nsiguen`, path)).toBe("dos líneas\n\nsiguen")
    expect(withoutPath("nada que sacar", path)).toBe("nada que sacar")
  })
})
