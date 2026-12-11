/**
 * Loaded before every test file: speedy's data in Pi (pi/store reads the folder's name as it loads) is a
 * folder of this run's own, so nothing a test starts reads or writes the person's settings, audios or images.
 */

import { afterAll } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const home = mkdtempSync(join(tmpdir(), "speedy-test-home-"))
process.env.SPEEDY_PI_HOME = home
// A hook of the setup's is the whole run's: this one runs once, after the last test file.
afterAll(() => rmSync(home, { recursive: true, force: true }))
