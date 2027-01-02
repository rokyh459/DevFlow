import { DbError } from '../databases/client'
import { getLocal, setLocal } from '../session'
import { ask, oldHelper, type Browsed } from './client'

/**
 * Docs and folders that listen to a file or folder on this computer, as git does with a working copy: DevFlow has the
 * shared version, each computer its own file, and both are compared with the version they last agreed on (the base).
 * Where the files are, and the bases, are kept by the helper (devflow-chrome-mcp/src/local/sources.js): on this computer
 * only, since another one has them elsewhere.
 */

/** The version of a file on each side. They can differ and still say the same: DevFlow reads a text without its Windows line ends. */
export interface Versions { disk: string | null; app: string | null }
export interface SourceLink {
  link: string; path: string; kind: 'file' | 'folder'
  /** Files in it that are left alone. */
  off: string[]
  /** Seconds between two looks, when it has a time of its own. */
  every?: number
  /** Whether changes are applied without asking, when that was chosen for it. */
  auto?: boolean
  /** Whether what changed in DevFlow is written to the file without asking, when that was chosen for it. */
  autoWrite?: boolean
  /** What a deleted file does to its doc, when that was chosen for it. */
  gone?: Gone
  usual?: Usual
}
/** `sha` is null when it isn't there. `big`: over the limit, so it isn't read. */
export interface SourceFile {
  path: string; sha: string | null; size?: number; at?: string; big?: boolean; base: Versions | null; declined: Versions | null
  /** DevFlow's version before the last one was applied. */
  was?: string | null
}
export interface SourceState extends Omit<SourceLink, 'link'> { files: SourceFile[]; /** Another as soon as anything of it is. Left out by an older helper. */ stamp?: string }
export interface Settle { path: string; /** null: neither side has it any more. */ base?: Versions | null; was?: string | null; declined?: Versions }

/** How often a file or folder can be looked at, in seconds. 0: only when the person asks. */
export const LISTEN_EVERY = [5, 30, 60, 300, 900, 3600, 0] as const
export const everyOf = (link: SourceLink) => link.every ?? link.usual?.every ?? LISTEN_EVERY[0]
/** Whether what changed on this computer goes into DevFlow without asking. */
export const autoOf = (link: SourceLink) => link.auto ?? link.usual?.auto ?? false
/** Whether what changed in DevFlow goes into the file without asking. Apart from `auto`, which never writes to the computer. */
export const autoWriteOf = (link: SourceLink) => link.autoWrite ?? link.usual?.autoWrite ?? false

/** When a file is deleted: ask, put its doc in Trash, or keep the doc as it is. */
export const WHEN_GONE = ['ask', 'trash', 'keep'] as const
export type Gone = (typeof WHEN_GONE)[number]
export const goneOf = (link: SourceLink) => link.gone ?? link.usual?.gone ?? 'ask'

/** What Settings says, for those without a choice of their own. On this computer only, as the files are. */
export interface Usual { every: number; auto: boolean; autoWrite: boolean; gone: Gone }
export const USUAL_KEY = 'devflow_listen'
export const getUsual = async (): Promise<Usual> => {
  const { every, auto, autoWrite, gone } = await getLocal<Partial<Usual>>(USUAL_KEY, {})
  return {
    every: LISTEN_EVERY.find(s => s === every) ?? LISTEN_EVERY[0], auto: auto === true, autoWrite: autoWrite === true,
    gone: WHEN_GONE.find(g => g === gone) ?? 'ask',
  }
}
export const setUsual = async (change: Partial<Usual>) => setLocal(USUAL_KEY, { ...await getUsual(), ...change })

/** Whether it is time for the next look. `at`: the last one, in milliseconds. `early`: by how many seconds it may come sooner. */
export const isDue = (link: SourceLink, at: number | undefined, early = 0) => everyOf(link) > 0 && (at === undefined || Date.now() - at >= (everyOf(link) - early) * 1000)

/** Until when an older helper isn't asked for stamps again. */
let noStamps = 0
export const sources = {
  browse: async (path?: string) => {
    const r = await ask<Browsed & { files?: { name: string; path: string }[] }>('browse', { path, files: true })
    // One from before files could be chosen leaves them out without a word, and a folder full of them would look empty.
    if (!r.files) throw oldHelper()
    return r
  },
  link: (link: string, path: string) => ask<Omit<SourceLink, 'link'>>('sourceLink', { link, path }),
  unlink: (link: string) => ask('sourceUnlink', { link }),
  links: async () => {
    const [{ links }, usual] = await Promise.all([ask<{ links: SourceLink[] }>('sourceLinks'), getUsual()])
    return links.map(l => ({ ...l, usual }))
  },
  skip: (link: string, file: string, off: boolean) => ask('sourceSkip', { link, file, off }),
  /** null: as Settings says, again. */
  every: (link: string, every: number | null) => ask('sourceEvery', { link, every }).catch(e => {
    // One from before there was a time in Settings only takes a number.
    if (every === null && e instanceof DbError && /how often/.test(e.message)) throw oldHelper()
    throw e
  }),
  /** null: as Settings says, again. */
  auto: (link: string, auto: boolean | null) => ask('sourceAuto', { link, auto }),
  /** null: as Settings says, again. */
  autoWrite: (link: string, autoWrite: boolean | null) => ask('sourceAutoWrite', { link, autoWrite }),
  gone: (link: string, gone: Gone | null) => ask('sourceGone', { link, gone }),
  /** The stamps of many at once, null for one that can’t be read. Empty with an older helper. */
  stamps: async (links: string[]): Promise<Record<string, string | null>> => {
    if (!links.length || Date.now() < noStamps) return {}
    try { return (await ask<{ stamps: Record<string, string | null> }>('sourceStamps', { links })).stamps } catch {
      // Then each is looked at in full, as before there were any.
      noStamps = Date.now() + 60_000
      return {}
    }
  },
  state: (link: string) => ask<SourceState>('sourceState', { link }),
  read: (link: string, file: string, which: 'disk' | 'base') => ask<{ data: string | null; sha: string | null; mime?: string }>('sourceRead', { link, file, which }),
  /** `expect`: the version that was looked at. Another one there by now is left as it is, and this fails. */
  write: (link: string, file: string, data: string, expect: string | null) => ask<{ sha: string }>('sourceWrite', { link, file, data, expect }),
  settle: (link: string, files: Settle[]) => ask('sourceSettle', { link, files }),
}

/** One file saved at a place that isn't linked, which the person allowed. */
export const saving = {
  /** Where a path really leads, and the version that is there (null: none). */
  at: (path: string) => ask<{ path: string; sha: string | null }>('fileAt', { path }),
  /** `path` and `expect`: as `at` gave them. */
  save: (path: string, data: string, expect: string | null) => ask<{ sha: string }>('fileSave', { path, data, expect }),
}

/**
 * What there is to decide about a file. `in`: changed on this computer. `out`: changed in DevFlow, there or on another
 * device. `both`: on both sides since they last agreed, or they never did.
 */
export type Side = 'in' | 'out' | 'both'

/** `disk` and `app`: the version on each side now, null when it isn't there. 'agreed': the same on both, which isn't written down yet. */
export function decide({ sha: disk, base, declined, was }: Pick<SourceFile, 'sha' | 'base' | 'declined' | 'was'>, app: string | null): Side | 'agreed' | null {
  const onDisk = disk !== (base?.disk ?? null), inApp = app !== (base?.app ?? null)
  if (disk === app) return onDisk || inApp ? 'agreed' : null
  if (!onDisk && !inApp) return null
  // Put in Trash in DevFlow: the file is the person's own, so it stays, and only a change to it is news.
  if (app === null && !onDisk) return null
  // Asked again as soon as either side is another than the one that was declined.
  const asked = (onDisk && !(declined && declined.disk === disk)) || (inApp && !(declined && declined.app === app))
  if (!asked) return null
  // What was applied was undone: the file still has it to offer, and isn't to be put back as well.
  if (!onDisk && was && app === was) return 'in'
  return onDisk && inApp && app !== null ? 'both' : onDisk ? 'in' : 'out'
}
