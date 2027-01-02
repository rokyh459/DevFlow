import { entryOf, type Entry } from '@devflow/core/secrets/entry'
import type { Keys } from '@devflow/core/secrets/ring'
import { openEntry as unseal, sealEntry } from '@devflow/core/secrets/sealed'
import { beforeLock, useLock } from '../store/lock'

/** What was being typed as it locked. Encrypted, in this page's memory only, and open again once it is unlocked. */
export interface Draft { id: string | null; projectId: string | null; start: Entry; now: Entry }
interface Kept { id: string | null; projectId: string | null; start: string; now: string }
let kept: Promise<Kept>[] = []
const PLACE = 'draft'

export const keepOnLock = (read: () => Draft | null) => beforeLock(async (keys: Keys) => {
  const d = read()
  if (!d) return
  const work = Promise.all([sealEntry(keys, PLACE, d.start), sealEntry(keys, PLACE, d.now)]).then(([start, now]) => ({ id: d.id, projectId: d.projectId, start, now }))
  kept.push(work)
  await work
})

/** Opens them again in this page, when its keys are back. */
export function followDrafts(open: (d: Draft) => void) {
  return useLock.subscribe(({ keys }, before) => {
    if (!keys || before.keys || !kept.length) return
    const list = kept
    kept = []
    for (const work of list) {
      void work.then(async k => open({ id: k.id, projectId: k.projectId, start: entryOf(await unseal(keys, PLACE, [k.start])), now: entryOf(await unseal(keys, PLACE, [k.now])) }))
        .catch(() => { /* made with a master password that was replaced since: it can't be opened any more */ })
    }
  })
}
