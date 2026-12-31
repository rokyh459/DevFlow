import { useUi } from '@devflow/kit/data/state'
import { plural } from '@devflow/kit/data/format'
import { act } from '@devflow/kit/data/hooks'
import { apply, decline, type Decision, type Run } from '../../sources/apply'
import type { Checked, SourceChange } from '../../sources/check'
import { plainDecisions } from '../../sources/view'
import { lookNow } from './store'

const toast = (text: string, tone?: 'error') => useUi.getState().toast({ text, tone })

const onPage: Run = async (name, input, quiet) => (await act(name, input, quiet ? { quiet, undo: false, throws: true } : { throws: true }))!

/** Does it, says how it went, and looks again. False when it didn't work. */
async function done(found: Checked, work: () => Promise<unknown>) {
  try { await work(); return true } catch (e) { toast((e as Error).message, 'error'); return false } finally { await lookNow(found.link.link) }
}
export const applyNow = (found: Checked, decisions: Decision[]) => done(found, async () => {
  await apply(found, decisions, onPage)
  // What came into DevFlow says so itself, with an Undo.
  const written = decisions.filter(d => d.take === 'app')
  if (written.length) toast(written.length === 1 ? `Updated ${written[0].change.name} on this computer` : `Updated ${written.length} files on this computer`)
})
export const declineNow = (found: Checked, changes: SourceChange[]) => done(found, async () => {
  await decline(found, changes)
  toast(changes.length === 1 ? `Declined. DevFlow asks again when ${changes[0].name} changes.` : `Declined ${plural(changes.length, 'change')}. DevFlow asks again at the next one.`)
})
/** All that need no choice. Answers how many are left to look at. */
export async function applyAll(found: Checked): Promise<number> {
  let left = found.changes.length
  await done(found, async () => {
    const all = await plainDecisions(found)
    if (all.decisions.length) await apply(found, all.decisions, onPage)
    left = all.left
    if (left) toast(`${plural(left, 'file')} changed on both sides. Choose what to keep.`)
  })
  return left
}
