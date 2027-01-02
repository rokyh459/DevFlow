import { autoOf, autoWriteOf, goneOf, type SourceLink } from '@devflow/core/local/sources'
import { apply, applyEach, decline, follow } from './apply'
import { canWrite, check, type Checked } from './check'
import { keep, keyOf, lastFound } from './memory'

/** The pages, the worker and agents look by themselves: only one of them applies at a time. */
export const alone = <T>(link: string, work: () => Promise<T>): Promise<T> =>
  (typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request(`devflow_source:${link}`, work) as Promise<T> : work())

/** More files than this gone at once is more likely another branch or a disk that isn't there: then it asks. */
const FEW = 5
/** What the person chose not to be asked about. */
function byItself({ link, changes }: Checked) {
  const lost = changes.filter(c => c.disk === null && c.doc && c.side !== 'out'), gone = lost.length > FEW ? 'ask' : goneOf(link)
  return {
    take: [...(autoOf(link) ? changes.filter(c => c.plain) : []), ...(gone === 'trash' ? lost.filter(c => c.side === 'in') : [])],
    leave: gone === 'keep' ? lost : [],
    write: autoWriteOf(link) ? changes.filter(canWrite) : [],
  }
}

/**
 * Looks at a file or folder, follows files that were renamed, and does what the person chose not to be asked about. Answers
 * what is left to decide. Writes to the computer only where the person turned that on (`autoWrite`), and only over the version
 * both sides agreed on or where there is no file: never over a conflict, and it never deletes a file.
 * `stamp`: the helper's, for an answer from memory while nothing changed. Left out: looks in any case.
 */
export async function look(link: SourceLink, links: SourceLink[], stamp?: string | null): Promise<Checked | null> {
  // Taken before looking: what changes meanwhile makes another key.
  const key = keyOf(link, links, stamp), had = lastFound(link.link, key)
  if (had) return had.found
  const found = await lookNow(link, links)
  keep(link.link, links, key, found)
  return found
}

const toDo = (c: Checked) => { const { take, leave, write } = byItself(c); return c.moves.length + take.length + leave.length + write.length > 0 }
async function lookNow(link: SourceLink, links: SourceLink[]): Promise<Checked | null> {
  const first = await check(link, links)
  if (!first || !toDo(first)) return first
  return alone(link.link, async () => {
    // Another page may have done it meanwhile.
    let now = await check(link, links), follows = true
    // What fails stays among the changes to decide about, where applying it by hand says what is wrong.
    const failed = (e: unknown) => console.warn('[DevFlow] a change wasn’t applied by itself:', (e as Error).message)
    if (now?.moves.length) {
      try { await follow(now) } catch (e) { failed(e); follows = false }
      now = await check(link, links, follows)
    }
    if (!now || !toDo(now)) return now
    const { take, leave, write } = byItself(now)
    try {
      if (take.length) await apply(now, take.map(change => ({ change, take: 'disk' })))
      if (leave.length) await decline(now, leave)
    } catch (e) { failed(e) }
    for (const f of await applyEach(now, write.map(change => ({ change, take: 'app' })))) failed(new Error(f.error))
    return check(link, links, follows)
  })
}
