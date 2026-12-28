/** The repository's page on the web (GitHub, GitLab, Bitbucket, Azure, a server of one's own), by its remote. */
import { opensFolder } from "./footer"
import { openLink, run } from "./system"

/** A remote by http or https; what is before the host, a user and maybe a key, is left out. */
const BY_WEB = /^(https?):\/\/(?:[^/]*@)?([\w.-]+(?::\d+)?)\/(.+)$/i
/** One by ssh or git, as an address (its port is ssh's) or as scp writes it (`git@github.com:ana/fotos.git`). */
const BY_SSH = /^(?:(?:ssh|git|git\+ssh):\/\/(?:[^/]*@)?([\w-]+(?:\.[\w-]+)+)(?::\d+)?\/|(?:[^/@:]+@)?([\w-]+(?:\.[\w-]+)+):(?!\/\/))(.+)$/i

/**
 * The page of the repository `remote` is the address of; empty for one with none: a folder, or a name of ssh's
 * settings. Every sign but a path's own goes as its code: nothing in it is a shell's to read.
 */
export function repoPage(remote: string): string {
  const text = remote.trim()
  const web = BY_WEB.exec(text)
  const ssh = web ? undefined : BY_SSH.exec(text)
  let host = (web?.[2] ?? ssh?.[1] ?? ssh?.[2] ?? "").toLowerCase()
  let path = (web?.[3] ?? ssh?.[3] ?? "").replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "")
  if (ssh) {
    // The hosts some sites have for ssh alone, and Azure's own path for it.
    host = host.replace(/^(?:alt)?ssh\.(github\.com|gitlab\.com|bitbucket\.org)$/, "$1")
    const azure = /^(?:ssh\.dev\.azure|vs-ssh\.visualstudio)\.com$/.test(host) ? /^v3\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(path) : undefined
    if (azure) [host, path] = ["dev.azure.com", `${azure[1]}/${azure[2]}/_git/${azure[3]}`]
  }
  if (!host || !path) return ""
  const coded = path.replace(/[^A-Za-z0-9_.~%+/-]/gu, (sign) => encodeURIComponent(sign).replace(/[!'()*]/g, (one) => `%${one.charCodeAt(0).toString(16).toUpperCase()}`))
  return `${web?.[1]?.toLowerCase() ?? "https"}://${host}/${coded}`
}

/** The page by what `git remote -v` lists: of the remote the branch follows, of origin, or of any other, the first that has one. */
export function repoPageOf(listed: string, followed: string): string {
  const remotes = new Map<string, string>()
  for (const line of listed.split("\n")) {
    const [, name, address] = /^(\S+)\t(.+) \(fetch\)/.exec(line) ?? []
    if (name && address) remotes.set(name, address)
  }
  const name = followed.trim()
  // A branch can follow an address itself.
  for (const remote of [remotes.get(name) ?? name, remotes.get("origin") ?? "", ...remotes.values()]) {
    const page = repoPage(remote)
    if (page) return page
  }
  return ""
}

export interface RepoDeps {
  /** What git prints for these arguments; nothing when it fails or takes too long. */
  readonly git?: (args: readonly string[]) => Promise<string | undefined>
  /** Opens a link in the browser; false when it cannot. */
  readonly open?: (link: string) => boolean
  readonly now?: () => number
}

const askGit = async (args: readonly string[]): Promise<string | undefined> => {
  const said = await run(["git", ...args], {}, 3000)
  return said.code === 0 ? said.stdout : undefined
}

/**
 * What a click on the branch runs: it opens in the browser the page of the repository of `folder`, on `branch`, and
 * gives what kept it from opening, or nothing. A click on the same one right after it opened, as the second of a
 * double click, opens nothing (opensFolder).
 */
export function createRepoOpener({ git = askGit, open = openLink, now = Date.now }: RepoDeps = {}): (folder: string, branch: string) => Promise<string> {
  let last = { folder: "", at: 0 }
  return async (folder, branch) => {
    if (folder === last.folder && !opensFolder(last.at, now())) return ""
    const mine = (last = { folder, at: now() })
    // The next click asks again at once, unless a newer one, on another folder, has the pause by now.
    const failed = (problem: string): string => {
      if (last === mine) last = { folder: "", at: 0 }
      return problem
    }
    const [listed, followed] = await Promise.all([git(["-C", folder, "remote", "-v"]), git(["-C", folder, "config", "--get", `branch.${branch}.remote`])])
    if (listed === undefined) return failed("no pude leer los remotos de este repo")
    // Git fails for a branch that follows nothing too.
    const page = repoPageOf(listed, followed ?? "")
    if (!page) return failed("este repo no tiene una página web")
    return open(page) ? "" : failed(`no pude abrir ${page}`)
  }
}
