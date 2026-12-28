import type { SourceChange } from '../check'

/** What happened to a file, in a few words. */
export function whatChanged(c: SourceChange): string {
  if (c.side === 'both') return c.disk === null ? 'Deleted on this computer, changed in DevFlow' : 'Changed on this computer and in DevFlow'
  if (c.side === 'in') return c.disk === null ? 'Deleted on this computer' : c.app === null ? 'New on this computer' : 'Changed on this computer'
  return c.disk === null ? 'Not on this computer yet' : 'Changed in DevFlow'
}
/** The button that says yes to it. */
export const applyWord = (c: SourceChange) => (c.side === 'out' ? (c.disk === null ? 'Create file' : 'Update file') : c.disk === null ? 'Move to Trash' : 'Apply')
