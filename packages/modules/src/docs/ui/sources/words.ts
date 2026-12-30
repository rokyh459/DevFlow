import { LISTEN_EVERY, WHEN_GONE, type Usual } from '@devflow/core/local/sources'
import type { SourceChange } from '../../sources/check'

/** What happened to a file, in a few words. */
export function whatChanged(c: SourceChange): string {
  if (c.side === 'both') return c.disk === null ? 'Deleted on this computer, changed in DevFlow' : 'Changed on this computer and in DevFlow'
  if (c.side === 'in') return c.disk === null ? 'Deleted on this computer' : c.app === null ? 'New on this computer' : 'Changed on this computer'
  return c.disk === null ? 'Not on this computer yet' : 'Changed in DevFlow'
}
/** The button that says yes to it. */
export const applyWord = (c: SourceChange) => (c.side === 'out' ? (c.disk === null ? 'Create file' : 'Update file') : c.disk === null ? 'Move to Trash' : 'Apply')
/** How often it is looked at, in seconds. */
export const everyWords = (s: number) => (!s ? 'Only when I ask' : s < 60 ? `Every ${s} seconds` : s === 60 ? 'Every minute' : s < 3600 ? `Every ${s / 60} minutes` : 'Every hour')
/** The times to choose from. `usual`: the one in Settings, to follow. */
export const everyOptions = (usual?: Usual) => [
  ...(usual === undefined ? [] : [{ value: 'usual', label: `Default (${everyWords(usual.every).replace(/^./, c => c.toLowerCase())})` }]),
  ...LISTEN_EVERY.map(s => ({ value: String(s), label: everyWords(s) })),
]
const GONE = { ask: 'Ask me', trash: 'Move to Trash', keep: 'Keep the doc' }
/** What is done with the doc of a deleted file. */
export const goneOptions = (usual?: Usual) => [
  ...(usual ? [{ value: 'usual', label: `Default (${GONE[usual.gone].replace(/^./, c => c.toLowerCase())})` }] : []),
  ...WHEN_GONE.map(g => ({ value: g as string, label: GONE[g] })),
]
/** What is done with a change on this computer. */
export const autoOptions = (usual: Usual) => [
  { value: 'usual', label: `Default (${usual.auto ? 'apply automatically' : 'ask me'})` }, { value: 'ask', label: 'Ask me' }, { value: 'auto', label: 'Apply automatically' },
]
