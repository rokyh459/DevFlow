import { comparePieces, mergePieces, mergeText, patchOf, type Piece } from '../../../core/sync/lines'
import { base64ToBytes } from '../../../core/github/client'
import type { DiffFile } from '../../../core/github/reads'
import { sources } from '../../../core/local/sources'
import { contentsOf, type Decision } from './apply'
import type { Checked, SourceChange } from './check'
import { asText } from './content'

/** What a change looks like, for the person to decide about. */
export type ChangeView =
  /** A text, as what would come of it. `merged`: both sides' changes in one, which is what applying puts in place. */
  | { kind: 'text'; file: DiffFile; merged?: string }
  /** Both changed the same lines: each such place has to be chosen. */
  | { kind: 'pieces'; pieces: Piece[] }
  /** Not text: the contents before and after, or on this computer and in DevFlow when both changed. */
  | { kind: 'bytes'; before: Uint8Array | null; after: Uint8Array | null; mime: string }

const fileOf = (name: string, before: string | null, after: string | null): DiffFile => ({
  filename: name, previous: null, sha: null, status: before === null ? 'added' : after === null ? 'removed' : 'modified', ...patchOf(before ?? '', after ?? ''),
})

export async function viewOf(link: string, c: SourceChange): Promise<ChangeView> {
  const { disk, app, mime } = await contentsOf(link, c)
  const mine = disk && asText(disk), theirs = app && asText(app), name = c.path || c.name
  if ((disk && mine === null) || (app && theirs === null)) {
    const [before, after] = c.side === 'in' ? [app, disk] : [disk, app]
    return { kind: 'bytes', before, after, mime: c.doc?.file?.mime ?? mime ?? '' }
  }
  if (c.side === 'in') return { kind: 'text', file: fileOf(name, theirs, mine) }
  // Deleted on this computer and changed in DevFlow: it is one or the other.
  if (c.side === 'out' || mine === null) return { kind: 'text', file: fileOf(name, mine, theirs) }
  const { data } = await sources.read(link, c.path, 'base'), base = data === null ? null : asText(base64ToBytes(data))
  if (base === null) return { kind: 'pieces', pieces: comparePieces(mine, theirs!) }
  const merged = mergeText(base, mine, theirs!)
  return merged === null ? { kind: 'pieces', pieces: mergePieces(base, mine, theirs!) } : { kind: 'text', merged, file: fileOf(name, theirs, merged) }
}

/** What applying a change means when nothing has to be chosen; null when something has. */
export async function plainDecision(link: string, change: SourceChange): Promise<Decision | null> {
  if (change.side !== 'both') return { change, take: change.side === 'in' ? 'disk' : 'app' }
  const view = change.disk === null ? null : await viewOf(link, change)
  return view?.kind === 'text' && view.merged !== undefined ? { change, take: 'text', text: view.merged } : null
}

/** What can be applied without a choice, and how many can't. */
export async function plainDecisions({ link, changes }: Checked) {
  const all: Decision[] = []
  for (const c of changes) { const d = await plainDecision(link.link, c); if (d) all.push(d) }
  return { decisions: all, left: changes.length - all.length }
}
