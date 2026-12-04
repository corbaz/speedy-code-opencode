import { Plugin } from "@opencode/plugin"

import { applyHiddenConsole } from "./hidden-console"

const STORAGE_VERSION = 1

// On Windows the service has no console: the programs it starts (git) would each flash a window. Done as the
// module loads, before the host runs anything more for this plugin.
applyHiddenConsole()

export default Plugin.define({
  id: "speedy-code.server",
  async setup(context) {
    const current = await context.storage.get("schema-version")
    if (current === undefined) {
      await context.storage.set("schema-version", STORAGE_VERSION)
    }
  },
})
