import { listWorkspaces } from '../workspace/registry'
import { getKV } from '../../database/db'
import { currentWorkspace, databaseOf } from '../workspace/scope'
import { settingsFile } from '../storage/settingsFile'
import { readStored, type Stored } from './bindings'

/** The shortcuts the person changed. In kv, and in the backup as shortcuts.json. */
export const SHORTCUTS_KEY = 'shortcuts:keys'
export const SHORTCUTS_PATH = 'shortcuts.json'

/** `at`: when they were last changed, so that workspaces that differ can tell which is the newer. */
export interface ShortcutPrefs { keys: Stored; at: string | null }
export const readShortcuts = (raw: unknown): ShortcutPrefs => {
  const at = (raw as { at?: unknown } | null)?.at
  return { keys: readStored(raw), at: typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? at : null }
}
export const getShortcuts = async () => readShortcuts(await getKV<unknown>(SHORTCUTS_KEY, {}))

export const { file: shortcutsFile, take: takeShortcuts } = settingsFile(SHORTCUTS_KEY, readShortcuts)

/* ── The same in every workspace: hands don't learn new keys for each. Each still has its own copy, for its backup. ── */

const others = async () => (await listWorkspaces()).map(w => w.id).filter(id => id !== currentWorkspace())
const sameKeys = (a: Stored, b: Stored) => { const sorted = (s: Stored) => JSON.stringify(Object.entries(s).sort(([x], [y]) => (x < y ? -1 : 1))); return sorted(a) === sorted(b) }

/** Gives the other workspaces these shortcuts. Returns the ones that had others, whose backup has something to send now. */
export async function shareShortcuts(prefs: ShortcutPrefs): Promise<string[]> {
  const changed: string[] = []
  for (const id of await others()) {
    const { kv } = databaseOf(id)
    if (sameKeys(readShortcuts((await kv.get(SHORTCUTS_KEY))?.value).keys, prefs.keys)) continue
    await kv.put({ key: SHORTCUTS_KEY, value: prefs })
    changed.push(id)
  }
  return changed
}
/** Newer ones another workspace has: it was open, or took in a backup, while this one wasn't. A new workspace gets them this way too. */
export async function newerShortcuts(): Promise<ShortcutPrefs | null> {
  let best = await getShortcuts(), found = false
  for (const id of await others()) {
    const there = readShortcuts((await databaseOf(id).kv.get(SHORTCUTS_KEY).catch(() => undefined))?.value)
    if (there.at && there.at > (best.at ?? '')) { best = there; found = true }
  }
  return found ? best : null
}
