import { plural } from '@devflow/kit/data/format'
import { Button } from '@devflow/ui'
import { differs } from '@devflow/core/secrets/merge'
import { decideLate, type Closed as Shut, type Late } from '../store/entries'
import { saving, useOthers } from './data'
import { nameOfPart } from './Detail'
import { openJoin } from './MasterForms'

/** Those that are there and can't be opened. Nothing is hidden: a missing password looks like one that was deleted. */
export function Closed({ closed }: { closed: Shut[] }) {
  // By the master passwords there are, also when nothing of theirs is here: until they are one, none can be changed.
  const others = useOthers(), damaged = closed.filter(c => c.why === 'damaged').length
  return <>
    {others > 0 && <div className="notice amber" role="status"><div>
      <strong>{others > 1 ? 'Other devices have master passwords' : 'Another device has a master password'} of {others > 1 ? 'their' : 'its'} own.</strong>
      <div className="notice-actions"><Button size="s" onClick={openJoin}>Put them together</Button></div></div></div>}
    {/* No number, and not “passwords”: what is in them can't be read, and a category looks the same from here. */}
    {!others && closed.some(c => c.why === 'other') && <div className="notice amber" role="status"><div>Something here can’t be opened: its master password was deleted, or hasn’t arrived yet.</div></div>}
    {damaged > 0 && <div className="notice red" role="alert"><div>{plural(damaged,
      'password')} can’t be read: what is saved was damaged or altered. An earlier backup may still have {damaged === 1 ? 'it' : 'them'}.</div></div>}
  </>
}

const PARTS: Record<string, string> = { title: 'Name', sites: 'Websites', notes: 'Notes', tags: 'Tags', category: 'Category', favorite: 'Favourite' }
/** What was saved with an earlier master password after it was changed. Asked about one by one: whoever knows the old one can make these. */
export function LateOnes({ late }: { late: Late[] }) {
  if (!late.length) return null
  return (
    <div className="notice amber" role="status"><div>
      <strong>Changed with your old master password. Keep only what you changed yourself.</strong>
      <ul className="pw-late">{late.map(({ id, entry, now }) => {
        const parts = now ? [...new Set(differs(now, entry).map(p => PARTS[p] ?? nameOfPart(entry, p)))] : ['New']
        return (
          <li key={id}><span>{entry.title}<span className="faint">{parts.join(', ') || 'No difference'}</span></span>
            <Button size="s" aria-label={`Keep the change to ${entry.title}`} onClick={() => void saving(() => decideLate(id, true))}>Keep</Button>
            <Button size="s" variant="ghost" aria-label={`Discard the change to ${entry.title}`} onClick={() => void saving(() => decideLate(id, false))}>Discard</Button></li>
        )
      })}</ul></div></div>
  )
}
